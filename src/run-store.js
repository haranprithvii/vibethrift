import fs from "node:fs/promises";
import path from "node:path";

function runId() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

export async function writeRun({ root, repository, brief }) {
  const directory = path.join(root, ".vibethrift", "runs", runId());
  await fs.mkdir(directory, { recursive: true });
  const briefPath = path.join(directory, "brief.md");
  const dataPath = path.join(directory, "run.json");
  const serializableRepository = {
    root: repository.root,
    scannedAt: repository.scannedAt,
    fileCount: repository.fileCount,
    rawTokens: repository.rawTokens,
    files: repository.files.map(({ path: filePath, lineCount, tokens, isTest, symbols }) => ({ path: filePath, lineCount, tokens, isTest, symbols }))
  };
  await Promise.all([
    fs.writeFile(briefPath, brief.markdown),
    fs.writeFile(dataPath, JSON.stringify({ repository: serializableRepository, brief }, null, 2))
  ]);
  return { directory, briefPath, dataPath };
}
