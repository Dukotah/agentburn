// AgentBurn DOM glue. All heavy logic lives in the pure modules; this file only
// wires inputs to the model and renders results. User-controlled text is always
// set via textContent (never innerHTML), and the SVG string is built from
// escaped values in chart.js.

import {
  simulate,
  formatUSD,
  formatTokens,
  summaryLine,
  clampNonNegative,
} from "./model.js";
import { renderChartSVG } from "./chart.js";
import { EXAMPLES } from "./examples.js";

const $ = (id) => document.getElementById(id);

let PRICING = null;
let MODELS = [];

const els = {};

async function loadPricing() {
  const res = await fetch("data/pricing.json");
  if (!res.ok) throw new Error("pricing fetch failed: " + res.status);
  return res.json();
}

function currentModel() {
  const id = els.model.value;
  return MODELS.find((m) => m.id === id) || MODELS[0];
}

function readInputs() {
  return {
    initialContext: clampNonNegative(Number(els.initial.value), 0),
    outputPerStep: clampNonNegative(Number(els.output.value), 0),
    toolPerStep: clampNonNegative(Number(els.tool.value), 0),
    iterations: clampNonNegative(Number(els.iter.value), 0),
    runsPerDay: clampNonNegative(Number(els.runs.value), 0),
    caching: els.cache.checked,
  };
}

function statCard(label, value, sub) {
  const card = document.createElement("div");
  card.className = "stat";
  const l = document.createElement("div");
  l.className = "stat-label";
  l.textContent = label;
  const v = document.createElement("div");
  v.className = "stat-value";
  v.textContent = value;
  card.append(l, v);
  if (sub) {
    const s = document.createElement("div");
    s.className = "stat-sub";
    s.textContent = sub;
    card.append(s);
  }
  return card;
}

function renderSummary(result, model) {
  const grid = els.summaryGrid;
  grid.textContent = "";
  const totalCard = statCard("Cost per run", formatUSD(result.totalCost));
  if (result.totalCost >= 100) totalCard.classList.add("alarm");
  else if (result.totalCost >= 10) totalCard.classList.add("warn");
  grid.append(
    totalCard,
    statCard(
      "Monthly bill",
      formatUSD(result.monthlyCost),
      `${formatTokens(result.runsPerDay)} run(s)/day × 30`
    ),
    statCard(
      "Loop multiplier",
      result.multiplier > 0 ? result.multiplier.toFixed(1) + "×" : "—",
      "vs a single isolated call"
    ),
    statCard("Final context", formatTokens(result.finalContext) + " tok")
  );
}

function renderChart(result) {
  els.chart.innerHTML = renderChartSVG(result, { width: 720, height: 320 });
  const n = result.steps.length;
  els.chartSub.textContent =
    n === 0
      ? "No steps yet."
      : `${n} step${n === 1 ? "" : "s"} · ends at ${formatUSD(result.totalCost)}` +
        (result.caching ? " · caching on" : "");
}

function renderTable(result) {
  const body = els.stepBody;
  body.textContent = "";
  const steps = result.steps;
  // For long runs, sample rows so the table stays readable but always shows the last.
  let rows = steps;
  let sampled = false;
  if (steps.length > 25) {
    sampled = true;
    const keep = new Set([0, steps.length - 1]);
    const every = Math.ceil(steps.length / 20);
    for (let i = 0; i < steps.length; i += every) keep.add(i);
    rows = steps.filter((_, i) => keep.has(i));
  }
  for (const s of rows) {
    const tr = document.createElement("tr");
    const cells = [
      String(s.step),
      formatTokens(s.contextIn),
      formatTokens(s.outputTokens),
      formatUSD(s.stepCost),
      formatUSD(s.cumulativeCost),
    ];
    for (let i = 0; i < cells.length; i++) {
      const td = document.createElement("td");
      td.textContent = cells[i];
      if (i >= 3) td.className = "num";
      tr.append(td);
    }
    body.append(tr);
  }
  if (steps.length === 0) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 5;
    td.className = "empty-row";
    td.textContent = "Set iterations above 0 to see the per-step burn.";
    tr.append(td);
    body.append(tr);
  }
  els.tableNote.textContent = sampled
    ? `Showing ${rows.length} of ${steps.length} steps (sampled). Cumulative column is exact.`
    : "";
}

