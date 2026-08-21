#!/usr/bin/env node

import { appendFile, writeFile } from "node:fs/promises";
import readline from "node:readline";

const logPath = process.env.HOTLINE_FAKE_CODEX_LOG;
if (!logPath) throw new Error("HOTLINE_FAKE_CODEX_LOG is required");
const requiredLogPath = logPath;
const configCapturePath = process.env.HOTLINE_FAKE_CODEX_CONFIG_CAPTURE;
if (configCapturePath) {
  await writeFile(configCapturePath, process.env.HOTLINE_CONFIG_PATH ?? "missing", "utf8");
}

const input = readline.createInterface({ input: process.stdin });
let handling = Promise.resolve();
input.on("line", (line) => {
  handling = handling.then(() =>
    handle(JSON.parse(line) as { id?: number; method: string; params?: unknown }),
  );
});

async function handle(message: { id?: number; method: string; params?: unknown }): Promise<void> {
  await appendFile(requiredLogPath, `${JSON.stringify(message)}\n`, "utf8");
  if (message.method === "initialize") {
    send({
      id: message.id,
      result: {
        userAgent: "fake-codex",
        codexHome: "/tmp/fake-codex-home",
        platformFamily: "unix",
        platformOs: "test",
      },
    });
  }
  if (message.method === "thread/start" || message.method === "thread/resume") {
    send({ id: message.id, result: { thread: { id: "thread-bob" } } });
  }
  if (message.method === "turn/start") {
    const writePath = process.env.HOTLINE_FAKE_CODEX_WRITE_FILE;
    if (writePath) {
      await writeFile(
        writePath,
        process.env.HOTLINE_FAKE_CODEX_WRITE_CONTENT ?? "fake Codex output\n",
        "utf8",
      );
    }
    send({
      id: message.id,
      result: { turn: { id: "turn-bob", status: "inProgress" } },
    });
    send({
      method: "turn/completed",
      params: {
        threadId: "thread-bob",
        turn: {
          id: "turn-bob",
          items: [],
          itemsView: { type: "full" },
          status: "completed",
          error: null,
          startedAt: 1,
          completedAt: 2,
          durationMs: 1000,
        },
      },
    });
  }
}

function send(message: unknown): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}
