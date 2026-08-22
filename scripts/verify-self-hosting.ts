import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import net from "node:net";

const projectName = `hotline-self-host-${randomBytes(6).toString("hex")}`;
const port = await findAvailablePort();
const baseUrl = `http://127.0.0.1:${port}`;
const composeEnvironment = {
  ...process.env,
  HOTLINE_PORT: String(port),
};

try {
  await compose(["up", "--build", "--detach"]);
  await waitForHealth();

  const repository = "https://github.com/example/persistent-room.git";
  const created = await requestJson<{
    roomId: string;
    inviteCode: string;
    memberToken: string;
  }>("/v1/rooms", {
    method: "POST",
    body: { memberName: "alice", repository },
  });
  const joined = await requestJson<{ memberToken: string }>(
    `/v1/rooms/${created.roomId}/join`,
    {
      method: "POST",
      body: {
        inviteCode: created.inviteCode,
        memberName: "bob",
        repository,
      },
    },
  );
  const event = await requestJson<{ eventId: string }>(
    `/v1/rooms/${created.roomId}/events`,
    {
      method: "POST",
      token: created.memberToken,
      body: {
        type: "message.sent",
        payload: { message: "This message must survive a container restart." },
      },
    },
  );

  await compose(["restart"]);
  await waitForHealth();

  const aliceStatus = await requestJson<{ self: { memberName: string } }>(
    `/v1/rooms/${created.roomId}/status`,
    { token: created.memberToken },
  );
  assert.equal(aliceStatus.self.memberName, "alice");

  const history = await requestJson<{
    members: Array<{ memberName: string }>;
    events: Array<{ eventId: string; payload: { message?: string } }>;
  }>(`/v1/rooms/${created.roomId}/history?after=0`, {
    token: created.memberToken,
  });
  assert.deepEqual(
    history.members.map(({ memberName }) => memberName).sort(),
    ["alice", "bob"],
  );
  assert.equal(history.events[0]?.eventId, event.eventId);
  assert.equal(
    history.events[0]?.payload.message,
    "This message must survive a container restart.",
  );

  const pending = await requestJson<{ events: Array<{ eventId: string }> }>(
    `/v1/rooms/${created.roomId}/events?after=0`,
    { token: joined.memberToken },
  );
  assert.deepEqual(
    pending.events.map(({ eventId }) => eventId),
    [event.eventId],
  );

  await requestJson(`/v1/rooms/${created.roomId}/events/${event.eventId}/ack`, {
    method: "POST",
    token: joined.memberToken,
  });
  await compose(["restart"]);
  await waitForHealth();

  const afterAcknowledgement = await requestJson<{ events: unknown[] }>(
    `/v1/rooms/${created.roomId}/events?after=0`,
    { token: joined.memberToken },
  );
  assert.deepEqual(afterAcknowledgement.events, []);

  process.stdout.write(
    "Self-host check passed: room, members, history, pending delivery, and acknowledgements survived restarts.\n",
  );
} finally {
  await compose(["down", "--volumes", "--remove-orphans"]).catch(() => undefined);
}

interface RequestOptions {
  method?: string;
  token?: string;
  body?: Record<string, unknown>;
}

async function requestJson<T = unknown>(
  pathname: string,
  options: RequestOptions = {},
): Promise<T> {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.body ? { "content-type": "application/json" } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const body = (await response.json()) as T & { error?: string };
  assert.equal(response.ok, true, body.error ?? `${response.status} ${response.statusText}`);
  return body;
}

async function waitForHealth(): Promise<void> {
  const deadline = Date.now() + 30_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) return;
      lastError = new Error(`Health check returned ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("Timed out waiting for the self-hosted relay");
}

async function compose(arguments_: string[]): Promise<void> {
  await run("docker", ["compose", "--project-name", projectName, ...arguments_]);
}

async function run(command: string, arguments_: string[]): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, arguments_, {
      env: composeEnvironment,
      stdio: "inherit",
    });
    child.once("error", reject);
    child.once("exit", (exitCode) => {
      if (exitCode === 0) resolve();
      else reject(new Error(`${command} ${arguments_.join(" ")} exited ${exitCode}`));
    });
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
