import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";

const data = (name: string) =>
  JSON.parse(readFileSync("data/" + name + ".json", "utf8"));
export type Cue = { tick: number; masks: number[][] };
export type Score = {
  title: string;
  home: number[];
  blocked: number[];
  seal: number[];
  haze: number[];
  cues: Cue[];
};
export const score: Score = data(
  process.env.SCORE === "tide" ? "tide" : "orbit",
);
export const model = data("model");
export type Position = {
  cells: number[];
  previous?: number[];
  tick: number;
  energy: number;
  loss: number;
  fault: boolean;
};
export type Pair = [number, number];
type Choice = { target: number[]; value: Pair; worst: number };

export function probability(s: {
  contrast: number;
  focus: number;
  haze: number;
}) {
  const x = [1, s.contrast / 100, s.focus / 100, s.haze / 25];
  return 1 / (1 + Math.exp(-x.reduce((a, v, i) => a + v * model.w[i], 0)));
}

export const coord = (i: number) => [
  i % 3,
  Math.floor(i / 3) % 3,
  Math.floor(i / 9),
];
const unique = (a: number[]) => [...new Set(a)].sort((a, b) => a - b);
export function rays(i: number) {
  const [x, y, z] = coord(i);
  return [x + 3 * z, y + 3 * z, x + 3 * y, x + y + 5 * z];
}
export function project(a: number[]) {
  const pixels = a.map(rays);
  return [0, 1, 2, 3].map((k) => unique(pixels.map((p) => p[k])));
}
export function validateScore(script: Score): string[] {
  if (!script || typeof script !== "object") return ["Supply a score object."];
  const errors: string[] = [];
  const set = (a: unknown, min: number, max: number, limit: number) =>
    Array.isArray(a) &&
    a.length >= min &&
    a.length <= max &&
    new Set(a).size === a.length &&
    a.every((n) => Number.isInteger(n) && n >= 0 && n < limit);
  if (typeof script.title !== "string" || !script.title.trim())
    errors.push("Enter a production title.");
  if (!set(script.home, 2, 4, 18))
    errors.push("Home must contain two to four distinct stage cells.");
  if (!set(script.blocked, 0, 4, 18))
    errors.push(
      "Blocked cells must be distinct and in the lattice (maximum four).",
    );
  if (!set(script.seal, 1, 10, 10))
    errors.push("The seal needs distinct pixels between 0 and 9.");
  if (
    !Array.isArray(script.haze) ||
    script.haze.length < 4 ||
    script.haze.length > 8 ||
    !script.haze.every((n) => Number.isInteger(n) && n >= 0 && n <= 25)
  )
    errors.push("Haze needs four to eight integer values between 0 and 25.");
  if (!Array.isArray(script.cues)) errors.push("Cues must be an array.");
  else
    script.cues.forEach((cue, i) => {
      if (
        !cue ||
        !Number.isInteger(cue.tick) ||
        cue.tick < 1 ||
        cue.tick > (script.haze?.length ?? 0) ||
        (i > 0 && cue.tick <= script.cues[i - 1]?.tick) ||
        !Array.isArray(cue.masks) ||
        cue.masks.length !== 3 ||
        !cue.masks.every((mask, screen) =>
          set(mask, 0, screen === 2 ? 9 : 6, screen === 2 ? 9 : 6),
        )
      )
        errors.push(
          "Cue " +
            (i + 1) +
            " needs a unique increasing beat and three sets of distinct in-range pixels.",
        );
    });
  if (
    !errors.length &&
    (script.home.some((cell) => script.blocked.includes(cell)) ||
      script.seal.every((pixel) => project(script.home)[3].includes(pixel)))
  )
    errors.push("Opening pose is illegal.");
  return errors;
}

