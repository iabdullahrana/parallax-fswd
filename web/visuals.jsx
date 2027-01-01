import React, { useEffect, useRef } from "react";

export const letters = ["A", "B", "C", "D"];
export const screenNames = ["East", "West", "Roof", "Salt wall"];
export const coord = (cell) => [
  cell % 3,
  Math.floor(cell / 3) % 3,
  Math.floor(cell / 9),
];
export const rays = (cell) => {
  const [x, y, z] = coord(cell);
  return [x + 3 * z, y + 3 * z, x + 3 * y, x + y + 5 * z];
};
export const poseMasks = (cells) =>
  screenNames.map((_, screen) => [
    ...new Set(cells.map((cell) => rays(cell)[screen])),
  ]);

const palette = ["#fda66f", "#9eabfb", "#72dfc0", "#f3d176"];

export function Lattice({ cells, blocked = [], selected, removed, planned }) {
  const canvas = useRef(null);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el.getContext("2d");
    const paint = () => {
      const { width, height } = el.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      el.width = width * dpr;
      el.height = height * dpr;
      ctx.scale(dpr, dpr);
      const scale = Math.min(width / 520, height / 315);
      ctx.translate(width / 2 - 57 * scale, height / 2 + 61 * scale);
      ctx.scale(scale, scale);
      const iso = (x, y, z) => [
        (x - y) * 53 + z * 174,
        (x + y) * 23 - z * 96 - 9,
      ];
      const poly = (points, fill, stroke, line = 1) => {
        ctx.beginPath();
        points.forEach(([x, y], i) =>
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y),
        );
        ctx.closePath();
        if (fill) {
          ctx.fillStyle = fill;
          ctx.fill();
        }
        if (stroke) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = line;
          ctx.stroke();
        }
      };
      const label = (str, x, y, color, size = 10) => {
        ctx.fillStyle = color;
        ctx.font = "600 " + size + "px Consolas, monospace";
        ctx.textAlign = "center";
        ctx.fillText(str, x, y);
      };
      ctx.save();
      ctx.setLineDash([4, 6]);
      [
        [-1.5, -1.5],
        [1.5, -1.5],
        [1.5, 1.5],
        [-1.5, 1.5],
      ].forEach(([x, y]) => {
        const [a, b] = iso(x, y, 0);
        const [d, c] = iso(x, y, 1);
        ctx.beginPath();
        ctx.moveTo(a, b);
        ctx.lineTo(d, c);
        ctx.strokeStyle = "#405068";
        ctx.stroke();
      });
      ctx.restore();
      for (const z of [0, 1]) {
        const plane = [
          [-1.5, -1.5],
          [1.5, -1.5],
          [1.5, 1.5],
          [-1.5, 1.5],
        ].map(([x, y]) => iso(x, y, z));
        poly(
          plane.map(([x, y]) => [x, y + 7]),
          "#101927",
          "#3a435b",
        );
        poly(plane, z ? "#182338e0" : "#182132", "#61728d");
        for (let i = 0; i < 9; i++) {
          const cell = z * 9 + i;
          const [x, y] = coord(cell).map((v) => v - 1);
          const tile = [
            [x - 0.5, y - 0.5],
            [x + 0.5, y - 0.5],
            [x + 0.5, y + 0.5],
            [x - 0.5, y + 0.5],
          ].map(([a, b]) => iso(a, b, z));
          const future = planned?.includes(cell) && !cells.includes(cell);
          poly(
            tile,
            blocked.includes(cell) ? "#362538" : future ? "#294738" : null,
            future ? "#79d5af" : "#485672",
          );
          const [a, b] = iso(x, y, z);
          if (!cells.includes(cell))
            label(
              blocked.includes(cell) ? "×" : cell,
              a,
              b + 4,
              blocked.includes(cell) ? "#e7939c" : "#8492ad",
            );
        }
        const [ax, ay] = iso(1.7, -1.7, z);
        label("LEVEL " + z, ax - 19, ay + 15, "#a2b2cc", 10);
      }
      for (const z of [0, 1]) {
        cells
          .map((cell, i) => [cell, i])
          .filter(([cell, i]) => coord(cell)[2] === z && i !== removed)
          .sort(
            ([a], [b]) => coord(a)[0] + coord(a)[1] - coord(b)[0] - coord(b)[1],
          )
          .forEach(([cell, i]) => {
            const [x, y] = coord(cell);
            const [a, b] = iso(x - 1, y - 1, z);
            const color = palette[i];
            const top = [
              [a, b - 49],
              [a + 22, b - 38],
              [a, b - 28],
              [a - 22, b - 38],
            ];
            const left = [
              [a - 22, b - 38],
              [a, b - 28],
              [a, b - 6],
              [a - 22, b - 16],
            ];
            const right = [
              [a, b - 28],
              [a + 22, b - 38],
              [a + 22, b - 16],
              [a, b - 6],
            ];
            ctx.save();
            ctx.shadowColor = color;
            ctx.shadowBlur = selected === i ? 34 : 15;
            poly(top, color, selected === i ? "#fff" : color, 1.5);
            ctx.restore();
            poly(left, color + "a9", color);
            poly(right, color + "52", color);
            label(letters[i], a, b - 34, "#101622", 13);
          });
      }
    };
    const observer = new ResizeObserver(paint);
    observer.observe(el);
    paint();
    return () => observer.disconnect();
  }, [cells, blocked, selected, removed, planned]);
  return <canvas ref={canvas} aria-hidden="true" className="lattice-canvas" />;
}

