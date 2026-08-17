# Pricing sources

**lastVerified: 2026-08-17** — all rates in [`pricing.json`](./pricing.json) are USD per 1,000,000 tokens (list / on-demand pricing, excluding batch discounts).

Model catalogs and pricing move fast. Before relying on any number here for real billing, confirm it against the provider's own pricing page. AgentBurn is a *what-if simulator*, not an invoice.

## Anthropic (Claude)

- BenchLM — Claude API Pricing (August 2026): <https://benchlm.ai/anthropic/api-pricing>
- CloudZero — Claude pricing in 2026: <https://www.cloudzero.com/blog/claude-pricing/>
- Finout — Anthropic API Pricing in 2026: <https://www.finout.io/blog/anthropic-api-pricing>

Verified: Opus 5 $5/$25 (cache read $0.50, 5-min cache write $6.25); Sonnet 5 $3/$15 (cache read $0.30, cache write $3.75); Haiku 4.5 $1/$5 (cache read $0.10, cache write $1.25). Cache reads bill at 10% of standard input; the 5-minute cache write bills at 1.25x standard input on all current Claude models.

## OpenAI (GPT)

- BenchLM — OpenAI API Pricing (August 2026): <https://benchlm.ai/openai/api-pricing>
- CloudZero — OpenAI API Pricing in 2026: <https://www.cloudzero.com/blog/openai-pricing/>
- PE Collective — OpenAI API Pricing: <https://pecollective.com/tools/openai-api-pricing/>

Verified: GPT-5.6 Sol $5/$30 (cached $0.50); GPT-5.6 Terra $2/$12 (cached $0.20); GPT-5.6 Luna $0.20/$1.20 (cached $0.02); GPT-4.1 $2/$8; GPT-4.1 mini $0.40/$1.60. OpenAI does not charge a separate cache-write premium (cache-write modeled as null); cached input on the GPT-5.x tiers bills at 10% of standard input.

## Google (Gemini)

- BenchLM — Gemini API Pricing (August 2026): <https://benchlm.ai/google/api-pricing>
- CloudZero — Gemini pricing in 2026: <https://www.cloudzero.com/blog/gemini-pricing/>

Verified: Gemini 3.1 Pro $2/$12 (cached $0.20); Gemini 3.6 Flash $1.50/$7.50 (cached $0.15); Gemini 2.5 Flash $0.30/$2.50 (cached $0.03). Gemini's context cache read bills at 10% of base input; storage is billed separately per hour and is not modeled here. Pro tiers carry a long-context surcharge above 200K tokens that is not modeled.

## DeepSeek

- CloudZero — DeepSeek pricing 2026: <https://www.cloudzero.com/blog/deepseek-pricing/>
- DeepSeek official pricing: <https://deepseek.ai/pricing>

Verified: V4-Flash $0.14/$0.28; V4-Pro $1.74/$3.48. DeepSeek cache hits bill at roughly 10% of standard input (V4-Pro cache read modeled at $0.174; V4-Flash's published cache-hit rate is even lower — modeled conservatively at 10% of input). The V3/R1 aliases were retired on 2026-07-24.

## Groq (open models)

- Layer3Labs — Groq pricing 2026: <https://www.layer3labs.io/guides/groq-pricing>
- CloudZero — Groq pricing in 2026: <https://www.cloudzero.com/blog/groq-pricing/>

Verified: Llama 3.3 70B Versatile $0.59/$0.79; Llama 4 Scout $0.11/$0.34; Llama 4 Maverick $0.50/$0.77; Llama 3.1 8B Instant $0.05/$0.08. Groq does not currently offer prompt caching on these models (cache columns null). Groq rotates preview models frequently — confirm availability before use.

## Runaway-agent-bill incidents cited in the README

- The general phenomenon of long-running agent loops accumulating quadratic context cost is discussed widely; see Anthropic's own writing on context management and prompt caching for background:
  <https://www.anthropic.com/news/prompt-caching> and <https://docs.claude.com/en/docs/build-with-claude/prompt-caching>
