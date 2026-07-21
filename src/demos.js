import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureRoot = path.join(here, "..", "fixtures");

const DEMOS = [
  { name: "coupon-cart", description: "Cross-file JavaScript bug: removing a coupon leaves the discount total stale.", suggestedTask: "Fix coupon removal so the discount total recalculates and update tests" },
  { name: "profile-cache", description: "Python bug: saving a profile fails to invalidate the cached public profile.", suggestedTask: "Fix stale profile data after an update and add a regression test" },
  { name: "noisy-webhook", description: "Log-heavy JavaScript bug: retryable 429 webhooks are classified as permanent failures.", suggestedTask: "Fix retryable webhook error classification and update tests" },
  { name: "context-maze", description: "Larger checkout codebase: a coupon-removal bug surrounded by unrelated domain modules.", suggestedTask: "Fix coupon removal so totals recalculate and update the regression test" }
];

export function listDemos() {
  return DEMOS;
}

export async function initializeDemo({ name, destination }) {
  const demo = DEMOS.find((candidate) => candidate.name === name);
  if (!demo) throw new Error(`Unknown demo: ${name}. Run \`vibethrift demo list\` to see choices.`);
  const source = path.join(fixtureRoot, name);
  const stat = await fs.stat(destination).catch(() => null);
  if (stat) {
    const contents = await fs.readdir(destination);
    if (contents.length) throw new Error(`Destination is not empty: ${destination}`);
  }
  await fs.mkdir(destination, { recursive: true });
  await fs.cp(source, destination, { recursive: true });
  if (name === "context-maze") await generateLegacyModules(destination);
  return destination;
}

async function generateLegacyModules(destination) {
  const legacyRoot = path.join(destination, "src", "legacy-domains");
  await fs.mkdir(legacyRoot, { recursive: true });
  for (let moduleIndex = 1; moduleIndex <= 48; moduleIndex += 1) {
    const functions = Array.from({ length: 24 }, (_, offset) => {
      const index = moduleIndex * 100 + offset;
      return `export function legacyMetric${index}(record, settings = {}) {\n  const normalized = String(record?.label ?? "unknown").trim().toLowerCase();\n  const multiplier = Number(settings.multiplier ?? 1);\n  const sample = [normalized.length, record?.events?.length ?? 0, multiplier];\n  return sample.reduce((total, value) => total + value, 0);\n}\n`;
    }).join("\n");
    const source = `// Legacy domain ${moduleIndex}. Generated fixture noise representing unrelated services.\n// It is intentionally not imported by the billing workflow.\n\n${functions}`;
    await fs.writeFile(path.join(legacyRoot, `domain-${String(moduleIndex).padStart(2, "0")}.js`), source);
  }
}
