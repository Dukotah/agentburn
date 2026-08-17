import { test } from "node:test";
import assert from "node:assert/strict";
import {
  simulate,
  clampNonNegative,
  clampIterations,
  isValidModel,
  formatUSD,
  formatTokens,
  summaryLine,
  PER,
} from "../src/model.js";

const OPUS = {
  id: "claude-opus-5",
  name: "Claude Opus 5",
  provider: "Anthropic",
  input: 5.0,
  output: 25.0,
  cacheRead: 0.5,
  cacheWrite: 6.25,
};

const GROQ = {
  id: "groq-llama",
  name: "Llama (Groq)",
  provider: "Groq",
  input: 0.59,
  output: 0.79,
  cacheRead: null,
  cacheWrite: null,
};

// ---------- clamp helpers ----------

test("clampNonNegative coerces hostile input to fallback", () => {
  assert.equal(clampNonNegative(5), 5);
  assert.equal(clampNonNegative(0), 0);
  assert.equal(clampNonNegative(-3), 0);
  assert.equal(clampNonNegative(NaN), 0);
  assert.equal(clampNonNegative(Infinity), 0);
  assert.equal(clampNonNegative(-Infinity), 0);
  assert.equal(clampNonNegative("42"), 42);
  assert.equal(clampNonNegative("not a number"), 0);
  assert.equal(clampNonNegative(null), 0);
  assert.equal(clampNonNegative(undefined), 0);
  assert.equal(clampNonNegative({}), 0);
  assert.equal(clampNonNegative([]), 0);
  assert.equal(clampNonNegative(-1, 7), 7);
});

test("clampIterations floors and caps to max", () => {
  assert.equal(clampIterations(50), 50);
  assert.equal(clampIterations(0), 0);
  assert.equal(clampIterations(3.9), 3);
  assert.equal(clampIterations(999), 200);
  assert.equal(clampIterations(999, 100), 100);
  assert.equal(clampIterations(-5), 0);
  assert.equal(clampIterations(NaN), 0);
  assert.equal(clampIterations(Infinity), 200);
});

// ---------- model validation ----------

test("isValidModel accepts valid records incl null cache fields", () => {
  assert.equal(isValidModel(OPUS), true);
  assert.equal(isValidModel(GROQ), true);
  assert.equal(
    isValidModel({ id: "x", input: 1, output: 2, cacheRead: undefined }),
    true
  );
});

test("isValidModel rejects malformed records", () => {
  assert.equal(isValidModel(null), false);
  assert.equal(isValidModel(undefined), false);
  assert.equal(isValidModel({}), false);
  assert.equal(isValidModel("string"), false);
  assert.equal(isValidModel({ id: "", input: 1, output: 2 }), false);
  assert.equal(isValidModel({ id: "x", input: -1, output: 2 }), false);
  assert.equal(isValidModel({ id: "x", input: 1, output: NaN }), false);
  assert.equal(isValidModel({ id: "x", input: 1, output: 2, cacheRead: -1 }), false);
  assert.equal(isValidModel({ id: "x", input: 1, output: 2, cacheRead: "cheap" }), false);
  assert.equal(isValidModel({ id: "x", input: Infinity, output: 2 }), false);
});

test("simulate throws on invalid model", () => {
  assert.throws(() => simulate({ iterations: 5 }, null), TypeError);
  assert.throws(() => simulate({ iterations: 5 }, { id: "x" }), TypeError);
});

// ---------- core accumulation math (no caching) ----------

test("single step bills only the initial context + one output", () => {
  const r = simulate(
    { initialContext: 1000, outputPerStep: 100, toolPerStep: 500, iterations: 1 },
    OPUS
  );
  assert.equal(r.steps.length, 1);
  const s = r.steps[0];
  assert.equal(s.contextIn, 1000);
  assert.equal(s.outputTokens, 100);
  const expectedInput = (1000 * 5) / PER;
  const expectedOutput = (100 * 25) / PER;
  assert.ok(Math.abs(s.inputCost - expectedInput) < 1e-12);
  assert.ok(Math.abs(s.outputCost - expectedOutput) < 1e-12);
  assert.ok(Math.abs(r.totalCost - (expectedInput + expectedOutput)) < 1e-12);
});

