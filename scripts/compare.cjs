const fs = require("node:fs");
const { opening } = require("../dist/show");
const { score, preview, recommend } = require("../dist/stage");

const input = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
let actual = opening();
let uninterrupted = opening();
let target;
let firstPoseDifference = null;
let firstReturn = null;
let differenceInDecision = null;
let interruptedAt = null;
const trace = [];
for (const command of input) {
  if (command.action === "queue") {
    target = command.target;
    const preferred = recommend(actual).choice?.target;
    if (
      !differenceInDecision &&
      preferred?.some((cell, i) => cell !== target[i])
    )
      differenceInDecision = {
        beat: actual.tick + 1,
        fixed: target,
        preferred,
        afterStall: actual.fault,
      };
  }
  if (command.action !== "record") continue;
  const played = preview(actual, target, command.stall ?? -1);
  if (!played.frame)
    throw Error(
      "Fixed rehearsal failed at beat " +
        (actual.tick + 1) +
        ": " +
        played.reason,
    );
  actual = played.frame;
  if (uninterrupted) {
    const projected = preview(uninterrupted, target);
    if (!projected.frame)
      interruptedAt = { beat: actual.tick, reason: projected.reason };
    uninterrupted = projected.frame;
  }
  if (uninterrupted) {
    const samePose = actual.cells.every(
      (cell, i) => cell === uninterrupted.cells[i],
    );
    if (!samePose && firstPoseDifference === null)
      firstPoseDifference = actual.tick;
    if (samePose && firstPoseDifference !== null && firstReturn === null)
      firstReturn = {
        beat: actual.tick,
        actualStallUsed: actual.fault,
        uninterruptedStallUsed: uninterrupted.fault,
      };
  }
  trace.push({
    beat: actual.tick,
    actual: actual.cells,
    uninterrupted: uninterrupted?.cells ?? null,
  });
}
console.log(
  JSON.stringify(
    {
      score: score.title,
      firstPoseDifference,
      firstReturn,
      differenceInDecision,
      interruptedAt,
      finalCost: [actual.energy, actual.loss],
      trace,
    },
    null,
    2,
  ),
);
