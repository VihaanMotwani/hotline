import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Script } from "node:vm";

import { startRelayServer } from "../src/relay/server.ts";

test("a room member can read the complete shared coordination history", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "hotline-console-"));
  const relay = await startRelayServer({ dataDirectory: path.join(root, "relay") });
  t.after(() => relay.close());

  const room = await postJson(`${relay.url}/v1/rooms`, {
    memberName: "alice",
    repository: "https://github.com/example/hotline-demo.git",
  });
  const bob = await postJson(`${relay.url}/v1/rooms/${room.roomId}/join`, {
    memberName: "bob",
    repository: "https://github.com/example/hotline-demo.git",
    inviteCode: room.inviteCode,
  });

  const question = await postJson(
    `${relay.url}/v1/rooms/${room.roomId}/events`,
    { type: "message.sent", payload: { message: "Should the API return 204 or 200?" } },
    room.memberToken,
  );
  await postJson(
    `${relay.url}/v1/rooms/${room.roomId}/events/${question.eventId}/ack`,
    {},
    bob.memberToken,
  );
  await postJson(
    `${relay.url}/v1/rooms/${room.roomId}/events`,
    {
      type: "task.reported",
      payload: { status: "working", summary: "Using 204; integration test is next." },
    },
    bob.memberToken,
  );

  const response = await fetch(`${relay.url}/v1/rooms/${room.roomId}/history?after=0`, {
    headers: { authorization: `Bearer ${room.memberToken}` },
  });
  assert.equal(response.status, 200);
  const history = (await response.json()) as Record<string, any>;
  assert.deepEqual(
    history.members.map((member: { memberName: string }) => member.memberName),
    ["alice", "bob"],
  );
  assert.equal(history.repository, "https://github.com/example/hotline-demo.git");
  assert.deepEqual(
    history.events.map((event: { type: string; from: { memberName: string } }) => [
      event.type,
      event.from.memberName,
    ]),
    [
      ["message.sent", "alice"],
      ["task.reported", "bob"],
    ],
  );
});

test("the relay serves a live operator console for a room", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "hotline-console-page-"));
  const relay = await startRelayServer({ dataDirectory: path.join(root, "relay") });
  t.after(() => relay.close());
  const room = await postJson(`${relay.url}/v1/rooms`, {
    memberName: "alice",
    repository: "https://github.com/example/hotline-demo.git",
  });

  const response = await fetch(`${relay.url}/rooms/${room.roomId}`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html/);
  const page = await response.text();
  assert.match(page, /<title>Hotline · Live Room<\/title>/);
  assert.match(page, /id="hotline-room"/);
  assert.match(page, /aria-live="polite"/);
  assert.match(page, /\/history\?after=/);
  assert.match(page, /Shared coordination only/i);
  assert.doesNotMatch(page, new RegExp(room.memberToken));
  const inlineScript = page.match(/<script>([\s\S]+)<\/script>/)?.[1];
  assert.ok(inlineScript, "dashboard should include its live polling script");
  assert.doesNotThrow(() => new Script(inlineScript));
});

async function postJson(
  url: string,
  body: Record<string, unknown>,
  token?: string,
): Promise<Record<string, any>> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    assert.fail(`${response.status}: ${await response.text()}`);
  }
  return (await response.json()) as Record<string, any>;
}
