import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import {
  IsString,
  Length,
  Matches,
  Min,
  IsOptional,
  IsInt,
  IsIn,
  IsArray,
} from "class-validator";
import {
  Position,
  Score,
  score,
  model,
  analyse,
  inspect,
  recommend,
  validateScore,
} from "./stage";
export class Login {
  @IsIn(["director", "operator", "critic"]) name!: string;
  @IsString() @Length(8, 120) password!: string;
}
export class Command {
  @Matches(/^[A-Za-z0-9_-]{1,80}$/) key!: string;
  @IsInt() @Min(0) version!: number;
  @IsIn(["open", "queue", "record", "submit", "publish"]) action!: string;
  @IsOptional() @IsArray() @IsInt({ each: true }) target?: number[];
  @IsOptional() @IsInt() @Min(-1) stall?: number;
}
export type State = Position & {
  phase: string;
  version: number;
  pending: number[];
  script?: Score;
  parent?: string;
  modelVersion?: string;
  preferred?: boolean;
};
export function opening(script?: Score, parent?: string): State {
  return {
    phase: "Dark",
    version: 0,
    pending: [],
    tick: 0,
    cells: (script ?? score).home,
    energy: 0,
    loss: 0,
    fault: false,
    ...(script && { script, modelVersion: model.version }),
    ...(parent && { parent }),
  };
}
export function decide(before: State, c: Command, actor: string) {
  const role =
    c.action === "record"
      ? "operator"
      : c.action === "publish"
        ? "critic"
        : "director";
  if (role !== actor) throw new ForbiddenException();
  if (c.version !== before.version)
    throw new ConflictException("Version conflict");
  const s = structuredClone(before);
  const script = s.script ?? score;
  if (s.modelVersion && s.modelVersion !== model.version)
    throw new ConflictException(
      "Restart this show with its original lighting model.",
    );
  if (
    (c.target !== undefined && c.action !== "queue") ||
    (c.stall !== undefined && c.action !== "record")
  )
    throw new BadRequestException("Unexpected command payload");
  if (s.phase === "Dark" && c.action === "open") {
    const errors = validateScore(script);
    if (errors.length) throw new BadRequestException(errors);
    if (!recommend(s, script).feasible)
      throw new BadRequestException(
        "This score has no guaranteed performance.",
      );
    s.phase = "Live";
  } else if (s.phase === "Live" && c.action === "queue") {
    const policy = recommend(s, script);
    if (
      !c.target ||
      !policy.admissible.some(
        (target) =>
          target.every((cell, i) => cell === c.target![i]) &&
          target.length === c.target!.length,
      )
    )
      throw new BadRequestException(
        "This target cannot guarantee the closing pose across every permitted outcome.",
      );
    s.pending = c.target;
    s.preferred = policy.choice?.target.every(
      (cell, i) => cell === c.target![i],
    );
    s.phase = "Pending";
  } else if (s.phase === "Pending" && c.action === "record") {
    if (c.stall === undefined)
      throw new BadRequestException("Choose a playback outcome.");
    const next = inspect(s, s.pending, c.stall, script);
    if (!next) throw new BadRequestException("Invalid frame");
    Object.assign(s, next);
    s.pending = [];
    s.phase = "Live";
  } else if (
    s.phase === "Live" &&
    c.action === "submit" &&
    s.tick === script.haze.length
  )
    s.phase = "Review";
  else if (s.phase === "Review" && c.action === "publish")
    s.phase = "Published";
  else throw new ConflictException("Action unavailable");
  s.version++;
  return s;
}
export function view(s: State) {
  return { ...s, ...analyse(s, s.script) };
}
