# AgentBurn 🔥

**Drag sliders for prompt size, tool output length, and loop iterations and watch your AI agent's cost grow quadratically — see exactly when a long-running agent becomes a $500 overnight bill, before it happens.**

[![CI](https://github.com/Dukotah/agentburn/actions/workflows/ci.yml/badge.svg)](https://github.com/Dukotah/agentburn/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**▶ Live demo: <https://dukotah.github.io/agentburn/>**

Everything runs in your browser. No account, no API key, nothing leaves the page.

---

## Why this exists

An AI agent loop doesn't cost you one prompt — it re-sends its **entire growing context on every step**. Each iteration appends the model's reply plus a tool result to the transcript, and the next iteration bills that whole accumulated context as input again.

So cost *per step* grows linearly with the step number, which means the **cumulative** cost grows **quadratically** with the number of steps. A loop that looks cheap at step 5 can be brutal at step 150. That's the mechanism behind the "I left an agent running overnight and woke up to a $500 bill" stories.

AgentBurn makes that curve visible: set your numbers, watch the burn curve bend upward, and find the point where it stops being fine.

## Features

- **Live burn curve** — a hand-rolled SVG chart (no chart library) of cumulative cost vs. step.
- **The real quadratic math** — each step bills the full accumulated context; the model is a pure, tested function.
- **Prompt-caching toggle** — for models with cache pricing, the stable prefix is written once then read at the cache rate, so you can see how much caching flattens the curve (and why it doesn't remove the quadratic tail).
- **Daily / monthly projection** — multiply by runs-per-day to see the real bill.
- **Single-turn multiplier** — how many times more expensive the loop is than one isolated call.
- **Per-step breakdown table** — context in, output, step cost, running total.
- **17 models** across Anthropic, OpenAI, Google, DeepSeek, and Groq, with a prominently displayed last-verified date.
- **Shareable scenarios** — the full input state lives in the URL hash; copy the link or the summary line.
- **4 built-in examples**, including the $500 runaway-overnight loop and a big-system-prompt loop where prompt caching cuts the bill by more than half.

## How the math works

For step *i* (1-based), with `initial` = starting context, `output` = model output tokens per step, `tool` = tool-result tokens appended per step:

```
contextIn(i) = initial + (i − 1) × (output + tool)
```

Step 1 bills only the initial context. Every later step also pays for **all prior** output and tool tokens. Summing across the loop gives the quadratic total. With **caching on**, the `initial` prefix is written to cache once (at the cache-write rate) then read at the cache-read rate on subsequent steps; the growing tail of tool results still bills at the full input rate every step.

Core logic lives in [`src/model.js`](./src/model.js) — a pure module with no DOM access, imported by both the page and the tests.

## Honest limitations

AgentBurn is a **what-if simulator, not an invoice.** It intentionally does not model:

- **Batch API discounts** (typically ~50% off).
- **Long-context surcharges** (some Pro tiers charge more above 200K tokens).
- **Cache storage-per-hour fees** (Gemini and others bill for keeping a cache warm).
- **Thinking/reasoning-token billing** nuances.
- **Real tokenization** — you supply token estimates; it does the accounting. (Counting tokens for specific text is [LLMCost](https://github.com/Dukotah/llmcost)'s job.)

Prices move constantly. Every rate is stamped with `lastVerified` and cited in [`data/SOURCES.md`](./data/SOURCES.md). **Confirm live rates with your provider before budgeting.**

Estimating a single call rather than a loop? Use **[LLMCost](https://github.com/Dukotah/llmcost)** instead.

## How AgentBurn compares

| | AgentBurn | Provider pricing pages | A spreadsheet | LLM cost calculators |
|---|---|---|---|---|
| Models the **quadratic** loop accumulation | ✅ core feature | ❌ single-call only | 🟡 if you build it | ❌ single-call only |
| Prompt-caching effect on a loop | ✅ | ❌ | 🟡 tedious | 🟡 rare |
| Live burn curve | ✅ | ❌ | ❌ | ❌ |
| Daily/monthly projection | ✅ | ❌ | ✅ | 🟡 sometimes |
| Shareable scenario URL | ✅ | ❌ | ❌ | 🟡 rare |
| No account / nothing leaves browser | ✅ | ✅ | ✅ | 🟡 varies |
| Pricing sources cited + last-verified date | ✅ | ✅ (it's their page) | ❌ | 🟡 varies |

The gap AgentBurn fills is the *loop* dimension: every other tool prices a single request, but the expensive thing about agents is the compounding context.

## Running locally

No build step and no runtime dependencies. Because the page loads `data/pricing.json` with `fetch`, you need a local static server (opening `index.html` from `file://` is blocked by the browser).

```bash
git clone https://github.com/Dukotah/agentburn.git
cd agentburn
python3 -m http.server 8000
# then open http://localhost:8000
```

Any static server works (`npx serve`, etc.).

### Tests

Pure Node, no dependencies:

```bash
node --test
```

The suite covers the accumulation math (with and without caching), edge cases (zero iterations, capped iterations, huge numbers), hostile/malformed input coercion, the chart geometry and XSS-escaping, and validates `data/pricing.json` against a schema.

## Project layout

```
index.html            entry point
src/model.js          pure cost model — the quadratic accumulation (no DOM)
src/chart.js          pure SVG burn-curve builder (no DOM)
src/examples.js       built-in scenarios
src/app.js            thin DOM glue — wiring + rendering only
styles/main.css       dark developer aesthetic
data/pricing.json     model rates + lastVerified date
data/SOURCES.md       cited pricing sources
test/*.test.mjs       node:test suite
```

## License

MIT · Built in the open · Part of the [Dukotah toolkit](https://github.com/Dukotah)
