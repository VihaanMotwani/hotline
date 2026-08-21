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

test("Codex can delegate an offline task that the peer connector receives once", async (t) => {
  const temporaryRoot = await mkdtemp(path.join(tmpdir(), "hotline-delegate-"));
  const relay = await startRelayServer({ dataDirectory: path.join(temporaryRoot, "relay") });
  t.after(() => relay.close());

  const aliceDirectory = path.join(temporaryRoot, "alice");
  const bobDirectory = path.join(temporaryRoot, "bob");
  await Promise.all([mkdir(aliceDirectory), mkdir(bobDirectory)]);
  const repository = "https://github.com/example/hackathon.git";

  const created = await runCli(
    ["room", "create", "--relay", relay.url, "--name", "alice", "--repo", repository, "--json"],
    aliceDirectory,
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
    bobDirectory,
  );
  assert.equal(joined.exitCode, 0, joined.stderr);

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [mcpPath],
    cwd: aliceDirectory,
    stderr: "pipe",
  });
  const client = new Client({ name: "hotline-test", version: "1.0.0" });
  await client.connect(transport);
  t.after(() => client.close());

  const delegated = await client.callTool({
    name: "delegate_task",
    arguments: {
      title: "Build the health endpoint",
      instructions: "Add GET /health and cover it with an integration test.",
    },
  });
  assert.equal(delegated.isError, undefined);
  assert.match(textContent(delegated), /queued for bob/i);

  const firstReceive = await runCli(["connect", "--once", "--json"], bobDirectory, {
    HOTLINE_CODEX_COMMAND: process.execPath,
    HOTLINE_CODEX_ARGS_JSON: JSON.stringify([fakeCodexPath]),
    HOTLINE_FAKE_CODEX_LOG: path.join(temporaryRoot, "delivery-fake-codex.jsonl"),
    HOTLINE_SKIP_GIT: "1",
  });
  assert.equal(firstReceive.exitCode, 0, firstReceive.stderr);
  const events = JSON.parse(firstReceive.stdout);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "task.delegated");
  assert.equal(events[0].from.memberName, "alice");
  assert.equal(events[0].payload.title, "Build the health endpoint");
  assert.equal(
    events[0].payload.instructions,
    "Add GET /health and cover it with an integration test.",
  );

  const secondReceive = await runCli(["connect", "--once", "--json"], bobDirectory);
  assert.equal(secondReceive.exitCode, 0, secondReceive.stderr);
  assert.deepEqual(JSON.parse(secondReceive.stdout), []);
});