function renderRateNote(model) {
  const parts = [`in $${model.input}/M`, `out $${model.output}/M`];
  if (model.cacheRead != null) parts.push(`cache-read $${model.cacheRead}/M`);
  els.modelRate.textContent = `${model.provider} · ${parts.join(" · ")}`;
  const supportsCache = model.cacheRead != null;
  els.cache.disabled = !supportsCache;
  els.cacheHint.textContent = supportsCache
    ? "Bills the initial context at the cache-read rate after step 1."
    : "This model has no published cache pricing; caching is ignored.";
}

function updateOutputs() {
  els.oInitial.textContent = formatTokens(Number(els.initial.value)) + " tok";
  els.oOutput.textContent = formatTokens(Number(els.output.value)) + " tok";
  els.oTool.textContent = formatTokens(Number(els.tool.value)) + " tok";
  els.oIter.textContent = els.iter.value;
  els.oRuns.textContent = els.runs.value;
}

let shareLineText = "";

function recompute() {
  updateOutputs();
  const model = currentModel();
  renderRateNote(model);
  const input = readInputs();
  const result = simulate(input, model);
  renderSummary(result, model);
  renderChart(result);
  renderTable(result);
  shareLineText = summaryLine(result, model);
  els.shareLine.textContent = shareLineText;
  writeHash(input, model);
}

// ---- URL hash state (shareable scenarios) ----

function writeHash(input, model) {
  const params = new URLSearchParams();
  params.set("m", model.id);
  params.set("i", String(input.initialContext));
  params.set("o", String(input.outputPerStep));
  params.set("t", String(input.toolPerStep));
  params.set("n", String(input.iterations));
  params.set("r", String(input.runsPerDay));
  params.set("c", input.caching ? "1" : "0");
  const next = "#" + params.toString();
  if (location.hash !== next) {
    history.replaceState(null, "", next);
  }
}

function applyState(state) {
  if (state.modelId && MODELS.some((m) => m.id === state.modelId)) {
    els.model.value = state.modelId;
  }
  const setRange = (el, v) => {
    if (v == null || Number.isNaN(v)) return;
    el.value = String(v);
  };
  setRange(els.initial, state.initialContext);
  setRange(els.output, state.outputPerStep);
  setRange(els.tool, state.toolPerStep);
  setRange(els.iter, state.iterations);
  setRange(els.runs, state.runsPerDay);
  if (typeof state.caching === "boolean") els.cache.checked = state.caching;
}

