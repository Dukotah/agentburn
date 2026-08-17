// AgentBurn core cost model — pure, dependency-free, NO DOM access.
//
// The whole point of this module is the O(n^2) insight: an agent loop re-sends
// its ENTIRE growing context on every step. Each iteration appends the model's
// output plus a tool result to the transcript, and the next iteration bills the
// full accumulated context as input again. Cost per step grows linearly with the
// step number, so cumulative cost grows quadratically with the number of steps.
//
// All token counts are integers; all money is USD. Pricing rates are expressed
// per 1,000,000 tokens (matching data/pricing.json) and divided by PER here.

export const PER = 1_000_000;

/**
 * Coerce a value to a finite, non-negative number. Hostile / malformed input
 * (NaN, Infinity, negatives, strings, null) collapses to a safe default so the
 * simulator never produces NaN money or crashes.
 * @param {*} v
 * @param {number} [fallback=0]
 * @returns {number}
 */
export function clampNonNegative(v, fallback = 0) {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
}

/**
 * Coerce to an integer iteration count in [0, max].
 * @param {*} v
 * @param {number} [max=200]
 * @returns {number}
 */
export function clampIterations(v, max = 200) {
  const raw = typeof v === "number" ? v : Number(v);
  // Positive Infinity means "as many as possible" -> cap at max.
  if (raw === Infinity) return max;
  const n = Math.floor(clampNonNegative(raw, 0));
  if (n > max) return max;
  return n;
}

/**
 * Validate a pricing record has the numeric fields the model needs.
 * @param {*} m
 * @returns {boolean}
 */
export function isValidModel(m) {
  if (!m || typeof m !== "object") return false;
  if (typeof m.id !== "string" || m.id.length === 0) return false;
  if (typeof m.input !== "number" || !Number.isFinite(m.input) || m.input < 0) return false;
  if (typeof m.output !== "number" || !Number.isFinite(m.output) || m.output < 0) return false;
  // cacheRead / cacheWrite may be null (no caching) or a non-negative number.
  for (const k of ["cacheRead", "cacheWrite"]) {
    const v = m[k];
    if (v === null || v === undefined) continue;
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return false;
  }
  return true;
}

/**
 * @typedef {Object} SimInput
 * @property {number} initialContext  Tokens in the stable prefix (system + task) at step 1.
 * @property {number} outputPerStep    Avg model output tokens generated each step.
 * @property {number} toolPerStep      Avg tool-result tokens appended each step.
 * @property {number} iterations       Number of loop steps (0..max).
 * @property {number} [runsPerDay=1]    How many times this loop runs per day.
 * @property {boolean} [caching=false]  Whether prompt caching is applied to the stable prefix.
 */

/**
 * @typedef {Object} StepResult
 * @property {number} step               1-based step index.
 * @property {number} contextIn          Input tokens billed this step (full accumulated context).
 * @property {number} cachedIn           Portion of contextIn billed at the cache-read rate.
 * @property {number} freshIn            Portion of contextIn billed at the full input rate.
 * @property {number} cacheWriteTokens   Tokens billed at the cache-write premium this step.
 * @property {number} outputTokens       Output tokens billed this step.
 * @property {number} inputCost          USD for input (fresh + cached + cache-write) this step.
 * @property {number} outputCost         USD for output this step.
 * @property {number} stepCost           inputCost + outputCost.
 * @property {number} cumulativeCost     Running total through this step (single run).
 * @property {number} contextAfter       Context size after appending this step's output+tool tokens.
 */

/**
 * @typedef {Object} SimResult
 * @property {StepResult[]} steps
 * @property {number} totalCost           Total cost of ONE run of the loop.
 * @property {number} totalInputTokens
 * @property {number} totalOutputTokens
 * @property {number} finalContext        Context size after the last step.
 * @property {number} dailyCost           totalCost * runsPerDay.
 * @property {number} monthlyCost         dailyCost * 30.
 * @property {number} singleTurnCost      Cost of one isolated request at the initial context (no accumulation).
 * @property {number} multiplier          totalCost / singleTurnCost (how much the loop multiplies a single call).
 * @property {number} runsPerDay
 * @property {boolean} caching
 */

/**
 * Run the burn simulation for a single loop.
 *
 * Accumulation semantics (per step i, 1-based):
 *   contextIn(i) = initialContext + (i - 1) * (outputPerStep + toolPerStep)
 * i.e. step 1 bills the initial context; every later step bills that plus all
 * prior steps' output + tool tokens. This is the quadratic term.
 *
 * With caching enabled, the STABLE PREFIX (initialContext) is billed at the
 * cache-read rate on every step after the first (assuming the prefix stays
 * cached), and written into the cache once on step 1 at the cache-write rate.
 * The growing tail (accumulated output + tool results) is billed at the full
 * input rate — it is different each step and cannot be served from cache.
 * If the model has no cache pricing, caching is silently ignored.
 *
 * @param {SimInput} rawInput
 * @param {Object} model  A pricing record from pricing.json.
 * @returns {SimResult}
 */
