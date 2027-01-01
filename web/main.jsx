import React, { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Provider, useSelector, useDispatch } from "react-redux";
import { configureStore, createSlice } from "@reduxjs/toolkit";
import {
  HashRouter,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { Brand, Icon, Lattice } from "./visuals";
import { Stage, Policy, ScoreEditor, Journal } from "./views";
import "./style.css";

const workspace = createSlice({
  name: "studio",
  initialState: {
    data: null,
    status: "connecting",
    notice: null,
    busy: false,
    preview: null,
  },
  reducers: {
    change: (state, action) => Object.assign(state, action.payload),
  },
});
const store = configureStore({ reducer: workspace.reducer });
const { change } = workspace.actions;
const desks = {
  director: { name: "Director", area: "Choreography" },
  operator: { name: "Operator", area: "Playback" },
  critic: { name: "Critic", area: "Publication" },
};
const navigation = [
  { route: "/", label: "Stage", icon: "stage" },
  { route: "/score", label: "Score editor", icon: "score" },
  { route: "/policy", label: "Policy", icon: "policy" },
  { route: "/journal", label: "Journal", icon: "journal" },
];

async function request(path, { token, body, signal } = {}) {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(token && { Authorization: "Bearer " + token }),
      ...(body !== undefined && { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => ({}));
    const error = new Error(
      [detail.message ?? "The service returned HTTP " + res.status]
        .flat()
        .join(" "),
    );
    error.status = res.status;
    error.requestId = res.headers.get("X-Request-Id");
    throw error;
  }
  return res.json();
}

function Login({ id, expired, onLogin }) {
  const [role, setRole] = useState("director");
  const [show, setShow] = useState(id);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function enter(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const session = await request("/login", {
        body: { name: role, password },
      });
      onLogin(session, show);
    } catch (err) {
      setError(
        err.status === 401
          ? "The access phrase doesn’t match the selected desk."
          : err.message,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-layout">
      <div className="login-art">
        <Brand />
        <div className="login-stage">
          <span className="art-cross cross-top">+</span>
          <span className="art-cross cross-bottom">+</span>
          <div className="login-graphic">
            <Lattice cells={[0, 5, 16]} blocked={[4, 9]} />
          </div>
          <div className="art-caption">
            <span className="signal" /> Tower lattice <span>3 × 3 × 2</span>
          </div>
        </div>
        <div className="login-title">
          <p className="eyebrow">Festival of Three Horizons</p>
          <h1>
            The Fourth
            <br />
            <em>Shadow.</em>
          </h1>
        </div>
      </div>
      <div className="login-side">
        <div className="login-form">
          <span className="eyebrow">Studio access</span>
          <h2>Enter the studio</h2>
          <p>
            Choose a desk and enter your show ID. Use the same ID across all
            three desks to share a performance.
          </p>
          {(expired || error) && (
            <div role="alert" className="feedback error">
              {error ||
                "Your session expired. Sign in again to return to your selected view."}
            </div>
          )}
          <form onSubmit={enter}>
            <fieldset className="desk-choice" disabled={busy}>
              <legend>Choose a desk</legend>
              {Object.entries(desks).map(([key, desk]) => (
                <label key={key} className={role === key ? "chosen" : ""}>
                  <input
                    type="radio"
                    name="desk"
                    value={key}
                    checked={role === key}
                    onChange={() => setRole(key)}
                  />
                  <span>
                    {desk.name}
                    <small>{desk.area}</small>
                  </span>
                </label>
              ))}
            </fieldset>
            <label className="field">
              Show ID
              <input
                name="show"
                autoComplete="off"
                minLength={1}
                maxLength={40}
                pattern="[a-z0-9\-]{1,40}"
                required
                value={show}
                onChange={(event) => setShow(event.target.value)}
                title="Use 1–40 lowercase letters, digits or hyphens"
              />
            </label>
            <label className="field">
              Access phrase
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                required
                value={password}
                placeholder="Enter your access phrase"
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            <button className="primary enter" disabled={busy}>
              {busy ? "Signing in…" : "Enter studio"}
              <Icon name="arrow" />
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}

function savedSession() {
  try {
    return JSON.parse(sessionStorage.getItem("parallax.session"));
  } catch {
    return null;
  }
}

function Studio() {
  const [session, setSession] = useState(savedSession);
  const [expired, setExpired] = useState(false);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch();
  const { data, status, busy, notice, preview } = useSelector((state) => state);
  const retry = useRef(null);
  const generation = useRef(0);
  const id = params.get("show") || "night";
  const version = params.get("v");
  const path = "/api/show/" + encodeURIComponent(id);
  const loadKey = id + "/" + (version ?? "live");
  const current = data?.id === id ? data : null;
  const setState = useCallback((state) => dispatch(change(state)), [dispatch]);
  const signOut = useCallback(
    (isExpired = false) => {
      generation.current++;
      sessionStorage.removeItem("parallax.session");
      retry.current = null;
      setState({
        data: null,
        status: "connecting",
        notice: null,
        preview: null,
        busy: false,
      });
      setExpired(isExpired);
      setSession(null);
    },
    [setState],
  );

  const api = useCallback(
    async (url, body, signal) => {
      try {
        return await request(url, { token: session?.token, body, signal });
      } catch (error) {
        if (error.status === 401) signOut(true);
        throw error;
      }
    },
    [session, signOut],
  );

  const refresh = useCallback(async () => {
    const run = ++generation.current;
    try {
      const [show, score, events] = await Promise.all([
        api(
          path + (version === null ? "" : "?at=" + encodeURIComponent(version)),
        ),
        api("/api/score"),
        api(path + "/events"),
      ]);
      if (run === generation.current)
        setState({
          data: {
            key: loadKey,
            id,
            show,
            score: show.script ? { ...show.script, model: score.model } : score,
            events,
          },
          status: "connected",
        });
    } catch (error) {
      if (run !== generation.current || error.status === 401) return;
      setState({
        status: error.status ? "unavailable" : "offline",
        notice: { type: "error", text: error.message },
      });
    }
  }, [api, path, version, loadKey, id, setState]);

  useEffect(() => {
    if (!session) return;
    refresh();
    const timer = setInterval(refresh, 4000);
    window.addEventListener("online", refresh);
    return () => {
      generation.current++;
      clearInterval(timer);
      window.removeEventListener("online", refresh);
    };
  }, [session, refresh]);

  useEffect(() => {
    if (session && !params.has("show"))
      setParams({ show: id }, { replace: true });
  }, [session, id, params, setParams]);

  function selectVersion(next) {
    const search = new URLSearchParams(params);
    search.set("show", id);
    if (next === null) search.delete("v");
    else search.set("v", next);
    setState({ preview: null, notice: null });
    setParams(search);
  }

  async function perform(task) {
    setState({ busy: true, notice: null });
    try {
      return await task();
    } catch (error) {
      if (error.status !== 401)
        setState({
          notice: {
            type: "error",
            text:
              error.message +
              (error.requestId ? " · Request " + error.requestId : ""),
          },
        });
      if (error.status === 409) await refresh();
    } finally {
      setState({ busy: false });
    }
  }

  async function send(payload) {
    if (
      !current ||
      current.key !== loadKey ||
      version !== null ||
      status !== "connected"
    )
      return;
    const details = JSON.stringify({
      path,
      version: current.show.version,
      ...payload,
    });
    if (retry.current?.details !== details) {
      retry.current = {
        details,
        body: {
          version: current.show.version,
          key:
            globalThis.crypto?.randomUUID?.() ??
            Date.now() + "-" + Math.random().toString(36).slice(2),
          ...payload,
        },
      };
    }
    await perform(async () => {
      await api(path, retry.current.body);
      retry.current = null;
      setState({
        preview: null,
        notice: {
          type: "success",
          text: {
            open: "The show is open.",
            queue: "Instruction queued for playback.",
            record: "Outcome recorded.",
            submit: "Performance sent for review.",
            publish: "Performance published.",
          }[payload.action],
        },
      });
      await refresh();
    });
  }

  if (!session)
    return (
      <Login
        id={id}
        expired={expired}
        onLogin={(value, nextId) => {
          sessionStorage.setItem("parallax.session", JSON.stringify(value));
          setSession(value);
          if (nextId !== id)
            navigate({
              pathname: location.pathname,
              search: "show=" + encodeURIComponent(nextId),
            });
        }}
      />
    );
  const desk = desks[session.role];
  const context = {
    ...current,
    id,
    version,
    role: session.role,
    preview:
      preview?.key === loadKey && preview?.baseVersion === current?.show.version
        ? preview
        : null,
    busy: busy || (current && current.key !== loadKey),
    status,
    notice,
    selectVersion,
    send,
    api,
    path,
    perform,
    setPreview: (value) =>
      setState({
        preview: value && {
          ...value,
          key: loadKey,
          baseVersion: current.show.version,
        },
      }),
  };
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Brand />
        <nav aria-label="Workspace">
          {navigation.map(({ route, label, icon }) => (
            <NavLink
              key={route}
              end={route === "/"}
              to={{ pathname: route, search: location.search }}
            >
              <Icon name={icon} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="desk-account">
          <div className="avatar">{desk.name[0]}</div>
          <div>
            <strong>{desk.name}</strong>
            <small>{desk.area}</small>
          </div>
          <button
            className="icon-button"
            aria-label="Sign out"
            title="Sign out"
            onClick={() => signOut()}
          >
            <Icon name="exit" />
          </button>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumbs">
            <span>Studio</span>
            <span aria-hidden="true">/</span>
            <strong>
              {navigation.find((entry) => entry.route === location.pathname)
                ?.label ?? "Stage"}
            </strong>
          </div>
          <div className="topbar-right">
            <span className="show-label">
              <span>Show</span> {id}
            </span>
            <span className={"connection " + status}>
              <i />
              {
                {
                  connected: "Connected",
                  connecting: "Connecting",
                  offline: "Offline",
                  unavailable: "Unavailable",
                }[status]
              }
            </span>
          </div>
        </header>
        <main className="content">
          {notice && (
            <div
              className={"feedback global-feedback " + notice.type}
              role={notice.type === "error" ? "alert" : "status"}
            >
              {notice.text}
              <button
                aria-label="Dismiss message"
                onClick={() => setState({ notice: null })}
              >
                ×
              </button>
            </div>
          )}
          {current ? (
            <Routes>
              <Route
                path="/score"
                element={<ScoreEditor key={id} {...context} />}
              />
              <Route path="/policy" element={<Policy {...context} />} />
              <Route path="/journal" element={<Journal {...context} />} />
              <Route path="*" element={<Stage {...context} />} />
            </Routes>
          ) : (
            <div className="loading panel" role="status">
              <h1>
                {status === "offline" || status === "unavailable"
                  ? "Stage unavailable"
                  : "Opening the studio…"}
              </h1>
              {(version !== null ||
                status === "offline" ||
                status === "unavailable") && (
                <div className="button-row">
                  <button onClick={refresh}>Retry connection</button>
                  {version !== null && (
                    <button onClick={() => selectVersion(null)}>
                      Go to live
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")).render(
  <Provider store={store}>
    <HashRouter>
      <Studio />
    </HashRouter>
  </Provider>,
);
