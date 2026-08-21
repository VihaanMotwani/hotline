import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { test } from "node:test";
import { execFile, spawn } from "node:child_process";

import { startRelayServer } from "../src/relay/server.ts";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliPath = path.join(projectRoot, "src/bin/hotline.ts");
const execute = promisify(execFile);

test("user can create a repository-bound room through the CLI", async (t) => {
  const temporaryRoot = await mkdtemp(path.join(tmpdir(), "hotline-create-"));
  const relay = await startRelayServer({
    dataDirectory: path.join(temporaryRoot, "relay"),
  });
  t.after(() => relay.close());

  const clientDirectory = path.join(temporaryRoot, "alice");
  await mkdir(clientDirectory);
  await execute("git", ["init"], { cwd: clientDirectory });
  await execute(
    "git",
    ["remote", "add", "origin", "https://github.com/example/hackathon.git"],
    { cwd: clientDirectory },
  );

  const result = await runCli(
    [
      "room",
      "create",
      "--relay",
      relay.url,
      "--name",
      "alice",
      "--json",
    ],
    clientDirectory,
  );

  assert.equal(result.exitCode, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.match(output.roomId, /^[0-9a-f-]{36}$/);
  assert.match(output.inviteCode, /^[A-Za-z0-9_-]{20,}$/);
  assert.match(output.invite, /^hotline:\/\/join\?/);

  const inspected = await runCli(
    ["invite", "inspect", output.invite, "--json"],
    clientDirectory,
  );
  assert.equal(inspected.exitCode, 0, inspected.stderr);
  assert.deepEqual(JSON.parse(inspected.stdout), {
    relayUrl: relay.url,
    roomId: output.roomId,
    repository: "https://github.com/example/hackathon.git",
  });

  const config = JSON.parse(
    await readFile(path.join(clientDirectory, ".hotline/config.json"), "utf8"),
  );
  assert.deepEqual(
    {
      relayUrl: config.relayUrl,
      roomId: config.roomId,
      memberName: config.memberName,
      repository: config.repository,
    },
    {
      relayUrl: relay.url,
      roomId: output.roomId,
      memberName: "alice",
      repository: "https://github.com/example/hackathon.git",
    },
  );
  assert.match(config.memberToken, /^[A-Za-z0-9_-]{32,}$/);
});

test("a second user can join the same repository-bound room", async (t) => {
  const temporaryRoot = await mkdtemp(path.join(tmpdir(), "hotline-join-"));
  const relay = await startRelayServer({
    dataDirectory: path.join(temporaryRoot, "relay"),
  });
  t.after(() => relay.close());

  const aliceDirectory = path.join(temporaryRoot, "alice");
  const bobDirectory = path.join(temporaryRoot, "bob");
  await Promise.all([mkdir(aliceDirectory), mkdir(bobDirectory)]);
  const repository = "https://github.com/example/hackathon.git";

  const created = await runCli(
    [
      "room",
      "create",
      "--relay",
      relay.url,
      "--name",
      "alice",
      "--repo",
      repository,
      "--json",
    ],
    aliceDirectory,
  );
  assert.equal(created.exitCode, 0, created.stderr);
  const invitation = JSON.parse(created.stdout);

  const joined = await runCli(
    [
      "room",
      "join",
      invitation.invite,
      "--name",
      "bob",
      "--json",
    ],
    bobDirectory,
  );

  assert.equal(joined.exitCode, 0, joined.stderr);
  const output = JSON.parse(joined.stdout);
  assert.deepEqual(output, { roomId: invitation.roomId, memberName: "bob" });

  const [aliceConfig, bobConfig] = await Promise.all(
    [aliceDirectory, bobDirectory].map(async (directory) =>
      JSON.parse(await readFile(path.join(directory, ".hotline/config.json"), "utf8")),
    ),
  );
  assert.equal(bobConfig.roomId, aliceConfig.roomId);
  assert.equal(bobConfig.repository, aliceConfig.repository);
  assert.notEqual(bobConfig.memberId, aliceConfig.memberId);
  assert.notEqual(bobConfig.memberToken, aliceConfig.memberToken);

  const charlieDirectory = path.join(temporaryRoot, "charlie");
  await mkdir(charlieDirectory);
  const thirdJoin = await runCli(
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
      "charlie",
      "--repo",
      repository,
      "--json",
    ],
    charlieDirectory,
  );
  assert.equal(thirdJoin.exitCode, 1);
  assert.match(thirdJoin.stderr, /room already has two members/i);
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