export function analyse(s: Position, script = score) {
  const masks = project(s.cells);
  const prior = s.tick > 0 && s.previous ? project(s.previous)[3] : [];
  const marks = masks[3];
  const visible = unique([...prior, ...marks]);
  const wall = {
    visible,
    fresh: marks.filter((p) => !prior.includes(p)),
    retained: prior.filter((p) => !marks.includes(p)),
    both: marks.filter((p) => prior.includes(p)),
    breach: script.seal.every((p) => visible.includes(p)),
  };
  const cue = script.cues.find((c) => c.tick === s.tick);
  const differences =
    cue?.masks.map((m, i) => ({
      missing: m.filter((p) => !masks[i].includes(p)),
      extra: masks[i].filter((p) => !m.includes(p)),
    })) ?? [];
  const distance = differences.map(
    ({ missing, extra }) => missing.length + extra.length,
  );
  return {
    masks,
    wall,
    differences,
    distance,
    match: distance.every((n) => !n),
    next: script.cues.find((c) => c.tick > s.tick),
  };
}

const same = (a: number[], b: number[]) => a.every((p, i) => p === b[i]);
const moved = (start: number[], end: number[]) =>
  start.flatMap((p, i) => (p === end[i] ? [] : [i]));
const adjacent = Array.from({ length: 18 }, (_, p) =>
  Array.from({ length: 18 }, (_, q) => q).filter(
    (q) => coord(p).reduce((d, v, i) => d + Math.abs(v - coord(q)[i]), 0) === 1,
  ),
);
function geometry(s: Position, target: number[], script: Score) {
  if (
    !Array.isArray(target) ||
    target.length !== s.cells.length ||
    !target.every(
      (p) =>
        Number.isInteger(p) && p >= 0 && p < 18 && !script.blocked.includes(p),
    )
  )
    return "Each cube needs a valid, unblocked destination.";
  if (new Set(target).size !== target.length)
    return "Two cubes share a destination.";
  const moving = moved(s.cells, target);
  if (moving.length > 2) return "At most two cubes can move per beat.";
  if (moving.some((i) => !adjacent[s.cells[i]].includes(target[i])))
    return "Each move must travel one cell along one axis.";
  return collision(s.cells, target);
}

function collision(start: number[], end: number[]) {
  if (new Set(end).size !== end.length)
    return "The realised outcome puts two cubes in the same cell.";
  for (let i = 0; i < start.length; i++) {
    for (let j = i + 1; j < start.length; j++) {
      // Unit axis-aligned segments with distinct endpoints can meet at equal time only by swapping.
      if (start[i] === end[j] && start[j] === end[i])
        return "The cubes would collide while exchanging cells.";
    }
  }
  return "";
}

export function preview(
  s: Position,
  target: number[],
  stall = -1,
  script = score,
) {
  const rejected = (reason: string) => ({ frame: null, reason, outcome: null });
  if (s.tick >= script.haze.length)
    return rejected("The closing beat has already passed.");
  const invalid = geometry(s, target, script);
  if (invalid) return rejected(invalid);
  const moving = moved(s.cells, target);
  if (stall !== -1 && (s.fault || !moving.includes(stall)))
    return rejected("That stall is unavailable.");
  const cells = target.map((v, i) => (i === stall ? s.cells[i] : v));
  const hit = collision(s.cells, cells);
  if (hit) return rejected(hit);
  const cost = moving.reduce(
    (sum, i) => sum + (Math.abs(target[i] - s.cells[i]) === 9 ? 2 : 1),
    0,
  );
  const contrast = 20 * project(cells)[3].length;
  const focus = 100 - 20 * moved(s.cells, cells).length;
  const haze = script.haze[s.tick];
  const p = probability({ contrast, focus, haze });
  const result = {
    tick: s.tick + 1,
    previous: s.cells,
    cells,
    energy: s.energy + cost,
    loss: s.loss + Math.round(1000 * (1 - p)),
    fault: s.fault || stall >= 0,
  };
  const outcome = {
    ...result,
    ...analyse(result, script),
    moving,
    contrast,
    focus,
    haze,
    probability: p,
  };
  const reason = outcome.wall.breach
    ? "The current and previous shadows reproduce the forbidden seal."
    : !outcome.match
      ? "The realised projections differ from the cue."
      : result.tick === script.haze.length && !same(cells, script.home)
        ? "Every cube must return to its own home cell."
        : "";
  return { frame: reason ? null : result, reason, outcome };
}

