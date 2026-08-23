import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { startRelayServer } from "../src/relay/server.ts";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliPath = path.join(projectRoot, "src/bin/hotline.ts");
const mcpPath = path.join(projectRoot, "src/bin/hotline-mcp.ts");
const fakeCodexPath = path.join(projectRoot, "tests/fixtures/fake-codex-app-server.ts");

test("a follow-up message resumes the peer worker at a safe turn boundary", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "hotline-safe-turn-"));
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

  await callMcp(alice, "delegate_task", {
    title: "Build the health endpoint",
    instructions: "Add GET /health.",
  });
  const logPath = path.join(root, "fake-codex.jsonl");
  const workerEnvironment = {
    HOTLINE_CODEX_COMMAND: process.execPath,
    HOTLINE_CODEX_ARGS_JSON: JSON.stringify([fakeCodexPath]),
    HOTLINE_FAKE_CODEX_LOG: logPath,
    HOTLINE_SKIP_GIT: "1",
  };
  const firstTurn = await runCli(["connect", "--once", "--json"], bob, workerEnvironment);
  assert.equal(firstTurn.exitCode, 0, firstTurn.stderr);
  const drainedCompletion = await runCli(["connect", "--once", "--json"], alice);
  assert.equal(drainedCompletion.exitCode, 0, drainedCompletion.stderr);

  await callMcp(alice, "send_message", {
    message: "Please include the current commit SHA in the response.",
  });
  const followUpTurn = await runCli(["connect", "--once", "--json"], bob, workerEnvironment);
  assert.equal(followUpTurn.exitCode, 0, followUpTurn.stderr);

  const acknowledgement = await runCli(["connect", "--once", "--json"], alice);
  assert.equal(acknowledgement.exitCode, 0, acknowledgement.stderr);
  const returnedEvents = JSON.parse(acknowledgement.stdout);
  assert.equal(returnedEvents.length, 1);
  assert.equal(returnedEvents[0].type, "message.delivered");
  assert.equal(returnedEvents[0].payload.threadId, "thread-bob");

  const appServerMessages = (await readFile(logPath, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(
    appServerMessages.map((message) => message.method),
    [
      "initialize",
      "initialized",
      "thread/start",
      "turn/start",
      "initialize",
      "initialized",
      "thread/resume",
      "turn/start",
    ],
  );
  assert.match(
    appServerMessages[7].params.input[0].text,
    /Please include the current commit SHA/,
  );
});

test("a separate delegated task starts a fresh Codex thread", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "hotline-fresh-task-thread-"));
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

  const logPath = path.join(root, "fake-codex.jsonl");
  const workerEnvironment = {
    HOTLINE_CODEX_COMMAND: process.execPath,
    HOTLINE_CODEX_ARGS_JSON: JSON.stringify([fakeCodexPath]),
    HOTLINE_FAKE_CODEX_LOG: logPath,
    HOTLINE_SKIP_GIT: "1",
  };

  await callMcp(alice, "delegate_task", {
    title: "Build the health endpoint",
    instructions: "Add GET /health.",
  });
  const firstTurn = await runCli(["connect", "--once", "--json"], bob, workerEnvironment);
  assert.equal(firstTurn.exitCode, 0, firstTurn.stderr);
  const firstCompletion = await runCli(["connect", "--once", "--json"], alice);
  assert.equal(firstCompletion.exitCode, 0, firstCompletion.stderr);

  await callMcp(alice, "delegate_task", {
    title: "Build the version endpoint",
    instructions: "Add GET /version.",
  });
  const secondTurn = await runCli(["connect", "--once", "--json"], bob, workerEnvironment);
  assert.equal(secondTurn.exitCode, 0, secondTurn.stderr);

  const appServerMessages = (await readFile(logPath, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(
    appServerMessages
      .filter((message) => message.method === "thread/start" || message.method === "thread/resume")
      .map((message) => message.method),
    ["thread/start", "thread/start"],
  );
});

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
  environment: Record<string, string> = {},
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, ...arguments_], {
      cwd,
      env: { ...process.env, NO_COLOR: "1", ...environment },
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
