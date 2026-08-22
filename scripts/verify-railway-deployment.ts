import assert from "node:assert/strict";
import { spawn } from "node:child_process";

const baseUrl = requiredEnvironment("HOTLINE_RELAY_URL").replace(/\/$/, "");
const service = process.env.HOTLINE_RAILWAY_SERVICE ?? "hotline-relay";
const repository = "https://github.com/example/hotline-hosted-persistence-check.git";

await waitForHealth();

const created = await requestJson<{
  roomId: string;
  inviteCode: string;
  memberToken: string;
}>("/v1/rooms", {
  method: "POST",
  body: { memberName: "persistence-check-a", repository },
});
const joined = await requestJson<{ memberToken: string }>(
  `/v1/rooms/${created.roomId}/join`,
  {
    method: "POST",
    body: {
      inviteCode: created.inviteCode,
      memberName: "persistence-check-b",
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
      payload: { message: "Hosted persistence check" },
    },
  },
);

await restartRailwayService();
await waitForHealth();

const history = await requestJson<{
  members: Array<{ memberName: string }>;
  events: Array<{ eventId: string }>;
}>(`/v1/rooms/${created.roomId}/history?after=0`, {
  token: created.memberToken,
});
assert.deepEqual(
  history.members.map(({ memberName }) => memberName).sort(),
  ["persistence-check-a", "persistence-check-b"],
);
assert.equal(history.events[0]?.eventId, event.eventId);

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
await restartRailwayService();
await waitForHealth();

const afterAcknowledgement = await requestJson<{ events: unknown[] }>(
  `/v1/rooms/${created.roomId}/events?after=0`,
  { token: joined.memberToken },
);
assert.deepEqual(afterAcknowledgement.events, []);

process.stdout.write(
  "Railway check passed: the public origin and all relay state survived two hosted restarts.\n",
);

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
  const deadline = Date.now() + 90_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/health`, { cache: "no-store" });
      if (response.ok) return;
      lastError = new Error(`Health check returned ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("Timed out waiting for the hosted relay");
}

async function restartRailwayService(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      "railway",
      ["restart", "--service", service, "--yes", "--json"],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => (stderr += chunk));
    child.once("error", reject);
    child.once("exit", (exitCode) => {
      if (exitCode === 0) resolve();
      else reject(new Error(stderr.trim() || `railway restart exited ${exitCode}`));
    });
  });
}

function requiredEnvironment(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}
