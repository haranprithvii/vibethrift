const STOP_WORDS = new Set(["a", "an", "and", "are", "bug", "change", "fix", "for", "from", "in", "is", "it", "of", "on", "regression", "test", "tests", "the", "this", "to", "update", "with"]);

function termsFor(task) {
  return [...new Set(task.toLowerCase().match(/[a-z][a-z0-9_-]{2,}/g) ?? [])]
    .filter((term) => !STOP_WORDS.has(term));
}

function scoreFile(file, terms) {
  const haystack = `${file.path}\n${file.content}`.toLowerCase();
  const symbolText = file.symbols.map((symbol) => symbol.name.toLowerCase()).join(" ");
  let score = file.isTest ? 1.4 : 0;
  const matches = [];
  for (const term of terms) {
    const inPath = file.path.toLowerCase().includes(term);
    const inSymbol = symbolText.includes(term);
    const count = haystack.split(term).length - 1;
    if (count > 0) {
      score += Math.min(count, 6) + (inPath ? 5 : 0) + (inSymbol ? 3 : 0);
      matches.push(term);
    }
  }
  return { ...file, score, matches };
}

function excerpt(file, terms) {
  const index = file.lines.findIndex((line) => terms.some((term) => line.toLowerCase().includes(term)));
  const start = Math.max(0, index < 0 ? 0 : index - 8);
  const end = Math.min(file.lines.length, start + 46);
  const content = file.lines.slice(start, end).join("\n");
  return { startLine: start + 1, endLine: end, content, tokens: Math.max(1, Math.ceil(content.length / 4)) };
}

function reasonFor(file) {
  const labels = [];
  if (file.isTest) labels.push("test coverage");
  if (file.matches.length) labels.push(`matches: ${file.matches.join(", ")}`);
  if (file.symbols.length) labels.push(`${file.symbols.length} symbols indexed`);
  return labels.join(" · ") || "structural context";
}

function symbolReferences(repository, selected) {
  const names = [...new Set(selected.flatMap((item) => item.symbols?.map((symbol) => symbol.name) ?? []))].slice(0, 12);
  return names.map((name) => {
    const matcher = new RegExp(`\\b${name.replace(/[$]/g, "\\$")}\\b`, "g");
    const hits = [];
    for (const file of repository.files) {
      const lines = [];
      file.lines.forEach((line, index) => {
        if (matcher.test(line)) lines.push(index + 1);
        matcher.lastIndex = 0;
      });
      if (lines.length) hits.push({ path: file.path, lines });
    }
    return { name, files: hits, occurrences: hits.reduce((total, hit) => total + hit.lines.length, 0) };
  });
}

export function buildContextBrief({ task, repository, budget }) {
  const terms = termsFor(task);
  const ranked = repository.files
    .map((file) => scoreFile(file, terms))
    .filter((file) => file.score > 0)
    .sort((left, right) => right.score - left.score || left.tokens - right.tokens);

  const selected = [];
  let usedTokens = 0;
  for (const file of ranked) {
    const span = excerpt(file, terms);
    if (usedTokens + span.tokens > budget && selected.length > 0) continue;
    selected.push({ path: file.path, score: file.score, reason: reasonFor(file), symbols: file.symbols, ...span });
    usedTokens += span.tokens;
    if (usedTokens >= budget) break;
  }

  const savingsPercent = repository.rawTokens === 0 ? 0 : Math.max(0, Math.round((1 - usedTokens / repository.rawTokens) * 100));
  const confidence = selected.some((item) => item.reason.includes("test coverage")) && selected.length >= 2 ? "medium" : "low";
  const references = symbolReferences(repository, selected);
  const markdown = renderMarkdown({ task, repository, selected, references, usedTokens, budget, savingsPercent, confidence, terms });

  return {
    task,
    terms,
    budget,
    rawTokens: repository.rawTokens,
    usedTokens,
    savingsPercent,
    confidence,
    selected,
    references,
    markdown
  };
}

function renderMarkdown({ task, repository, selected, references, usedTokens, budget, savingsPercent, confidence, terms }) {
  const sources = selected.length
    ? selected.map((item) => `- \`${item.path}:${item.startLine}-${item.endLine}\` — ${item.reason}`).join("\n")
    : "- No relevant source spans were found. Broaden the task wording or add files manually.";
  const evidence = selected.length
    ? selected.map((item) => `\n### ${item.path}:${item.startLine}-${item.endLine}\n\n\`\`\`\n${item.content}\n\`\`\``).join("\n")
    : "";
  const referenceSummary = references.length
    ? references.map((reference) => `- \`${reference.name}\`: **${reference.occurrences} occurrence${reference.occurrences === 1 ? "" : "s"}** in ${reference.files.map((file) => `\`${file.path}:${file.lines.join(",")}\``).join(", ")}`).join("\n")
    : "- No exported symbols were indexed in the selected evidence.";

  return `# VibeThrift context brief

## Task

${task}

## Budget signal

- Repository scanned: **${repository.fileCount} files**, estimated **${repository.rawTokens.toLocaleString()} tokens**
- Selected context: **${usedTokens.toLocaleString()} / ${budget.toLocaleString()} tokens**
- Estimated context avoided: **${savingsPercent}%**
- Confidence: **${confidence}**
- Query signals: ${terms.length ? terms.map((term) => `\`${term}\``).join(", ") : "none"}

## Evidence selected

${sources}

## Repository-wide symbol check

${referenceSummary}

## Handoff for GPT-5.6

Implement the task using only the evidence below. Preserve existing public behavior outside the requested change. Before making assumptions, explicitly request a missing file or symbol. Add or update the relevant tests, then run the project test command and report the result.

${evidence}
`;
}
