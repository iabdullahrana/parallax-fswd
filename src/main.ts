import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import {
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
  Module,
  Param,
  Query,
  Req,
  Injectable,
  ExecutionContext,
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
  ServiceUnavailableException,
  ValidationPipe,
  Header,
} from "@nestjs/common";
import { static as files, Request, Response, NextFunction } from "express";
import { compare, hashSync } from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomUUID, randomBytes } from "node:crypto";
import { hostname } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { collectDefaultMetrics, register, Histogram } from "prom-client";
import { init, db, Ledger } from "./store";
import { Command, Login } from "./show";
import {
  score,
  model,
  recommend,
  analyse,
  preview,
  options,
  validateScore,
  Score,
} from "./stage";
const secret = process.env.JWT_SECRET || randomBytes(48).toString("hex");
if (
  process.env.DATABASE_URL &&
  (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)
)
  throw new Error("Set a shared signing key");
const credentials = new Map(
  ["director", "operator", "critic"].map((role) => {
    const pass = process.env[role.toUpperCase() + "_PASSWORD"];
    if (process.env.DATABASE_URL && !pass)
      throw new Error("Configure role passwords");
    return [role, hashSync(pass || role + "-local", 10)];
  }),
);
const auth = { issuer: "parallax", audience: "console" };
const latency = new Histogram({
  name: "parallax_http_seconds",
  help: "HTTP latency",
  labelNames: ["method", "status"],
  buckets: [0.005, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
});
collectDefaultMetrics();
let activeCalculations = 0;
async function calculate(payload: Record<string, unknown>) {
  if (activeCalculations >= 2)
    throw new ServiceUnavailableException(
      "The calculation desks are busy. Try again shortly.",
    );
  activeCalculations++;
  try {
    const worker = new Worker(join(__dirname, "planner-worker.js"), {
      workerData: payload,
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await new Promise<any>((resolve, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new ServiceUnavailableException(
                "The calculation exceeded its time limit.",
              ),
            ),
          20000,
        );
        worker.once("message", resolve);
        worker.once("error", reject);
        worker.once("exit", () =>
          reject(new Error("The calculation worker exited.")),
        );
      });
    } finally {
      clearTimeout(timer);
      await worker.terminate();
    }
  } finally {
    activeCalculations--;
  }
}
@Injectable()
class Session {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    try {
      const payload = jwt.verify(
        (req.headers.authorization || "").replace(/^Bearer /, ""),
        secret,
        { ...auth, algorithms: ["HS256"] },
      );
      req.actor = payload.sub;
    } catch {
      throw new UnauthorizedException();
    }
    if (req.params.id && !/^[a-z0-9-]{1,40}$/.test(req.params.id))
      throw new BadRequestException("Invalid show");
    return true;
  }
}
@Controller()
class Public {
  @Get("health") async health() {
    await db.query("SELECT 1");
    return { ok: true, node: hostname() };
  }
  @Get("metrics")
  @Header("Content-Type", "text/plain; version=0.0.4")
  metrics() {
    return register.metrics();
  }
  @Post("login") async login(@Body() input: Login) {
    if (!(await compare(input.password, credentials.get(input.name)!)))
      throw new UnauthorizedException();
    return {
      role: input.name,
      token: jwt.sign({}, secret, {
        ...auth,
        subject: input.name,
        expiresIn: "45m",
      }),
    };
  }
}
@Controller("api")
@UseGuards(Session)
class ConsoleApi {
  constructor(private readonly ledger: Ledger) {}
  @Get("score") score() {
    return { ...score, model };
  }
  @Post("score/evaluate") evaluate(@Body() script: Score) {
    const errors = validateScore(script);
    if (errors.length) return { errors };
    const start = {
      cells: script.home,
      tick: 0,
      energy: 0,
      loss: 0,
      fault: false,
    };
    return calculate({ task: "evaluate", script, position: start });
  }
  @Post("score/concession") concession(@Body() script: Score) {
    const errors = validateScore(script);
    if (errors.length) throw new BadRequestException(errors);
    return calculate({ task: "concession", script });
  }
  @Post("score/revise") async revise(
    @Body() input: { id: string; parent: string; score: Score },
    @Req() req: Request & { actor: string },
  ) {
    if (req.actor !== "director") throw new ForbiddenException();
    if (
      !/^[a-z0-9-]{1,40}$/.test(input.id ?? "") ||
      !/^[a-z0-9-]{1,40}$/.test(input.parent ?? "") ||
      input.id === input.parent
    )
      throw new BadRequestException("Choose a distinct valid show ID.");
    const errors = validateScore(input.score);
    if (errors.length) throw new BadRequestException(errors);
    const start = {
      cells: input.score.home,
      tick: 0,
      energy: 0,
      loss: 0,
      fault: false,
    };
    if (!recommend(start, input.score).feasible)
      throw new BadRequestException("The revision has no guaranteed policy.");
    return this.ledger.revise(input.id, input.parent, input.score);
  }
  @Get("show/:id/plan") async plan(
    @Param("id") id: string,
    @Query("at") at?: string,
  ) {
    const state = await this.ledger.read(
      id,
      at === undefined ? undefined : Number(at),
    );
    const result = await calculate({
      task: "plan",
      script: state.script,
      position: state,
    });
    return {
      ...result,
      show: id,
      version: state.version,
      score: (state.script ?? score).title,
      model: model.version,
    };
  }
  @Get("show/:id/certificate") async certificate(@Param("id") id: string) {
    const state = await this.ledger.read(id, 0);
    const result = await calculate({
      task: "certificate",
      script: state.script,
      position: state,
    });
    if (!result.certificate)
      throw new BadRequestException("This score has no success certificate.");
    return result.certificate;
  }
  @Post("show/:id/plan/branch") async branch(
    @Param("id") id: string,
    @Body() input: { at: number; outcomes: number[] },
  ) {
    if (
      !Number.isInteger(input.at) ||
      !Array.isArray(input.outcomes) ||
      input.outcomes.length > 8 ||
      !input.outcomes.every(Number.isInteger)
    )
      throw new BadRequestException(
        "Supply a decision and valid playback outcomes.",
      );
    const state = await this.ledger.read(id, input.at);
    const result = await calculate({
      task: "plan",
      script: state.script,
      position: state,
      outcomes: input.outcomes,
    });
    if (!result) throw new BadRequestException("That branch is unavailable.");
    return {
      ...result,
      show: id,
      version: state.version,
      score: (state.script ?? score).title,
      model: model.version,
    };
  }
  @Get("show/:id/analysis") async analysis(
    @Param("id") id: string,
    @Query("at") at?: string,
  ) {
    const s = await this.ledger.read(
      id,
      at === undefined ? undefined : Number(at),
    );
    return { ...analyse(s, s.script), targets: options(s, s.script) };
  }
  @Post("show/:id/check") async check(
    @Param("id") id: string,
    @Body() input: { target: number[]; stall?: number; at?: number },
  ) {
    const s = await this.ledger.read(id, input.at);
    return preview(s, input.target, input.stall, s.script);
  }
  @Get("show/:id") state(@Param("id") id: string, @Query("at") at?: string) {
    return this.ledger.read(id, at === undefined ? undefined : Number(at));
  }
  @Get("show/:id/events") events(@Param("id") id: string) {
    return this.ledger.events(id);
  }
  @Post("show/:id") command(
    @Param("id") id: string,
    @Body() c: Command,
    @Req() req: Request & { actor: string },
  ) {
    return this.ledger.apply(id, c, req.actor);
  }
}
@Module({ controllers: [Public, ConsoleApi], providers: [Session, Ledger] })
class App {}
async function main() {
  await init();
  const app = await NestFactory.create(App);
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.use((req: Request, res: Response, next: NextFunction) => {
    const request = randomUUID(),
      stop = latency.startTimer();
    res.setHeader("X-Request-Id", request);
    res.setHeader("X-Node", hostname());
    res.on("finish", () => {
      const seconds = stop({
        method: req.method,
        status: String(res.statusCode),
      });
      console.log(
        JSON.stringify({
          request,
          node: hostname(),
          method: req.method,
          path: req.path,
          status: res.statusCode,
          seconds,
        }),
      );
    });
    next();
  });
  app.use(files("public"));
  await app.listen(
    Number(process.env.PORT || 3000),
    process.env.HOST || "127.0.0.1",
  );
}
void main();