export function inspect(
  s: Position,
  target: number[],
  stall = -1,
  script = score,
) {
  return preview(s, target, stall, script).frame;
}

function targets(s: Position, script: Score) {
  const result: number[][] = [];
  if (s.tick >= script.haze.length) return result;
  function visit(a: number[], moves: number) {
    const i = a.length;
    if (i === s.cells.length) {
      if (!collision(s.cells, a)) result.push(a);
      return;
    }
    const from = s.cells[i];
    const choices =
      moves === 2 ? [from] : [from, ...adjacent[from]].sort((p, q) => p - q);
    for (const p of choices)
      if (!script.blocked.includes(p) && !a.includes(p))
        visit([...a, p], moves + Number(from !== p));
  }
  visit([], 0);
  return result;
}

export function options(s: Position, script = score) {
  return targets(s, script).filter((a) => inspect(s, a, -1, script));
}

const compare = (a: Pair, b: Pair) => a[0] - b[0] || a[1] - b[1];
const outcomes = (s: Position, a: number[]) =>
  s.fault ? [-1] : [-1, ...moved(s.cells, a)];
export function recommend(
  s: Position,
  script = score,
  interruption = true,
  settings: {
    forced?: number[];
    certificate?: boolean;
    measure?: boolean;
  } = {},
) {
  const started = performance.now();
  let heapPeak = settings.measure ? process.memoryUsage().heapUsed : 0;
  const memo = new Map<
    string,
    {
      choice: Choice | null;
      before: number;
      after: number;
      admissible: number[][];
    }
  >();
  const minDistance = (a: Position) =>
    a.cells.reduce(
      (sum, p, i) =>
        sum +
        coord(p).reduce(
          (d, v, j) => d + Math.abs(v - coord(script.home[i])[j]),
          0,
        ),
      0,
    );
  const key = (a: Position) =>
    [a.tick, a.cells.join(","), Number(a.fault)].join(":");
  // The next transition depends on the current pose and stall usage. The prior pose was
  // already checked when arriving here, and cumulative costs are sunk.
  function search(a: Position) {
    const id = key(a);
    const cached = memo.get(id);
    if (cached) return cached;
    const result = {
      choice: null as Choice | null,
      before: 0,
      after: 0,
      admissible: [] as number[][],
    };
    if (settings.measure && memo.size % 64 === 0)
      heapPeak = Math.max(heapPeak, process.memoryUsage().heapUsed);
    if (
      a.tick === script.haze.length ||
      (a !== s && minDistance(a) > 2 * (script.haze.length - a.tick))
    ) {
      memo.set(id, result);
      return result;
    }
    const candidates = targets(a, script);
    result.before = candidates.length;
    for (const target of candidates) {
      if (a === s && settings.forced && !same(target, settings.forced))
        continue;
      let value: Pair = [-1, -1];
      let worst = -1;
      let valid = true;
      for (const stall of interruption ? outcomes(a, target) : [-1]) {
        const next = inspect(a, target, stall, script);
        if (!next) {
          valid = false;
          break;
        }
        const tail =
          next.tick === script.haze.length
            ? [0, 0]
            : search(next).choice?.value;
        if (!tail) {
          valid = false;
          break;
        }
        const total: Pair = [
          next.energy - a.energy + tail[0],
          next.loss - a.loss + tail[1],
        ];
        if (compare(total, value) > 0) {
          value = total;
          worst = stall;
        }
      }
      if (!valid) continue;
      result.after++;
      result.admissible.push(target);
      if (!result.choice || compare(value, result.choice.value) < 0)
        result.choice = { target, value, worst };
    }
    memo.set(id, result);
    return result;
  }
  const root = search(s);
  function trace(worstCase: boolean) {
    let a = s;
    const frames = [];
    for (let choice = search(a).choice; choice; choice = search(a).choice) {
      const stall = worstCase ? choice.worst : -1;
      a = inspect(a, choice.target, stall, script)!;
      frames.push({
        target: choice.target,
        stall,
        tick: a.tick,
        cells: a.cells,
        energy: a.energy,
        loss: a.loss,
      });
    }
    return frames;
  }
  const branchOutcomes = (a: Position, target: number[]) =>
    interruption ? outcomes(a, target) : [-1];
  const branches = root.choice
    ? branchOutcomes(s, root.choice.target).map((stall) => {
        const next = inspect(s, root.choice!.target, stall, script);
        return {
          stall,
          frame: next,
          continuation: next && search(next).choice,
        };
      })
    : [];
  const uninterrupted = trace(false);
  const worstTrace = trace(true);
  const nodes: Record<string, unknown> = {};
  function certify(a: Position) {
    const id = key(a);
    if (nodes[id]) return id;
    const state = { tick: a.tick, cells: a.cells, fault: a.fault };
    const choice = search(a).choice;
    if (!choice) {
      nodes[id] = { state, value: [0, 0] };
    } else {
      const edges = branchOutcomes(a, choice.target).map((stall) => ({
        stall,
        next: certify(inspect(a, choice.target, stall, script)!),
      }));
      nodes[id] = { state, value: choice.value, target: choice.target, edges };
    }
    return id;
  }
  const certificate =
    settings.certificate && root.choice && s.tick === 0
      ? {
          format: 1,
          score: script,
          model: model.version,
          root: certify(s),
          nodes,
          worstTrace,
        }
      : null;
  return {
    ...root,
    branches,
    uninterrupted,
    worstTrace,
    certificate,
    heapPeakBytes: settings.measure
      ? Math.max(heapPeak, process.memoryUsage().heapUsed)
      : undefined,
    states: memo.size,
    elapsedMs: Math.round(performance.now() - started),
    feasible:
      Boolean(root.choice) ||
      (s.tick === script.haze.length && same(s.cells, script.home)),
    plan: root.choice && {
      cost: root.choice.value[0],
      loss: root.choice.value[1],
      path: uninterrupted.map((frame) => frame.target),
    },
  };
}

