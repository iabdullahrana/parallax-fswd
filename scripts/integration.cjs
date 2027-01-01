const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const base = process.env.BASE_URL || "http://127.0.0.1:8080";
const show = process.argv[2] || "integration-" + Date.now();
const path = "/api/show/" + show;
const replicas = new Set();
async function call(url, token, body) {
  const res = await fetch(base + url, {
    method: body ? "POST" : "GET",
    headers: {
      ...(token && { Authorization: "Bearer " + token }),
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  if (res.headers.get("x-node")) replicas.add(res.headers.get("x-node"));
  return { status: res.status, data: await res.json() };
}
async function login(role) {
  const result = await call("/login", null, {
    name: role,
    password: process.env[role.toUpperCase() + "_PASSWORD"],
  });
  assert.equal(result.status, 201, role + " sign-in");
  return result.data.token;
}
async function main() {
  const director = await login("director");
  const operator = await login("operator");
  const get = async (suffix = "") => {
    const result = await call(path + suffix, director);
    assert.equal(result.status, 200, suffix);
    return result.data;
  };
  const start = await get();
  assert.equal(start.version, 0);
  assert.equal((await get()).version, 0);
  const open = { action: "open", key: randomUUID(), version: 0 };
  const race = await Promise.all([
    call(path, director, open),
    call(path, director, { ...open, key: randomUUID() }),
  ]);
  const openStatuses = race.map((result) => result.status);
  assert.deepEqual([...openStatuses].sort(), [201, 409]);
  const plan = await get("/plan");
  const queue = {
    action: "queue",
    version: 1,
    key: randomUUID(),
    target: plan.choice.target,
  };
  assert.equal((await call(path, operator, queue)).status, 403);
  assert.equal((await call(path, director, queue)).status, 201);
  const record = { action: "record", version: 2, key: randomUUID(), stall: -1 };
  const accepted = await call(path, operator, record);
  assert.equal(accepted.status, 201);
  assert.equal(accepted.data.version, 3);
  assert.deepEqual(await call(path, operator, record), accepted);
  assert.equal(
    (await call(path, operator, { ...record, stall: 0 })).status,
    409,
  );
  assert.equal((await get()).version, 3);
  assert.equal((await get("?at=2")).phase, "Pending");
  assert.equal((await get()).phase, "Live");
  const journal = await get("/events");
  assert.deepEqual(
    journal.map((event) => event.version),
    [1, 2, 3],
  );
  assert.equal(journal.filter((event) => event.key === record.key).length, 1);
  console.log(
    JSON.stringify(
      {
        base,
        show,
        replicas: [...replicas],
        openStatuses,
        history: [1, 2, 3],
        checks: [
          "role enforcement",
          "concurrent commands",
          "original response on retry",
          "key payload conflict",
          "historical cache isolation",
          "single durable record",
        ],
      },
      null,
      2,
    ),
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
