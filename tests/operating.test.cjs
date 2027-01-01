const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  score,
  model,
  analyse,
  validateScore,
  preview,
  inspect,
  recommend,
  smallestConcession,
} = require("../dist/stage");
const { opening, decide } = require("../dist/show");
const { verify } = require("../scripts/verify.cjs");
const twins = require("../data/orbit.json");
const ferryman = require("../data/tide.json");
const experimental = {
  title: "Experiment",
  home: [0, 2, 16],
  blocked: [],
  seal: [0, 1, 2],
  haze: [2, 2, 2, 2],
  cues: [],
};
const start = () => opening(experimental);

for (const [name, mutate] of [
  [
    "duplicate home cell",
    (s) => {
      s.home = [0, 0];
    },
  ],
  [
    "blocked home cell",
    (s) => {
      s.blocked = [0];
    },
  ],
  [
    "empty seal",
    (s) => {
      s.seal = [];
    },
  ],
  [
    "duplicate seal mark",
    (s) => {
      s.seal = [0, 0];
    },
  ],
  [
    "haze above maximum",
    (s) => {
      s.haze[0] = 26;
    },
  ],
  [
    "too many beats",
    (s) => {
      s.haze = new Array(9).fill(0);
    },
  ],
  [
    "repeated cue pixel",
    (s) => {
      s.cues = [{ tick: 1, masks: [[0, 0], [], []] }];
    },
  ],
  [
    "repeated cue beat",
    (s) => {
      s.cues = [
        { tick: 1, masks: [[], [], []] },
        { tick: 1, masks: [[], [], []] },
      ];
    },
  ],
  [
    "opening seal",
    (s) => {
      s.seal = [0, 2];
    },
  ],
])
  test("score validation rejects " + name, () => {
    const sample = structuredClone(experimental);
    mutate(sample);
    assert.notEqual(validateScore(sample).length, 0);
  });
test("unattainable cue masks pass structural validation", () => {
  const cue = { tick: 1, masks: [[0, 1, 2, 3, 4, 5], [], []] };
  assert.deepEqual(validateScore({ ...experimental, cues: [cue] }), []);
});
for (const [name, target, stall] of [
  ["row wraparound", [0, 3, 16], -1],
  ["shared destination", [1, 1, 16], -1],
  ["diagonal movement", [4, 2, 16], -1],
  ["too many moves", [1, 5, 15], -1],
  ["stall of a stationary cube", [1, 2, 16], 1],
])
  test("preview refuses " + name, () => {
    assert.equal(preview(start(), target, stall, experimental).frame, null);
  });
test("direct swap meets at a common midpoint", () => {
  const state = { ...start(), cells: [0, 1, 16] };
  assert.match(
    preview(state, [1, 0, 16], -1, { ...experimental, seal: [9] }).reason,
    /collide/,
  );
});
test("entering a vacated cell succeeds only while the occupying cube moves", () => {
  const script = { ...experimental, seal: [9] };
  const state = { ...start(), cells: [0, 1, 16] };
  assert.deepEqual(inspect(state, [1, 2, 16], -1, script).cells, [1, 2, 16]);
  assert.equal(inspect(state, [1, 2, 16], 1, script), null);
});
test("caretaker sees the seal only in the union under full execution", () => {
  const { outcome } = preview(start(), [3, 2, 16], -1, experimental);
  assert.deepEqual(outcome.wall, {
    visible: [0, 1, 2, 8],
    fresh: [1],
    retained: [0],
    both: [2, 8],
    breach: true,
  });
});
test("caretaker's stalled frame spends energy but preserves the pose", () => {
  const { frame, outcome } = preview(start(), [3, 2, 16], 0, experimental);
  assert.deepEqual(frame.cells, experimental.home);
  assert.equal(frame.energy, 1);
  assert.equal(outcome.focus, 100);
  assert.equal(outcome.contrast, 60);
});
test("after a stall, a full beat preserves the spent allowance", () => {
  const stalled = inspect(start(), [3, 2, 16], 0, experimental);
  const wait = inspect(stalled, stalled.cells, -1, experimental);
  assert.equal(wait.fault, true);
  assert.equal(inspect(wait, [3, 2, 16], 0, experimental), null);
});
test("extra cue pixels are differences even when every required mark exists", () => {
  const script = { ...experimental, cues: [{ tick: 1, masks: [[0], [], []] }] };
  const result = analyse({ ...start(), tick: 1 }, script);
  assert.deepEqual(result.differences[0], { missing: [], extra: [2, 4] });
  assert.equal(result.match, false);
});
test("closing orientation checks the label order even with no final cue", () => {
  const state = { ...start(), tick: 3, cells: [2, 0, 16] };
  const result = preview(state, state.cells, -1, experimental);
  assert.match(result.reason, /own home cell/);
});
for (const [script, target, pair] of [
  [twins, [3, 5, 16], [14, 2031]],
  [ferryman, [1, 7, 13], [14, 1548]],
])
  test(script.title + " policy has a valid certificate and stable root", () => {
    const result = recommend(opening(script), script, true, {
      certificate: true,
    });
    assert.deepEqual(result.choice.target, target);
    if (model.version === "logit-1")
      assert.deepEqual(result.choice.value, pair);
    assert.deepEqual(
      verify(script, model, result.certificate).value,
      result.choice.value,
    );
  });
test("independent verifier rejects a removed stall branch", () => {
  const certificate = recommend(opening(twins), twins, true, {
    certificate: true,
  }).certificate;
  certificate.nodes[certificate.root].edges.pop();
  assert.throws(() => verify(twins, model, certificate), /Branch list differs/);
});
test("Matinee has an exact six-toggle concession", () => {
  const script = structuredClone(twins);
  script.cues[0].tick = 1;
  assert.equal(recommend(opening(script), script).feasible, false);
  const result = smallestConcession(script);
  assert.equal(result.complete, true);
  assert.deepEqual(result.proposal.edits, [
    [1, 1, 0],
    [1, 1, 1],
    [1, 2, 0],
    [1, 2, 2],
    [1, 2, 3],
    [1, 2, 5],
  ]);
  assert.equal(
    recommend(opening(result.proposal.script), result.proposal.script).feasible,
    true,
  );
});
test("malformed action payloads leave version zero untouched", () => {
  const state = opening(score);
  assert.throws(
    () =>
      decide(
        state,
        { action: "open", version: 0, target: state.cells, key: "test" },
        "director",
      ),
    /payload/,
  );
  assert.equal(state.version, 0);
});
