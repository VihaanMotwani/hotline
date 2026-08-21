import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import readline from "node:readline";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { startRelayServer } from "../src/relay/server.ts";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliPath = path.join(projectRoot, "src/bin/hotline.ts");
const mcpPath = path.join(projectRoot, "src/bin/hotline-mcp.ts");
const fakeCodexPath = path.join(projectRoot, "tests/fixtures/fake-codex-app-server.ts");

test("a running connector wakes Codex when its peer delegates later", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "hotline-continuous-"));
  const relay = await startRelayServer({ dataDirectory: path.join(root, "relay") });
  t.after(() => relay.close());
  const alice = path.join(root, "alice");
  const bob = path.join(root, "bob");
  await Promise.all([mkdir(alice), mkdir(bob)]);
  const repository = "https://github.com/example/hackathon.git";

  const created = await runCli(
    ["room", "create", "--relay", relay.url, "--name", "alice", "--repo", repository, "--json"],
    alice,
  );
  assert.equal(created.exitCode, 0, created.stderr);
  const invitation = JSON.parse(created.stdout);
  const joined = await runCli(
    [
      "room",
      "join",
      "--relay",
      relay.url,
      "--room",
      invitation.roomId,
      "--invite",
      invitation.inviteCode,
      "--name",
      "bob",
      "--repo",
      repository,
      "--json",
    ],
    bob,
  );
  assert.equal(joined.exitCode, 0, joined.stderr);

  const connector = spawn(process.execPath, [cliPath, "connect", "--poll-ms", "20", "--json"], {
    cwd: bob,
    env: {
      ...process.env,
      NO_COLOR: "1",
      HOTLINE_CODEX_COMMAND: process.execPath,
      HOTLINE_CODEX_ARGS_JSON: JSON.stringify([fakeCodexPath]),
      HOTLINE_FAKE_CODEX_LOG: path.join(root, "fake-codex.jsonl"),
      HOTLINE_SKIP_GIT: "1",
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  t.after(() => stop(connector));
  const outputLines = readline.createInterface({ input: connector.stdout });
  await waitForJsonLine(outputLines, (line) => line.type === "connector.ready");

  await callMcp(alice, "delegate_task", {
    title: "Build the health endpoint",
    instructions: "Add GET /health.",
  });

  const completion = await waitForCompletion(alice);
  assert.equal(completion.type, "task.completed");
  assert.equal(completion.from.memberName, "bob");
  assert.equal(completion.payload.status, "completed");
  await stop(connector);
  assert.equal(connector.exitCode, 0);
});

async function waitForCompletion(cwd: string): Promise<Record<string, any>> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const received = await runCli(["connect", "--once", "--json"], cwd);
    assert.equal(received.exitCode, 0, received.stderr);
    const event = (JSON.parse(received.stdout) as Array<Record<string, any>>).find(
      (candidate) => candidate.type === "task.completed",
    );
    if (event) return event;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("Timed out waiting for task completion");
}

async function waitForJsonLine(
  lines: readline.Interface,
  predicate: (line: Record<string, unknown>) => boolean,
): Promise<Record<string, unknown>> {
  return await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Timed out waiting for connector output")), 5_000);
    lines.on("line", (line) => {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      if (!predicate(parsed)) return;
      clearTimeout(timeout);
      resolve(parsed);
    });
  });
}

async function stop(child: ChildProcessWithoutNullStreams): Promise<void> {
  if (child.exitCode !== null) return;
  child.kill("SIGTERM");
  await new Promise<void>((resolve) => child.once("exit", () => resolve()));
}

async function callMcp(
  cwd: string,
  name: string,
  arguments_: Record<string, unknown>,
): Promise<void> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [mcpPath],
    cwd,
    stderr: "pipe",
  });
  const client = new Client({ name: "hotline-test", version: "1.0.0" });
  await client.connect(transport);
  const result = await client.callTool({ name, arguments: arguments_ });
  await client.close();
  assert.notEqual(result.isError, true);
}

async function runCli(
  arguments_: string[],
  cwd: string,
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, ...arguments_], {
      cwd,
      env: { ...process.env, NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => (stdout += chunk));
    child.stderr.on("data", (chunk: string) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (exitCode) =>
      resolve({ exitCode: exitCode ?? 1, stdout: stdout.trim(), stderr: stderr.trim() }),
    );
  });
}
