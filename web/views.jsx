import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  coord,
  Floor,
  Icon,
  Lattice,
  letters,
  poseMasks,
  Projection,
  rays,
  screenNames,
} from "./visuals";

const actionNames = {
  open: "Opened show",
  queue: "Queued instruction",
  record: "Recorded outcome",
  submit: "Submitted for review",
  publish: "Published performance",
};
const outcomeName = (stall) =>
  stall < 0 ? "Full execution" : "Stall " + letters[stall];
const cellsText = (cells = []) =>
  cells.map((cell, i) => letters[i] + " " + cell).join("  ·  ");
const phaseText = {
  Dark: "Dark",
  Live: "Live",
  Pending: "Pending",
  Review: "In review",
  Published: "Published",
};
const number = (n) => new Intl.NumberFormat("en").format(n);

function PanelTitle({ title, caption, children }) {
  return (
    <div className="panel-title">
      <div>
        <h2>{title}</h2>
        {caption && <p>{caption}</p>}
      </div>
      {children}
    </div>
  );
}

function PageHeading({ context, title, description, children }) {
  return (
    <div className="page-heading">
      <div>
        <p className="eyebrow">{context}</p>
        <h1>{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {children}
    </div>
  );
}

function Phase({ phase }) {
  return (
    <span className={"phase " + phase.toLowerCase()}>
      <i />
      {phaseText[phase]}
    </span>
  );
}

function VersionPicker({ show, version, events, selectVersion }) {
  return (
    <label className="version-picker">
      <span>Decision</span>
      <select
        aria-label="Decision version"
        value={version ?? ""}
        onChange={(e) =>
          selectVersion(e.target.value === "" ? null : e.target.value)
        }
      >
        <option value="">
          Live · v{events.at(-1)?.version ?? show.version}
        </option>
        <option value="0">v0 · Opening pose</option>
        {events.map((e) => (
          <option value={e.version} key={e.version}>
            v{e.version} · {actionNames[e.command.action]}
          </option>
        ))}
      </select>
    </label>
  );
}

function Transport({ show, score, events, version, selectVersion, status }) {
  const [playing, setPlaying] = useState(false);
  const latest = events.at(-1)?.version ?? show.version;
  const cursor = version === null ? latest : Number(version);
  const change = (n) => selectVersion(String(n));
  useEffect(() => {
    if (!playing || status !== "connected" || show.version !== cursor) return;
    const timer = setTimeout(
      () => (cursor < latest ? change(cursor + 1) : setPlaying(false)),
      750,
    );
    return () => clearTimeout(timer);
  }, [playing, cursor, latest, show.version, status]);
  return (
    <section className="panel transport">
      <PanelTitle title="Beat timeline">
        <div className="transport-controls">
          <button
            className="icon-button"
            aria-label="Previous decision"
            title="Previous decision"
            disabled={cursor === 0 || status !== "connected"}
            onClick={() => {
              setPlaying(false);
              change(cursor - 1);
            }}
          >
            <Icon name="previous" />
          </button>
          <button
            className="icon-button"
            aria-label={playing ? "Pause" : "Replay"}
            title={playing ? "Pause" : "Replay"}
            disabled={!latest || status !== "connected"}
            onClick={() => {
              if (!playing && (cursor >= latest || version === null)) change(0);
              setPlaying(!playing);
            }}
          >
            <Icon name={playing ? "pause" : "play"} />
          </button>
          <button
            className="icon-button"
            aria-label="Next decision"
            title="Next decision"
            disabled={cursor >= latest || status !== "connected"}
            onClick={() => {
              setPlaying(false);
              change(cursor + 1);
            }}
          >
            <Icon name="next" />
          </button>
          <button
            className={"live-button " + (version === null ? "active" : "")}
            onClick={() => {
              setPlaying(false);
              selectVersion(null);
            }}
          >
            Live
          </button>
        </div>
      </PanelTitle>
      <div className="timeline" style={{ "--beats": score.haze.length + 1 }}>
        {Array.from({ length: score.haze.length + 1 }, (_, tick) => {
          const entry = events.find(
            (e) => e.command.action === "record" && e.snapshot.tick === tick,
          );
          const isCue = score.cues.some((cue) => cue.tick === tick);
          const selected = tick === show.tick;
          return (
            <button
              key={tick}
              title={"Beat " + tick + (isCue ? " · cue" : "")}
              aria-current={selected ? "step" : undefined}
              className={[
                selected && "selected",
                (entry || tick === 0) && "recorded",
                isCue && "cue",
              ]
                .filter(Boolean)
                .join(" ")}
              disabled={tick > 0 && !entry}
              onClick={() => {
                setPlaying(false);
                change(entry?.version ?? 0);
              }}
            >
              <span className="beat-dot" />
              <span>{String(tick).padStart(2, "0")}</span>
              {isCue && <small>Cue</small>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function pendingOutcomes(show) {
  return show.fault
    ? [-1]
    : [-1, ...show.pending.flatMap((p, i) => (p === show.cells[i] ? [] : [i]))];
}

function Controls({
  show,
  score,
  role,
  version,
  busy,
  status,
  send,
  api,
  path,
  perform,
  preview,
  setPreview,
}) {
  const [target, setTarget] = useState("");
  const [stall, setStall] = useState(-1);
  const [recommended, setRecommended] = useState(null);
  const location = useLocation();
  const values = target.trim()
    ? target.trim().split(/[ ,]+/).map(Number)
    : show.cells;
  const valid =
    values.length === show.cells.length &&
    values.every((cell) => Number.isInteger(cell) && cell >= 0 && cell < 18);
  const movable = values.flatMap((p, i) => (p === show.cells[i] ? [] : [i]));
  const historical = version !== null;
  const disabled = busy || historical || status !== "connected";
  const targetReady = show.phase === "Live" && show.tick < score.haze.length;
  const queued = show.phase === "Pending";
  const shown = queued ? show.pending : values;
  const chosenStall =
    !show.fault && (queued ? pendingOutcomes(show) : movable).includes(stall)
      ? stall
      : -1;
  useEffect(() => {
    setTarget("");
    setStall(-1);
    setRecommended(null);
  }, [show.version]);
  const viewPreview = () =>
    perform(async () => {
      const result = await api(path + "/check", {
        target: shown,
        stall: chosenStall,
        ...(historical && { at: Number(version) }),
      });
      setPreview({ ...result, target: shown, stall: chosenStall });
    });
  const usePolicy = () =>
    perform(async () => {
      const result = await api(path + "/plan");
      setRecommended(result);
      if (result.choice) {
        setTarget(result.choice.target.join(", "));
        setStall(-1);
        setPreview(null);
      }
    });
  const help = {
    Dark:
      role === "director"
        ? "Open the certified score to begin the performance at beat zero."
        : "Waiting for the director to open the show.",
    Live: targetReady
      ? role === "director"
        ? "Set the next target, preview an outcome, then queue it for playback."
        : "Waiting for the director to queue the next instruction. You can explore a private preview."
      : role === "director"
        ? "The closing beat is recorded. Send the performance to the critic."
        : "The closing beat is recorded. Waiting for the director to submit.",
    Pending:
      role === "operator"
        ? "Confirm the instruction below and record what actually moved."
        : "The operator must record the outcome before the next instruction.",
    Review:
      role === "critic"
        ? "Inspect the journal and policy before publishing the performance."
        : "Waiting for the critic to review the performance.",
    Published:
      "The published performance and its journal are available for review.",
  }[show.phase];
  return (
    <section className="panel controls">
      <PanelTitle title="Control desk">
        <Icon name="stage" />
      </PanelTitle>
      <div className="control-inner">
        <div className="desk-state">
          <Phase phase={show.phase} />
          <span className="mono">v{show.version}</span>
        </div>
        <p className="muted">
          {historical
            ? "Viewing a pinned decision. Return to live to send commands."
            : help}
        </p>
        {show.phase === "Dark" && role === "director" && (
          <button
            className="primary control-action"
            disabled={disabled}
            onClick={() => send({ action: "open" })}
          >
            Open show <Icon name="arrow" />
          </button>
        )}
        {targetReady && (
          <>
            <label className="field">
              Target cells{" "}
              <span className="hint">
                {letters.slice(0, show.cells.length).join(" · ")} order
              </span>
              <input
                value={target}
                placeholder={show.cells.join(", ")}
                onChange={(e) => {
                  setTarget(e.target.value);
                  setPreview(null);
                }}
              />
            </label>
            {!valid && (
              <p className="error-text">
                Enter {show.cells.length} cell numbers between 0 and 17.
              </p>
            )}
            {!historical && (
              <button
                className="text-button"
                disabled={busy || status !== "connected"}
                onClick={usePolicy}
              >
                Use preferred target <Icon name="arrow" />
              </button>
            )}
            {recommended && (
              <p className="muted small-copy">
                {recommended.choice
                  ? recommended.after +
                    " admissible of " +
                    recommended.before +
                    " geometric targets."
                  : "No guaranteed continuation at this decision."}
              </p>
            )}
          </>
        )}
        {queued && (
          <div className="target-strip">
            <span>Queued target</span>
            <strong>{cellsText(show.pending)}</strong>
          </div>
        )}
        {(targetReady || queued) && (
          <>
            <label className="field">
              {queued && role === "operator"
                ? "Playback outcome"
                : "Preview outcome"}
              <select
                value={chosenStall}
                onChange={(e) => {
                  setStall(Number(e.target.value));
                  setPreview(null);
                }}
              >
                {(queued
                  ? pendingOutcomes(show)
                  : show.fault
                    ? [-1]
                    : [-1, ...movable]
                ).map((i) => (
                  <option key={i} value={i}>
                    {outcomeName(i)}
                  </option>
                ))}
              </select>
            </label>
            <div className="button-row">
              <button
                disabled={busy || status !== "connected" || (!queued && !valid)}
                onClick={viewPreview}
              >
                Preview
              </button>
              {targetReady && role === "director" && (
                <button
                  className="primary"
                  disabled={disabled || !valid}
                  onClick={() => send({ action: "queue", target: values })}
                >
                  Queue target
                </button>
              )}
              {queued && role === "operator" && (
                <button
                  className="primary"
                  disabled={disabled}
                  onClick={() => send({ action: "record", stall: chosenStall })}
                >
                  Record outcome
                </button>
              )}
            </div>
            {preview && (
              <div
                className={"feedback " + (preview.reason ? "error" : "success")}
                role="status"
              >
                {preview.reason ||
                  "Legal preview · " + cellsText(preview.frame.cells)}
                <button
                  aria-label="Close private preview"
                  onClick={() => setPreview(null)}
                >
                  ×
                </button>
              </div>
            )}
          </>
        )}
        {show.phase === "Live" && !targetReady && role === "director" && (
          <button
            className="primary control-action"
            disabled={disabled}
            onClick={() => send({ action: "submit" })}
          >
            Submit performance <Icon name="arrow" />
          </button>
        )}
        {show.phase === "Review" && role === "critic" && (
          <div className="button-row">
            <Link
              className="button"
              to={{ pathname: "/journal", search: location.search }}
            >
              Review journal
            </Link>
            <button
              className="primary"
              disabled={disabled}
              onClick={() => send({ action: "publish" })}
            >
              Publish
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

export function Stage(props) {
  const { show, score, version, preview } = props;
  const [cube, setCube] = useState(null);
  const [ray, setRay] = useState(null);
  const [remove, setRemove] = useState(false);
  const [inspectPrevious, setPreviousWall] = useState(false);
  const frame = preview?.outcome ?? show;
  const currentCells = frame.cells;
  const removed = remove && cube !== null ? cube : null;
  const shownCells = currentCells.filter((_, i) => i !== removed);
  const prior = frame.previous || [];
  const previousWall = inspectPrevious && prior.length > 0;
  const priorMarks = poseMasks(prior)[3];
  const currentMasks = poseMasks(shownCells);
  const wall =
    removed === null
      ? frame.wall
      : {
          fresh: currentMasks[3].filter((p) => !priorMarks.includes(p)),
          retained: priorMarks.filter((p) => !currentMasks[3].includes(p)),
          both: currentMasks[3].filter((p) => priorMarks.includes(p)),
          visible: [...new Set([...currentMasks[3], ...priorMarks])],
        };
  const cue =
    score.cues.find((c) => c.tick === frame.tick) ||
    frame.next ||
    score.cues.find((c) => c.tick > frame.tick);
  const rayLabels = ray
    ? currentCells.flatMap((cell, i) =>
        i !== removed && rays(cell)[ray.screen] === ray.pixel
          ? [letters[i]]
          : [],
      )
    : [];
  const priorLabels =
    ray?.screen === 3
      ? prior.flatMap((cell, i) =>
          rays(cell)[3] === ray.pixel ? [letters[i]] : [],
        )
      : [];
  const wallBreach = score.seal.every((pixel) =>
    (wall?.visible ?? currentMasks[3]).includes(pixel),
  );
  function selectCube(i) {
    setCube(cube === i ? null : i);
    setRemove(false);
    setRay(null);
  }
  return (
    <>
      <PageHeading
        context="Performance workspace"
        title={score.title}
        description="Tower stage and audience projections"
      >
        <VersionPicker {...props} />
      </PageHeading>
      {version !== null && (
        <div className="feedback pinned" role="status">
          Pinned to decision v{version}
          <button onClick={() => props.selectVersion(null)}>
            Return to live
          </button>
        </div>
      )}
      <div className="stats">
        <div>
          <span>Show state</span>
          <Phase phase={show.phase} />
        </div>
        <div>
          <span>Beat</span>
          <strong>
            {String(show.tick).padStart(2, "0")}{" "}
            <small>/ {String(score.haze.length).padStart(2, "0")}</small>
          </strong>
        </div>
        <div>
          <span>Energy</span>
          <strong>
            {number(show.energy)} <small>units</small>
          </strong>
        </div>
        <div>
          <span>Visibility loss</span>
          <strong>{number(show.loss)}</strong>
        </div>
        <div>
          <span>Stall allowance</span>
          <strong className="stall-stat">
            {show.fault ? "Used" : "Available"}
          </strong>
        </div>
      </div>
      <div className="stage-layout">
        <div className="stage-primary">
          <section className="panel stage-panel">
            <PanelTitle
              title="Tower lattice"
              caption={
                preview
                  ? "Private preview · beat " +
                    (preview.outcome?.tick ?? show.tick + 1)
                  : "Two levels · labelled cube positions"
              }
            >
              <span
                className={
                  "tag " + (preview || removed !== null ? "tag-preview" : "")
                }
              >
                {preview || removed !== null
                  ? "Private preview"
                  : version === null
                    ? "Current frame"
                    : "Historical frame"}
              </span>
            </PanelTitle>
            <div className="stage-visual">
              <Lattice
                cells={currentCells}
                blocked={score.blocked}
                selected={cube}
                removed={removed}
                planned={preview?.target ?? show.pending}
              />
              <div className="level-maps">
                {[1, 0].map((level) => (
                  <Floor
                    key={level}
                    level={level}
                    cells={currentCells}
                    blocked={score.blocked}
                    onSelect={selectCube}
                  />
                ))}
              </div>
              <span className="stage-scale">X / Y / Z</span>
            </div>
            <div className="cube-bar">
              {currentCells.map((cell, i) => (
                <button
                  className={"cube-chip cube-" + i}
                  key={i}
                  aria-pressed={cube === i}
                  onClick={() => selectCube(i)}
                >
                  <span>{letters[i]}</span>
                  <span>
                    Cell {cell}
                    <small>({coord(cell).join(", ")})</small>
                  </span>
                </button>
              ))}
              {cube !== null && (
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={remove}
                    onChange={(e) => setRemove(e.target.checked)}
                  />{" "}
                  Preview without {letters[cube]}
                </label>
              )}
            </div>
          </section>
          <Transport {...props} />
        </div>
        <Controls {...props} />
      </div>
      <section className="panel audience">
        <PanelTitle
          title="Audience projections"
          caption={
            cue
              ? (cue.tick === frame.tick ? "Current cue" : "Next cue") +
                " · beat " +
                String(cue.tick).padStart(2, "0")
              : "No remaining audience cues"
          }
        >
          <button
            className="soft-button"
            aria-pressed={previousWall}
            onClick={() => {
              setPreviousWall(!previousWall);
              setRay(null);
            }}
            disabled={!prior.length}
          >
            {previousWall ? "Show visible wall" : "Inspect previous wall"}
          </button>
        </PanelTitle>
        <div className="projections">
          {screenNames.map((name, i) => (
            <Projection
              key={name}
              name={name}
              index={i}
              marks={
                i === 3
                  ? previousWall
                    ? priorMarks
                    : (wall?.visible ?? currentMasks[i])
                  : currentMasks[i]
              }
              requested={i === 3 ? score.seal : cue?.masks[i]}
              wall={i === 3 && !previousWall ? wall : undefined}
              selectedMark={
                cube === null || removed !== null
                  ? undefined
                  : rays(
                      (i === 3 && previousWall ? prior : currentCells)[cube] ??
                        currentCells[cube],
                    )[i]
              }
              ray={ray?.screen === i ? ray.pixel : null}
              setRay={(p) => {
                if (ray?.screen === i && ray.pixel === p) setRay(null);
                else setRay({ screen: i, pixel: p });
                setCube(null);
                setRemove(false);
              }}
              missing={i < 3 ? frame.differences?.[i]?.missing : []}
            />
          ))}
        </div>
        <div className="projection-footer">
          <div className="legend">
            <span>
              <i className="swatch shadow-swatch" /> Shadow
            </span>
            <span>
              <i className="swatch cue-swatch" /> Cue / seal
            </span>
            <span>
              <i className="swatch overlap-swatch" /> Both beats
            </span>
            <span>
              <i className="swatch retain-swatch" /> Retained
            </span>
          </div>
          <span className={wallBreach ? "error-text" : "wall-clear"}>
            {wallBreach ? "Seal visible" : "Salt wall clear"}
          </span>
        </div>
        {ray && (
          <p className="ray-evidence">
            {screenNames[ray.screen]} pixel {ray.pixel} ·{" "}
            {rayLabels.length
              ? "Current cubes " + rayLabels.join(", ")
              : "No current cube"}
            {ray.screen === 3
              ? " · " +
                (priorLabels.length
                  ? "Previous cubes " + priorLabels.join(", ")
                  : "No previous cube")
              : ""}
          </p>
        )}
        {preview && (
          <div className="ray-evidence">
            Proposed {cellsText(preview.target)} ·{" "}
            {preview.outcome
              ? "Realised " +
                cellsText(preview.outcome.cells) +
                " · " +
                outcomeName(preview.stall)
              : preview.reason}
          </div>
        )}
      </section>
    </>
  );
}
function Trace({ frames, empty = "No trace to display." }) {
  if (!frames?.length) return <p className="empty">{empty}</p>;
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Beat</th>
            <th>Target</th>
            <th>Outcome</th>
            <th>Realised cells</th>
            <th>Energy</th>
            <th>Loss</th>
          </tr>
        </thead>
        <tbody>
          {frames.map((frame) => (
            <tr key={frame.tick}>
              <td>{frame.tick}</td>
              <td>{cellsText(frame.target)}</td>
              <td>{outcomeName(frame.stall)}</td>
              <td>{cellsText(frame.cells)}</td>
              <td>{frame.energy}</td>
              <td>{frame.loss}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Policy({
  show,
  score,
  version,
  api,
  path,
  perform,
  busy,
  selectVersion,
  events,
}) {
  const [result, setResult] = useState(null);
  const [trail, setTrail] = useState([]);
  const [mode, setMode] = useState("worst");
  const [root, setRoot] = useState(null);
  const active = root === show.version ? result : null;
  const calculate = () =>
    perform(async () => {
      const plan = await api(path + "/plan?at=" + show.version);
      setRoot(show.version);
      setTrail([]);
      setResult(plan);
    });
  const follow = (next) =>
    perform(async () => {
      const plan = await api(path + "/plan/branch", {
        at: root,
        outcomes: next,
      });
      setTrail(next);
      setResult(plan);
    });
  return (
    <>
      <PageHeading
        context={score.title}
        title="Policy"
        description="Inspect the preferred decision and follow every permitted playback outcome."
      >
        <VersionPicker {...{ show, version, events, selectVersion }} />
      </PageHeading>
      <section className="panel policy-hero">
        <PanelTitle
          title="Guaranteed continuation"
          caption={"Decision v" + show.version + " · " + score.model.version}
        >
          <button
            disabled={busy}
            onClick={() =>
              perform(async () =>
                exportJson(
                  await api(path + "/certificate"),
                  "parallax-policy.json",
                ),
              )
            }
          >
            <Icon name="download" /> Certificate
          </button>
          <button className="primary" onClick={calculate} disabled={busy}>
            {busy
              ? "Calculating…"
              : active
                ? "Recalculate"
                : "Calculate policy"}
          </button>
        </PanelTitle>
        {!active ? (
          <p className="empty">
            Calculate the policy to see the preferred target, cost and playback
            branches for this decision.
          </p>
        ) : (
          <>
            <div className="policy-metrics">
              <div>
                <span>Preferred target</span>
                <strong>
                  {active.choice
                    ? cellsText(active.choice.target)
                    : active.feasible
                      ? "Curtain call"
                      : "No guaranteed target"}
                </strong>
              </div>
              <div>
                <span>Guaranteed energy / loss</span>
                <strong>
                  {active.choice
                    ? active.choice.value.map(number).join(" / ")
                    : active.feasible
                      ? "0 / 0"
                      : "—"}
                </strong>
              </div>
              <div>
                <span>Admissible / geometric</span>
                <strong>
                  {active.after} / {active.before}
                </strong>
              </div>
              <div>
                <span>Search</span>
                <strong>{number(active.states)} states</strong>
                <small>{active.elapsedMs} ms</small>
                {active.heapPeakBytes && (
                  <small>
                    {(active.heapPeakBytes / 1048576).toFixed(1)} MiB sampled
                    heap
                  </small>
                )}
              </div>
            </div>
            <div className="branch-area">
              <h3>Playback branches</h3>
              {trail.length > 0 && (
                <div className="button-row branch-trail">
                  <button
                    onClick={() => follow(trail.slice(0, -1))}
                    disabled={busy}
                  >
                    Previous branch
                  </button>
                  <span>{trail.map(outcomeName).join(" → ")}</span>
                </div>
              )}
              {active.branches.length === 0 ? (
                <p className="muted">No further outcomes at this position.</p>
              ) : (
                <div className="branch-grid">
                  {active.branches.map((branch) => (
                    <button
                      key={branch.stall}
                      className="branch-card"
                      disabled={busy}
                      onClick={() => follow([...trail, branch.stall])}
                    >
                      <span>
                        {outcomeName(branch.stall)}
                        {branch.stall === active.choice?.worst && (
                          <small>Worst case</small>
                        )}
                      </span>
                      <strong>{cellsText(branch.frame?.cells)}</strong>
                      <span>
                        {branch.continuation
                          ? "Next · " + cellsText(branch.continuation.target)
                          : "Closing pose"}{" "}
                        <Icon name="arrow" />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </section>
      {active && (
        <section className="panel">
          <PanelTitle
            title="Policy trace"
            caption="Costs are cumulative from the start of the show."
          >
            <div className="segmented">
              <button
                aria-pressed={mode === "worst"}
                onClick={() => setMode("worst")}
              >
                Worst case
              </button>
              <button
                aria-pressed={mode === "normal"}
                onClick={() => setMode("normal")}
              >
                Uninterrupted
              </button>
              <button
                aria-pressed={mode === "greedy"}
                onClick={() => setMode("greedy")}
              >
                Nearest cue
              </button>
            </div>
          </PanelTitle>
          {mode === "greedy" && active.greedy?.reason && (
            <p className="ray-evidence">{active.greedy.reason}</p>
          )}
          <Trace
            frames={
              mode === "worst"
                ? active.worstTrace
                : mode === "greedy"
                  ? active.greedy?.frames
                  : active.uninterrupted
            }
          />
        </section>
      )}
    </>
  );
}

function Challenge() {
  const [stalled, setStalled] = useState(false);
  const first = [0, 2, 16];
  const second = stalled ? first : [3, 2, 16];
  const prior = poseMasks(first)[3];
  const now = poseMasks(second)[3];
  const visible = [...new Set([...prior, ...now])];
  const seal = [0, 1, 2];
  return (
    <section className="panel challenge">
      <PanelTitle
        title="Caretaker’s experiment"
        caption="Private demonstration · A is instructed to move from cell 0 to cell 3"
      >
        <label className="check-label">
          <input
            type="checkbox"
            checked={stalled}
            onChange={(e) => setStalled(e.target.checked)}
          />{" "}
          Stall cube A
        </label>
      </PanelTitle>
      <div className="projections challenge-grid">
        <Projection
          name="First exposure"
          index={3}
          marks={prior}
          requested={seal}
        />
        <Projection
          name="Second exposure"
          index={3}
          marks={now}
          requested={seal}
        />
        <Projection
          name="Visible salt wall"
          index={3}
          marks={visible}
          requested={seal}
          wall={{
            retained: prior.filter((p) => !now.includes(p)),
            both: prior.filter((p) => now.includes(p)),
          }}
        />
      </div>
      <p className="ray-evidence">
        {stalled
          ? "A remains at cell 0. Pixel 1 never appears, so the seal stays incomplete."
          : "A moves from pixel 0 to pixel 1. Pixel 0 lingers from the first beat, while B still marks pixel 2. Together they reveal the seal."}{" "}
        The operator’s receipt tells the critic which second exposure the wall
        retained.
      </p>
    </section>
  );
}

const cloneScore = ({ title, home, blocked, seal, haze, cues }) =>
  structuredClone({ title, home, blocked, seal, haze, cues });

export function ScoreEditor({ score, role, id, api, perform, busy }) {
  const [draft, setDraft] = useState(() => cloneScore(score));
  const [result, setResult] = useState(null);
  const [repair, setRepair] = useState(null);
  const [selected, setSelected] = useState(0);
  const [name, setName] = useState("");
  const [published, setPublished] = useState("");
  const cue = draft.cues[selected];
  const edits = draft.cues.flatMap((entry, i) => [
    ...(entry.tick !== score.cues[i]?.tick
      ? ["Cue " + (i + 1) + " moved to beat " + entry.tick]
      : []),
    ...entry.masks.flatMap((mask, screen) => {
      const source = score.cues[i]?.masks[screen] ?? [];
      return [...new Set([...source, ...mask])]
        .sort((a, b) => a - b)
        .filter((p) => source.includes(p) !== mask.includes(p))
        .map(
          (p) =>
            "Beat " +
            entry.tick +
            " · " +
            screenNames[screen] +
            " · " +
            (mask.includes(p) ? "add" : "remove") +
            " pixel " +
            p,
        );
    }),
  ]);
  const update = (next) => {
    setDraft({
      ...draft,
      cues: draft.cues.map((value, i) => (i === selected ? next : value)),
    });
    setPublished("");
    setResult(null);
    setRepair(null);
  };
  const evaluate = () =>
    perform(async () => setResult(await api("/api/score/evaluate", draft)));
  return (
    <>
      <PageHeading
        context={score.title}
        title="Score editor"
        description="Edit a private cue draft and check it against the stage and every permitted stall."
      >
        <button
          onClick={() => {
            setDraft(cloneScore(score));
            setSelected(0);
            setResult(null);
            setRepair(null);
            setPublished("");
          }}
        >
          Reset draft
        </button>
      </PageHeading>
      <section className="panel editor">
        <PanelTitle
          title="Cue draft"
          caption="Select a pixel to toggle its shadow."
        >
          <button className="primary" onClick={evaluate} disabled={busy}>
            {busy ? "Evaluating…" : "Evaluate draft"}
          </button>
        </PanelTitle>
        <div className="editor-body">
          <div className="segmented cue-selector">
            {draft.cues.map((entry, i) => (
              <button
                key={i}
                aria-pressed={selected === i}
                onClick={() => setSelected(i)}
              >
                Cue {i + 1} · Beat {entry.tick}
              </button>
            ))}
          </div>
          {cue ? (
            <>
              <label className="field beat-field">
                Cue beat
                <input
                  type="number"
                  min="1"
                  max={score.haze.length}
                  value={cue.tick}
                  onChange={(e) =>
                    update({ ...cue, tick: Number(e.target.value) })
                  }
                />
              </label>
              <div className="cue-comparison">
                {["Original score", "Private draft"].map((title, column) => (
                  <div key={title}>
                    <h3>{title}</h3>
                    <div className="edit-screens">
                      {cue.masks.map((mask, screen) => (
                        <article
                          className={"projection projection-" + screen}
                          key={screen}
                        >
                          <div className="projection-title">
                            <h3>{screenNames[screen]}</h3>
                          </div>
                          <div className="pixels" style={{ "--columns": 3 }}>
                            {Array.from(
                              { length: screen === 2 ? 9 : 6 },
                              (_, p) => {
                                const hit = (
                                  column
                                    ? mask
                                    : score.cues[selected].masks[screen]
                                ).includes(p);
                                const changed =
                                  column &&
                                  score.cues[selected].masks[screen].includes(
                                    p,
                                  ) !== hit;
                                return column ? (
                                  <button
                                    key={p}
                                    className={
                                      "pixel" +
                                      (hit ? " shadow" : "") +
                                      (changed ? " changed" : "")
                                    }
                                    aria-pressed={hit}
                                    aria-label={
                                      screenNames[screen] + " pixel " + p
                                    }
                                    onClick={() =>
                                      update({
                                        ...cue,
                                        masks: cue.masks.map((m, i) =>
                                          i === screen
                                            ? hit
                                              ? m.filter((n) => n !== p)
                                              : [...m, p].sort((a, b) => a - b)
                                            : m,
                                        ),
                                      })
                                    }
                                  >
                                    {p}
                                  </button>
                                ) : (
                                  <span
                                    className={"pixel" + (hit ? " shadow" : "")}
                                    key={p}
                                  >
                                    {p}
                                  </span>
                                );
                              },
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="muted">This score contains no audience cues.</p>
          )}
          {edits.length > 0 && (
            <div className="draft-edits">
              <h3>Draft changes</h3>
              <ul>
                {edits.map((edit) => (
                  <li key={edit}>{edit}</li>
                ))}
              </ul>
            </div>
          )}
          {result && (
            <div className="evaluation" role="status">
              {result.errors.length ? (
                <ul className="error-text">
                  {result.errors.map((error) => (
                    <li key={error}>{error}</li>
                  ))}
                </ul>
              ) : (
                <>
                  <h3>
                    {result.policy.feasible
                      ? "Guaranteed performance"
                      : "No guaranteed policy"}
                  </h3>
                  <p>
                    Uninterrupted execution{" "}
                    {result.uninterrupted ? "is feasible" : "is impossible"}.{" "}
                    {result.policy.states} states explored.
                  </p>
                  {!result.policy.feasible && (
                    <div className="concession">
                      <button
                        disabled={busy}
                        onClick={() =>
                          perform(async () =>
                            setRepair(
                              await api("/api/score/concession", draft),
                            ),
                          )
                        }
                      >
                        Find smallest concession
                      </button>
                      {repair &&
                        (!repair.complete ? (
                          <p>
                            Search limit reached. Every solution needs at least{" "}
                            {repair.lowerBound} edits.
                          </p>
                        ) : repair.proposal ? (
                          <>
                            <h3>{repair.proposal.edits.length} pixel edits</h3>
                            <ul>
                              {repair.proposal.edits.map(
                                ([tick, screen, pixel]) => (
                                  <li key={[tick, screen, pixel].join("-")}>
                                    Beat {tick} · {screenNames[screen]} ·{" "}
                                    {repair.proposal.script.cues
                                      .find((c) => c.tick === tick)
                                      .masks[screen].includes(pixel)
                                      ? "Add"
                                      : "Remove"}{" "}
                                    pixel {pixel}
                                  </li>
                                ),
                              )}
                            </ul>
                            <button
                              disabled={busy}
                              onClick={() =>
                                perform(async () => {
                                  const next = await api(
                                    "/api/score/evaluate",
                                    repair.proposal.script,
                                  );
                                  setDraft(repair.proposal.script);
                                  setResult(next);
                                  setRepair(null);
                                })
                              }
                            >
                              Apply to private draft
                            </button>
                          </>
                        ) : (
                          <p>
                            No change to the audience pixels can produce a
                            guaranteed policy.
                          </p>
                        ))}
                    </div>
                  )}
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Cue beat</th>
                          <th>Occupied sets</th>
                          <th>Label assignments</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.placements.map((placement) => (
                          <tr key={placement.tick}>
                            <td>{placement.tick}</td>
                            <td>
                              <details>
                                <summary>{placement.sets.length}</summary>
                                <ul>
                                  {placement.sets.slice(0, 50).map((cells) => (
                                    <li key={cells.join(",")}>
                                      {cells.join(", ")}
                                    </li>
                                  ))}
                                </ul>
                                {placement.sets.length > 50 && (
                                  <small>Showing the first 50 sets.</small>
                                )}
                              </details>
                            </td>
                            <td>{placement.labeled}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {result.policy.feasible &&
                    role === "director" &&
                    edits.length > 0 && (
                      <form
                        className="revision-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          perform(async () => {
                            await api("/api/score/revise", {
                              parent: id,
                              id: name,
                              score: draft,
                            });
                            setPublished(name);
                          });
                        }}
                      >
                        <label className="field">
                          New show ID
                          <input
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            pattern="[a-z0-9\-]{1,40}"
                            required
                          />
                        </label>
                        <button
                          className="primary"
                          disabled={busy || Boolean(published)}
                        >
                          Create revised show
                        </button>
                        {published && (
                          <Link
                            to={{
                              pathname: "/",
                              search: "show=" + encodeURIComponent(published),
                            }}
                          >
                            Open revised show <Icon name="arrow" />
                          </Link>
                        )}
                      </form>
                    )}
                </>
              )}
            </div>
          )}
        </div>
      </section>
      <Challenge />
    </>
  );
}

function exportJson(data, filename) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Journal({ id, show, events, score, version, selectVersion }) {
  const [comparison, setComparison] = useState(false);
  const location = useLocation();
  const accepted =
    version === null
      ? events
      : events.filter((entry) => entry.version <= Number(version));
  const frames = accepted
    .filter((entry) => entry.command.action === "record")
    .map((entry) => {
      const queued = events.find(
        (candidate) => candidate.version === entry.version - 1,
      );
      return {
        ...entry.snapshot,
        target: queued?.command.target ?? [],
        stall: entry.command.stall ?? -1,
      };
    });
  const decisions = accepted.filter(
    (entry) => entry.command.action === "queue",
  );
  const preferred = decisions.filter(
    (entry) => entry.snapshot.preferred === true,
  ).length;
  const knownPreferences = decisions.filter(
    (entry) => typeof entry.snapshot.preferred === "boolean",
  ).length;
  const firstStall = frames.findIndex((frame) => frame.stall >= 0);
  const reconverged =
    firstStall >= 0 &&
    frames
      .slice(firstStall + 1)
      .find((frame) => frame.cells.every((p, i) => p === frame.target[i]));
  return (
    <div className="journal-page">
      <PageHeading
        context={score.title}
        title="Performance journal"
        description={"Show " + id + " · Model " + score.model.version}
      >
        <div className="button-row">
          <button onClick={() => window.print()}>
            <Icon name="print" /> Print report
          </button>
          <button
            className="primary"
            onClick={() => exportJson(accepted, id + "-journal.json")}
          >
            <Icon name="download" /> Export journal
          </button>
        </div>
      </PageHeading>
      <section className="panel">
        <PanelTitle
          title="Performance summary"
          caption={
            version === null
              ? "Current decision"
              : "Historical decision v" + version
          }
        >
          <Phase phase={show.phase} />
        </PanelTitle>
        <div className="policy-metrics">
          <div>
            <span>Opening pose</span>
            <strong>{cellsText(score.home)}</strong>
          </div>
          <div>
            <span>Completed beats</span>
            <strong>
              {show.tick} / {score.haze.length}
            </strong>
          </div>
          <div>
            <span>Energy / loss</span>
            <strong>
              {show.energy} / {number(show.loss)}
            </strong>
          </div>
          <div>
            <span>Stall allowance</span>
            <strong>{show.fault ? "Used" : "Available"}</strong>
          </div>
        </div>
      </section>
      <section className="panel">
        <PanelTitle title="Realised beats">
          <button
            aria-pressed={comparison}
            onClick={() => setComparison(!comparison)}
          >
            Compare target and outcome
          </button>
        </PanelTitle>
        {comparison && (
          <p className="ray-evidence">
            {firstStall < 0
              ? "Every recorded instruction completed in full."
              : "First divergence at beat " +
                frames[firstStall].tick +
                ". " +
                (reconverged
                  ? "The realised cells next match their planned target at beat " +
                    reconverged.tick +
                    ". The stall allowance was already used."
                  : "No later recorded beat has reconverged.")}
          </p>
        )}
        <Trace frames={frames} empty="No playback outcomes recorded yet." />
        {knownPreferences > 0 && (
          <p className="ray-evidence">
            {preferred} of {knownPreferences} assessed instructions matched the
            preferred policy.
            {preferred < knownPreferences
              ? " The other accepted targets satisfy the guarantee as valid alternatives."
              : ""}
          </p>
        )}
      </section>
      <section className="panel">
        <PanelTitle
          title="Accepted decisions"
          caption="Select a version to inspect its stage."
        >
          <VersionPicker {...{ show, version, events, selectVersion }} />
        </PanelTitle>
        {!accepted.length ? (
          <p className="empty">
            The journal is empty. Accepted commands will appear here.
          </p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Decision</th>
                  <th>Actor</th>
                  <th>Pose</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {[...accepted].reverse().map((e) => (
                  <tr key={e.version}>
                    <td>
                      <Link
                        className="version-link"
                        to={{
                          pathname: "/",
                          search: new URLSearchParams({
                            ...Object.fromEntries(
                              new URLSearchParams(location.search),
                            ),
                            v: e.version,
                          }).toString(),
                        }}
                      >
                        v{e.version}
                      </Link>
                    </td>
                    <td>{actionNames[e.command.action]}</td>
                    <td className="capitalize">{e.actor}</td>
                    <td>{cellsText(e.snapshot.cells)}</td>
                    <td>
                      <time dateTime={e.at}>
                        {new Date(e.at).toLocaleTimeString()}
                      </time>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="panel print-only">
        <PanelTitle title="Opening score and model" />
        <div className="ray-evidence">
          <p>
            Home {score.home.join(", ")} · Blocked{" "}
            {score.blocked.join(", ") || "None"}
          </p>
          <p>
            Seal {score.seal.join(", ")} · Haze {score.haze.join(", ")}
          </p>
          <p>
            Lighting model {score.model.version} · weights{" "}
            {score.model.w.map((weight) => weight.toFixed(8)).join(", ")}
          </p>
        </div>
        <table>
          <thead>
            <tr>
              <th>Beat</th>
              <th>East</th>
              <th>West</th>
              <th>Roof</th>
            </tr>
          </thead>
          <tbody>
            {score.cues.map((cue) => (
              <tr key={cue.tick}>
                <td>{cue.tick}</td>
                {cue.masks.map((mask, i) => (
                  <td key={i}>{mask.join(", ") || "Clear"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
