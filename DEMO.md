# Demonstrate Parallax locally

Use Node.js 22.12+ (22 series) or Node.js 24. From PowerShell:

```powershell
Set-Location 'C:\Users\CBT.GAMMA31.000\Desktop\241943_FSWD\Parallax'
npm.cmd ci
npm.cmd run check
npm.cmd run build
npm.cmd test
npm.cmd start
```

Open http://127.0.0.1:3000/. Use a fresh show ID, such as `twins-final`, in each desk. Separate browser profiles or an InPrivate window keep the logins independent. One tab per role also works when it is opened directly without duplicating an authenticated tab.

| Desk | Local access phrase | First action |
| --- | --- | --- |
| Director | `director-local` | Open show, Use preferred target, Preview, Queue target |
| Operator | `operator-local` | Choose Full execution or a permitted stall, then Record outcome |
| Critic | `critic-local` | Review the Journal and Policy, then Publish when the show enters Review |

## Walkthrough

1. On the Stage, select a screen pixel to trace its ray or select a cube and preview its removal. Open and queue the preferred target on the Director desk. Record a stall on the Operator desk. The other desks poll every four seconds.
2. Use the timeline controls to step through accepted decisions. Pin version 2 to inspect the queue before any outcome. The hash address preserves the show and version. On a recorded beat, inspect the previous salt wall and select a retained mark to identify its sources.
3. Open Policy and calculate a continuation. Inspect both the worst-case and uninterrupted traces. Select a branch to follow a stall. The nearest-cue trace uses legal full execution and compares Manhattan distance to all labelled placements at the next cue.
4. In Score editor, change The Twins' first cue to beat 1. Evaluate the draft, find the smallest concession, and review its six toggles. Apply it to the draft. The Director can save the evaluated draft as a separate show with a new ID. The caretaker example farther down is independent of both public scores.
5. After beat 8, submit on the Director desk, then publish on the Critic desk. Print the report from Journal or download the raw versioned journal. Download the policy certificate from Policy.

## Reproducible checks

With the first server running, open another PowerShell in the same project directory:

```powershell
npm.cmd run test:browser
node scripts/perform.cjs twins-policy-demo 1
node scripts/verify.cjs data/orbit.json data/model.json exports/twins-policy-demo-policy.json
node scripts/replay.cjs exports/twins-policy-demo.json 2
node scripts/field.cjs data/premiere.json twins-fixed-demo
node scripts/compare.cjs data/premiere.json
```

The browser checks use installed Microsoft Edge by default. The optional `BROWSER_CHANNEL` or `BROWSER_EXECUTABLE` environment variable selects another compatible Chromium browser. The optional number in `perform.cjs` requests the first available stall at that beat. Use a new show ID when repeating a run. The replay command without the decision number checks the complete journal.

Run The Ferryman on a separate server and database. In a new PowerShell:

```powershell
$env:SCORE = 'tide'
$env:DB_FILE = 'tide.sqlite'
$env:PORT = '3001'
npm.cmd start
```

In the client terminal:

```powershell
$env:SCORE = 'tide'
$env:BASE_URL = 'http://127.0.0.1:3001'
node scripts/perform.cjs ferryman-policy-demo 1
node scripts/verify.cjs data/tide.json data/model.json exports/ferryman-policy-demo-policy.json
node scripts/field.cjs data/encore.json ferryman-fixed-demo
node scripts/compare.cjs data/encore.json
```

## Observed results with the supplied model

| Score | Preferred first target | Guaranteed energy / loss | Supplied command file | Preferred policy with A stalled at beat 1 |
| --- | --- | --- | --- | --- |
| The Twins | 3, 5, 16 | 14 / 2031 | Published v19, 12 / 1953 | Published v19, 13 / 1732 |
| The Ferryman | 1, 7, 13 | 14 / 1548 | Published v19, 13 / 1686 | Published v19, 13 / 1527 |

The Ferryman's fixed record diverges from the uninterrupted trace at beat 1 and returns to the same pose at beat 2. The actual branch has already used its stall, so equal poses do not imply the same set of outcomes. At beat 3 the preferred policy selects `[1,16,13]` where the supplied rehearsal selects `[10,16,13]`. The Twins fixture follows the preferred policy along the recorded uninterrupted branch.

