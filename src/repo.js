import fs from "node:fs/promises";
import path from "node:path";

const EXCLUDED_DIRECTORIES = new Set([
  ".git", ".next", ".vibethrift", "node_modules", "coverage", "dist", "build", ".turbo", ".cache"
]);
const CODE_EXTENSIONS = new Set([
  ".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".py", ".go", ".rs", ".java", ".rb", ".php", ".cs", ".sql", ".sh", ".md", ".json", ".yml", ".yaml"
]);
const TEST_HINT = /(^|[./_-])(test|spec|__tests__)([./_-]|$)/i;
const MAX_BROWSER_FILES = 5_000;
const MAX_BROWSER_FILE_CHARACTERS = 2_000_000;

function estimateTokens(text) {
  return Math.max(1, Math.ceil(text.length / 4));
}

function isLikelyBinary(buffer) {
  return buffer.includes(0);
}

async function walk(root, directory = root, files = []) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  entries.sort((left, right) => left.name.localeCompare(right.name));
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!EXCLUDED_DIRECTORIES.has(entry.name)) await walk(root, path.join(directory, entry.name), files);
      continue;
    }
    if (!entry.isFile()) continue;
    const absolutePath = path.join(directory, entry.name);
    const relativePath = path.relative(root, absolutePath);
    if (CODE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) files.push({ absolutePath, relativePath });
  }
  return files;
}

function extractSymbols(lines) {
  const symbols = [];
  const matcher = /(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|def|fn|func)\s+([A-Za-z_$][\w$]*)/;
  lines.forEach((line, index) => {
    const match = line.match(matcher);
    if (match) symbols.push({ name: match[1], line: index + 1 });
  });
  return symbols;
}

function repositoryFromEntries(root, entries) {
  const files = entries
    .filter((file) => CODE_EXTENSIONS.has(path.extname(file.path).toLowerCase()))
    .filter((file) => !file.path.split(/[\\/]/).some((segment) => EXCLUDED_DIRECTORIES.has(segment)))
    .map((file) => {
      const content = String(file.content ?? "");
      const lines = content.split(/\r?\n/);
      return {
        path: file.path,
        content,
        lines,
        lineCount: lines.length,
        tokens: estimateTokens(content),
        isTest: TEST_HINT.test(file.path),
        symbols: extractSymbols(lines)
      };
    })
    .sort((left, right) => left.path.localeCompare(right.path));
  return {
    root,
    scannedAt: new Date().toISOString(),
    files,
    fileCount: files.length,
    rawTokens: files.reduce((total, file) => total + file.tokens, 0)
  };
}

export function repositoryFromFiles({ root = "Browser-selected folder", files }) {
  if (!Array.isArray(files)) throw new Error("Folder data must include a list of files.");
  if (files.length > MAX_BROWSER_FILES) throw new Error(`Choose a folder with at most ${MAX_BROWSER_FILES.toLocaleString()} files.`);
  const entries = files.map((file) => {
    if (!file || typeof file.path !== "string" || typeof file.content !== "string") {
      throw new Error("Each selected file must include a path and text content.");
    }
    const normalizedPath = file.path.replace(/^[/\\]+/, "");
    if (!normalizedPath || normalizedPath.split(/[\\/]+/).includes("..")) throw new Error(`Selected file has an unsafe path: ${file.path}`);
    if (file.content.length > MAX_BROWSER_FILE_CHARACTERS) throw new Error(`Selected file is too large: ${file.path}`);
    return { path: normalizedPath, content: file.content };
  });
  return repositoryFromEntries(root, entries);
}

export async function scanRepository(root) {
  const stat = await fs.stat(root).catch(() => null);
  if (!stat?.isDirectory()) throw new Error(`Repository path does not exist: ${root}`);

  const discovered = await walk(root);
  const files = [];
  for (const file of discovered) {
    const buffer = await fs.readFile(file.absolutePath);
    if (isLikelyBinary(buffer)) continue;
    const content = buffer.toString("utf8");
    files.push({ path: file.relativePath, content });
  }
  return repositoryFromEntries(root, files);
}