export function placements(script: Score) {
  const n = script.home.length;
  const poses: number[][] = [];
  function build(a: number[], start: number) {
    if (a.length === n) {
      poses.push(a);
      return;
    }
    for (let p = start; p < 18; p++)
      if (!script.blocked.includes(p)) build([...a, p], p + 1);
  }
  build([], 0);
  const assignments = Array.from({ length: n }, (_, i) => i + 1).reduce(
    (p, q) => p * q,
    1,
  );
  return script.cues.map((cue) => {
    const sets = poses.filter(
      (p) =>
        analyse(
          { cells: p, tick: cue.tick, energy: 0, loss: 0, fault: false },
          script,
        ).match,
    );
    return { tick: cue.tick, sets, labeled: sets.length * assignments };
  });
}
type Edit = [number, number, number];

const diff = (cue: Cue, masks: number[][]): Edit[] =>
  cue.masks.flatMap((mask, screen) =>
    unique([...mask, ...masks[screen]])
      .filter((p) => mask.includes(p) !== masks[screen].includes(p))
      .map((p): Edit => [cue.tick, screen, p]),
  );

function compareEdits(a: Edit[], b: Edit[]) {
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < 3; j++)
      if (a[i][j] !== b[i][j]) return a[i][j] - b[i][j];
  }
  return 0;
}