The Matinee's earliest cue can only use the opening image across all permitted outcomes. At least six toggles are necessary on that cue. The revision reaches the guarantee with precisely those six toggles, so no edits are needed on the later cues.

## API additions used by the console

All routes below require a bearer token from `POST /login`.

| Route | Input |
| --- | --- |
| `POST /api/score/evaluate` | Full score JSON |
| `POST /api/score/concession` | Full score JSON. Reports an explicit lower bound if the bounded search runs out of time. |
| `POST /api/score/revise` | Director only. JSON with `id`, `parent` and `score`. |
| `POST /api/show/:id/plan/branch` | JSON with decision version `at` and the ordered `outcomes` from that decision. |
| `GET /api/show/:id/certificate` | Successful opening policy rooted at v0, including its worst trace. |
| `POST /api/show/:id/check` | `target`, optional `stall` and optional decision version `at`. |

## Implementation and assessment boundaries

- The planner memoizes the labelled pose, beat and whether the stall was used. The incoming wall is checked on each transition before a state enters the policy. Swapping two labels does not merge their memo entries. Worker threads handle interactive calculations while NestJS continues serving reads.
- Stable command keys bind to the entire validated command and actor. Duplicate accepted commands return the original snapshot. Redis caches immutable versions after PostgreSQL resolves the requested version. The local launch uses the starter's single-process SQL.js profile.
- The separate verifier checks branching legality, cue and wall conditions, closing poses, and the worst cost of the recorded policy. The policy certificate does not prove global optimality independently. The bounded concession search reports incomplete results explicitly.
- The supplied Compose, Postman and release files are retained. See the isolated PostgreSQL and Redis checks below. The full replica-loss workload, release promotion and rollback evidence remain pending.
- AI assistance covered requirements review, interface implementation, planner corrections and automated test design. Check those changes with the browser journeys, the independent certificate verifier and the fixed-input comparisons above.

## Lighting evaluation

Run `npm.cmd run evaluate` after building. It compares the training positive fraction, logistic regression and a smoothed three-dimensional bin model. Fit uses sessions 1–75, comparison uses 76–90, and the final report refits on 1–90 and evaluates 91–140. The five probability bands include the lower endpoint and exclude the upper endpoint except at 1. Empty bands have null means.

Logistic regression had the lowest selection Brier score (0.15660 on 300 rows). On the held-out 1,000 rows its Brier score was 0.16548. The alternative binned method scored 0.17611 and the constant scored 0.24640. Session 98 had mean prediction 0.37084 against observed visibility 0.65. The offline refit agreed exactly with the deployed probability function on the held-out observations under the supplied datasets and model. Run `npm.cmd run train` to regenerate the model in a working copy.


## PostgreSQL and Redis on Docker

The isolated assessment stack runs at http://127.0.0.1:8081/. Use the role access phrases in the ignored local `.env` file for this stack. PostgreSQL and Redis are reachable only on the Compose network. The original Compose project uses its own volume and ports.

```powershell
if (!(Test-Path .env)) { node scripts/setup.cjs }
docker build -t parallax:local .
docker compose -p parallax-assessment -f compose.yaml -f compose.assessment.yaml up --no-build -d --wait
$env:BASE_URL = 'http://127.0.0.1:8081'
node --env-file=.env scripts/integration.cjs
```

The integration test checks authentication across both replicas, a same-version command race, a replayed command key, changed-payload conflict, role enforcement, journal order and live versus historical lookups. The healthy run observed two Redis hits and four misses. The same checks passed while the isolated Redis container was stopped. PostgreSQL retained the expected three accepted decisions, and Redis returned `PONG` after restart. Raw test observations are in `exports/postgres-redis-integration.json` and `exports/redis-offline-integration.json`.

Prometheus is at http://127.0.0.1:9091/ and Grafana is at http://127.0.0.1:3101/. Use the local `GRAFANA_PASSWORD` for Grafana's `admin` account.

A PostgreSQL backup was restored into a separate, network-isolated PostgreSQL container. The restored journal matched the source rows exactly. Replaying those rows reproduced Published v19 with 13 energy and 1732 visibility loss. See exports/postgres-restore-evidence.json.
