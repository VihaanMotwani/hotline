import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliPath = path.join(projectRoot, "dist/bin/hotline.js");
const mcpPath = path.join(projectRoot, "dist/bin/hotline-mcp.js");
const fakeCodexCliPath = path.join(projectRoot, "tests/fixtures/fake-codex-cli.ts");

test("setup verifies subscription auth and installs the Hotline MCP server", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "hotline-setup-"));
  const logPath = path.join(root, "codex-cli.jsonl");
  const result = await runCli(["setup", "--json"], root, {
    HOTLINE_CODEX_CLI_COMMAND: process.execPath,
    HOTLINE_CODEX_CLI_ARGS_JSON: JSON.stringify([fakeCodexCliPath]),
    HOTLINE_FAKE_CODEX_CLI_LOG: logPath,
  });

  assert.equal(result.exitCode, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    type: "setup.ready",
    authentication: "ChatGPT",
    mcpServer: "hotline",
  });
  const invocations = (await readFile(logPath, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(invocations, [
    ["login", "status"],
    ["mcp", "add", "hotline", "--", process.execPath, mcpPath],
  ]);
});

test("the installable package exposes a compiled JavaScript CLI", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "hotline-package-cli-"));
  const manifest = JSON.parse(
    await readFile(path.join(projectRoot, "package.json"), "utf8"),
  ) as { bin: { hotline: string } };
  assert.match(manifest.bin.hotline, /\.js$/);

  const result = await runPackagedCli(
    manifest.bin.hotline,
    [
      "invite",
      "inspect",
      "hotline://join?relay=https%3A%2F%2Frelay.example.com&room=room-1&invite=secret&repo=git%40github.com%3Aacme%2Fproject.git",
      "--json",
    ],
    root,
  );
  assert.equal(result.exitCode, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    relayUrl: "https://relay.example.com",
    roomId: "room-1",
    repository: "git@github.com:acme/project.git",
  });
});

async function runCli(
  arguments_: string[],
  cwd: string,
  environment: Record<string, string>,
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

async function runPackagedCli(
  relativeCliPath: string,
  arguments_: string[],
  cwd: string,
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(projectRoot, relativeCliPath), ...arguments_], {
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
