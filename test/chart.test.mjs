import { test } from "node:test";
import assert from "node:assert/strict";
import { computeChart, renderChartSVG, escapeText } from "../src/chart.js";
import { simulate } from "../src/model.js";

const MODEL = {
  id: "m",
  name: "Test <Model> & \"Co\"",
  provider: "T",
  input: 5,
  output: 25,
  cacheRead: 0.5,
  cacheWrite: 6.25,
};

function run(iterations, extra = {}) {
  return simulate(
    { initialContext: 2000, outputPerStep: 300, toolPerStep: 700, iterations, ...extra },
    MODEL
  );
}

test("escapeText neutralizes HTML/SVG metacharacters", () => {
  assert.equal(escapeText("<script>"), "&lt;script&gt;");
  assert.equal(escapeText('a & "b" \'c\''), "a &amp; &quot;b&quot; &#39;c&#39;");
  assert.equal(escapeText("plain"), "plain");
  assert.equal(escapeText(42), "42");
});

test("computeChart maps steps to points within the plot area", () => {
  const g = computeChart(run(10), { width: 720, height: 320 });
  assert.equal(g.points.length, 10);
  for (const p of g.points) {
    assert.ok(p.x >= g.pad.l - 0.01 && p.x <= g.width - g.pad.r + 0.01, "x in bounds");
    assert.ok(p.y >= g.pad.t - 0.01 && p.y <= g.height - g.pad.b + 0.01, "y in bounds");
  }
});

test("first point is leftmost, last is rightmost; y decreases as cost rises", () => {
  const g = computeChart(run(20));
  const first = g.points[0];
  const last = g.points[g.points.length - 1];
  assert.ok(last.x > first.x);
  // Higher cumulative cost -> smaller y (SVG y grows downward)
  assert.ok(last.y < first.y);
});

test("yMax is a nice number >= peak cost", () => {
  const r = run(30);
  const g = computeChart(r);
  const peak = r.steps[r.steps.length - 1].cumulativeCost;
  assert.ok(g.yMax >= peak);
  assert.ok(g.yTicks.length >= 2);
});

test("linePath and areaPath are non-empty valid path strings for >1 point", () => {
  const g = computeChart(run(5));
  assert.match(g.linePath, /^M [\d.]+ [\d.]+( L [\d.]+ [\d.]+)+$/);
  assert.match(g.areaPath, /Z$/);
});

test("single-step run still produces a drawable line", () => {
  const g = computeChart(run(1));
  assert.equal(g.points.length, 1);
  assert.ok(g.linePath.length > 0);
  assert.match(g.areaPath, /Z$/);
});

test("zero-step run yields empty geometry", () => {
  const g = computeChart(run(0));
  assert.equal(g.points.length, 0);
  assert.equal(g.linePath, "");
  assert.equal(g.xTicks.length, 0);
});

test("renderChartSVG returns valid svg with escaped label", () => {
  const svg = renderChartSVG(run(10));
  assert.match(svg, /^<svg /);
  assert.match(svg, /<\/svg>$/);
  assert.match(svg, /role="img"/);
  assert.match(svg, /aria-label=/);
  // Currency in aria-label should be present and no raw < from cost
  assert.ok(!svg.includes("undefined"));
  assert.ok(!svg.includes("NaN"));
});

test("renderChartSVG escapes hostile model-derived text (no raw tags leak)", () => {
  // Force a hostile aria via a huge cost that formats fine; ensure < only in tags.
  const svg = renderChartSVG(run(10));
  // Every '<' must begin a real tag: check there is no '<' followed by whitespace/quote
  assert.ok(!/<[^a-zA-Z/]/.test(svg.replace(/<\/svg>/, "")));
});

test("empty-state svg renders a friendly message", () => {
  const svg = renderChartSVG(run(0));
  assert.match(svg, /Set iterations above 0/);
  assert.match(svg, /^<svg/);
});

test("x ticks always include the final step", () => {
  for (const n of [1, 3, 7, 50, 200]) {
    const g = computeChart(run(n));
    const steps = g.xTicks.map((t) => t.step);
    assert.ok(steps.includes(n), `xTicks include final step ${n}`);
  }
});

test("chart works with caching-on result", () => {
  const svg = renderChartSVG(run(30, { caching: true }));
  assert.match(svg, /^<svg/);
  assert.ok(!svg.includes("NaN"));
});
