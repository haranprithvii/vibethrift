const vscode = require("vscode");
const fs = require("node:fs/promises");
const path = require("node:path");
const { spawn } = require("node:child_process");

const SECRET_OPENAI = "vibethrift.openaiApiKey";
const SECRET_INCEPTION = "vibethrift.inceptionApiKey";
const RUNS_KEY = "vibethrift.runs";
const CHATS_KEY = "vibethrift.chats";
const PRICE = { mercury: { input: 0.25, output: 0.75 }, gpt: { input: 5, output: 30 } };
const FORECAST = { finalOutputTokens: 3000, mercuryMemoTokens: 1400 };
const CONTEXT_MODES = {
  cheap: { label: "Cheap", broadLimit: 35000, focusedBudget: 800, description: "Lowest spend; suitable for contained changes." },
  balanced: { label: "Balanced", broadLimit: 110000, focusedBudget: 1200, description: "Default balance of coverage and cost." },
  thorough: { label: "Thorough", broadLimit: 220000, focusedBudget: 2500, description: "More repository coverage for cross-cutting work." }
};
const EXTENSIONS = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".py", ".go", ".rs", ".java", ".rb", ".php", ".cs", ".sql", ".sh", ".md", ".json", ".yml", ".yaml"]);
const EXCLUDED = new Set([".git", ".next", ".vibethrift", "node_modules", "coverage", "dist", "build", ".turbo", ".cache"]);
const EXCLUDED_FILES = new Set(["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lockb", "composer.lock", "cargo.lock"]);
const STOP = new Set(["a", "an", "and", "are", "bug", "change", "fix", "for", "from", "in", "is", "it", "of", "on", "regression", "test", "tests", "the", "this", "to", "update", "with"]);

function tokens(text) { return Math.max(1, Math.ceil(text.length / 4)); }
function dollars(input, output, model) { return (input * PRICE[model].input + output * PRICE[model].output) / 1_000_000; }
function formatMoney(value) { return `$${value.toFixed(4)}`; }
function short(value, length = 58) { return value.length > length ? `${value.slice(0, length - 1)}…` : value; }

function forecastFor(repository, brief, conversationTokens = 0, broad = broadRepository(repository)) {
  const direct = dollars(broad.tokens + conversationTokens, FORECAST.finalOutputTokens, "gpt");
  const focusedTokens = brief.usedTokens + conversationTokens + FORECAST.mercuryMemoTokens;
  const hybrid = dollars(broad.tokens + brief.usedTokens, FORECAST.mercuryMemoTokens, "mercury") + dollars(focusedTokens, FORECAST.finalOutputTokens, "gpt");
  const savings = direct - hybrid;
  return {
    broadTokens: broad.tokens,
    focusedTokens,
    briefTokens: brief.usedTokens,
    conversationTokens,
    memoForecastTokens: FORECAST.mercuryMemoTokens,
    direct,
    hybrid,
    savings,
    savingsPercent: direct > 0 ? Math.round((savings / direct) * 100) : 0,
    recommended: savings > 0 ? "hybrid" : "direct"
  };
}

function boundedNumber(value, fallback, minimum, maximum) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= minimum && numeric <= maximum ? numeric : fallback;
}

function contextPolicy() {
  const config = vscode.workspace.getConfiguration("vibethrift");
  const modeId = String(config.get("contextMode", "balanced")).toLowerCase();
  const mode = CONTEXT_MODES[modeId] || CONTEXT_MODES.balanced;
  const broadOverride = boundedNumber(config.get("broadContextLimit", 0), 0, 0, 500000);
  const focusedOverride = boundedNumber(config.get("contextBudget", 0), 0, 0, 30000);
  return {
    id: CONTEXT_MODES[modeId] ? modeId : "balanced",
    label: mode.label,
    description: mode.description,
    broadLimit: broadOverride || mode.broadLimit,
    focusedBudget: focusedOverride || mode.focusedBudget,
    customBroad: Boolean(broadOverride),
    customFocused: Boolean(focusedOverride)
  };
}

async function walk(root, directory = root, output = []) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!EXCLUDED.has(entry.name)) await walk(root, path.join(directory, entry.name), output);
      continue;
    }
    const sensitiveName = /(^|[._-])(secret|credential|private[-_]?key|service[-_]?account)([._-]|$)/i.test(entry.name);
    if (entry.isFile() && EXTENSIONS.has(path.extname(entry.name).toLowerCase()) && !EXCLUDED_FILES.has(entry.name.toLowerCase()) && !sensitiveName) {
      output.push({ absolute: path.join(directory, entry.name), relative: path.relative(root, path.join(directory, entry.name)) });
    }
  }
  return output;
}

function symbols(lines) {
  const matcher = /(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|def|fn|func)\s+([A-Za-z_$][\w$]*)/;
  return lines.flatMap((line, index) => {
    const match = line.match(matcher);
    return match ? [{ name: match[1], line: index + 1 }] : [];
  });
}

async function scanWorkspace(root) {
  const discovered = await walk(root);
  const files = [];
  for (const item of discovered) {
    const content = await fs.readFile(item.absolute, "utf8").catch(() => null);
    if (content === null || content.includes("\0")) continue;
    const lines = content.split(/\r?\n/);
    files.push({ path: item.relative, content, lines, tokens: tokens(content), isTest: /(^|[./_-])(test|spec|__tests__)([./_-]|$)/i.test(item.relative), symbols: symbols(lines) });
  }
  return { root, files, fileCount: files.length, rawTokens: files.reduce((sum, file) => sum + file.tokens, 0) };
}

function termsFor(task) {
  return [...new Set((task.toLowerCase().match(/[a-z][a-z0-9_-]{2,}/g) || []).filter((term) => !STOP.has(term)))];
}

function briefFor(task, repository, budget) {
  const terms = termsFor(task);
  const ranked = repository.files.map((file) => {
    const haystack = `${file.path}\n${file.content}`.toLowerCase();
    const matched = terms.filter((term) => haystack.includes(term));
    const score = matched.reduce((total, term) => total + Math.min(6, haystack.split(term).length - 1) + (file.path.toLowerCase().includes(term) ? 5 : 0), file.isTest ? 1.4 : 0);
    return { file, matched, score };
  }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score || a.file.tokens - b.file.tokens);
  const selected = [];
  let usedTokens = 0;
  for (const item of ranked) {
    const index = item.file.lines.findIndex((line) => terms.some((term) => line.toLowerCase().includes(term)));
    const start = Math.max(0, (index < 0 ? 0 : index) - 8);
    const end = Math.min(item.file.lines.length, start + 46);
    const content = item.file.lines.slice(start, end).join("\n");
    const spanTokens = tokens(content);
    if (selected.length && usedTokens + spanTokens > budget) continue;
    selected.push({ path: item.file.path, startLine: start + 1, endLine: end, content, tokens: spanTokens, reason: `${item.file.isTest ? "test coverage · " : ""}matches: ${item.matched.join(", ") || "structural context"}`, symbols: item.file.symbols });
    usedTokens += spanTokens;
    if (usedTokens >= budget) break;
  }
  const names = [...new Set(selected.flatMap((item) => item.symbols.map((symbol) => symbol.name)))].slice(0, 12);
  const references = names.map((name) => ({ name, hits: repository.files.flatMap((file) => file.lines.flatMap((line, index) => new RegExp(`\\b${name.replace(/[$]/g, "\\$")}\\b`).test(line) ? [`${file.path}:${index + 1}`] : [])) }));
  const evidence = selected.map((item) => `### ${item.path}:${item.startLine}-${item.endLine}\n\n\`\`\`\n${item.content}\n\`\`\``).join("\n\n");
  const referenceText = references.map((reference) => `- ${reference.name}: ${reference.hits.join(", ") || "no indexed calls"}`).join("\n") || "- No exported symbols were indexed.";
  const markdown = `# VibeThrift evidence brief\n\n## Task\n${task}\n\n## Repository map\n- ${repository.fileCount} files / ${repository.rawTokens.toLocaleString()} estimated tokens\n- ${usedTokens.toLocaleString()} focused tokens (budget ${budget.toLocaleString()})\n\n## Selected evidence\n${selected.map((item) => `- ${item.path}:${item.startLine}-${item.endLine} — ${item.reason}`).join("\n") || "- No matching files."}\n\n## Repository-wide symbol check\n${referenceText}\n\n## Evidence\n${evidence}`;
  return { task, selected, usedTokens, rawTokens: repository.rawTokens, markdown };
}

