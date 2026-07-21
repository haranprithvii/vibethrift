import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runHybridAgent } from "./agent.js";
import { buildContextBrief } from "./context.js";
import { comparePipelineCosts } from "./costs.js";
import { listDemos } from "./demos.js";
import { repositoryFromFiles, scanRepository } from "./repo.js";
import { writeRun } from "./run-store.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const dashboardPath = path.join(here, "..", "public", "index.html");
const MAX_BODY_BYTES = 12 * 1024 * 1024;

function dashboardError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function numberWithin(value, { fallback, min, max }) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}

function summarizeBrief(brief) {
  return {
    task: brief.task,
    budget: brief.budget,
    rawTokens: brief.rawTokens,
    usedTokens: brief.usedTokens,
    savingsPercent: brief.savingsPercent,
    confidence: brief.confidence,
    terms: brief.terms,
    selected: brief.selected.map(({ path: filePath, startLine, endLine, reason, tokens, score, symbols }) => ({
      path: filePath, startLine, endLine, reason, tokens, score, symbols
    })),
    references: brief.references,
    markdown: brief.markdown
  };
}

export async function analyzeRepository({ repository, task, budget, persist = false }) {
  const normalizedTask = String(task ?? "").trim();
  if (!normalizedTask) throw dashboardError("Describe the coding task before scanning.");
  if (normalizedTask.length > 2_000) throw dashboardError("Keep the task under 2,000 characters.");

  const normalizedBudget = numberWithin(budget, { fallback: 1_000, min: 100, max: 30_000 });
  const brief = buildContextBrief({ task: normalizedTask, repository, budget: normalizedBudget });
  const comparison = comparePipelineCosts({ rawInputTokens: repository.rawTokens, optimizedInputTokens: brief.usedTokens });
  const run = persist ? await writeRun({ root: repository.root, repository, brief }) : null;

  return {
    repository: { root: repository.root, fileCount: repository.fileCount, rawTokens: repository.rawTokens, scannedAt: repository.scannedAt },
    brief: summarizeBrief(brief),
    comparison,
    run
  };
}

export async function analyzeWorkspace({ root, task, budget, persist = true }) {
  const repository = await scanRepository(path.resolve(root ?? ""));
  return analyzeRepository({ repository, task, budget, persist });
}

async function repositoryForPayload(payload, fallbackRoot) {
  if (payload.folder) {
    const name = String(payload.folder.name ?? "selected folder").replace(/[\r\n]/g, " ").slice(0, 160);
    const repository = repositoryFromFiles({ root: `Browser folder: ${name}`, files: payload.folder.files });
    if (!repository.fileCount) throw dashboardError("That folder did not contain supported text source files.");
    return { repository, persist: false };
  }
  const repository = await scanRepository(path.resolve(payload.path || fallbackRoot));
  return { repository, persist: true };
}

async function loadRuns(root) {
  const base = path.join(root, ".vibethrift", "runs");
  const directories = await fs.readdir(base, { withFileTypes: true }).catch(() => []);
  const runs = await Promise.all(directories.filter((entry) => entry.isDirectory()).map(async (entry) => {
    const file = path.join(base, entry.name, "run.json");
    const data = await fs.readFile(file, "utf8").then(JSON.parse).catch(() => null);
    if (!data) return null;
    return {
      id: entry.name, task: data.brief.task, rawTokens: data.brief.rawTokens, usedTokens: data.brief.usedTokens,
      savingsPercent: data.brief.savingsPercent, confidence: data.brief.confidence,
      evidence: data.brief.selected.map((item) => ({ path: item.path, startLine: item.startLine, endLine: item.endLine, reason: item.reason, tokens: item.tokens }))
    };
  }));
  return runs.filter(Boolean).sort((left, right) => right.id.localeCompare(left.id));
}

async function readJson(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > MAX_BODY_BYTES) throw dashboardError("Request is too large.", 413);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw dashboardError("Send a valid JSON request.");
  }
}

function sendJson(response, status, body) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(body));
}

function sendError(response, error) {
  const status = Number.isInteger(error.status) ? error.status : 500;
  const message = status >= 500 ? "VibeThrift could not complete that request. Check the terminal for details." : error.message;
  if (status >= 500) console.error(`Dashboard request failed: ${error.message}`);
  sendJson(response, status, { error: message });
}

export async function createDashboardServer({ root }) {
  const template = await fs.readFile(dashboardPath, "utf8");
  const html = template.replace("__VIBETHRIFT_DEFAULT_ROOT__", JSON.stringify(path.resolve(root)));
  return http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://127.0.0.1");
      if (request.method === "GET" && url.pathname === "/api/runs") return sendJson(response, 200, { runs: await loadRuns(root) });
      if (request.method === "GET" && url.pathname === "/api/demos") return sendJson(response, 200, { demos: listDemos() });
      if (request.method === "POST" && url.pathname === "/api/analyze") {
        const payload = await readJson(request);
        const source = await repositoryForPayload(payload, root);
        return sendJson(response, 200, await analyzeRepository({ repository: source.repository, task: payload.task, budget: payload.budget, persist: source.persist }));
      }
      if (request.method === "POST" && url.pathname === "/api/agent") {
        const payload = await readJson(request);
        const source = await repositoryForPayload(payload, root);
        const analysis = await analyzeRepository({ repository: source.repository, task: payload.task, budget: payload.budget, persist: source.persist });
        const brief = buildContextBrief({ task: analysis.brief.task, repository: source.repository, budget: analysis.brief.budget });
        const agent = await runHybridAgent({ brief, repository: source.repository });
        return sendJson(response, 200, { analysis, agent: { mercury: agent.diffusion, gpt: agent.final } });
      }
      if (request.method === "GET" && url.pathname === "/") {
        response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        return response.end(html);
      }
      return sendJson(response, 404, { error: "Not found." });
    } catch (error) {
      sendError(response, error);
    }
  });
}

export async function startDashboard({ root, port }) {
  const server = await createDashboardServer({ root });
  server.once("error", (error) => {
    console.error(`Dashboard could not start on port ${port}: ${error.message}`);
    process.exitCode = 1;
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(`\n✦ VibeThrift dashboard running at http://127.0.0.1:${port}`);
    console.log("  Scan locally, then choose whether to run the paid model investigation. Press Ctrl+C to stop.\n");
  });
}
