const rows = require("../data/studio.json");
const { probability, model } = require("../dist/stage");
const fit = rows.filter((row) => row.batch <= 75);
const selection = rows.filter((row) => row.batch > 75 && row.batch <= 90);
const holdout = rows.filter((row) => row.batch > 90);
const average = (values) =>
  values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : null;
const feature = (s) => [1, s.contrast / 100, s.focus / 100, s.haze / 25];

function logistic(train) {
  const w = [0, 0, 0, 0];
  const predict = (s) =>
    1 / (1 + Math.exp(-feature(s).reduce((a, b, i) => a + b * w[i], 0)));
  for (let epoch = 0; epoch < 160; epoch++) {
    for (const row of train) {
      const delta = row.visible - predict(row);
      feature(row).forEach((value, i) => {
        w[i] += 0.025 * value * delta;
      });
    }
  }
  return predict;
}

function binned(train) {
  const key = (s) =>
    feature(s)
      .slice(1)
      .map((x) => Math.min(2, Math.floor(3 * x)))
      .join(":");
  const groups = new Map();
  for (const row of train) {
    const index = key(row);
    const [count, recognized] = groups.get(index) ?? [0, 0];
    groups.set(index, [count + 1, recognized + row.visible]);
  }
  const rate = average(train.map((s) => s.visible));
  return (row) => {
    const [count, recognized] = groups.get(key(row)) ?? [0, 0];
    return (recognized + 5 * rate) / (count + 5);
  };
}

function summarize(data, predict) {
  const bands = Array.from({ length: 5 }, () => []);
  const losses = data.map((row) => {
    const p = predict(row);
    bands[Math.min(4, Math.floor(p * 5))].push({ p, visible: row.visible });
    return (p - row.visible) ** 2;
  });
  return {
    count: data.length,
    brier: average(losses),
    bands: bands.map((rows, i) => ({
      lower: i / 5,
      upper: (i + 1) / 5,
      count: rows.length,
      predicted: average(rows.map((row) => row.p)),
      observed: average(rows.map((row) => row.visible)),
      empty: rows.length === 0,
    })),
  };
}
const methods = (training) => ({
  constant: () => average(training.map((s) => s.visible)),
  logistic: logistic(training),
  binned: binned(training),
});
const fitted = methods(fit);
const refit = methods([...fit, ...selection]);
const worstSession = [...new Set(holdout.map((s) => s.batch))]
  .map((batch) => {
    const session = holdout.filter((row) => row.batch === batch);
    return {
      batch,
      brier: average(
        session.map((row) => (probability(row) - row.visible) ** 2),
      ),
      predicted: average(session.map(probability)),
      observed: average(session.map((row) => row.visible)),
    };
  })
  .sort((a, b) => b.brier - a.brier)[0];
console.log(
  JSON.stringify(
    {
      model: model.version,
      features: "visibility-v1: intercept, contrast/100, focus/100, haze/25",
      calibration: "equal-width-5-v1",
      selection: Object.fromEntries(
        Object.entries(fitted).map(([name, predict]) => [
          name,
          summarize(selection, predict),
        ]),
      ),
      test: Object.fromEntries(
        Object.entries(refit).map(([name, predict]) => [
          name,
          summarize(holdout, predict),
        ]),
      ),
      deployedAgreementMaxAbsoluteError: Math.max(
        ...holdout.map((row) =>
          Math.abs(probability(row) - refit.logistic(row)),
        ),
      ),
      worstSession,
    },
    null,
    2,
  ),
);