test("context grows by (output+tool) each step — the accumulation identity", () => {
  const init = 2000,
    out = 300,
    tool = 700;
  const r = simulate(
    { initialContext: init, outputPerStep: out, toolPerStep: tool, iterations: 10 },
    OPUS
  );
  for (let i = 0; i < r.steps.length; i++) {
    const expected = init + i * (out + tool);
    assert.equal(r.steps[i].contextIn, expected, `step ${i + 1} context`);
  }
});

test("cumulative cost is monotonically increasing and matches closed form", () => {
  const init = 1000,
    out = 200,
    tool = 800,
    n = 25;
  const r = simulate(
    { initialContext: init, outputPerStep: out, toolPerStep: tool, iterations: n },
    OPUS
  );
  let prev = -1;
  for (const s of r.steps) {
    assert.ok(s.cumulativeCost > prev, "cumulative strictly increases");
    prev = s.cumulativeCost;
  }
  // Closed form: sum of input tokens = n*init + (out+tool)*sum(0..n-1)
  const growth = out + tool;
  const totalInputTokens = n * init + growth * ((n * (n - 1)) / 2);
  const totalOutputTokens = n * out;
  const expected =
    (totalInputTokens * OPUS.input) / PER + (totalOutputTokens * OPUS.output) / PER;
  assert.ok(Math.abs(r.totalCost - expected) < 1e-9);
  assert.equal(r.totalInputTokens, totalInputTokens);
  assert.equal(r.totalOutputTokens, totalOutputTokens);
});

test("cost grows super-linearly (quadratic) with iterations", () => {
  const base = {
    initialContext: 1000,
    outputPerStep: 200,
    toolPerStep: 800,
  };
  const r10 = simulate({ ...base, iterations: 10 }, OPUS);
  const r20 = simulate({ ...base, iterations: 20 }, OPUS);
  const r40 = simulate({ ...base, iterations: 40 }, OPUS);
  // Doubling iterations should MORE than double cost (quadratic dominates).
  assert.ok(r20.totalCost > 2 * r10.totalCost);
  assert.ok(r40.totalCost > 2 * r20.totalCost);
});

test("per-step cost increases each step (linear-in-step context)", () => {
  const r = simulate(
    { initialContext: 500, outputPerStep: 100, toolPerStep: 400, iterations: 15 },
    OPUS
  );
  for (let i = 1; i < r.steps.length; i++) {
    assert.ok(
      r.steps[i].stepCost > r.steps[i - 1].stepCost,
      `step ${i + 1} costs more than step ${i}`
    );
  }
});

test("finalContext reflects all appended tokens", () => {
  const r = simulate(
    { initialContext: 1000, outputPerStep: 100, toolPerStep: 200, iterations: 5 },
    OPUS
  );
  assert.equal(r.finalContext, 1000 + 5 * 300);
  // contextAfter of last step equals finalContext
  assert.equal(r.steps[r.steps.length - 1].contextAfter, r.finalContext);
});

// ---------- caching math ----------

test("caching writes prefix once then reads it at cache rate", () => {
  const r = simulate(
    {
      initialContext: 10000,
      outputPerStep: 0,
      toolPerStep: 0,
      iterations: 3,
      caching: true,
    },
    OPUS
  );
  assert.equal(r.caching, true);
  // Step 1: write 10000 at 6.25/M
  assert.equal(r.steps[0].cacheWriteTokens, 10000);
  assert.ok(Math.abs(r.steps[0].inputCost - (10000 * 6.25) / PER) < 1e-12);
  // Steps 2,3: read 10000 at 0.5/M (no growth since out+tool=0)
  for (let i = 1; i < 3; i++) {
    assert.equal(r.steps[i].cachedIn, 10000);
    assert.equal(r.steps[i].freshIn, 0);
    assert.ok(Math.abs(r.steps[i].inputCost - (10000 * 0.5) / PER) < 1e-12);
  }
});

