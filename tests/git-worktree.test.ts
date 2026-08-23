import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { startRelayServer } from "../src/relay/server.ts";

const execute = promisify(execFile);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliPath = path.join(projectRoot, "src/bin/hotline.ts");
const mcpPath = path.join(projectRoot, "src/bin/hotline-mcp.ts");
const fakeCodexPath = path.join(projectRoot, "tests/fixtures/fake-codex-app-server.ts");
const failedVerificationPath = path.join(projectRoot, "tests/fixtures/fail-verification.ts");

test("a delegated Codex worker runs in an isolated task worktree", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "hotline-worktree-"));
  const remote = path.join(root, "remote.git");
  const alice = path.join(root, "alice");
  const bob = path.join(root, "bob");
  await git(["init", "--bare", remote]);
  await git(["clone", remote, alice]);
  await git(["-C", alice, "config", "user.name", "Alice"]);
  await git(["-C", alice, "config", "user.email", "alice@example.test"]);
  await writeFile(path.join(alice, "README.md"), "# Demo\n", "utf8");
  await git(["-C", alice, "add", "README.md"]);
  await git(["-C", alice, "commit", "-m", "initial"]);
  await git(["-C", alice, "branch", "-M", "main"]);
  await git(["-C", alice, "push", "-u", "origin", "main"]);
  await git(["--git-dir", remote, "symbolic-ref", "HEAD", "refs/heads/main"]);
  await git(["clone", remote, bob]);
  await git(["-C", bob, "config", "user.name", "Bob"]);
  await git(["-C", bob, "config", "user.email", "bob@example.test"]);

  const relay = await startRelayServer({ dataDirectory: path.join(root, "relay") });
  t.after(() => relay.close());
  const created = await runCli(
    ["room", "create", "--relay", relay.url, "--name", "alice", "--repo", remote, "--json"],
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
      remote,
      "--json",
    ],
    bob,
  );
  assert.equal(joined.exitCode, 0, joined.stderr);

  await callMcp(alice, "delegate_task", {
    title: "Build the health endpoint",
    instructions: "Add GET /health.",
  });
  const appServerLog = path.join(root, "fake-codex.jsonl");
  const configCapturePath = path.join(root, "config-path.txt");
  const connected = await runCli(["connect", "--once", "--json"], bob, {
    HOTLINE_CODEX_COMMAND: process.execPath,
    HOTLINE_CODEX_ARGS_JSON: JSON.stringify([fakeCodexPath]),
    HOTLINE_FAKE_CODEX_LOG: appServerLog,
    HOTLINE_FAKE_CODEX_CONFIG_CAPTURE: configCapturePath,
  });
  assert.equal(connected.exitCode, 0, connected.stderr);

  const appServerMessages = (await readFile(appServerLog, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const workerDirectory = appServerMessages.find(
    (message) => message.method === "thread/start",
  ).params.cwd;
  assert.notEqual(workerDirectory, bob);
  assert.match(workerDirectory, /\.hotline\/worktrees\//);
  assert.match(
    (await git(["-C", workerDirectory, "branch", "--show-current"])).stdout.trim(),
    /^hotline\/bob\//,
  );
  assert.equal((await git(["-C", bob, "status", "--porcelain"])).stdout, "");
  assert.equal(
    await realpath(await readFile(configCapturePath, "utf8")),
    await realpath(path.join(bob, ".hotline/config.json")),
  );
});

test("passing task work is pushed and merged into the shared integration branch", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "hotline-integration-"));
  const remote = path.join(root, "remote.git");
  const alice = path.join(root, "alice");
  const bob = path.join(root, "bob");
  await git(["init", "--bare", remote]);
  await git(["clone", remote, alice]);
  await git(["-C", alice, "config", "user.name", "Alice"]);
  await git(["-C", alice, "config", "user.email", "alice@example.test"]);
  await writeFile(path.join(alice, "README.md"), "# Demo\n", "utf8");
  await git(["-C", alice, "add", "README.md"]);
  await git(["-C", alice, "commit", "-m", "initial"]);
  await git(["-C", alice, "branch", "-M", "main"]);
  await git(["-C", alice, "push", "-u", "origin", "main"]);
  await git(["--git-dir", remote, "symbolic-ref", "HEAD", "refs/heads/main"]);
  await git(["clone", remote, bob]);
  await git(["-C", bob, "config", "user.name", "Bob"]);
  await git(["-C", bob, "config", "user.email", "bob@example.test"]);

  const relay = await startRelayServer({ dataDirectory: path.join(root, "relay") });
  t.after(() => relay.close());
  const created = await runCli(
    ["room", "create", "--relay", relay.url, "--name", "alice", "--repo", remote, "--json"],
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
      remote,
      "--json",
    ],
    bob,
  );
  assert.equal(joined.exitCode, 0, joined.stderr);

  await callMcp(alice, "delegate_task", {
    title: "Build the health endpoint",
    instructions: "Add GET /health.",
  });
  const connected = await runCli(["connect", "--once", "--json"], bob, {
    HOTLINE_CODEX_COMMAND: process.execPath,
    HOTLINE_CODEX_ARGS_JSON: JSON.stringify([fakeCodexPath]),
    HOTLINE_FAKE_CODEX_LOG: path.join(root, "fake-codex.jsonl"),
    HOTLINE_FAKE_CODEX_WRITE_FILE: "health.txt",
    HOTLINE_FAKE_CODEX_WRITE_CONTENT: "ok from bob\n",
  });
  assert.equal(connected.exitCode, 0, connected.stderr);

  assert.equal(
    (await git(["--git-dir", remote, "show", "refs/heads/hotline/integration:health.txt"]))
      .stdout,
    "ok from bob\n",
  );
  const taskBranches = (
    await git(["--git-dir", remote, "for-each-ref", "--format=%(refname:short)", "refs/heads/hotline/bob"])
  ).stdout.trim();
  assert.match(taskBranches, /^hotline\/bob\//);
  assert.equal((await git(["-C", bob, "status", "--porcelain"])).stdout, "");
});