export function smallestConcession(script: Score) {
  const started = performance.now();
  const initial = {
    cells: script.home,
    tick: 0,
    energy: 0,
    loss: 0,
    fault: false,
  };
  const unrestricted = { ...script, cues: [] };
  const signatures = new Map<string, number[][]>();
  function choose(cells: number[], start: number) {
    if (cells.length === script.home.length) {
      const masks = project(cells).slice(0, 3);
      signatures.set(JSON.stringify(masks), masks);
      return;
    }
    for (let p = start; p < 18; p++)
      if (!script.blocked.includes(p)) choose([...cells, p], p + 1);
  }
  choose([], 0);
  const openingPictures = new Map<string, number[][]>();
  for (const target of targets(initial, unrestricted)) {
    const frames = outcomes(initial, target).map((stall) =>
      inspect(initial, target, stall, unrestricted),
    );
    if (frames.some((frame) => !frame)) continue;
    const masks = project(frames[0]!.cells).slice(0, 3);
    const signature = JSON.stringify(masks);
    if (
      frames.every(
        (frame) =>
          JSON.stringify(project(frame!.cells).slice(0, 3)) === signature,
      )
    )
      openingPictures.set(signature, masks);
  }
  const alternatives = script.cues.map((cue) => {
    const masks =
      cue.tick === 1
        ? [...openingPictures.values()]
        : cue.tick === script.haze.length
          ? [project(script.home).slice(0, 3)]
          : [...signatures.values()];
    return masks
      .map((masks) => ({
        cue: { tick: cue.tick, masks },
        edits: diff(cue, masks),
      }))
      .sort(
        (a, b) =>
          a.edits.length - b.edits.length || compareEdits(a.edits, b.edits),
      );
  });
  const minimum = [0];
  for (let i = alternatives.length - 1; i >= 0; i--)
    minimum.unshift(minimum[0] + alternatives[i][0].edits.length);
  const maximum = alternatives.reduce(
    (sum, list) => sum + list.at(-1)!.edits.length,
    0,
  );
  let tested = 0;
  let timedOut = false;
  for (let budget = minimum[0]; budget <= maximum; budget++) {
    let best: { script: Score; edits: Edit[] } | undefined;
    function explore(cues: Cue[], edits: Edit[], remaining: number) {
      if (performance.now() - started > 12000) {
        timedOut = true;
        return;
      }
      if (timedOut || remaining < minimum[cues.length]) return;
      if (cues.length === alternatives.length) {
        if (remaining === 0 && (!best || compareEdits(edits, best.edits) < 0)) {
          const candidate = { ...script, cues };
          tested++;
          if (recommend(initial, candidate).feasible)
            best = { script: candidate, edits };
        }
        return;
      }
      for (const entry of alternatives[cues.length]) {
        if (
          entry.edits.length > remaining - minimum[cues.length + 1] ||
          timedOut
        )
          break;
        explore(
          [...cues, entry.cue],
          [...edits, ...entry.edits],
          remaining - entry.edits.length,
        );
      }
    }
    explore([], [], budget);
    if (timedOut) return { complete: false, tested, lowerBound: budget };
    if (best) return { complete: true, tested, proposal: best };
  }
  return { complete: true, tested, proposal: null };
}
export function greedyTrace(state: Position, script = score) {
  const cuePlacements = placements(script);
  const result = [];
  let current = state;
  let reason = "";
  function assignments(cells: number[]): number[][] {
    if (!cells.length) return [[]];
    return cells.flatMap((cell, i) =>
      assignments(cells.filter((_, j) => i !== j)).map((tail) => [
        cell,
        ...tail,
      ]),
    );
  }
  for (; current.tick < script.haze.length;) {
    const cue = cuePlacements.find((item) => item.tick > current.tick);
    const poses = cue ? cue.sets.flatMap(assignments) : [script.home];
    if (!poses.length) {
      reason = "The next cue has no static placement.";
      break;
    }
    let best:
      { target: number[]; frame: Position; distance: number } | undefined;
    for (const target of targets(current, script)) {
      const frame = inspect(current, target, -1, script);
      if (!frame) continue;
      let distance = Infinity;
      for (const goal of poses) {
        const total = target.reduce(
          (sum, cell, i) =>
            sum +
            coord(cell).reduce(
              (n, v, axis) => n + Math.abs(v - coord(goal[i])[axis]),
              0,
            ),
          0,
        );
        distance = Math.min(distance, total);
      }
      if (!best || distance < best.distance) best = { target, frame, distance };
    }
    if (!best) {
      reason =
        "No legal uninterrupted target at beat " + (current.tick + 1) + ".";
      break;
    }
    current = best.frame;
    result.push({
      target: best.target,
      stall: -1,
      tick: current.tick,
      cells: current.cells,
      energy: current.energy,
      loss: current.loss,
    });
  }
  return {
    frames: result,
    reason,
    completed: current.tick === script.haze.length,
  };
}
