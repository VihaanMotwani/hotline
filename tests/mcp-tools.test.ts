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

test("Codex receives the complete v0 collaboration tool surface", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "hotline-mcp-tools-"));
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

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [mcpPath],
    cwd: alice,
    stderr: "pipe",
  });
  const client = new Client({ name: "hotline-test", version: "1.0.0" });
  await client.connect(transport);
  t.after(() => client.close());
  const tools = await client.listTools();
  assert.deepEqual(
    tools.tools.map((tool) => tool.name).sort(),
    ["delegate_task", "peer_status", "report_task", "request_review", "send_message"],
  );

  const peer = await client.callTool({ name: "peer_status", arguments: {} });
  assert.match(textContent(peer), /bob.*joined/i);
  const progress = await client.callTool({
    name: "report_task",
    arguments: { status: "working", summary: "Endpoint implemented; tests remain." },
  });
  assert.match(textContent(progress), /reported to bob/i);
  const review = await client.callTool({
    name: "request_review",
    arguments: { summary: "Please review the health endpoint contract.", branch: "hotline/alice/health" },
  });
  assert.match(textContent(review), /review requested from bob/i);
  await client.close();

  const appServerLog = path.join(root, "fake-codex.jsonl");
  const received = await runCli(["connect", "--once", "--json"], bob, {
    HOTLINE_CODEX_COMMAND: process.execPath,
    HOTLINE_CODEX_ARGS_JSON: JSON.stringify([fakeCodexPath]),
    HOTLINE_FAKE_CODEX_LOG: appServerLog,
    HOTLINE_SKIP_GIT: "1",
  });
  assert.equal(received.exitCode, 0, received.stderr);
  const events = JSON.parse(received.stdout);
  assert.deepEqual(
    events.map((event: { type: string }) => event.type),
    ["task.reported", "review.requested"],
  );
  const appServerMessages = (await readFile(appServerLog, "utf8"))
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
  assert.match(appServerMessages[3].params.input[0].text, /Endpoint implemented; tests remain/);
  assert.match(appServerMessages[7].params.input[0].text, /review the health endpoint contract/i);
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
