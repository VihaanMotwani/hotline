import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { startRelayServer } from "../src/relay/server.ts";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliPath = path.join(projectRoot, "src/bin/hotline.ts");

test("the owner can inspect, pause, and resume their connector", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "hotline-control-"));
  const relay = await startRelayServer({ dataDirectory: path.join(root, "relay") });
  t.after(() => relay.close());
  const alice = path.join(root, "alice");
  await mkdir(alice);
  const created = await runCli(
    [
      "room",
      "create",
      "--relay",
      relay.url,
      "--name",
      "alice",
      "--repo",
      "https://github.com/example/hackathon.git",
      "--json",
    ],
    alice,
  );
  assert.equal(created.exitCode, 0, created.stderr);

  const initial = await runCli(["status", "--json"], alice);
  assert.equal(initial.exitCode, 0, initial.stderr);
  assert.deepEqual(
    {
      memberName: JSON.parse(initial.stdout).memberName,
      paused: JSON.parse(initial.stdout).paused,
      peer: JSON.parse(initial.stdout).peer,
    },
    { memberName: "alice", paused: false, peer: null },
  );

  const dashboard = await runCli(["dashboard", "--json"], alice);
  assert.equal(dashboard.exitCode, 0, dashboard.stderr);
  const dashboardUrl = new URL(JSON.parse(dashboard.stdout).dashboardUrl);
  assert.equal(dashboardUrl.origin, relay.url);
  assert.equal(dashboardUrl.pathname, `/rooms/${JSON.parse(created.stdout).roomId}`);
  assert.match(dashboardUrl.hash, /^#token=[A-Za-z0-9_-]{32,}$/);

  const paused = await runCli(["pause", "--json"], alice);
  assert.equal(paused.exitCode, 0, paused.stderr);
  assert.deepEqual(JSON.parse(paused.stdout), { type: "connector.paused" });
  const pausedPoll = await runCli(["connect", "--once", "--json"], alice);
  assert.equal(pausedPoll.exitCode, 0, pausedPoll.stderr);
  assert.deepEqual(JSON.parse(pausedPoll.stdout), []);

  const resumed = await runCli(["resume", "--json"], alice);
  assert.equal(resumed.exitCode, 0, resumed.stderr);
  assert.deepEqual(JSON.parse(resumed.stdout), { type: "connector.resumed" });
  const finalStatus = await runCli(["status", "--json"], alice);
  assert.equal(JSON.parse(finalStatus.stdout).paused, false);
});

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
