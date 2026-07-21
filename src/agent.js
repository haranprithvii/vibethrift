import { askGpt56, askMercury } from "./providers.js";

export const DEFAULT_BROAD_CONTEXT_LIMIT = 110_000;

/**
 * Build the bounded corpus sent to the investigator.
 *
 * The focused brief is sent separately, so files that do not fit here are not
 * silently represented as reviewed. Keeping the omission notice in the prompt
 * prevents the investigator from over-claiming coverage.
 */
export function buildBroadRepositoryContext(repository, maxTokens = DEFAULT_BROAD_CONTEXT_LIMIT) {
  if (!repository?.files?.length) {
    return "No broad repository context was supplied.";
  }

  const files = [];
  let usedTokens = 0;
  let omittedFiles = 0;
  let omittedTokens = 0;

  for (const file of repository.files) {
    if (usedTokens + file.tokens > maxTokens) {
      omittedFiles += 1;
      omittedTokens += file.tokens;
      continue;
    }
    files.push(`\n--- FILE: ${file.path} ---\n${file.content}\n--- END FILE ---`);
    usedTokens += file.tokens;
  }

  const omissionNotice = omittedFiles
    ? ` The corpus was capped at ${maxTokens.toLocaleString()} estimated tokens; ${omittedFiles.toLocaleString()} file${omittedFiles === 1 ? " was" : "s were"} omitted (${omittedTokens.toLocaleString()} estimated tokens). Do not claim to have inspected omitted files.`
    : "";

  return `Repository material provided to Mercury: ${usedTokens.toLocaleString()} estimated tokens.${omissionNotice}\n${files.join("\n")}`;
}

export function buildDiffusionPrompt(brief, repository) {
  return `You are VibeThrift's fast repository investigator. Review the broad repository material and the deterministic evidence brief. Return a compact implementation memo with: likely root cause, affected symbols, test risks, and only the missing context that would block a safe patch. Cite exact file paths. Do not propose code yet.\n\n## Broad repository material\n${buildBroadRepositoryContext(repository)}\n\n## Deterministic evidence brief\n${brief.markdown}`;
}

export function buildGptPrompt(brief, diffusionMemo) {
  return `${brief.markdown}\n\n## Diffusion investigator memo\n\n${diffusionMemo}\n\n## Your assignment\nCreate a concise, implementation-ready plan. Treat the repository-wide symbol check as exhaustive for the indexed repository files; do not request more caller context for a listed symbol unless a concrete unresolved dependency remains. State the exact files and symbols to change, test cases to add or update, and any genuinely missing context. Do not claim code was changed or tests were run.`;
}

export async function runHybridAgent({ brief, repository, askDiffusion = askMercury, askFinal = askGpt56 }) {
  const diffusion = await askDiffusion({ prompt: buildDiffusionPrompt(brief, repository) });
  const final = await askFinal({ prompt: buildGptPrompt(brief, diffusion.text) });
  return { diffusion, final };
}
