import fs from "node:fs/promises";
import path from "node:path";

function parseLine(line) {
  const match = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
  if (!match) return null;
  const [, key, raw] = match;
  const value = raw.replace(/^("|')|("|')$/g, "");
  return { key, value };
}

export async function loadLocalEnv(root) {
  const file = path.join(root, ".env");
  const source = await fs.readFile(file, "utf8").catch(() => null);
  if (!source) return false;
  for (const line of source.split(/\r?\n/)) {
    const entry = parseLine(line);
    if (entry && !process.env[entry.key]) process.env[entry.key] = entry.value;
  }
  return true;
}