function readHash() {
  if (!location.hash || location.hash.length < 2) return null;
  const params = new URLSearchParams(location.hash.slice(1));
  if (!params.has("m") && !params.has("n")) return null;
  const num = (k) => {
    const v = params.get(k);
    if (v == null) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  return {
    modelId: params.get("m"),
    initialContext: num("i"),
    outputPerStep: num("o"),
    toolPerStep: num("t"),
    iterations: num("n"),
    runsPerDay: num("r"),
    caching: params.get("c") === "1",
  };
}

function loadExample(ex) {
  applyState({
    modelId: ex.modelId,
    initialContext: ex.input.initialContext,
    outputPerStep: ex.input.outputPerStep,
    toolPerStep: ex.input.toolPerStep,
    iterations: ex.input.iterations,
    runsPerDay: ex.input.runsPerDay,
    caching: ex.caching,
  });
  recompute();
}

function buildExampleButtons() {
  const holder = els.exampleButtons;
  holder.textContent = "";
  for (const ex of EXAMPLES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "example-btn";
    btn.textContent = ex.label;
    btn.title = ex.blurb;
    btn.addEventListener("click", () => loadExample(ex));
    holder.append(btn);
  }
}

function buildModelOptions() {
  const sel = els.model;
  sel.textContent = "";
  const byProvider = new Map();
  for (const m of MODELS) {
    if (!byProvider.has(m.provider)) byProvider.set(m.provider, []);
    byProvider.get(m.provider).push(m);
  }
  for (const [provider, list] of byProvider) {
    const group = document.createElement("optgroup");
    group.label = provider;
    for (const m of list) {
      const opt = document.createElement("option");
      opt.value = m.id;
      opt.textContent = m.name;
      group.append(opt);
    }
    sel.append(group);
  }
}

async function flashCopied(btn, ok) {
  const original = btn.dataset.label || btn.textContent;
  btn.dataset.label = original;
  btn.textContent = ok ? "Copied!" : "Copy failed";
  btn.classList.add(ok ? "copied" : "copy-fail");
  setTimeout(() => {
    btn.textContent = btn.dataset.label;
    btn.classList.remove("copied", "copy-fail");
  }, 1400);
}

async function copyText(text, btn) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      flashCopied(btn, true);
      return;
    }
    throw new Error("no clipboard api");
  } catch {
    // Fallback for older / insecure contexts.
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "absolute";
      ta.style.left = "-9999px";
      document.body.append(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      flashCopied(btn, ok);
    } catch {
      flashCopied(btn, false);
    }
  }
}

function bindControls() {
  const inputs = [
    els.model,
    els.initial,
    els.output,
    els.tool,
    els.iter,
    els.runs,
    els.cache,
  ];
  for (const el of inputs) {
    el.addEventListener("input", recompute);
    el.addEventListener("change", recompute);
  }
  els.copySummary.addEventListener("click", () =>
    copyText(shareLineText, els.copySummary)
  );
  els.copyLink.addEventListener("click", () =>
    copyText(location.href, els.copyLink)
  );
}

function showFatal(message) {
  const main = document.getElementById("main");
  if (!main) return;
  main.textContent = "";
  const box = document.createElement("div");
  box.className = "card fatal";
  const h = document.createElement("h2");
  h.textContent = "Could not start AgentBurn";
  const p = document.createElement("p");
  p.textContent = message;
  box.append(h, p);
  main.append(box);
}

async function init() {
  els.model = $("f-model");
  els.initial = $("f-initial");
  els.output = $("f-output");
  els.tool = $("f-tool");
  els.iter = $("f-iter");
  els.runs = $("f-runs");
  els.cache = $("f-cache");
  els.cacheHint = $("cache-hint");
  els.modelRate = $("model-rate");
  els.oInitial = $("o-initial");
  els.oOutput = $("o-output");
  els.oTool = $("o-tool");
  els.oIter = $("o-iter");
  els.oRuns = $("o-runs");
  els.summaryGrid = $("summary-grid");
  els.chart = $("chart");
  els.chartSub = $("chart-sub");
  els.stepBody = $("step-body");
  els.tableNote = $("table-note");
  els.shareLine = $("share-line");
  els.copySummary = $("copy-summary");
  els.copyLink = $("copy-link");
  els.exampleButtons = $("example-buttons");

  try {
    PRICING = await loadPricing();
  } catch (e) {
    showFatal(
      "The pricing data failed to load. If you opened this file directly from disk, run a local server instead (see the README): " +
        e.message
    );
    return;
  }

  MODELS = Array.isArray(PRICING.models) ? PRICING.models : [];
  if (MODELS.length === 0) {
    showFatal("The pricing table is empty. data/pricing.json has no models.");
    return;
  }

  const verified = $("verified-date");
  if (verified) verified.textContent = PRICING.lastVerified || "unknown";

  buildModelOptions();
  buildExampleButtons();
  bindControls();

  const state = readHash();
  if (state) applyState(state);
  recompute();
}

init();