test("a delegated task that produces no changes is blocked before push or integration", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "hotline-noop-"));
  const remote = path.join(root, "remote.git");
  const alice = path.join(root, "alice");
  const bob = path.join(root, "bob");
  await git(["init", "--bare", remote]);
  await git(["clone", remote, alice]);
  await git(["-C", alice, "config", "user.name", "Alice"]);
  await git(["-C", alice, "config", "user.email", "alice@example.test"]);
  await writeFile(path.join(alice, "README.md"), "# Demo\n", "utf8");
  await git(["-C", alice, "add", "README.md"]);
  await git(["-C", alice, "commit", "-m", "initial"]);
  await git(["-C", alice, "branch", "-M", "main"]);
  await git(["-C", alice, "push", "-u", "origin", "main"]);
  await git(["--git-dir", remote, "symbolic-ref", "HEAD", "refs/heads/main"]);
  await git(["clone", remote, bob]);
  await git(["-C", bob, "config", "user.name", "Bob"]);
  await git(["-C", bob, "config", "user.email", "bob@example.test"]);

  const relay = await startRelayServer({ dataDirectory: path.join(root, "relay") });
  t.after(() => relay.close());
  const created = await runCli(
    ["room", "create", "--relay", relay.url, "--name", "alice", "--repo", remote, "--json"],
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
      remote,
      "--json",
    ],
    bob,
  );
  assert.equal(joined.exitCode, 0, joined.stderr);

  await callMcp(alice, "delegate_task", {
    title: "Make a required change",
    instructions: "Complete the task with a repository change.",
  });
  const connected = await runCli(["connect", "--once", "--json"], bob, {
    HOTLINE_CODEX_COMMAND: process.execPath,
    HOTLINE_CODEX_ARGS_JSON: JSON.stringify([fakeCodexPath]),
    HOTLINE_FAKE_CODEX_LOG: path.join(root, "fake-codex.jsonl"),
  });
  assert.equal(connected.exitCode, 0, connected.stderr);

  const aliceConnect = await runCli(["connect", "--once", "--json"], alice);
  assert.equal(aliceConnect.exitCode, 0, aliceConnect.stderr);
  const events = JSON.parse(aliceConnect.stdout);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "task.blocked");
  assert.match(events[0].payload.reason, /produced no changes/i);
  await assert.rejects(
    git(["--git-dir", remote, "show-ref", "--verify", "refs/heads/hotline/integration"]),
  );
  const remoteTaskBranches = (
    await git([
      "--git-dir",
      remote,
      "for-each-ref",
      "--format=%(refname:short)",
      "refs/heads/hotline/bob",
    ])
  ).stdout.trim();
  assert.equal(remoteTaskBranches, "");
});

