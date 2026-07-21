#!/usr/bin/env node

import { runBriefCommand } from "../src/cli.js";

runBriefCommand(process.argv.slice(2)).catch((error) => {
  console.error(`\nVibeThrift error: ${error.message}`);
  process.exitCode = 1;
});
