#!/usr/bin/env node

import { probeCodexAppServer } from "../src/codex/app-server-client.ts";

const result = await probeCodexAppServer();
process.stdout.write(`${JSON.stringify({ status: "ok", ...result })}\n`);
