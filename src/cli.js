import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { buildContextBrief } from "./context.js";
import { comparePipelineCosts, renderCostReport } from "./costs.js";
import { scanRepository } from "./repo.js";
import { writeRun } from "./run-store.js";
import { startDashboard } from "./dashboard-server.js";
import { runHybridAgent } from "./agent.js";
import { initializeDemo, listDemos } from "./demos.js";
import { loadLocalEnv } from "./env.js";

const cliPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "vibethrift.js");
const DEFAULT_EVIDENCE_BUDGET = 14_000;
const MIN_EVIDENCE_BUDGET = 500;
const MAX_EVIDENCE_BUDGET = 30_000;

function usage() {
  return `VibeThrift — ship the vibe, skip the token burn.

Usage:
  vibethrift brief <task> [--path <repository>] [--budget <tokens>]
  vibethrift estimate <task> [--path <repository>] [--budget <tokens>]
  vibethrift agent <task> [--path <repository>] [--budget <tokens>]
  vibethrift dashboard [--path <repository>] [--port <port>]
  vibethrift demo list
  vibethrift demo init <name> --path <destination>

Example:
  vibethrift brief "Fix coupon removal and update tests" --budget 14000`;
}

function parseArgs(args) {
  const [command, ...rest] = args;
  const options = { command, task: "", root: process.cwd(), budget: DEFAULT_EVIDENCE_BUDGET, port: 4317 };
  const words = [];

  for (let index = 0; index < rest.length; index += 1) {
    const value = rest[index];
    if (value === "--path") {
      const root = rest[++index];
      if (!root || root.startsWith("--")) throw new Error("--path requires a repository directory.");
      options.root = path.resolve(root);
    } else if (value === "--budget") {
      const budget = rest[++index];
      if (!budget || budget.startsWith("--")) throw new Error("--budget requires a token value.");
      options.budget = Number(budget);
    } else if (value === "--port") {
      const port = rest[++index];
      if (!port || port.startsWith("--")) throw new Error("--port requires a port number.");
      options.port = Number(port);
    }
    else if (value === "--help" || value === "-h") options.help = true;
    else words.push(value);
  }
  options.task = words.join(" ").trim();
  return options;
}

export async function runBriefCommand(args) {
  const options = parseArgs(args);
  await loadLocalEnv(process.cwd());
  if (options.help || !options.command) return console.log(usage());
  if (options.command === "dashboard") {
    if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) throw new Error("--port must be a valid port.");
    return startDashboard({ root: options.root, port: options.port });
  }
  if (options.command === "demo") {
    const [action, name] = options.task.split(/\s+/, 2);
    if (action === "list") {
      console.log("\nAvailable VibeThrift demo repositories:\n");
      for (const demo of listDemos()) console.log(`  ${demo.name.padEnd(16)} ${demo.description}`);
      return;
    }
    if (action === "init" && name) {
      const destination = await initializeDemo({ name, destination: options.root });
      console.log(`\n✓ Created ${name} at ${destination}`);
      console.log(`  Next: node ${cliPath} brief "${listDemos().find((demo) => demo.name === name)?.suggestedTask ?? "describe your task"}" --path ${destination}`);
      return;
    }
    throw new Error(`Use \`vibethrift demo list\` or \`vibethrift demo init <name> --path <destination>\`.`);
  }
  if (!["brief", "estimate", "agent"].includes(options.command)) throw new Error(`Unknown command: ${options.command}\n\n${usage()}`);
  if (!options.task) throw new Error(`A coding task is required.\n\n${usage()}`);
  if (!Number.isFinite(options.budget) || options.budget < MIN_EVIDENCE_BUDGET || options.budget > MAX_EVIDENCE_BUDGET) {
    throw new Error(`--budget must be between ${MIN_EVIDENCE_BUDGET.toLocaleString()} and ${MAX_EVIDENCE_BUDGET.toLocaleString()} tokens.`);
  }

  console.log("\n⚡ VibeThrift is mapping the repo...");
  const repository = await scanRepository(options.root);
  const brief = buildContextBrief({ task: options.task, repository, budget: options.budget });
  if (options.command === "estimate") {
    const comparison = comparePipelineCosts({ rawInputTokens: repository.rawTokens, optimizedInputTokens: brief.usedTokens });
    console.log(`\n${renderCostReport(comparison)}`);
    return;
  }
  if (options.command === "agent") {
    console.log(`\n◌ Mercury 2 is reviewing ${repository.rawTokens.toLocaleString()} tokens of repository context...`);
    const result = await runHybridAgent({ brief, repository });
    console.log("✓ Mercury memo complete.\n\n✦ GPT-5.6 Sol is turning evidence into an implementation plan...\n");
    console.log(`# VibeThrift agent plan\n\n${result.final.text}`);
    console.log(`\nUsage: Mercury ${result.diffusion.usage.inputTokens}/${result.diffusion.usage.outputTokens} · GPT-5.6 ${result.final.usage.inputTokens}/${result.final.usage.outputTokens}`);
    return;
  }
  const run = await writeRun({ root: options.root, repository, brief });

  console.log(`\n${brief.markdown}`);
  console.log(`\n✓ Saved run: ${path.relative(options.root, run.directory)}`);
  console.log(`  Brief: ${path.relative(options.root, run.briefPath)}`);
  console.log(`  Data:  ${path.relative(options.root, run.dataPath)}`);
}
