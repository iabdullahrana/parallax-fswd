import { parentPort, workerData } from "node:worker_threads";
import {
  greedyTrace,
  inspect,
  placements,
  recommend,
  smallestConcession,
} from "./stage";

const { task, script, position, outcomes } = workerData;
if (task === "evaluate") {
  parentPort!.postMessage({
    errors: [],
    placements: placements(script),
    policy: recommend(position, script),
    uninterrupted: recommend(position, script, false).feasible,
  });
} else if (task === "concession") {
  parentPort!.postMessage(smallestConcession(script));
} else {
  function solve() {
    let state = position;
    for (const [index, stall] of (outcomes ?? []).entries()) {
      const forced =
        index === 0 && state.phase === "Pending" ? state.pending : undefined;
      const choice = recommend(state, script, true, { forced }).choice;
      const frame = choice && inspect(state, choice.target, stall, script);
      if (!frame) return null;
      state = frame;
    }
    const result = recommend(state, script, true, {
      forced: state.phase === "Pending" ? state.pending : undefined,
      certificate: task === "certificate",
      measure: true,
    });
    return {
      ...result,
      greedy: task === "plan" ? greedyTrace(state, script) : undefined,
    };
  }
  parentPort!.postMessage(solve());
}
