// Built-in scenarios. Pure data + the modelId to select. No DOM access.

export const EXAMPLES = [
  {
    id: "coding-agent",
    label: "Coding agent (50 steps)",
    blurb:
      "A typical autonomous coding agent: big system prompt, chunky file reads, 50 tool loops.",
    modelId: "claude-sonnet-5",
    caching: false,
    input: {
      initialContext: 8000,
      outputPerStep: 600,
      toolPerStep: 2500,
      iterations: 50,
      runsPerDay: 20,
    },
  },
  {
    id: "runaway-overnight",
    label: "Runaway overnight loop (200 steps)",
    blurb:
      "The $500-by-morning scenario: a loop with no exit condition grinding all night on an expensive model.",
    modelId: "claude-opus-5",
    caching: false,
    input: {
      initialContext: 12000,
      outputPerStep: 900,
      toolPerStep: 4000,
      iterations: 200,
      runsPerDay: 1,
    },
  },
  {
    id: "caching-saves",
    label: "Big system prompt, caching ON",
    blurb:
      "A large stable prefix (big system prompt + loaded docs) with modest per-step growth — exactly where prompt caching earns its keep. Toggle caching off to see the difference.",
    modelId: "claude-opus-5",
    caching: true,
    input: {
      initialContext: 120000,
      outputPerStep: 700,
      toolPerStep: 800,
      iterations: 60,
      runsPerDay: 1,
    },
  },
  {
    id: "cheap-research",
    label: "Budget research loop (Groq)",
    blurb:
      "A long research loop on a cheap open model. Even at pennies per step, quadratic growth adds up.",
    modelId: "groq-llama-3-3-70b",
    caching: false,
    input: {
      initialContext: 3000,
      outputPerStep: 500,
      toolPerStep: 1800,
      iterations: 120,
      runsPerDay: 50,
    },
  },
];
