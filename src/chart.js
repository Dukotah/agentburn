// AgentBurn burn-curve chart builder — pure, dependency-free, NO DOM access.
//
// Produces geometry (an SVG string plus point/axis metadata) from a simulation
// result. The DOM glue injects the returned string; the tests assert on the
// geometry. Hand-rolled, no chart library.

import { formatUSD } from "./model.js";

/**
 * Escape text for safe inclusion in SVG/HTML.
 * @param {string} s
 * @returns {string}
 */
export function escapeText(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function niceCeil(v) {
  if (v <= 0) return 1;
  const exp = Math.floor(Math.log10(v));
  const base = Math.pow(10, exp);
  const frac = v / base;
  let mult;
  if (frac <= 1) mult = 1;
  else if (frac <= 2) mult = 2;
  else if (frac <= 5) mult = 5;
  else mult = 10;
  return mult * base;
}

/**
 * Compute chart geometry for the cumulative burn curve.
 * @param {import('./model.js').SimResult} result
 * @param {Object} [opts]
 * @param {number} [opts.width=720]
 * @param {number} [opts.height=320]
 * @returns {{
 *   width:number, height:number,
 *   pad:{l:number,r:number,t:number,b:number},
 *   points:{x:number,y:number,step:number,value:number}[],
 *   linePath:string, areaPath:string,
 *   yMax:number, yTicks:{value:number,y:number,label:string}[],
 *   xTicks:{step:number,x:number}[]
 * }}
 */
export function computeChart(result, opts = {}) {
  const width = opts.width || 720;
  const height = opts.height || 320;
  const pad = { l: 64, r: 16, t: 16, b: 32 };
  const plotW = Math.max(1, width - pad.l - pad.r);
  const plotH = Math.max(1, height - pad.t - pad.b);

  const steps = result.steps;
  const n = steps.length;

  const rawMax = n > 0 ? steps[n - 1].cumulativeCost : 0;
  const yMax = niceCeil(rawMax);
  const xMax = Math.max(1, n);

  const xOf = (step) => pad.l + (n <= 1 ? 0 : ((step - 1) / (xMax - 1)) * plotW);
  const yOf = (value) => pad.t + plotH - (yMax > 0 ? (value / yMax) * plotH : 0);

  const points = steps.map((s) => ({
    x: xOf(s.step),
    y: yOf(s.cumulativeCost),
    step: s.step,
    value: s.cumulativeCost,
  }));

  let linePath = "";
  if (points.length === 1) {
    // Single point: draw a flat baseline segment so something renders.
    linePath = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)} L ${(points[0].x + plotW).toFixed(2)} ${points[0].y.toFixed(2)}`;
  } else if (points.length > 1) {
    linePath = points
      .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
      .join(" ");
  }

  let areaPath = "";
  if (points.length >= 1) {
    const baseY = yOf(0);
    const first = points[0];
    const last = points[points.length - 1];
    const lastX = points.length === 1 ? first.x + plotW : last.x;
    areaPath =
      `M ${first.x.toFixed(2)} ${baseY.toFixed(2)} ` +
      linePath.replace(/^M/, "L") +
      ` L ${lastX.toFixed(2)} ${baseY.toFixed(2)} Z`;
  }

  const yTickCount = 4;
  const yTicks = [];
  for (let i = 0; i <= yTickCount; i++) {
    const value = (yMax / yTickCount) * i;
    yTicks.push({ value, y: yOf(value), label: formatUSD(value) });
  }

  const xTicks = [];
  if (n > 0) {
    const desired = Math.min(6, n);
    const stepEvery = Math.max(1, Math.round(n / desired));
    for (let s = 1; s <= n; s += stepEvery) {
      xTicks.push({ step: s, x: xOf(s) });
    }
    if (xTicks[xTicks.length - 1].step !== n) {
      xTicks.push({ step: n, x: xOf(n) });
    }
  }

  return { width, height, pad, points, linePath, areaPath, yMax, yTicks, xTicks };
}

/**
 * Render the chart geometry to an SVG string. All dynamic text is escaped.
 * @param {import('./model.js').SimResult} result
 * @param {Object} [opts]
 * @returns {string}
 */
export function renderChartSVG(result, opts = {}) {
  const g = computeChart(result, opts);
  const { width, height, pad } = g;

  if (result.steps.length === 0) {
    return (
      `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="No data" ` +
      `preserveAspectRatio="xMidYMid meet" class="burn-svg">` +
      `<text x="${width / 2}" y="${height / 2}" text-anchor="middle" ` +
      `class="burn-empty">Set iterations above 0 to see the curve</text></svg>`
    );
  }

  const plotBottom = pad.t + (height - pad.t - pad.b);

  const yGrid = g.yTicks
    .map(
      (t) =>
        `<line x1="${pad.l}" y1="${t.y.toFixed(2)}" x2="${(width - pad.r).toFixed(2)}" ` +
        `y2="${t.y.toFixed(2)}" class="burn-grid"/>` +
        `<text x="${(pad.l - 8).toFixed(2)}" y="${(t.y + 4).toFixed(2)}" ` +
        `text-anchor="end" class="burn-axis">${escapeText(t.label)}</text>`
    )
    .join("");

  const xLabels = g.xTicks
    .map(
      (t) =>
        `<text x="${t.x.toFixed(2)}" y="${(plotBottom + 20).toFixed(2)}" ` +
        `text-anchor="middle" class="burn-axis">${escapeText(String(t.step))}</text>`
    )
    .join("");

  const last = g.points[g.points.length - 1];
  const marker =
    `<circle cx="${last.x.toFixed(2)}" cy="${last.y.toFixed(2)}" r="4" class="burn-marker"/>`;

  return (
    `<svg viewBox="0 0 ${width} ${height}" role="img" ` +
    `aria-label="Cumulative agent-loop cost over ${escapeText(String(result.steps.length))} steps, ` +
    `ending at ${escapeText(formatUSD(result.totalCost))}" ` +
    `preserveAspectRatio="xMidYMid meet" class="burn-svg">` +
    `<defs><linearGradient id="burnFill" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0%" stop-color="var(--burn-fill-top)"/>` +
    `<stop offset="100%" stop-color="var(--burn-fill-bottom)"/>` +
    `</linearGradient></defs>` +
    yGrid +
    `<path d="${g.areaPath}" class="burn-area" fill="url(#burnFill)"/>` +
    `<path d="${g.linePath}" class="burn-line" fill="none"/>` +
    marker +
    xLabels +
    `<text x="${(pad.l).toFixed(2)}" y="${(height - 4).toFixed(2)}" class="burn-axis burn-axis-title">step</text>` +
    `</svg>`
  );
}