test("failed verification blocks the task without changing the integration branch", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "hotline-blocked-"));
  const remote = path.join(root, "remote.git");
  const alice = path.join(root, "alice");
  const bob = path.join(root, "bob");
  await git(["init", "--bare", remote]);
  await git(["clone", remote, alice]);
  await git(["-C", alice, "config", "user.name", "Alice"]);
  await git(["-C", alice, "config", "user.email", "alice@example.test"]);
  await writeFile(path.join(alice, "README.md"), "# Demo\n", "utf8");
  await git(["-C", alice, "add", "README.md"]);
  await git(["-C", alice, "commit", "-m", "initial"]);
  await git(["-C", alice, "branch", "-M", "main"]);
  await git(["-C", alice, "push", "-u", "origin", "main"]);
  await git(["--git-dir", remote, "symbolic-ref", "HEAD", "refs/heads/main"]);
  await git(["clone", remote, bob]);
  await git(["-C", bob, "config", "user.name", "Bob"]);
  await git(["-C", bob, "config", "user.email", "bob@example.test"]);

  const relay = await startRelayServer({ dataDirectory: path.join(root, "relay") });
  t.after(() => relay.close());
  const created = await runCli(
    ["room", "create", "--relay", relay.url, "--name", "alice", "--repo", remote, "--json"],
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
      remote,
      "--json",
    ],
    bob,
  );
  assert.equal(joined.exitCode, 0, joined.stderr);
  const bobConfigPath = path.join(bob, ".hotline/config.json");
  const bobConfig = JSON.parse(await readFile(bobConfigPath, "utf8"));
  bobConfig.verificationCommand = [process.execPath, failedVerificationPath];
  await writeFile(bobConfigPath, `${JSON.stringify(bobConfig, null, 2)}\n`, "utf8");

  await callMcp(alice, "delegate_task", {
    title: "Break verification",
    instructions: "Create the requested artifact.",
  });
  const connected = await runCli(["connect", "--once", "--json"], bob, {
    HOTLINE_CODEX_COMMAND: process.execPath,
    HOTLINE_CODEX_ARGS_JSON: JSON.stringify([fakeCodexPath]),
    HOTLINE_FAKE_CODEX_LOG: path.join(root, "fake-codex.jsonl"),
    HOTLINE_FAKE_CODEX_WRITE_FILE: "unverified.txt",
  });
  assert.equal(connected.exitCode, 0, connected.stderr);

  const aliceConnect = await runCli(["connect", "--once", "--json"], alice);
  assert.equal(aliceConnect.exitCode, 0, aliceConnect.stderr);
  const events = JSON.parse(aliceConnect.stdout);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "task.blocked");
  assert.match(events[0].payload.reason, /verification failed/i);
  await assert.rejects(
    git(["--git-dir", remote, "show-ref", "--verify", "refs/heads/hotline/integration"]),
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

async function git(arguments_: string[]): Promise<{ stdout: string; stderr: string }> {
  return await execute("git", arguments_, { encoding: "utf8" });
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