test("caching only discounts the stable prefix; growing tail bills full rate", () => {
  const init = 5000,
    out = 100,
    tool = 900; // growth 1000/step
  const cached = simulate(
    { initialContext: init, outputPerStep: out, toolPerStep: tool, iterations: 20, caching: true },
    OPUS
  );
  const uncached = simulate(
    { initialContext: init, outputPerStep: out, toolPerStep: tool, iterations: 20, caching: false },
    OPUS
  );
  // Caching must be cheaper overall.
  assert.ok(cached.totalCost < uncached.totalCost);
  // But the tail portion is identical: check step 5 fresh tokens = tail beyond prefix.
  const step = cached.steps[4]; // step 5, 0-indexed 4
  const expectedTail = step.contextIn - init;
  assert.equal(step.freshIn, expectedTail);
  assert.equal(step.cachedIn, init);
});

test("caching is ignored for a model without cache pricing", () => {
  const withFlag = simulate(
    { initialContext: 4000, outputPerStep: 100, toolPerStep: 300, iterations: 10, caching: true },
    GROQ
  );
  const without = simulate(
    { initialContext: 4000, outputPerStep: 100, toolPerStep: 300, iterations: 10, caching: false },
    GROQ
  );
  assert.equal(withFlag.caching, false);
  assert.equal(withFlag.totalCost, without.totalCost);
});

test("cache-write premium falls back to input rate when cacheWrite is null", () => {
  const model = { ...OPUS, cacheWrite: null };
  const r = simulate(
    { initialContext: 8000, outputPerStep: 0, toolPerStep: 0, iterations: 2, caching: true },
    model
  );
  // Step 1 write at input rate (5/M), step 2 read at cacheRead (0.5/M)
  assert.ok(Math.abs(r.steps[0].inputCost - (8000 * 5) / PER) < 1e-12);
  assert.ok(Math.abs(r.steps[1].inputCost - (8000 * 0.5) / PER) < 1e-12);
});

test("prefix larger than context is clamped (tiny context, big initial)", () => {
  // If iterations grow context beyond nothing; prefix = min(initial, contextIn)
  const r = simulate(
    { initialContext: 1000, outputPerStep: 0, toolPerStep: 0, iterations: 1, caching: true },
    OPUS
  );
  assert.equal(r.steps[0].cacheWriteTokens, 1000);
});

// ---------- edge cases ----------

test("zero iterations yields no steps and zero cost", () => {
  const r = simulate(
    { initialContext: 5000, outputPerStep: 500, toolPerStep: 500, iterations: 0 },
    OPUS
  );
  assert.equal(r.steps.length, 0);
  assert.equal(r.totalCost, 0);
  assert.equal(r.totalInputTokens, 0);
  assert.equal(r.totalOutputTokens, 0);
  assert.equal(r.finalContext, 5000);
  assert.equal(r.multiplier, 0);
  assert.equal(r.dailyCost, 0);
  assert.equal(r.monthlyCost, 0);
});

test("all-zero tokens gives zero cost but still runs steps", () => {
  const r = simulate(
    { initialContext: 0, outputPerStep: 0, toolPerStep: 0, iterations: 10 },
    OPUS
  );
  assert.equal(r.steps.length, 10);
  assert.equal(r.totalCost, 0);
  assert.equal(r.multiplier, 0); // singleTurnCost is 0
});

test("iterations above 200 are capped", () => {
  const r = simulate(
    { initialContext: 1000, outputPerStep: 100, toolPerStep: 100, iterations: 5000 },
    OPUS
  );
  assert.equal(r.steps.length, 200);
});