test("the peer connector runs a delegated task through Codex App Server and reports completion", async (t) => {
  const temporaryRoot = await mkdtemp(path.join(tmpdir(), "hotline-worker-"));
  const relay = await startRelayServer({ dataDirectory: path.join(temporaryRoot, "relay") });
  t.after(() => relay.close());

  const aliceDirectory = path.join(temporaryRoot, "alice");
  const bobDirectory = path.join(temporaryRoot, "bob");
  await Promise.all([mkdir(aliceDirectory), mkdir(bobDirectory)]);
  const repository = "https://github.com/example/hackathon.git";
  const created = await runCli(
    ["room", "create", "--relay", relay.url, "--name", "alice", "--repo", repository, "--json"],
    aliceDirectory,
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
    bobDirectory,
  );
  assert.equal(joined.exitCode, 0, joined.stderr);

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [mcpPath],
    cwd: aliceDirectory,
    stderr: "pipe",
  });
  const client = new Client({ name: "hotline-test", version: "1.0.0" });
  await client.connect(transport);
  await client.callTool({
    name: "delegate_task",
    arguments: {
      title: "Build the health endpoint",
      instructions: "Add GET /health and cover it with an integration test.",
    },
  });
  await client.close();

  const appServerLog = path.join(temporaryRoot, "fake-codex.jsonl");
  const bobConnect = await runCli(["connect", "--once", "--json"], bobDirectory, {
    HOTLINE_CODEX_COMMAND: process.execPath,
    HOTLINE_CODEX_ARGS_JSON: JSON.stringify([fakeCodexPath]),
    HOTLINE_FAKE_CODEX_LOG: appServerLog,
    HOTLINE_SKIP_GIT: "1",
  });
  assert.equal(bobConnect.exitCode, 0, bobConnect.stderr);

  const aliceConnect = await runCli(["connect", "--once", "--json"], aliceDirectory);
  assert.equal(aliceConnect.exitCode, 0, aliceConnect.stderr);
  const returnedEvents = JSON.parse(aliceConnect.stdout);
  assert.equal(returnedEvents.length, 1);
  assert.equal(returnedEvents[0].type, "task.completed");
  assert.equal(returnedEvents[0].from.memberName, "bob");
  assert.equal(returnedEvents[0].payload.status, "completed");
  assert.equal(returnedEvents[0].payload.threadId, "thread-bob");

  const appServerMessages = (await readFile(appServerLog, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(
    appServerMessages.map((message) => message.method),
    ["initialize", "initialized", "thread/start", "turn/start"],
  );
  assert.equal(appServerMessages[2].params.approvalPolicy, "never");
  assert.equal(appServerMessages[2].params.sandbox, "workspace-write");
  assert.match(
    appServerMessages[3].params.input[0].text,
    /Build the health endpoint[\s\S]*Add GET \/health/,
  );
});

test("Codex can send a durable follow-up message to its peer", async (t) => {
  const temporaryRoot = await mkdtemp(path.join(tmpdir(), "hotline-message-"));
  const relay = await startRelayServer({ dataDirectory: path.join(temporaryRoot, "relay") });
  t.after(() => relay.close());

  const aliceDirectory = path.join(temporaryRoot, "alice");
  const bobDirectory = path.join(temporaryRoot, "bob");
  await Promise.all([mkdir(aliceDirectory), mkdir(bobDirectory)]);
  const repository = "https://github.com/example/hackathon.git";
  const created = await runCli(
    ["room", "create", "--relay", relay.url, "--name", "alice", "--repo", repository, "--json"],
    aliceDirectory,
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
    bobDirectory,
  );
  assert.equal(joined.exitCode, 0, joined.stderr);

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [mcpPath],
    cwd: aliceDirectory,
    stderr: "pipe",
  });
  const client = new Client({ name: "hotline-test", version: "1.0.0" });
  await client.connect(transport);
  const sent = await client.callTool({
    name: "send_message",
    arguments: {
      message: "Should the health response include the commit SHA?",
    },
  });
  await client.close();
  assert.match(textContent(sent), /sent to bob/i);

  const received = await runCli(["connect", "--once", "--json"], bobDirectory, {
    HOTLINE_CODEX_COMMAND: process.execPath,
    HOTLINE_CODEX_ARGS_JSON: JSON.stringify([fakeCodexPath]),
    HOTLINE_FAKE_CODEX_LOG: path.join(temporaryRoot, "message-fake-codex.jsonl"),
    HOTLINE_SKIP_GIT: "1",
  });
  assert.equal(received.exitCode, 0, received.stderr);
  const events = JSON.parse(received.stdout);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "message.sent");
  assert.equal(events[0].from.memberName, "alice");
  assert.equal(events[0].payload.message, "Should the health response include the commit SHA?");
});

function textContent(result: unknown): string {
  if (typeof result !== "object" || result === null || !("content" in result)) {
    throw new Error("MCP result has no content");
  }
  const content = (result as { content: unknown }).content;
  if (!Array.isArray(content)) throw new Error("MCP result content is not an array");
  return content
    .filter(
      (item): item is { type: "text"; text: string } =>
        typeof item === "object" &&
        item !== null &&
        (item as { type?: unknown }).type === "text" &&
        typeof (item as { text?: unknown }).text === "string",
    )
    .map((item) => item.text)
    .join("\n");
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
