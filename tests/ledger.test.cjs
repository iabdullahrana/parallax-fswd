require("reflect-metadata");
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "parallax-tests-"));
delete process.env.DATABASE_URL;
delete process.env.REDIS_URL;
process.env.DB_FILE = path.join(directory, "journal.sqlite");
const { Ledger, db, init } = require("../dist/store");
const { recommend } = require("../dist/stage");
const ledger = new Ledger();
before(init);
after(async () => {
  if (db.isInitialized) await db.destroy();
  if (fs.existsSync(process.env.DB_FILE)) fs.unlinkSync(process.env.DB_FILE);
  fs.rmdirSync(directory);
});

test("concurrent decisions at the same version accept exactly one command", async () => {
  const attempts = await Promise.allSettled(
    ["a", "b"].map((key) =>
      ledger.apply("race", { action: "open", key, version: 0 }, "director"),
    ),
  );
  assert.deepEqual(attempts.map((run) => run.status).sort(), [
    "fulfilled",
    "rejected",
  ]);
  assert.equal((await ledger.read("race")).version, 1);
  assert.equal((await ledger.events("race")).length, 1);
});

test("an identical command returns the original snapshot after later decisions", async () => {
  const open = { action: "open", key: "original", version: 0 };
  const initial = await ledger.apply("retry", open, "director");
  const target = recommend(initial).choice.target;
  await ledger.apply(
    "retry",
    { action: "queue", version: 1, key: "queued", target },
    "director",
  );
  assert.deepEqual(await ledger.apply("retry", open, "director"), initial);
  assert.equal((await ledger.read("retry")).version, 2);
  assert.equal((await ledger.events("retry")).length, 2);
});

test("reusing a key with a different observed version is a conflict", async () => {
  await ledger.apply(
    "conflict",
    { action: "open", key: "same", version: 0 },
    "director",
  );
  await assert.rejects(
    ledger.apply(
      "conflict",
      { action: "open", key: "same", version: 1 },
      "director",
    ),
    /Key taken/,
  );
  assert.equal((await ledger.events("conflict")).length, 1);
});

test("a later outcome leaves the historical pending decision intact", async () => {
  const live = await ledger.apply(
    "history",
    { action: "open", key: "open", version: 0 },
    "director",
  );
  const target = recommend(live).choice.target;
  await ledger.apply(
    "history",
    { action: "queue", key: "queue", version: 1, target },
    "director",
  );
  await assert.rejects(
    ledger.apply(
      "history",
      { action: "record", key: "deny", version: 2, stall: -1 },
      "director",
    ),
    /Forbidden/,
  );
  const actual = await ledger.apply(
    "history",
    { action: "record", key: "record", version: 2, stall: -1 },
    "operator",
  );
  assert.deepEqual(actual.previous, live.cells);
  const historical = await ledger.read("history", 2);
  assert.equal(historical.phase, "Pending");
  assert.deepEqual(historical.pending, target);
  assert.deepEqual(historical.cells, live.cells);
  await assert.rejects(ledger.read("history", 4), /Unknown version/);
});