export function simulate(rawInput, model) {
  if (!isValidModel(model)) {
    throw new TypeError("simulate: invalid model pricing record");
  }

  const initialContext = clampNonNegative(rawInput.initialContext, 0);
  const outputPerStep = clampNonNegative(rawInput.outputPerStep, 0);
  const toolPerStep = clampNonNegative(rawInput.toolPerStep, 0);
  const iterations = clampIterations(rawInput.iterations, 200);
  const runsPerDay = clampNonNegative(rawInput.runsPerDay, 1);

  const canCache =
    Boolean(rawInput.caching) &&
    typeof model.cacheRead === "number" &&
    Number.isFinite(model.cacheRead);

  const inputRate = model.input / PER;
  const outputRate = model.output / PER;
  const cacheReadRate = canCache ? model.cacheRead / PER : inputRate;
  // Cache-write premium only where the provider charges one; else write at full input.
  const cacheWriteRate =
    canCache && typeof model.cacheWrite === "number" && Number.isFinite(model.cacheWrite)
      ? model.cacheWrite / PER
      : inputRate;

  const steps = [];
  let cumulative = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  const perStepGrowth = outputPerStep + toolPerStep;

  for (let i = 1; i <= iterations; i++) {
    const contextIn = initialContext + (i - 1) * perStepGrowth;

    let cachedIn = 0;
    let freshIn = 0;
    let cacheWriteTokens = 0;
    let inputCost = 0;

    if (canCache) {
      // The stable prefix is the part <= initialContext. On step 1 we write it
      // to the cache; on later steps we read it from the cache. Everything past
      // the prefix (the accumulated tail) is fresh input every step.
      const prefix = Math.min(initialContext, contextIn);
      const tail = contextIn - prefix;
      if (i === 1) {
        cacheWriteTokens = prefix;
        cachedIn = 0;
        freshIn = tail;
        inputCost = prefix * cacheWriteRate + tail * inputRate;
      } else {
        cachedIn = prefix;
        freshIn = tail;
        inputCost = prefix * cacheReadRate + tail * inputRate;
      }
    } else {
      freshIn = contextIn;
      inputCost = contextIn * inputRate;
    }

    const outputTokens = outputPerStep;
    const outputCost = outputTokens * outputRate;
    const stepCost = inputCost + outputCost;
    cumulative += stepCost;

    totalInputTokens += contextIn;
    totalOutputTokens += outputTokens;

    steps.push({
      step: i,
      contextIn,
      cachedIn,
      freshIn,
      cacheWriteTokens,
      outputTokens,
      inputCost,
      outputCost,
      stepCost,
      cumulativeCost: cumulative,
      contextAfter: contextIn + perStepGrowth,
    });
  }

  const totalCost = cumulative;
  const finalContext =
    iterations > 0 ? initialContext + iterations * perStepGrowth : initialContext;

  // Single-turn equivalent: one isolated call at the initial context with one
  // step's worth of output. This is what a naive "it's just one prompt" estimate
  // looks like, so the multiplier shows how badly the loop compounds it.
  const singleTurnCost = initialContext * inputRate + outputPerStep * outputRate;
  const multiplier = singleTurnCost > 0 ? totalCost / singleTurnCost : 0;

  const dailyCost = totalCost * runsPerDay;
  const monthlyCost = dailyCost * 30;

  return {
    steps,
    totalCost,
    totalInputTokens,
    totalOutputTokens,
    finalContext,
    dailyCost,
    monthlyCost,
    singleTurnCost,
    multiplier,
    runsPerDay,
    caching: canCache,
  };
}

/**
 * Format a USD amount for display. Small amounts get more precision so a
 * fraction-of-a-cent step cost is not shown as "$0.00".
 * @param {number} v
 * @returns {string}
 */
export function formatUSD(v) {
  const n = clampNonNegative(v, 0);
  if (n === 0) return "$0.00";
  if (n < 0.01) return "$" + n.toFixed(5);
  if (n < 1) return "$" + n.toFixed(4);
  if (n < 1000) return "$" + n.toFixed(2);
  return (
    "$" +
    n.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

/**
 * Format a token count with thousands separators.
 * @param {number} v
 * @returns {string}
 */
export function formatTokens(v) {
  const n = Math.round(clampNonNegative(v, 0));
  return n.toLocaleString("en-US");
}

/**
 * Build a shareable one-line summary of a simulation.
 * @param {SimResult} result
 * @param {Object} model
 * @returns {string}
 */
export function summaryLine(result, model) {
  const name = model && model.name ? model.name : "unknown model";
  const steps = result.steps.length;
  const cache = result.caching ? " with prompt caching" : "";
  return (
    `A ${steps}-step ${name} agent loop${cache} costs ${formatUSD(result.totalCost)} per run ` +
    `(${result.multiplier.toFixed(1)}x a single call), ` +
    `~${formatUSD(result.monthlyCost)}/mo at ${result.runsPerDay} run(s)/day. ` +
    `Context grows to ${formatTokens(result.finalContext)} tokens. — agentburn`
  );
}
