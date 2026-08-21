#!/usr/bin/env node

import { appendFile } from "node:fs/promises";

const logPath = process.env.HOTLINE_FAKE_CODEX_CLI_LOG;
if (!logPath) throw new Error("HOTLINE_FAKE_CODEX_CLI_LOG is required");
await appendFile(logPath, `${JSON.stringify(process.argv.slice(2))}\n`, "utf8");
if (process.argv[2] === "login" && process.argv[3] === "status") {
  process.stdout.write("Logged in using ChatGPT\n");
}
