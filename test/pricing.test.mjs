import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { isValidModel, simulate } from "../src/model.js";
import { EXAMPLES } from "../src/examples.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pricing = JSON.parse(
  readFileSync(join(__dirname, "..", "data", "pricing.json"), "utf8")
);

test("pricing.json has required top-level metadata", () => {
  assert.equal(pricing.lastVerified, "2026-08-17");
  assert.equal(pricing.currency, "USD");
  assert.equal(pricing.unit, "per_million_tokens");
  assert.ok(Array.isArray(pricing.models));
});

test("pricing table is substantial (major-model coverage)", () => {
  assert.ok(pricing.models.length >= 12, "expected 12+ models");
  const providers = new Set(pricing.models.map((m) => m.provider));
  for (const p of ["Anthropic", "OpenAI", "Google", "DeepSeek", "Groq"]) {
    assert.ok(providers.has(p), `missing provider ${p}`);
  }
});

test("every model passes schema validation", () => {
  for (const m of pricing.models) {
    assert.equal(isValidModel(m), true, `invalid model: ${m.id}`);
    assert.equal(typeof m.name, "string");
    assert.ok(m.name.length > 0);
    assert.equal(typeof m.provider, "string");
    assert.ok(m.provider.length > 0);
  }
});

test("model ids are unique", () => {
  const ids = pricing.models.map((m) => m.id);
  assert.equal(new Set(ids).size, ids.length, "duplicate model ids");
});

test("output rate is always >= input rate (sanity for LLM pricing)", () => {
  for (const m of pricing.models) {
    assert.ok(m.output >= m.input, `${m.id}: output < input is suspicious`);
  }
});

test("cacheRead, where present, is cheaper than input", () => {
  for (const m of pricing.models) {
    if (m.cacheRead != null) {
      assert.ok(m.cacheRead < m.input, `${m.id}: cacheRead not cheaper than input`);
    }
  }
});

test("cacheWrite, where present, is a premium over input", () => {
  for (const m of pricing.models) {
    if (m.cacheWrite != null) {
      assert.ok(m.cacheWrite >= m.input, `${m.id}: cacheWrite should be >= input`);
    }
  }
});

test("every model produces a finite non-negative simulation", () => {
  for (const m of pricing.models) {
    const r = simulate(
      { initialContext: 8000, outputPerStep: 600, toolPerStep: 2500, iterations: 50 },
      m
    );
    assert.ok(Number.isFinite(r.totalCost), `${m.id} total not finite`);
    assert.ok(r.totalCost >= 0, `${m.id} total negative`);
    assert.ok(Number.isFinite(r.monthlyCost));
  }
});

test("built-in examples reference real models and valid ranges", () => {
  assert.ok(EXAMPLES.length >= 4, "expected 4+ examples");
  const ids = new Set(pricing.models.map((m) => m.id));
  for (const ex of EXAMPLES) {
    assert.ok(ids.has(ex.modelId), `example ${ex.id} references unknown model ${ex.modelId}`);
    assert.ok(ex.input.iterations >= 0 && ex.input.iterations <= 200);
    assert.equal(typeof ex.label, "string");
    assert.ok(ex.label.length > 0);
    assert.equal(typeof ex.blurb, "string");
    assert.ok(ex.blurb.length > 0);
    // Each example simulates cleanly
    const model = pricing.models.find((m) => m.id === ex.modelId);
    const r = simulate({ ...ex.input, caching: ex.caching }, model);
    assert.ok(Number.isFinite(r.totalCost));
    assert.equal(r.steps.length, ex.input.iterations);
  }
});

test("the caching example is meaningfully cheaper than the same loop without caching", () => {
  const cachingEx = EXAMPLES.find((e) => e.id === "caching-saves");
  assert.ok(cachingEx);
  assert.equal(cachingEx.caching, true);
  const model = pricing.models.find((m) => m.id === cachingEx.modelId);
  // Compare the SAME loop with caching on vs off — an apples-to-apples twin.
  const cached = simulate({ ...cachingEx.input, caching: true }, model);
  const uncached = simulate({ ...cachingEx.input, caching: false }, model);
  assert.ok(cached.totalCost < uncached.totalCost, "caching must be cheaper");
  // The caching demo should visibly land: at least a 20% reduction, not a rounding-error 2%.
  const drop = 1 - cached.totalCost / uncached.totalCost;
  assert.ok(
    drop >= 0.2,
    `caching example should show a substantial drop (got ${(drop * 100).toFixed(1)}%)`
  );
});
