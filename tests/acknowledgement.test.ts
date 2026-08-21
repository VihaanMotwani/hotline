import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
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

test("an acknowledged event is not redelivered after cursor loss and relay restart", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "hotline-ack-"));
  const dataDirectory = path.join(root, "relay");
  let relay = await startRelayServer({ dataDirectory });
  t.after(async () => relay.close());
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

  await callMcp(alice, "send_message", { message: "Please confirm the response schema." });
  const workerEnvironment = {
    HOTLINE_CODEX_COMMAND: process.execPath,
    HOTLINE_CODEX_ARGS_JSON: JSON.stringify([fakeCodexPath]),
    HOTLINE_FAKE_CODEX_LOG: path.join(root, "fake-codex.jsonl"),
    HOTLINE_SKIP_GIT: "1",
  };
  const first = await runCli(["connect", "--once", "--json"], bob, workerEnvironment);
  assert.equal(first.exitCode, 0, first.stderr);
  assert.equal(JSON.parse(first.stdout).length, 1);

  const configPath = path.join(bob, ".hotline/config.json");
  const config = JSON.parse(await readFile(configPath, "utf8"));
  config.cursor = 0;
  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");

  const relayPort = Number.parseInt(new URL(relay.url).port, 10);
  await relay.close();
  relay = await startRelayServer({ dataDirectory, port: relayPort });

  const second = await runCli(["connect", "--once", "--json"], bob, workerEnvironment);
  assert.equal(second.exitCode, 0, second.stderr);
  assert.deepEqual(JSON.parse(second.stdout), []);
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
