const assert = require("node:assert/strict");
const fs = require("node:fs");

function verify(score, model, certificate) {
  assert.equal(certificate.format, 1);
  assert.deepEqual(
    certificate.score,
    score,
    "Certificate names a different score",
  );
  assert.equal(
    certificate.model,
    model.version,
    "Certificate names a different model",
  );
  const xyz = (n) => [n % 3, ((n % 9) - (n % 3)) / 3, n >= 9 ? 1 : 0];
  const shadows = (cells) => {
    const screens = [new Set(), new Set(), new Set(), new Set()];
    for (const cell of cells) {
      const [x, y, z] = xyz(cell);
      [x + 3 * z, y + 3 * z, x + 3 * y, x + y + 5 * z].forEach((p, k) =>
        screens[k].add(p),
      );
    }
    return screens;
  };
  const pairOrder = ([e, l], [ee, ll]) => (e === ee ? l - ll : e - ee);
  assert.ok(
    !score.seal.every((pixel) => shadows(score.home)[3].has(pixel)),
    "Opening seal breach",
  );
  const visited = new Map();
  const stack = new Set();
  function check(id, expected) {
    const node = certificate.nodes[id];
    assert.ok(node, "Missing node " + id);
    assert.deepEqual(node.state, expected, "Incorrect state at " + id);
    assert.ok(!stack.has(id), "Cycle at " + id);
    if (visited.has(id)) return visited.get(id);
    stack.add(id);
    const { cells, fault, tick } = expected;
    assert.equal(new Set(cells).size, cells.length, "Duplicate realised cells");
    assert.ok(
      cells.every(
        (p) =>
          Number.isInteger(p) && p >= 0 && p < 18 && !score.blocked.includes(p),
      ),
    );
    if (tick === score.haze.length) {
      assert.deepEqual(cells, score.home, "Incorrect closing pose");
      assert.deepEqual(node.value, [0, 0], "Incorrect closing cost");
      assert.equal(node.target, undefined, "Unexpected closing instruction");
    } else {
      const target = node.target;
      assert.ok(
        Array.isArray(target) && target.length === cells.length,
        "Malformed target at " + id,
      );
      assert.equal(
        new Set(target).size,
        cells.length,
        "Duplicate destinations at " + id,
      );
      assert.ok(
        target.every(
          (p) =>
            Number.isInteger(p) &&
            p >= 0 &&
            p < 18 &&
            !score.blocked.includes(p),
        ),
      );
      const moving = [];
      let energy = 0;
      for (let i = 0; i < target.length; i++) {
        const from = xyz(cells[i]),
          to = xyz(target[i]);
        const delta = to.map((v, axis) => Math.abs(v - from[axis]));
        assert.ok(
          delta.reduce((sum, d) => sum + d, 0) <= 1,
          "Non-adjacent move at " + id,
        );
        if (target[i] !== cells[i]) {
          moving.push(i);
          energy += 1 + delta[2];
        }
      }
      assert.ok(moving.length <= 2, "Too many instructed moves at " + id);
      const allowed = fault ? [-1] : [-1, ...moving];
      assert.deepEqual(
        node.edges.map(({ stall }) => stall).sort((a, b) => a - b),
        allowed,
        "Branch list differs at " + id,
      );
      let worst = [0, 0];
      for (const { stall, next } of node.edges) {
        const actual = target.map((p, i) => (stall === i ? cells[i] : p));
        assert.equal(new Set(actual).size, actual.length, "Collision at " + id);
        // With single unit moves, any simultaneous interior intersection occurs at the midpoint.
        const midpoints = actual.map((p, i) =>
          xyz(p)
            .map((v, axis) => v + xyz(cells[i])[axis])
            .join(","),
        );
        assert.equal(
          new Set(midpoints).size,
          actual.length,
          "Trajectory intersection at " + id,
        );
        const screens = shadows(actual);
        const wall = new Set([...screens[3], ...shadows(cells)[3]]);
        assert.ok(
          !score.seal.every((pixel) => wall.has(pixel)),
          "Seal breach at " + id,
        );
        const cue = score.cues.find(({ tick: beat }) => beat === tick + 1);
        if (cue)
          cue.masks.forEach((mask, k) => {
            assert.equal(
              screens[k].size,
              mask.length,
              "Cue pixel count differs at " + id,
            );
            assert.ok(
              mask.every((pixel) => screens[k].has(pixel)),
              "Cue mask differs at " + id,
            );
          });
        const focus = 100 - 20 * actual.filter((p, i) => p !== cells[i]).length;
        const [a, b, c, d] = model.w;
        const p =
          1 /
          (1 +
            Math.exp(
              -(
                a +
                (b * screens[3].size) / 5 +
                (c * focus) / 100 +
                (d * score.haze[tick]) / 25
              ),
            ));
        const tail = check(next, {
          tick: tick + 1,
          cells: actual,
          fault: fault || stall >= 0,
        });
        const cost = [energy + tail[0], Math.round((1 - p) * 1000) + tail[1]];
        if (pairOrder(cost, worst) > 0) worst = cost;
      }
      assert.deepEqual(node.value, worst, "Worst pair differs at " + id);
    }
    stack.delete(id);
    visited.set(id, node.value);
    return node.value;
  }
  const value = check(certificate.root, {
    tick: 0,
    cells: score.home,
    fault: false,
  });
  assert.equal(
    visited.size,
    Object.keys(certificate.nodes).length,
    "Unreachable certificate entries",
  );
  return { value, states: visited.size };
}

if (require.main === module) {
  try {
    const [score, model, certificate] = process.argv
      .slice(2)
      .map((file) => JSON.parse(fs.readFileSync(file, "utf8")));
    console.log(JSON.stringify(verify(score, model, certificate), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { verify };
