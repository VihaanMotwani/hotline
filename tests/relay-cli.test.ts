import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdir, mkdtemp } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import readline from "node:readline";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliPath = path.join(projectRoot, "src/bin/hotline.ts");

test("the relay can run as a standalone CLI process", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "hotline-relay-cli-"));
  const relay = spawn(
    process.execPath,
    [
      cliPath,
      "relay",
      "start",
      "--host",
      "127.0.0.1",
      "--port",
      "0",
      "--data-dir",
      path.join(root, "relay-data"),
      "--json",
    ],
    { cwd: root, stdio: ["pipe", "pipe", "pipe"] },
  );
  t.after(() => stop(relay));
  const lines = readline.createInterface({ input: relay.stdout });
  const ready = await waitForJsonLine(lines, (line) => line.type === "relay.ready");
  assert.match(String(ready.url), /^http:\/\/127\.0\.0\.1:\d+$/);
  const health = await fetch(`${String(ready.url)}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "ok" });

  const alice = path.join(root, "alice");
  await mkdir(alice);
  const created = await runCli(
    [
      "room",
      "create",
      "--relay",
      String(ready.url),
      "--name",
      "alice",
      "--repo",
      "https://github.com/example/hackathon.git",
      "--json",
    ],
    alice,
  );
  assert.equal(created.exitCode, 0, created.stderr);
  assert.match(JSON.parse(created.stdout).roomId, /^[0-9a-f-]{36}$/);
  await stop(relay);
  assert.equal(relay.exitCode, 0);
});

test("the relay listens on the hosting provider PORT when --port is omitted", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "hotline-relay-port-"));
  const port = await findAvailablePort();
  const relay = spawn(
    process.execPath,
    [
      cliPath,
      "relay",
      "start",
      "--host",
      "127.0.0.1",
      "--data-dir",
      path.join(root, "relay-data"),
      "--json",
    ],
    {
      cwd: root,
      env: { ...process.env, PORT: String(port) },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  t.after(() => stop(relay));
  const lines = readline.createInterface({ input: relay.stdout });
  const ready = await waitForJsonLine(lines, (line) => line.type === "relay.ready");
  assert.equal(ready.url, `http://127.0.0.1:${port}`);
});

async function waitForJsonLine(
  lines: readline.Interface,
  predicate: (line: Record<string, unknown>) => boolean,
): Promise<Record<string, unknown>> {
  return await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Timed out waiting for relay output")), 5_000);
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

async function findAvailablePort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Could not allocate a local port");
  }
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  return address.port;
}