test("huge numbers do not overflow to NaN/Infinity", () => {
  const r = simulate(
    {
      initialContext: 2_000_000,
      outputPerStep: 16000,
      toolPerStep: 32000,
      iterations: 200,
      runsPerDay: 1000,
    },
    OPUS
  );
  assert.ok(Number.isFinite(r.totalCost));
  assert.ok(Number.isFinite(r.monthlyCost));
  assert.ok(r.totalCost > 0);
  assert.ok(r.monthlyCost > r.dailyCost);
});

test("hostile/malformed inputs are coerced, never NaN", () => {
  const r = simulate(
    {
      initialContext: "8000",
      outputPerStep: -50,
      toolPerStep: NaN,
      iterations: "30.7",
      runsPerDay: Infinity,
      caching: "yes",
    },
    OPUS
  );
  assert.ok(Number.isFinite(r.totalCost));
  assert.equal(r.steps.length, 30); // "30.7" -> 30
  // negative output -> 0, NaN tool -> 0, so context never grows
  for (const s of r.steps) assert.equal(s.contextIn, 8000);
  assert.equal(r.runsPerDay, 1); // Infinity -> runsPerDay fallback is 1
});

test("runsPerDay scales daily and monthly", () => {
  const r = simulate(
    { initialContext: 1000, outputPerStep: 100, toolPerStep: 100, iterations: 10, runsPerDay: 25 },
    OPUS
  );
  assert.ok(Math.abs(r.dailyCost - r.totalCost * 25) < 1e-12);
  assert.ok(Math.abs(r.monthlyCost - r.dailyCost * 30) < 1e-12);
});

test("multiplier compares loop total to single isolated call", () => {
  const input = { initialContext: 4000, outputPerStep: 500, toolPerStep: 2000, iterations: 50 };
  const r = simulate(input, OPUS);
  const single = (4000 * OPUS.input) / PER + (500 * OPUS.output) / PER;
  assert.ok(Math.abs(r.singleTurnCost - single) < 1e-12);
  assert.ok(Math.abs(r.multiplier - r.totalCost / single) < 1e-9);
  assert.ok(r.multiplier > 50); // loop is way more than 50 single calls
});

// ---------- formatters ----------

test("formatUSD scales precision by magnitude", () => {
  assert.equal(formatUSD(0), "$0.00");
  assert.equal(formatUSD(0.000123), "$0.00012");
  assert.equal(formatUSD(0.1234), "$0.1234");
  assert.equal(formatUSD(12.5), "$12.50");
  assert.equal(formatUSD(1234.5), "$1,234.50");
  assert.equal(formatUSD(-5), "$0.00"); // negative coerced
  assert.equal(formatUSD(NaN), "$0.00");
});

test("formatTokens uses thousands separators", () => {
  assert.equal(formatTokens(0), "0");
  assert.equal(formatTokens(1000), "1,000");
  assert.equal(formatTokens(1234567), "1,234,567");
  assert.equal(formatTokens(-5), "0");
  assert.equal(formatTokens(999.6), "1,000");
});

test("summaryLine is a readable one-liner containing key numbers", () => {
  const r = simulate(
    { initialContext: 8000, outputPerStep: 600, toolPerStep: 2500, iterations: 50, runsPerDay: 20 },
    OPUS
  );
  const line = summaryLine(r, OPUS);
  assert.match(line, /50-step/);
  assert.match(line, /Claude Opus 5/);
  assert.match(line, /agentburn/);
  assert.match(line, /\/mo/);
  assert.ok(!line.includes("NaN"));
});

test("summaryLine notes caching when on", () => {
  const r = simulate(
    { initialContext: 8000, outputPerStep: 600, toolPerStep: 2500, iterations: 50, caching: true },
    OPUS
  );
  assert.match(summaryLine(r, OPUS), /with prompt caching/);
});

test("summaryLine handles missing model name gracefully", () => {
  const r = simulate({ initialContext: 1000, outputPerStep: 0, toolPerStep: 0, iterations: 1 }, OPUS);
  const line = summaryLine(r, {});
  assert.match(line, /unknown model/);
});
