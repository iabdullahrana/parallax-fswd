const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const { request, login } = require("./rehearsal.cjs");

async function main() {
  const id = process.argv[2] || "policy-" + Date.now();
  const stallBeat =
    process.argv[3] === undefined ? null : Number(process.argv[3]);
  if (!/^[a-z0-9-]{1,40}$/.test(id)) throw Error("Invalid show name");
  const director = await login("director");
  const operator = await login("operator");
  const critic = await login("critic");
  const path = "api/show/" + id;
  let state = await request(path, director);
  const send = async (token, action, value = {}) => {
    state = await request(path, token, {
      action,
      key: randomUUID(),
      version: state.version,
      ...value,
    });
  };
  await send(director, "open");
  while (state.phase === "Live") {
    const plan = await request(path + "/plan", director);
    if (!plan.choice) {
      if (!plan.feasible) throw Error("Policy reached an infeasible state");
      break;
    }
    const stall =
      state.tick + 1 === stallBeat
        ? (plan.branches.find((branch) => branch.stall >= 0)?.stall ?? -1)
        : -1;
    await send(director, "queue", { target: plan.choice.target });
    await send(operator, "record", { stall });
    console.log(
      "Beat",
      state.tick,
      state.cells,
      "outcome",
      stall,
      "version",
      state.version,
    );
  }
  await send(director, "submit");
  await send(critic, "publish");
  const certificate = await request(path + "/certificate", critic);
  const events = await request(path + "/events", critic);
  fs.mkdirSync("exports", { recursive: true });
  fs.writeFileSync("exports/" + id + ".json", JSON.stringify(events, null, 2));
  fs.writeFileSync(
    "exports/" + id + "-policy.json",
    JSON.stringify(certificate, null, 2),
  );
  console.log(
    state.phase,
    id,
    "energy",
    state.energy,
    "loss",
    state.loss,
    "version",
    state.version,
  );
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