function broadRepository(repository, { limit = CONTEXT_MODES.balanced.broadLimit, priorityPaths = [] } = {}) {
  const priority = new Set(priorityPaths);
  const orderedFiles = [...repository.files].sort((left, right) => {
    const priorityDelta = Number(priority.has(right.path)) - Number(priority.has(left.path));
    if (priorityDelta) return priorityDelta;
    const testDelta = Number(right.isTest) - Number(left.isTest);
    return testDelta || left.path.localeCompare(right.path);
  });
  let used = 0;
  const files = [];
  const includedPaths = [];
  let omittedFiles = 0;
  let omittedTokens = 0;
  for (const file of orderedFiles) {
    if (used + file.tokens > limit) {
      omittedFiles += 1;
      omittedTokens += file.tokens;
      continue;
    }
    used += file.tokens;
    includedPaths.push(file.path);
    files.push(`--- FILE: ${file.path} ---\n${file.content}\n--- END FILE ---`);
  }
  return { text: files.join("\n"), tokens: used, limit, includedFiles: files.length, omittedFiles, omittedTokens, truncated: omittedFiles > 0, priorityPaths: priority.size, prioritizedIncluded: includedPaths.filter((filePath) => priority.has(filePath)).length };
}

async function requestJson(url, apiKey, body) {
  let response;
  try {
    response = await fetch(url, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` }, body: JSON.stringify(body) });
  } catch (error) {
    throw new Error(`Could not reach ${new URL(url).host}. Check the connection and provider status.`);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error?.message || `Provider request failed (${response.status}).`);
  return data;
}

function outputText(data) {
  if (typeof data.output_text === "string" && data.output_text.trim()) return data.output_text;
  return (data.output || []).flatMap((item) => item.content || []).map((part) => part.text || "").join("\n").trim();
}

async function askMercury(apiKey, brief, broad) {
  const prompt = `You are VibeThrift's repository investigator. Review the broad repository material and deterministic evidence. Return a compact memo: root cause, affected symbols, test risks, and only context that blocks a safe patch. Cite exact file paths. Do not propose code.\n\n## Broad repository material (${broad.tokens} estimated tokens)\n${broad.text}\n\n## Deterministic evidence\n${brief.markdown}`;
  const data = await requestJson("https://api.inceptionlabs.ai/v1/chat/completions", apiKey, { model: "mercury-2", reasoning_effort: "medium", temperature: 0.2, messages: [{ role: "user", content: prompt }] });
  const text = data.choices?.[0]?.message?.content?.trim() || "";
  if (!text) throw new Error("Mercury 2 returned no investigator memo, so VibeThrift did not send an incomplete handoff to GPT-5.6.");
  return { provider: "Mercury 2", text, inputTokens: data.usage?.prompt_tokens || 0, outputTokens: data.usage?.completion_tokens || 0 };
}

function editSchemaPrompt(context) {
  return `${context}\n\nReturn ONLY valid JSON with this exact schema:\n{"summary":"short explanation","edits":[{"path":"relative/path","search":"exact current text","replace":"replacement text"}],"tests":["safe test command"]}\n\nRules: Use only supplied evidence and paths. Each search string must be unique in its file. Make minimal complete edits, including a regression test when appropriate. Never use markdown fences.`;
}

async function askGpt(apiKey, context) {
  const prompt = editSchemaPrompt(context);
  const data = await requestJson("https://api.openai.com/v1/responses", apiKey, { model: "gpt-5.6-sol", reasoning: { effort: "high" }, instructions: "You are VibeThrift's final coding agent. Produce evidence-backed, safely applicable workspace edits. Do not invent files, APIs, or test results.", input: prompt });
  const text = outputText(data);
  if (!text) throw new Error("GPT-5.6 returned no editable plan. No workspace changes were prepared.");
  return { provider: "GPT-5.6 Sol", text, inputTokens: data.usage?.input_tokens || 0, outputTokens: data.usage?.output_tokens || 0 };
}

function hybridContext(brief, memo, conversationMemory = "") {
  return `${conversationMemory}${brief.markdown}\n\n## Mercury 2 memo\n${memo}`;
}

function directContext(task, broad, conversationMemory = "") {
  return `${conversationMemory}# Coding task\n${task}\n\n## Broad repository material (${broad.tokens.toLocaleString()} estimated tokens)\n${broad.text}`;
}

function parsePlan(text) {
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  const cleaned = first >= 0 && last > first ? text.slice(first, last + 1) : text.replace(/^```json\s*/i, "").replace(/\s*```$/, "").trim();
  const plan = JSON.parse(cleaned);
  if (!Array.isArray(plan.edits) || !Array.isArray(plan.tests)) throw new Error("GPT-5.6 returned a plan without the expected edit list.");
  return plan;
}

async function prepareEdits(root, edits) {
  const prepared = [];
  for (const edit of edits) {
    if (!edit || typeof edit.path !== "string" || typeof edit.search !== "string" || typeof edit.replace !== "string") continue;
    const relative = path.normalize(edit.path);
    if (path.isAbsolute(relative) || relative.startsWith(`..${path.sep}`) || relative === "..") continue;
    const uri = vscode.Uri.file(path.join(root, relative));
    const document = await vscode.workspace.openTextDocument(uri).catch(() => null);
    if (!document) continue;
    const content = document.getText();
    const first = content.indexOf(edit.search);
    if (first < 0 || first !== content.lastIndexOf(edit.search)) continue;
    prepared.push({ edit, document, range: new vscode.Range(document.positionAt(first), document.positionAt(first + edit.search.length)) });
  }
  return prepared;
}

async function validatePreparedEdits(prepared) {
  for (const item of prepared) {
    const current = item.document.getText();
    const first = current.indexOf(item.edit.search);
    if (first < 0 || first !== current.lastIndexOf(item.edit.search)) return false;
  }
  return true;
}

function previewContent(prepared) {
  const previews = new Map();
  for (const item of prepared) {
    const key = item.document.uri.toString();
    if (!previews.has(key)) previews.set(key, { document: item.document, edits: [] });
    previews.get(key).edits.push(item);
  }
  return [...previews.values()].map(({ document, edits }) => {
    let content = document.getText();
    const replacements = edits.map((item) => ({ start: document.offsetAt(item.range.start), end: document.offsetAt(item.range.end), replace: item.edit.replace })).sort((a, b) => b.start - a.start);
    for (let index = 1; index < replacements.length; index += 1) {
      if (replacements[index - 1].start < replacements[index].end) throw new Error("VibeThrift rejected overlapping proposed edits.");
    }
    for (const replacement of replacements) content = `${content.slice(0, replacement.start)}${replacement.replace}${content.slice(replacement.end)}`;
    return { document, content };
  });
}

class PreviewProvider {
  constructor() { this.previews = new Map(); this.changed = new vscode.EventEmitter(); this.onDidChange = this.changed.event; }
  set(id, content) { this.previews.set(id, content); this.changed.fire(vscode.Uri.parse(`vibethrift-preview:${id}`)); }
  provideTextDocumentContent(uri) { return this.previews.get(uri.path.slice(1)) || ""; }
}

async function showDiffPreviews(previewProvider, prepared) {
  const previews = previewContent(prepared);
  for (const [index, preview] of previews.entries()) {
    const id = `${Date.now()}-${index}`;
    const right = vscode.Uri.parse(`vibethrift-preview:/${id}`);
    previewProvider.set(id, preview.content);
    await vscode.commands.executeCommand("vscode.diff", preview.document.uri, right, `VibeThrift preview: ${path.basename(preview.document.fileName)}`, { preview: false, preserveFocus: index < previews.length - 1 });
  }
  return previews.length;
}

class RunProvider {
  constructor(context) { this.context = context; this.changed = new vscode.EventEmitter(); this.onDidChangeTreeData = this.changed.event; }
  refresh() { this.changed.fire(); }
  getTreeItem(item) { return item; }
  getChildren(item) {
    const runs = this.context.workspaceState.get(RUNS_KEY, []);
    if (item) return item.children || [];
    return runs.map((run) => {
      const label = run.path === "direct" ? `${short(run.task)} · direct GPT-5.6` : `${short(run.task)} · ${run.savingsPercent}% forecast`;
      const parent = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.Collapsed);
      const mode = run.mode ? `${run.mode}${run.truncated ? " · capped" : ""}` : "saved run";
      parent.description = run.path === "direct" ? `${run.rawTokens.toLocaleString()} direct-context tok · ${mode}` : `${run.rawTokens.toLocaleString()} → ${run.focusedTokens.toLocaleString()} tok · ${mode}`;
      parent.tooltip = run.path === "direct"
        ? `${run.task}\nDirect GPT-5.6 baseline selected. VibeThrift forecast comparison: ${formatMoney(run.forecastSavings)} ${run.forecastSavings >= 0 ? "lower" : "higher"}.`
        : `${run.task}\nVibeThrift forecast: ${formatMoney(run.forecastSavings)} saved versus direct GPT-5.6.`;
      parent.children = run.calls.map((call) => {
        const child = new vscode.TreeItem(`${call.provider}: ${formatMoney(call.cost)}`, vscode.TreeItemCollapsibleState.None);
        child.description = `${call.inputTokens}/${call.outputTokens} tok`;
        child.tooltip = `${call.provider}\nProvider-reported: ${call.inputTokens} input / ${call.outputTokens} output\nList-price estimate: ${formatMoney(call.cost)}`;
        child.iconPath = new vscode.ThemeIcon("graph-line");
        return child;
      });
      parent.iconPath = new vscode.ThemeIcon("pulse");
      return parent;
    });
  }
}

async function configureKeys(context, { requireMercury = true } = {}) {
  const openai = await vscode.window.showInputBox({ prompt: "OpenAI API key for GPT-5.6 Sol", password: true, ignoreFocusOut: true });
  if (openai === undefined) return false;
  await context.secrets.store(SECRET_OPENAI, openai.trim());
  if (requireMercury) {
    const inception = await vscode.window.showInputBox({ prompt: "Inception API key for Mercury 2", password: true, ignoreFocusOut: true });
    if (inception === undefined) return false;
    await context.secrets.store(SECRET_INCEPTION, inception.trim());
  }
  vscode.window.showInformationMessage(requireMercury ? "VibeThrift provider keys saved securely by VS Code." : "OpenAI API key saved securely by VS Code.");
  return true;
}

async function providerKeys(context, { requireMercury = true } = {}) {
  let openai = await context.secrets.get(SECRET_OPENAI);
  let inception = requireMercury ? await context.secrets.get(SECRET_INCEPTION) : null;
  if (!openai || (requireMercury && !inception)) {
    const configured = await configureKeys(context, { requireMercury });
    if (!configured) return null;
    openai = await context.secrets.get(SECRET_OPENAI);
    inception = requireMercury ? await context.secrets.get(SECRET_INCEPTION) : null;
  }
  return { openai, inception };
}

async function providerKeyStatus(context) {
  return {
    openai: Boolean(await context.secrets.get(SECRET_OPENAI)),
    inception: Boolean(await context.secrets.get(SECRET_INCEPTION))
  };
}

async function clearProviderKeys(context) {
  const keys = await providerKeyStatus(context);
  if (!keys.openai && !keys.inception) {
    vscode.window.showInformationMessage("VibeThrift has no saved provider keys in this editor profile.");
    return false;
  }
  const choice = await vscode.window.showWarningMessage("Remove VibeThrift's saved OpenAI and Mercury provider keys from this editor profile? This cannot be undone.", { modal: true }, "Remove keys");
  if (choice !== "Remove keys") return false;
  await Promise.all([context.secrets.delete(SECRET_OPENAI), context.secrets.delete(SECRET_INCEPTION)]);
  vscode.window.showInformationMessage("VibeThrift provider keys were removed from VS Code SecretStorage.");
  return true;
}

async function manageKeys(context) {
  const keys = await providerKeyStatus(context);
  const picks = [
    { label: "Set or update provider keys", description: "Store OpenAI and Mercury 2 credentials in SecretStorage", value: "configure" }
  ];
  if (keys.openai || keys.inception) picks.push({ label: "Remove saved provider keys", description: "Delete both keys from this editor profile", value: "clear" });
  const choice = await vscode.window.showQuickPick(picks, { title: "VibeThrift provider keys", placeHolder: "Credentials are stored in VS Code/Cursor SecretStorage." });
  if (choice?.value === "configure") return configureKeys(context);
  if (choice?.value === "clear") return clearProviderKeys(context);
  return false;
}

async function showUsage(context) {
  const runs = context.workspaceState.get(RUNS_KEY, []);
  if (!runs.length) return vscode.window.showInformationMessage("VibeThrift has no saved provider calls in this workspace yet.");
  const picks = runs.flatMap((run) => run.calls.map((call) => ({ label: `${call.provider}  ${formatMoney(call.cost)}`, description: `${call.inputTokens} in / ${call.outputTokens} out`, detail: `${run.createdAt} · ${run.task}` })));
  await vscode.window.showQuickPick(picks, { title: "VibeThrift saved provider usage", placeHolder: "Actual tokens; list-price cost estimate" });
}

function createChat() {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return { id, title: "New workspace chat", createdAt: new Date().toLocaleString(), messages: [] };
}

function conversationMemory(chat, currentTask = "") {
  const allMessages = chat?.messages || [];
  const withoutCurrentTask = allMessages.at(-1)?.role === "user" && allMessages.at(-1)?.text === currentTask ? allMessages.slice(0, -1) : allMessages;
  const messages = withoutCurrentTask.slice(-6);
  if (!messages.length) return { markdown: "", tokens: 0 };
  const text = messages.map((message) => `- ${message.role === "user" ? "Developer" : "VibeThrift"}: ${String(message.text).replace(/\s+/g, " ").slice(0, 420)}`).join("\n");
  const markdown = `# Active VibeThrift chat memory\nUse this as bounded working memory for related follow-up tasks. Re-scan the current workspace and prefer current evidence if it conflicts.\n${text}\n\n`;
  return { markdown, tokens: tokens(markdown) };
}

async function createTaskSession(task, chat) {
  const workspace = vscode.workspace.workspaceFolders?.[0];
  if (!workspace) throw new Error("Open a folder or workspace before running VibeThrift.");
  const startedAt = Date.now();
  const repository = await scanWorkspace(workspace.uri.fsPath);
  const policy = contextPolicy();
  const brief = briefFor(task, repository, policy.focusedBudget);
  if (!brief.selected.length) throw new Error("No relevant source spans were found. Use more specific task language.");
  const broad = broadRepository(repository, { limit: policy.broadLimit, priorityPaths: brief.selected.map((item) => item.path) });
  const memory = conversationMemory(chat, task);
  return { task, workspace, repository, brief, broad, policy, chatMemory: memory.markdown, forecast: forecastFor(repository, brief, memory.tokens, broad), mapDurationMs: Date.now() - startedAt };
}

function preflightState(session, keys) {
  const broad = session.broad;
  return {
    phase: "preflight",
    task: session.task,
    forecast: session.forecast,
    policy: session.policy,
    keys,
    map: {
      fileCount: session.repository.fileCount,
      repositoryTokens: session.repository.rawTokens,
      broadTokens: session.forecast.broadTokens,
      broadLimit: broad.limit,
      includedFiles: broad.includedFiles,
      omittedFiles: broad.omittedFiles,
      omittedTokens: broad.omittedTokens,
      truncated: broad.truncated,
      focusedTokens: session.forecast.focusedTokens,
      briefTokens: session.forecast.briefTokens,
      conversationTokens: session.forecast.conversationTokens,
      memoForecastTokens: session.forecast.memoForecastTokens,
      selectedSpans: session.brief.selected.length,
      prioritizedFiles: broad.priorityPaths,
      prioritizedIncluded: broad.prioritizedIncluded,
      durationMs: session.mapDurationMs
    }
  };
}

async function executeTaskSession(context, session, pathChoice, report) {
  const keys = await providerKeys(context, { requireMercury: pathChoice === "hybrid" });
  if (!keys) return null;
  let mercury = null;
  let gpt;
  if (pathChoice === "hybrid") {
    report(`Mercury 2 is investigating ${session.forecast.broadTokens.toLocaleString()} repository-context tokens…`);
    mercury = await askMercury(keys.inception, session.brief, session.broad);
    report(`GPT-5.6 Sol is preparing safe edits from ${session.forecast.focusedTokens.toLocaleString()} focused-context tokens…`);
    gpt = await askGpt(keys.openai, hybridContext(session.brief, mercury.text, session.chatMemory));
  } else {
    report(`GPT-5.6 Sol is reading ${session.forecast.broadTokens.toLocaleString()} repository-context tokens directly…`);
    gpt = await askGpt(keys.openai, directContext(session.task, session.broad, session.chatMemory));
  }
  const plan = parsePlan(gpt.text);
  const prepared = await prepareEdits(session.workspace.uri.fsPath, plan.edits);
  const mercuryCost = mercury ? dollars(mercury.inputTokens, mercury.outputTokens, "mercury") : 0;
  const gptCost = dollars(gpt.inputTokens, gpt.outputTokens, "gpt");
  const calls = [...(mercury ? [{ provider: mercury.provider, inputTokens: mercury.inputTokens, outputTokens: mercury.outputTokens, cost: mercuryCost }] : []), { provider: gpt.provider, inputTokens: gpt.inputTokens, outputTokens: gpt.outputTokens, cost: gptCost }];
  const run = { createdAt: new Date().toLocaleString(), task: session.task, path: pathChoice, mode: session.policy.id, broadLimit: session.policy.broadLimit, truncated: session.broad.truncated, rawTokens: session.forecast.broadTokens, focusedTokens: session.forecast.focusedTokens, briefTokens: session.forecast.briefTokens, conversationTokens: session.forecast.conversationTokens, memoForecastTokens: session.forecast.memoForecastTokens, savingsPercent: session.forecast.savingsPercent, forecastSavings: session.forecast.savings, calls };
  const history = [run, ...context.workspaceState.get(RUNS_KEY, [])].slice(0, 40);
  await context.workspaceState.update(RUNS_KEY, history);
  return { plan, prepared, run, actualCost: mercuryCost + gptCost, inputTokens: (mercury?.inputTokens || 0) + gpt.inputTokens, gptInputTokens: gpt.inputTokens, gptOutputTokens: gpt.outputTokens };
}

async function applyPreparedEdits(prepared) {
  if (!await validatePreparedEdits(prepared)) throw new Error("The workspace changed after review. Run VibeThrift again so it can prepare a fresh diff.");
  const workspaceEdit = new vscode.WorkspaceEdit();
  for (const item of prepared) workspaceEdit.replace(item.document.uri, item.range, item.edit.replace);
  const applied = await vscode.workspace.applyEdit(workspaceEdit);
  if (!applied) throw new Error("VS Code did not apply the prepared workspace edits.");
  await Promise.all(prepared.map((item) => item.document.save()));
}

function parseSafeTestCommand(command) {
  if (typeof command !== "string" || !command.trim()) throw new Error("The agent did not suggest a test command.");
  const normalized = command.trim();
  if (normalized.length > 300 || /[;&|`$<>\n\r]/.test(normalized)) throw new Error("VibeThrift only runs a single, shell-free test command. Run this suggested command manually if you trust it.");
  const parts = normalized.split(/\s+/);
  const [executable, ...args] = parts;
  const packageManagers = new Set(["npm", "pnpm", "yarn", "bun"]);
  const allowed = {
    pytest: null,
    go: new Set(["test"]),
    cargo: new Set(["test"]),
    dotnet: new Set(["test"]),
    python: new Set(["-m"]),
    python3: new Set(["-m"])
  };
  const packageTest = packageManagers.has(executable) && (args[0] === "test" || (args[0] === "run" && /^test(?::[a-z0-9_-]+)?$/i.test(args[1] || "")));
  if (!(executable in allowed) || (packageManagers.has(executable) && !packageTest) || (allowed[executable] && !packageManagers.has(executable) && !allowed[executable].has(args[0])) || ((executable === "python" || executable === "python3") && args[1] !== "pytest")) {
    throw new Error("VibeThrift can run only an allowlisted test command (for example: npm test, pytest, go test, or cargo test). Run other commands manually after review.");
  }
  return { executable, args, display: normalized };
}

async function startSuggestedTest(workspace, plan) {
  const command = plan.tests[0];
  const safe = parseSafeTestCommand(command);
  const output = vscode.window.createOutputChannel("VibeThrift Tests");
  output.clear();
  output.appendLine(`$ ${safe.display}`);
  output.show(true);
  return new Promise((resolve) => {
    const child = spawn(safe.executable, safe.args, { cwd: workspace.uri.fsPath, shell: false });
    let captured = "";
    const append = (chunk) => {
      const text = String(chunk);
      output.append(text);
      if (captured.length < 12000) captured += text.slice(0, 12000 - captured.length);
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.on("error", (error) => resolve({ passed: false, command: safe.display, summary: `Could not start test command: ${error.message}`, output: captured }));
    child.on("close", (code) => resolve({ passed: code === 0, command: safe.display, summary: code === 0 ? "Tests passed." : `Tests failed with exit code ${code}.`, output: captured }));
  });
}

class VibeThriftChatProvider {
  constructor({ context, runProvider, status, previews }) {
    this.context = context;
    this.runProvider = runProvider;
    this.status = status;
    this.previews = previews;
    this.view = null;
    this.session = null;
    this.result = null;
    this.busy = false;
    this.latestState = { phase: "idle" };
    this.chatState = null;
    this.diffsReviewed = false;
  }

  resolveWebviewView(view) {
    this.view = view;
    view.webview.options = { enableScripts: true };
    view.webview.onDidReceiveMessage((message) => this.handleMessage(message));
    view.webview.html = this.html(view.webview);
    view.onDidDispose?.(() => { if (this.view === view) this.view = null; });
    void this.showIdle();
  }

  show() {
    return vscode.commands.executeCommand("workbench.view.extension.vibethrift");
  }

  post(state) {
    const withPolicy = state.policy ? state : { ...state, policy: contextPolicy() };
    const withChat = this.chatState ? { ...withPolicy, chat: this.chatForView() } : withPolicy;
    this.latestState = withChat;
    void this.view?.webview.postMessage({ type: "state", ...withChat });
  }

  async showIdle() {
    await this.ensureChats();
    this.post({ phase: "idle", keys: await providerKeyStatus(this.context), policy: contextPolicy() });
  }

  async ensureChats() {
    if (this.chatState) return;
    const saved = this.context.workspaceState.get(CHATS_KEY, null);
    if (saved && Array.isArray(saved.chats) && saved.chats.length && typeof saved.activeId === "string") {
      this.chatState = saved;
      return;
    }
    const chat = createChat();
    this.chatState = { activeId: chat.id, chats: [chat] };
    await this.saveChats();
  }

  activeChat() {
    const active = this.chatState.chats.find((chat) => chat.id === this.chatState.activeId);
    return active || this.chatState.chats[0];
  }

  chatForView() {
    const chat = this.activeChat();
    return { id: chat.id, title: chat.title, messages: chat.messages, recent: this.chatState.chats.map((item) => ({ id: item.id, title: item.title })) };
  }

  async saveChats() {
    await this.context.workspaceState.update(CHATS_KEY, this.chatState);
  }

  async appendChatMessage(role, text) {
    await this.ensureChats();
    const chat = this.activeChat();
    chat.messages = [...chat.messages, { role, text, at: new Date().toLocaleString() }].slice(-12);
    if (role === "user" && chat.title === "New workspace chat") chat.title = short(text, 42);
    await this.saveChats();
  }

  async newChat() {
    await this.ensureChats();
    const chat = createChat();
    this.chatState = { activeId: chat.id, chats: [chat, ...this.chatState.chats].slice(0, 8) };
    this.session = null;
    this.result = null;
    this.diffsReviewed = false;
    await this.saveChats();
    await this.showIdle();
  }

  async switchChat(id) {
    await this.ensureChats();
    if (!this.chatState.chats.some((chat) => chat.id === id)) return;
    this.chatState.activeId = id;
    this.session = null;
    this.result = null;
    this.diffsReviewed = false;
    await this.saveChats();
    await this.showIdle();
  }

  async handleMessage(message) {
    if (!message || typeof message.type !== "string" || this.busy) return;
    try {
      if (message.type === "ready") {
        if (this.latestState.phase === "idle") await this.showIdle();
        else this.post(this.latestState);
        return;
      }
      if (message.type === "configure") {
        await configureKeys(this.context);
        if (this.session && !this.result) {
          this.post(preflightState(this.session, await providerKeyStatus(this.context)));
        } else {
          await this.showIdle();
        }
        return;
      }
      if (message.type === "manageKeys") {
        await manageKeys(this.context);
        if (this.session && !this.result) {
          this.post(preflightState(this.session, await providerKeyStatus(this.context)));
        } else {
          await this.showIdle();
        }
        return;
      }
      if (message.type === "newChat") {
        await this.newChat();
        return;
      }
      if (message.type === "switchChat") {
        await this.switchChat(String(message.id || ""));
        return;
      }
      if (message.type === "setMode") {
        const mode = String(message.mode || "balanced").toLowerCase();
        if (!CONTEXT_MODES[mode]) throw new Error("Choose Cheap, Balanced, or Thorough context mode.");
        await vscode.workspace.getConfiguration("vibethrift").update("contextMode", mode, vscode.ConfigurationTarget.Workspace);
        this.session = null;
        this.result = null;
        this.diffsReviewed = false;
        await this.showIdle();
        return;
      }
      if (message.type === "task") await this.startTask(String(message.task || "").trim());
      if (message.type === "choose") await this.runPath(message.path === "direct" ? "direct" : "hybrid");
      if (message.type === "diff") await this.openDiffs();
      if (message.type === "apply") await this.apply();
      if (message.type === "test") await this.runTest();
      if (message.type === "continue") {
        this.session = null;
        this.result = null;
        await this.showIdle();
      }
      if (message.type === "discard") {
        await this.appendChatMessage("assistant", "Plan discarded without applying changes.");
        this.session = null;
        this.result = null;
        await this.showIdle();
      }
    } catch (error) {
      this.busy = false;
      this.post({ phase: "error", message: error.message || String(error), task: this.session?.task || "" });
    }
  }

  async startTask(task) {
    if (!task) throw new Error("Describe the coding task first.");
    await this.ensureChats();
    await this.appendChatMessage("user", task);
    this.diffsReviewed = false;
    this.busy = true;
    this.post({ phase: "mapping", task, message: "Mapping the local workspace. No provider call has been made." });
    this.session = await createTaskSession(task, this.activeChat());
    this.busy = false;
    this.post(preflightState(this.session, await providerKeyStatus(this.context)));
  }

  async runPath(pathChoice) {
    if (!this.session) throw new Error("Start with a coding task.");
    this.busy = true;
    this.post({ phase: "working", task: this.session.task, message: "Preparing provider calls…" });
    this.result = await executeTaskSession(this.context, this.session, pathChoice, (message) => this.post({ phase: "working", task: this.session.task, message }));
    if (!this.result) {
      this.busy = false;
      this.post(preflightState(this.session, await providerKeyStatus(this.context)));
      return;
    }
    this.runProvider.refresh();
    this.status.text = `$(pulse) VibeThrift ${formatMoney(this.result.actualCost)} · ${this.result.inputTokens} in`;
    this.status.tooltip = "Provider-reported tokens; list-price estimate. Click to view saved calls.";
    this.status.show();
    this.busy = false;
    this.post({
      phase: "review",
      task: this.session.task,
      summary: this.result.plan.summary || "The agent returned a safe edit plan.",
      safeEdits: this.result.prepared.length,
      proposedEdits: this.result.plan.edits.length,
      files: [...new Set(this.result.prepared.map((item) => item.edit.path))],
      test: this.result.plan.tests[0] || "No test command suggested.",
      actualCost: this.result.actualCost,
      calls: this.result.run.calls,
      path: this.result.run.path,
      rawTokens: this.session.forecast.broadTokens,
      focusedTokens: this.session.forecast.focusedTokens,
      briefTokens: this.session.forecast.briefTokens,
      conversationTokens: this.session.forecast.conversationTokens,
      memoForecastTokens: this.session.forecast.memoForecastTokens,
      gptInputTokens: this.result.gptInputTokens,
      gptOutputTokens: this.result.gptOutputTokens,
      diffReviewed: false
    });
  }

  async openDiffs() {
    if (!this.result?.prepared.length) throw new Error("There are no safely matchable edits to preview.");
    const count = await showDiffPreviews(this.previews, this.result.prepared);
    this.diffsReviewed = count > 0;
    this.post({ phase: "review", task: this.session.task, summary: this.result.plan.summary || "The agent returned a safe edit plan.", safeEdits: this.result.prepared.length, proposedEdits: this.result.plan.edits.length, files: [...new Set(this.result.prepared.map((item) => item.edit.path))], test: this.result.plan.tests[0] || "No test command suggested.", actualCost: this.result.actualCost, calls: this.result.run.calls, path: this.result.run.path, rawTokens: this.session.forecast.broadTokens, focusedTokens: this.session.forecast.focusedTokens, briefTokens: this.session.forecast.briefTokens, conversationTokens: this.session.forecast.conversationTokens, memoForecastTokens: this.session.forecast.memoForecastTokens, gptInputTokens: this.result.gptInputTokens, gptOutputTokens: this.result.gptOutputTokens, diffReviewed: this.diffsReviewed, diffOpened: `${count} pinned native diff tab${count === 1 ? "" : "s"} opened in this window. Review each tab before applying.` });
  }

  async apply() {
    if (!this.result?.prepared.length) throw new Error("There are no safely matchable edits to apply.");
    if (!this.diffsReviewed) throw new Error("Open the native diffs before applying. VibeThrift requires a review step for every patch.");
    this.busy = true;
    this.post({ phase: "applying", task: this.session.task, message: "Applying only the exact-match edits you approved…" });
    await applyPreparedEdits(this.result.prepared);
    const testStarted = this.result.plan.tests[0] && vscode.workspace.getConfiguration("vibethrift").get("runTestsAfterApply", false);
    const testResult = testStarted ? await this.runSuggestedTest() : null;
    await this.appendChatMessage("assistant", `Applied ${this.result.prepared.length} verified edit(s) to ${[...new Set(this.result.prepared.map((item) => item.edit.path))].join(", ")}. GPT-5.6 provider usage: ${this.result.gptInputTokens} input / ${this.result.gptOutputTokens} output tokens.`);
    this.busy = false;
    this.post({ phase: "complete", task: this.session.task, safeEdits: this.result.prepared.length, test: this.result.plan.tests[0] || "", actualCost: this.result.actualCost, calls: this.result.run.calls, gptInputTokens: this.result.gptInputTokens, gptOutputTokens: this.result.gptOutputTokens, testStarted, testResult, hideLastHistory: true });
  }

  async runTest() {
    if (!this.result) throw new Error("Run a task before starting its suggested test.");
    this.busy = true;
    this.post({ phase: "testing", task: this.session.task, message: "Running the allowlisted test command locally…" });
    const testResult = await this.runSuggestedTest();
    this.busy = false;
    this.post({ phase: "complete", task: this.session.task, safeEdits: this.result.prepared.length, test: this.result.plan.tests[0] || "", actualCost: this.result.actualCost, calls: this.result.run.calls, gptInputTokens: this.result.gptInputTokens, gptOutputTokens: this.result.gptOutputTokens, testStarted: true, testResult, hideLastHistory: true });
  }

  async runSuggestedTest() {
    return startSuggestedTest(this.session.workspace, this.result.plan);
  }

  html(webview) {
    const nonce = `${Date.now()}${Math.random().toString(36).slice(2)}`;
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
  <title>VibeThrift Chat</title>
  <style>
    body { color: var(--vscode-foreground); background: var(--vscode-sideBar-background); font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); margin: 0; }
    main { display: flex; flex-direction: column; gap: 12px; padding: 12px; }
    #thread { display: flex; flex-direction: column; gap: 10px; }
    .message { border: 1px solid var(--vscode-widget-border); border-radius: 8px; padding: 10px; white-space: pre-wrap; line-height: 1.45; }
    .assistant { background: var(--vscode-editorWidget-background); }
    .user { background: var(--vscode-textBlockQuote-background); border-color: var(--vscode-textBlockQuote-border); }
    .label { color: var(--vscode-descriptionForeground); display: block; font-size: 11px; margin-bottom: 4px; text-transform: uppercase; }
    .muted { color: var(--vscode-descriptionForeground); }
    .error { color: var(--vscode-errorForeground); }
    .choices, .actions { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
    button { background: var(--vscode-button-background); border: 0; border-radius: 5px; color: var(--vscode-button-foreground); cursor: pointer; font: inherit; padding: 8px 10px; text-align: left; white-space: pre-line; }
    button:hover { background: var(--vscode-button-hoverBackground); }
    button.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
    button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
    button:disabled { cursor: default; opacity: .55; }
    select { background: var(--vscode-dropdown-background); border: 1px solid var(--vscode-dropdown-border); border-radius: 5px; color: var(--vscode-dropdown-foreground); font: inherit; min-width: 0; padding: 6px; width: 100%; }
    textarea { background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border); border-radius: 6px; box-sizing: border-box; color: var(--vscode-input-foreground); font: inherit; min-height: 82px; padding: 8px; resize: vertical; width: 100%; }
    .composer { border-top: 1px solid var(--vscode-widget-border); display: flex; flex-direction: column; gap: 8px; padding-top: 12px; }
    .composer-row, .chat-row { display: flex; gap: 8px; }
    .composer-row button { flex: 1; text-align: center; }
    .chat-row select { flex: 1; width: auto; }
    .chat-row button { flex: 0 0 auto; text-align: center; white-space: nowrap; }
    .composer-row button.icon-button { flex: 0 0 36px; font-size: 18px; line-height: 1; padding: 6px; text-align: center; }
    .cost { color: var(--vscode-testing-iconPassed); font-weight: 600; }
    .warning { border-left: 3px solid var(--vscode-editorWarning-foreground); color: var(--vscode-editorWarning-foreground); padding-left: 8px; }
    .passed { color: var(--vscode-testing-iconPassed); font-weight: 600; }
    .failed { color: var(--vscode-testing-iconFailed); font-weight: 600; }
    .onboarding { display: flex; flex-direction: column; gap: 9px; }
    .setup-heading { font-size: 15px; font-weight: 600; }
    .setup-copy { line-height: 1.45; }
    .setup-status { border-bottom: 1px solid var(--vscode-widget-border); border-top: 1px solid var(--vscode-widget-border); display: flex; flex-direction: column; gap: 5px; padding: 8px 0; }
    .setup-row { align-items: center; display: flex; gap: 8px; justify-content: space-between; }
    .setup-row > span:first-child { color: var(--vscode-descriptionForeground); }
    .setup-ready { color: var(--vscode-testing-iconPassed); font-weight: 600; }
    .setup-needed { color: var(--vscode-editorWarning-foreground); font-weight: 600; }
    .setup-meta { color: var(--vscode-descriptionForeground); font-size: 12px; line-height: 1.4; }
    ul { margin: 8px 0 0; padding-left: 20px; }
  </style>
</head>
<body>
  <main>
    <section id="thread" aria-live="polite">
      <article class="message assistant"><span class="label">VibeThrift</span><div>Connecting secure setup…</div></article>
    </section>
    <section class="composer" aria-label="VibeThrift task composer">
      <label class="label" for="chat-select">Recent chats</label>
      <div class="chat-row">
        <select id="chat-select" aria-label="Active VibeThrift chat" title="Switch to a saved workspace chat"></select>
        <button id="new-chat" class="secondary" type="button" title="Start a new chat without prior working memory">New chat</button>
      </div>
      <label class="label" for="context-mode">Context mode</label>
      <select id="context-mode" aria-label="VibeThrift context mode" title="Choose the cost-versus-coverage context preset">
        <option value="cheap">Cheap — lower cost</option>
        <option value="balanced">Balanced — recommended</option>
        <option value="thorough">Thorough — more coverage</option>
      </select>
      <label class="label" for="task">Coding task</label>
      <textarea id="task" placeholder="Fix coupon removal so totals recalculate and update the regression test" title="Describe the coding task. Press Command/Ctrl+Enter to map context."></textarea>
      <div class="composer-row">
        <button id="send" type="button" title="Scan the workspace locally and compare direct GPT-5.6 with the Mercury-plus-focused-GPT route">Map context & forecast</button>
        <button id="keys" class="secondary icon-button" type="button" aria-label="Manage provider keys" title="Configure or remove provider keys">⚙</button>
      </div>
    </section>
  </main>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const thread = document.getElementById('thread');
    const task = document.getElementById('task');
    const send = document.getElementById('send');
    const keys = document.getElementById('keys');
    const chatSelect = document.getElementById('chat-select');
    const newChat = document.getElementById('new-chat');
    const contextMode = document.getElementById('context-mode');
    const money = (value) => '$' + Number(value || 0).toFixed(4);
    const make = (tag, text, className) => { const node = document.createElement(tag); if (text) node.textContent = text; if (className) node.className = className; return node; };
    const message = (role, text) => { const box = make('article', '', 'message ' + role); box.append(make('span', role === 'user' ? 'You' : 'VibeThrift', 'label')); box.append(make('div', text)); thread.append(box); return box; };
    const button = (label, callback, secondary = false, disabled = false, hint = '') => { const node = make('button', label, secondary ? 'secondary' : ''); const tooltip = hint || label.replace(/\\n+/g, ' · '); node.type = 'button'; node.disabled = disabled; node.title = tooltip; node.setAttribute('aria-label', tooltip); node.addEventListener('click', callback); return node; };
    const actions = (box) => { const node = make('div', '', 'actions'); box.append(node); return node; };
    const keySummary = (keys) => 'GPT-5.6 key: ' + (keys && keys.openai ? 'ready' : 'needed') + ' · Mercury 2 key: ' + (keys && keys.inception ? 'ready' : 'needed');
    const renderChatPicker = (chat) => {
      chatSelect.replaceChildren();
      const chats = (chat && chat.recent) || [];
      if (!chats.length) chatSelect.append(new Option('New workspace chat', ''));
      chats.forEach((item) => chatSelect.append(new Option(item.title, item.id, false, item.id === chat.id)));
    };
    const renderPolicy = (policy) => {
      if (!policy) return;
      contextMode.value = policy.id || 'balanced';
      contextMode.title = policy.label + ': ' + policy.description + ' Broad cap: ' + Number(policy.broadLimit || 0).toLocaleString() + ' tokens; focused budget: ' + Number(policy.focusedBudget || 0).toLocaleString() + ' tokens.';
    };
    const render = (state) => {
      thread.replaceChildren();
      renderChatPicker(state.chat);
      renderPolicy(state.policy);
      const history = (state.chat && state.chat.messages) || [];
      const visibleHistory = state.hideLastHistory ? history.slice(0, -1) : history;
      visibleHistory.forEach((item) => message(item.role === 'user' ? 'user' : 'assistant', item.text));
      if (state.phase === 'idle') {
        const box = message('assistant', '');
        box.classList.add('onboarding');
        box.lastChild.remove();
        const keys = state.keys || {};
        box.append(make('div', keys.openai && keys.inception ? 'Ready to map your next change' : 'Connect your coding models', 'setup-heading'));
        box.append(make('div', 'Your workspace stays local until you choose a route. Provider keys are stored in editor SecretStorage, never in project files.', 'setup-copy'));
        const status = make('div', '', 'setup-status');
        const addStatus = (label, ready) => { const row = make('div', '', 'setup-row'); row.append(make('span', label)); row.append(make('span', ready ? '● Ready' : '○ Needed', ready ? 'setup-ready' : 'setup-needed')); status.append(row); };
        addStatus('GPT-5.6 / OpenAI', Boolean(keys.openai));
        addStatus('Mercury 2 / Inception', Boolean(keys.inception));
        box.append(status);
        if (state.policy) box.append(make('div', state.policy.label + ' mode · ' + state.policy.broadLimit.toLocaleString() + ' broad tokens · ' + state.policy.focusedBudget.toLocaleString() + ' focused tokens', 'setup-meta'));
        if (state.chat) box.append(make('div', 'Active chat: ' + state.chat.title + ' · New chat starts clean.', 'setup-meta'));
        if (!state.keys || !state.keys.openai || !state.keys.inception) actions(box).append(button('Set up OpenAI + Mercury 2 keys', () => vscode.postMessage({ type: 'configure' }), false, false, 'Save or update provider API keys in Cursor or VS Code SecretStorage.'));
        else actions(box).append(button('Manage provider keys', () => vscode.postMessage({ type: 'manageKeys' }), true, false, 'Set, rotate, or permanently remove the provider keys stored in SecretStorage.'));
        return;
      }
      if (state.phase === 'mapping' || state.phase === 'working' || state.phase === 'applying' || state.phase === 'testing') {
        message('assistant', state.message || 'Working…');
        return;
      }
      if (state.phase === 'preflight') {
        const box = message('assistant', 'Context map is ready. Choose a path before any provider call. The figures are a list-price forecast, not a billing receipt.');
        const f = state.forecast;
        if (state.map) {
          box.append(make('div', (state.policy ? state.policy.label + ' mode · ' : '') + 'Local map: ' + state.map.fileCount.toLocaleString() + ' files · ' + state.map.repositoryTokens.toLocaleString() + ' estimated workspace tokens scanned · ' + state.map.broadTokens.toLocaleString() + ' tokens in broad provider context · ' + state.map.selectedSpans + ' focused evidence span(s) + ' + state.map.conversationTokens + ' chat-memory tokens in ' + state.map.durationMs + ' ms. ' + state.map.prioritizedIncluded + '/' + state.map.prioritizedFiles + ' task-relevant file(s) fit in broad context before other files. The hybrid GPT forecast also includes a ' + state.map.memoForecastTokens + '-token Mercury memo. No provider request has been made.', 'muted'));
          if (state.map.truncated) box.append(make('div', 'Context limit reached: ' + state.map.omittedFiles.toLocaleString() + ' file(s) / about ' + state.map.omittedTokens.toLocaleString() + ' tokens were omitted from the ' + state.map.broadLimit.toLocaleString() + '-token broad-context limit. The forecast covers only the context that will be sent.', 'warning'));
        }
        const keys = state.keys || {};
        const hybridReady = keys.openai && keys.inception;
        const directReady = keys.openai;
        const list = actions(box);
        box.append(make('div', keySummary(keys), 'muted'));
        const hybridText = (hybridReady ? 'Use VibeThrift' : 'Set up keys, then use VibeThrift') + ' — ' + money(f.hybrid) + '\\nMercury 2 + focused GPT-5.6\\n' + f.broadTokens.toLocaleString() + ' → ' + f.focusedTokens.toLocaleString() + ' GPT context\\n' + (f.recommended === 'hybrid' ? 'Recommended: ' + money(f.savings) + ' (' + f.savingsPercent + '%) lower forecast.' : 'Not recommended: ' + money(-f.savings) + ' higher forecast.');
        const directText = (directReady ? 'Use direct GPT-5.6' : 'Set up OpenAI key, then use direct GPT-5.6') + ' — ' + money(f.direct) + '\\nOne GPT-5.6 call with ' + f.broadTokens.toLocaleString() + ' repository-context tokens\\n' + (f.recommended === 'direct' ? 'Recommended for this task.' : 'Higher forecast for this task.');
        list.append(button(hybridText, () => vscode.postMessage(hybridReady ? { type: 'choose', path: 'hybrid' } : { type: 'configure' }), f.recommended !== 'hybrid', false, hybridReady ? 'Run Mercury 2 to investigate broad context, then send the focused brief and memo to GPT-5.6.' : 'Set up both provider keys before running the Mercury-plus-GPT route.'));
        list.append(button(directText, () => vscode.postMessage(directReady ? { type: 'choose', path: 'direct' } : { type: 'configure' }), f.recommended !== 'direct', false, directReady ? 'Send the selected broad context directly to GPT-5.6 without a Mercury investigation step.' : 'Set up an OpenAI API key before running the direct GPT-5.6 route.'));
        return;
      }
      if (state.phase === 'review') {
        const box = message('assistant', state.summary);
        box.append(make('div', state.safeEdits + '/' + state.proposedEdits + ' proposed edit(s) are exact-match safe. Provider usage: ' + money(state.actualCost) + '.', 'muted'));
        const contextProof = state.path === 'hybrid'
          ? 'GPT-5.6 focused-context forecast: ' + state.focusedTokens.toLocaleString() + ' tokens (' + state.briefTokens.toLocaleString() + ' evidence + ' + state.conversationTokens + ' chat memory + ' + state.memoForecastTokens + ' Mercury memo), versus ' + state.rawTokens.toLocaleString() + ' broad-context baseline tokens. Provider reported: ' + state.gptInputTokens + ' input / ' + state.gptOutputTokens + ' output tokens.'
          : 'Direct GPT-5.6 path selected: provider reported ' + state.gptInputTokens + ' input / ' + state.gptOutputTokens + ' output tokens.';
        box.append(make('div', contextProof, 'cost'));
        if (state.files && state.files.length) { const files = make('ul'); state.files.forEach((file) => files.append(make('li', file))); box.append(files); }
        box.append(make('div', 'Suggested test: ' + state.test, 'muted'));
        if (state.diffOpened) box.append(make('div', state.diffOpened, 'cost'));
        const list = actions(box);
        list.append(button(state.diffReviewed ? 'Reopen native diffs in this window' : 'Open native diffs before applying', () => vscode.postMessage({ type: 'diff' }), true, false, 'Open a pinned native diff for every verified file change.'));
        list.append(button(state.diffReviewed ? 'Apply ' + state.safeEdits + ' verified edit(s)' : 'Review native diffs to unlock Apply', () => vscode.postMessage({ type: 'apply' }), false, !state.diffReviewed, state.diffReviewed ? 'Apply only the exact-match edits shown in the reviewed native diffs. This makes no new model call.' : 'Open the native diffs first; Apply is intentionally locked until review.'));
        list.append(button('Discard this plan', () => vscode.postMessage({ type: 'discard' }), true, false, 'Discard this proposed patch without changing workspace files.'));
        return;
      }
      if (state.phase === 'complete') {
        const box = message('assistant', state.safeEdits + ' verified edit(s) were applied. This applied the already-generated patch and made zero new model calls. Actual provider usage is saved in VibeThrift Runs: ' + money(state.actualCost) + ' estimated from provider-reported tokens.');
        const list = actions(box);
        if (state.testResult) box.append(make('div', state.testResult.summary + ' (' + state.testResult.command + ')', state.testResult.passed ? 'passed' : 'failed'));
        if (state.test) list.append(button(state.testResult ? 'Run suggested test again: ' + state.test : 'Run suggested test: ' + state.test, () => vscode.postMessage({ type: 'test' }), false, false, 'Run this single allowlisted test command locally and show its pass/fail result in chat.'));
        list.append(button('Continue this chat', () => vscode.postMessage({ type: 'continue' }), true, false, 'Keep this chat’s bounded working memory for a related follow-up task.'));
        return;
      }
      const box = message('assistant', state.message || 'Something went wrong.');
      box.lastChild.classList.add('error');
      actions(box).append(button('Continue this chat', () => vscode.postMessage({ type: 'continue' }), true, false, 'Return to the task composer and retain this chat’s bounded working memory.'));
    };
    send.addEventListener('click', () => vscode.postMessage({ type: 'task', task: task.value }));
    task.addEventListener('keydown', (event) => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); send.click(); } });
    keys.addEventListener('click', () => vscode.postMessage({ type: 'manageKeys' }));
    newChat.addEventListener('click', () => vscode.postMessage({ type: 'newChat' }));
    chatSelect.addEventListener('change', () => { if (chatSelect.value) vscode.postMessage({ type: 'switchChat', id: chatSelect.value }); });
    contextMode.addEventListener('change', () => vscode.postMessage({ type: 'setMode', mode: contextMode.value }));
    window.addEventListener('message', (event) => render(event.data));
    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
  }
}

function activate(context) {
  const provider = new RunProvider(context);
  const previews = new PreviewProvider();
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  status.name = "VibeThrift usage";
  status.command = "vibethrift.showUsage";
  const chat = new VibeThriftChatProvider({ context, runProvider: provider, status, previews });
  context.subscriptions.push(
    status,
    vscode.window.registerTreeDataProvider("vibethrift.runs", provider),
    vscode.workspace.registerTextDocumentContentProvider("vibethrift-preview", previews),
    vscode.window.registerWebviewViewProvider("vibethrift.chat", chat, { webviewOptions: { retainContextWhenHidden: true } })
  );

  context.subscriptions.push(vscode.commands.registerCommand("vibethrift.openChat", () => chat.show()));
  context.subscriptions.push(vscode.commands.registerCommand("vibethrift.runTask", () => chat.show()));
  context.subscriptions.push(vscode.commands.registerCommand("vibethrift.configureKeys", () => configureKeys(context)));
  context.subscriptions.push(vscode.commands.registerCommand("vibethrift.clearProviderKeys", () => clearProviderKeys(context)));
  context.subscriptions.push(vscode.commands.registerCommand("vibethrift.showUsage", () => showUsage(context)));
  context.subscriptions.push(vscode.commands.registerCommand("vibethrift.clearUsage", async () => {
    const choice = await vscode.window.showWarningMessage("Clear VibeThrift's saved workspace usage history?", { modal: true }, "Clear history");
    if (choice === "Clear history") { await context.workspaceState.update(RUNS_KEY, []); provider.refresh(); status.hide(); }
  }));
}

function deactivate() {}
module.exports = { activate, deactivate };