export function Projection({
  name,
  index,
  marks = [],
  requested = [],
  wall,
  ray,
  setRay,
  selectedMark,
  missing = [],
}) {
  const width = index === 3 ? 5 : 3;
  const size = width * (index === 2 ? 3 : 2);
  return (
    <article className={"projection projection-" + index}>
      <div className="projection-title">
        <h3>{name}</h3>
        <span>
          {width} × {size / width}
        </span>
      </div>
      <div className="pixels" style={{ "--columns": width }}>
        {Array.from({ length: size }, (_, p) => {
          const hit = marks.includes(p);
          const classes = [
            "pixel",
            hit && "shadow",
            requested.includes(p) && "requested",
            wall?.retained.includes(p) && "retained",
            wall?.both.includes(p) && "overlap",
            ray === p && "ray",
            selectedMark === p && "contribution",
            missing.includes(p) && "missing",
          ]
            .filter(Boolean)
            .join(" ");
          const description = [
            name + " pixel " + p,
            hit ? "shadow" : "light",
            wall?.retained.includes(p)
              ? "retained from prior beat"
              : wall?.both.includes(p)
                ? "present in both beats"
                : "",
            requested.includes(p)
              ? index === 3
                ? "seal pixel"
                : "cue pixel"
              : "",
          ]
            .filter(Boolean)
            .join(", ");
          return setRay && hit ? (
            <button
              key={p}
              className={classes}
              aria-pressed={ray === p}
              aria-label={description}
              onClick={() => setRay(p)}
            >
              {p}
            </button>
          ) : (
            <span
              key={p}
              className={classes}
              aria-label={description}
              title={description}
            >
              {p}
            </span>
          );
        })}
      </div>
    </article>
  );
}

export function Floor({ level, cells, blocked, onSelect }) {
  return (
    <div className="floor">
      <h3>Level {level}</h3>
      <div className="pixels" style={{ "--columns": 3 }}>
        {Array.from({ length: 9 }, (_, i) => {
          const p = level * 9 + i;
          const label = cells.indexOf(p);
          if (label >= 0)
            return (
              <button
                className="pixel cube-cell"
                style={{ "--cube": palette[label] }}
                key={p}
                onClick={() => onSelect(label)}
                aria-label={letters[label] + " at cell " + p}
              >
                {letters[label]}
              </button>
            );
          return (
            <span
              key={p}
              className={"pixel" + (blocked.includes(p) ? " blocked" : "")}
              title={"Cell " + p}
            >
              {blocked.includes(p) ? "×" : p}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function Brand() {
  return (
    <div className="brand">
      <span className="brand-icon" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span>
        PARALLAX<small>SHADOW STUDIO</small>
      </span>
    </div>
  );
}

const icons = {
  stage: "M3 5h18v14H3z M3 15l5-4 4 3 4-5 5 5",
  score: "M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h7",
  policy:
    "M7 3v11m0 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6z M7 12c6 0 10-2 10-5m0 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  journal: "M5 4h15v16H5z M9 4v16 M12 8h5 M12 12h5 M12 16h5",
  arrow: "M4 12h15 M13 6l6 6-6 6",
  exit: "M11 4H5v16h6 M10 12h10 M16 8l4 4-4 4",
  play: "M8 5l12 7-12 7z",
  pause: "M8 5v14 M16 5v14",
  previous: "M6 5v14 M18 5l-10 7 10 7z",
  next: "M18 5v14 M6 5l10 7-10 7z",
  download: "M12 3v12 M7 10l5 5 5-5 M5 15v5h14v-5",
  print: "M7 8V3h10v5 M7 17H4V8h16v9h-3 M7 14h10v7H7z",
};
export function Icon({ name }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}
