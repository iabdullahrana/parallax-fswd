const assert = require("node:assert/strict");
const fs = require("node:fs");
const { isDeepStrictEqual } = require("node:util");
const { opening, view, decide } = require("../dist/show");

function replay(events, cut = events.length) {
  if (!Number.isInteger(cut) || cut < 0 || cut > events.length)
    throw Error("Unknown decision");
  const original = events[0]?.snapshot;
  let state = opening(original?.script, original?.parent);
  for (const entry of events.slice(0, cut)) {
    const expectedVersion = state.version + 1;
    assert.equal(entry.version, expectedVersion, "Unexpected decision version");
    state = decide(state, entry.command, entry.actor);
    if (entry.snapshot) {
      for (const [field, value] of Object.entries(entry.snapshot)) {
        if (!isDeepStrictEqual(state[field], value))
          throw Error(
            "Divergence at decision " + expectedVersion + " in " + field,
          );
      }
    }
  }
  return view(state);
}
if (require.main === module) {
  try {
    const events = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
    console.log(
      JSON.stringify(
        replay(events, Number(process.argv[3] ?? events.length)),
        null,
        2,
      ),
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { replay };
