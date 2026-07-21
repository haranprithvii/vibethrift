// Published July 2026 list prices. These are a forecast model, never provider billing data.
export const PRICE_PER_MILLION = {
  gpt56Sol: { input: 5, output: 30 },
  mercury2: { input: 0.25, output: 0.75 }
};

function dollars(tokens, pricePerMillion) {
  return (tokens / 1_000_000) * pricePerMillion;
}

function round(value) {
  return Math.round(value * 10000) / 10000;
}

export function comparePipelineCosts({
  rawInputTokens,
  optimizedInputTokens,
  finalOutputTokens = 3000,
  mercuryOutputTokens = 1400
}) {
  const baseline = {
    inputTokens: rawInputTokens,
    outputTokens: finalOutputTokens,
    cost: dollars(rawInputTokens, PRICE_PER_MILLION.gpt56Sol.input) + dollars(finalOutputTokens, PRICE_PER_MILLION.gpt56Sol.output)
  };
  const diffusion = {
    inputTokens: rawInputTokens + optimizedInputTokens,
    outputTokens: mercuryOutputTokens,
    cost: dollars(rawInputTokens + optimizedInputTokens, PRICE_PER_MILLION.mercury2.input) + dollars(mercuryOutputTokens, PRICE_PER_MILLION.mercury2.output)
  };
  const gpt = {
    inputTokens: optimizedInputTokens + mercuryOutputTokens,
    outputTokens: finalOutputTokens,
    cost: dollars(optimizedInputTokens + mercuryOutputTokens, PRICE_PER_MILLION.gpt56Sol.input) + dollars(finalOutputTokens, PRICE_PER_MILLION.gpt56Sol.output)
  };
  const optimizedCost = diffusion.cost + gpt.cost;
  const savings = baseline.cost - optimizedCost;
  return {
    assumptions: { finalOutputTokens, mercuryOutputTokens, prices: PRICE_PER_MILLION },
    baseline: { ...baseline, cost: round(baseline.cost) },
    hybrid: { diffusion: { ...diffusion, cost: round(diffusion.cost) }, gpt: { ...gpt, cost: round(gpt.cost) }, totalCost: round(optimizedCost) },
    savings: { dollars: round(savings), percent: baseline.cost ? Math.round((savings / baseline.cost) * 100) : 0 }
  };
}

export function renderCostReport(comparison) {
  const { baseline, hybrid, savings, assumptions } = comparison;
  return `# VibeThrift forecast — not a billing receipt

## Same GPT-5.6 final answer, two context paths

| Path | Input tokens | Output tokens | Estimated total cost |
| --- | ---: | ---: | ---: |
| Raw GPT-5.6 Sol | ${baseline.inputTokens.toLocaleString()} | ${baseline.outputTokens.toLocaleString()} | $${baseline.cost.toFixed(4)} |
| Mercury 2 investigation (repo + evidence) | ${hybrid.diffusion.inputTokens.toLocaleString()} | ${hybrid.diffusion.outputTokens.toLocaleString()} | $${hybrid.diffusion.cost.toFixed(4)} |
| GPT-5.6 Sol (brief + Mercury memo) | ${hybrid.gpt.inputTokens.toLocaleString()} | ${hybrid.gpt.outputTokens.toLocaleString()} | $${hybrid.gpt.cost.toFixed(4)} |
| **VibeThrift total** | — | — | **$${hybrid.totalCost.toFixed(4)}** |

**Forecast savings: $${savings.dollars.toFixed(4)} (${savings.percent}%)**

Assumptions: GPT-5.6 Sol final output ${assumptions.finalOutputTokens.toLocaleString()} tokens; Mercury 2 brief ${assumptions.mercuryOutputTokens.toLocaleString()} tokens. Prices are list-price inputs to the model and exclude caching, provider discounts, retries, and network overhead. Actual mode will replace these fields with provider-reported usage.
`;
}
