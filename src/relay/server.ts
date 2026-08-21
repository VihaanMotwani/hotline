import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, appendFile, readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";

import { renderOperatorConsole } from "./operator-console.ts";

export interface RelayServer {
  url: string;
  close(): Promise<void>;
}

interface StartRelayServerOptions {
  dataDirectory: string;
  host?: string;
  port?: number;
}

interface CreateRoomRequest {
  memberName: string;
  repository: string;
}

interface JoinRoomRequest extends CreateRoomRequest {
  inviteCode: string;
}

interface RoomRecord {
  roomId: string;
  repository: string;
  inviteCodeHash: string;
  creator: {
    memberId: string;
    memberName: string;
    tokenHash: string;
  };
  createdAt: string;
}

interface RelayState {
  dataDirectory: string;
  rooms: Map<string, RoomRecord>;
  membersByTokenHash: Map<string, RelayMember>;
  eventsByRoom: Map<string, RelayEvent[]>;
  acknowledgedEventKeys: Set<string>;
}

interface RelayMember {
  roomId: string;
  memberId: string;
  memberName: string;
  tokenHash: string;
}

interface RelayEvent {
  eventId: string;
  sequence: number;
  roomId: string;
  type: string;
  from: Pick<RelayMember, "memberId" | "memberName">;
  to: Pick<RelayMember, "memberId" | "memberName">;
  payload: Record<string, unknown>;
  createdAt: string;
}

export async function startRelayServer(
  options: StartRelayServerOptions,
): Promise<RelayServer> {
  await mkdir(options.dataDirectory, { recursive: true });
  const rooms = await loadRooms(options.dataDirectory);
  const state: RelayState = {
    dataDirectory: options.dataDirectory,
    rooms,
    membersByTokenHash: await loadMembers(options.dataDirectory, rooms),
    eventsByRoom: await loadEvents(options.dataDirectory),
    acknowledgedEventKeys: await loadAcknowledgements(options.dataDirectory),
  };

  const server = createServer((request, response) => {
    void handleRequest(request, response, state);
  });
  const host = options.host ?? "127.0.0.1";
  const port = options.port ?? 0;

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Relay did not bind to a TCP port");
  }

  return {
    url: `http://${host}:${address.port}`,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  state: RelayState,
): Promise<void> {
  try {
    if (request.method === "GET" && request.url === "/health") {
      return sendJson(response, 200, { status: "ok" });
    }

    const consoleMatch = request.url?.match(/^\/rooms\/([^/?]+)\/?$/);
    if (request.method === "GET" && consoleMatch) {
      const roomId = consoleMatch[1];
      if (!roomId || !state.rooms.has(roomId)) {
        return sendJson(response, 404, { error: "room not found" });
      }
      return sendHtml(response, 200, renderOperatorConsole(roomId));
    }

    if (request.method === "POST" && request.url === "/v1/rooms") {
      const body = await readJson<CreateRoomRequest>(request);
      if (!body.memberName?.trim() || !body.repository?.trim()) {
        return sendJson(response, 400, { error: "memberName and repository are required" });
      }

      const roomId = randomUUID();
      const memberId = randomUUID();
      const inviteCode = randomBytes(24).toString("base64url");
      const memberToken = randomBytes(32).toString("base64url");
      const record: RoomRecord = {
        roomId,
        repository: body.repository,
        inviteCodeHash: digest(inviteCode),
        creator: {
          memberId,
          memberName: body.memberName,
          tokenHash: digest(memberToken),
        },
        createdAt: new Date().toISOString(),
      };
      state.rooms.set(roomId, record);
      state.membersByTokenHash.set(digest(memberToken), {
        roomId,
        memberId,
        memberName: body.memberName,
        tokenHash: digest(memberToken),
      });
      await appendFile(
        path.join(state.dataDirectory, "rooms.jsonl"),
        `${JSON.stringify(record)}\n`,
        { encoding: "utf8", mode: 0o600 },
      );

      return sendJson(response, 201, {
        roomId,
        memberId,
        inviteCode,
        memberToken,
      });
    }

    const joinMatch = request.url?.match(/^\/v1\/rooms\/([^/]+)\/join$/);
    if (request.method === "POST" && joinMatch) {
      const roomId = joinMatch[1];
      if (!roomId) return sendJson(response, 404, { error: "room not found" });
      const body = await readJson<JoinRoomRequest>(request);
      const room = state.rooms.get(roomId);
      if (!room) {
        return sendJson(response, 404, { error: "room not found" });
      }
      if (digest(body.inviteCode ?? "") !== room.inviteCodeHash) {
        return sendJson(response, 403, { error: "invalid invite code" });
      }
      const memberCount = [...state.membersByTokenHash.values()].filter(
        (member) => member.roomId === roomId,
      ).length;
      if (memberCount >= 2) {
        return sendJson(response, 409, { error: "room already has two members" });
      }
      if (body.repository !== room.repository) {
        return sendJson(response, 409, { error: "repository does not match the room" });
      }
      if (!body.memberName?.trim()) {
        return sendJson(response, 400, { error: "memberName is required" });
      }

      const memberId = randomUUID();
      const memberToken = randomBytes(32).toString("base64url");
      const member: RelayMember = {
        roomId,
        memberId,
        memberName: body.memberName,
        tokenHash: digest(memberToken),
      };
      state.membersByTokenHash.set(member.tokenHash, member);
      await appendFile(
        path.join(state.dataDirectory, "members.jsonl"),
        `${JSON.stringify({
          ...member,
          joinedAt: new Date().toISOString(),
        })}\n`,
        { encoding: "utf8", mode: 0o600 },
      );
      return sendJson(response, 201, { roomId, memberId, memberToken });
    }

    const historyMatch = request.url?.match(/^\/v1\/rooms\/([^/?]+)\/history(?:\?.*)?$/);
    if (request.method === "GET" && historyMatch) {
      const roomId = historyMatch[1];
      if (!roomId) return sendJson(response, 404, { error: "room not found" });
      const member = authenticate(request, state, roomId);
      if (!member) return sendJson(response, 401, { error: "invalid member token" });
      const room = state.rooms.get(roomId);
      if (!room) return sendJson(response, 404, { error: "room not found" });
      const url = new URL(request.url ?? "", "http://relay.local");
      const requestedAfter = Number.parseInt(url.searchParams.get("after") ?? "0", 10);
      const after = Number.isFinite(requestedAfter) ? requestedAfter : 0;
      const members = [...state.membersByTokenHash.values()]
        .filter((candidate) => candidate.roomId === roomId)
        .map(({ memberId, memberName }) => ({ memberId, memberName }));
      const events = (state.eventsByRoom.get(roomId) ?? []).filter(
        (event) => event.sequence > after,
      );
      return sendJson(response, 200, {
        roomId,
        repository: room.repository,
        members,
        events,
      });
    }

    const eventCollectionMatch = request.url?.match(/^\/v1\/rooms\/([^/?]+)\/events(?:\?.*)?$/);
    if (eventCollectionMatch) {
      const roomId = eventCollectionMatch[1];
      if (!roomId) return sendJson(response, 404, { error: "room not found" });
      const member = authenticate(request, state, roomId);
      if (!member) {
        return sendJson(response, 401, { error: "invalid member token" });
      }

      if (request.method === "POST") {
        const body = await readJson<{ type: string; payload: Record<string, unknown> }>(request);
        if (!body.type || !body.payload || typeof body.payload !== "object") {
          return sendJson(response, 400, { error: "type and payload are required" });
        }
        const peer = [...state.membersByTokenHash.values()].find(
          (candidate) => candidate.roomId === roomId && candidate.memberId !== member.memberId,
        );
        if (!peer) {
          return sendJson(response, 409, { error: "the room has no peer yet" });
        }
        const roomEvents = state.eventsByRoom.get(roomId) ?? [];
        const event: RelayEvent = {
          eventId: randomUUID(),
          sequence: (roomEvents.at(-1)?.sequence ?? 0) + 1,
          roomId,
          type: body.type,
          from: { memberId: member.memberId, memberName: member.memberName },
          to: { memberId: peer.memberId, memberName: peer.memberName },
          payload: body.payload,
          createdAt: new Date().toISOString(),
        };
        roomEvents.push(event);
        state.eventsByRoom.set(roomId, roomEvents);
        await appendFile(
          path.join(state.dataDirectory, "events.jsonl"),
          `${JSON.stringify(event)}\n`,
          { encoding: "utf8", mode: 0o600 },
        );
        return sendJson(response, 201, event);
      }

      if (request.method === "GET") {
        const url = new URL(request.url ?? "", "http://relay.local");
        const after = Number.parseInt(url.searchParams.get("after") ?? "0", 10);
        const events = (state.eventsByRoom.get(roomId) ?? []).filter(
          (event) =>
            event.sequence > after &&
            event.to.memberId === member.memberId &&
            !state.acknowledgedEventKeys.has(acknowledgementKey(member.memberId, event.eventId)),
        );
        return sendJson(response, 200, { events });
      }
    }

    const acknowledgementMatch = request.url?.match(
      /^\/v1\/rooms\/([^/]+)\/events\/([^/]+)\/ack$/,
    );
    if (request.method === "POST" && acknowledgementMatch) {
      const roomId = acknowledgementMatch[1];
      const eventId = acknowledgementMatch[2];
      if (!roomId || !eventId) return sendJson(response, 404, { error: "event not found" });
      const member = authenticate(request, state, roomId);
      if (!member) return sendJson(response, 401, { error: "invalid member token" });
      const event = (state.eventsByRoom.get(roomId) ?? []).find(
        (candidate) => candidate.eventId === eventId && candidate.to.memberId === member.memberId,
      );
      if (!event) return sendJson(response, 404, { error: "event not found" });
      const key = acknowledgementKey(member.memberId, eventId);
      if (!state.acknowledgedEventKeys.has(key)) {
        state.acknowledgedEventKeys.add(key);
        await appendFile(
          path.join(state.dataDirectory, "acknowledgements.jsonl"),
          `${JSON.stringify({
            roomId,
            eventId,
            memberId: member.memberId,
            acknowledgedAt: new Date().toISOString(),
          })}\n`,
          { encoding: "utf8", mode: 0o600 },
        );
      }
      return sendJson(response, 200, { acknowledged: true });
    }

    const statusMatch = request.url?.match(/^\/v1\/rooms\/([^/]+)\/status$/);
    if (request.method === "GET" && statusMatch) {
      const roomId = statusMatch[1];
      if (!roomId) return sendJson(response, 404, { error: "room not found" });
      const member = authenticate(request, state, roomId);
      if (!member) return sendJson(response, 401, { error: "invalid member token" });
      const peer = [...state.membersByTokenHash.values()].find(
        (candidate) => candidate.roomId === roomId && candidate.memberId !== member.memberId,
      );
      return sendJson(response, 200, {
        roomId,
        self: { memberId: member.memberId, memberName: member.memberName },
        peer: peer
          ? { memberId: peer.memberId, memberName: peer.memberName, status: "joined" }
          : null,
      });
    }

    sendJson(response, 404, { error: "not found" });
  } catch (error) {
    sendJson(response, 500, {
      error: error instanceof Error ? error.message : "unknown relay error",
    });
  }
}

async function readJson<T>(request: IncomingMessage): Promise<T> {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
  }
  return JSON.parse(body) as T;
}

function sendJson(response: ServerResponse, statusCode: number, body: unknown): void {
  response.writeHead(statusCode, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

function sendHtml(response: ServerResponse, statusCode: number, body: string): void {
  response.writeHead(statusCode, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  response.end(body);
}

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function authenticate(
  request: IncomingMessage,
  state: RelayState,
  roomId: string,
): RelayMember | undefined {
  const authorization = request.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) return undefined;
  const member = state.membersByTokenHash.get(digest(authorization.slice("Bearer ".length)));
  return member?.roomId === roomId ? member : undefined;
}

async function loadRooms(dataDirectory: string): Promise<Map<string, RoomRecord>> {
  const rooms = new Map<string, RoomRecord>();
  try {
    const content = await readFile(path.join(dataDirectory, "rooms.jsonl"), "utf8");
    for (const line of content.split("\n")) {
      if (!line) continue;
      const room = JSON.parse(line) as RoomRecord;
      rooms.set(room.roomId, room);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return rooms;
}

async function loadMembers(
  dataDirectory: string,
  rooms: Map<string, RoomRecord>,
): Promise<Map<string, RelayMember>> {
  const members = new Map<string, RelayMember>();
  for (const room of rooms.values()) {
    const creator: RelayMember = {
      roomId: room.roomId,
      memberId: room.creator.memberId,
      memberName: room.creator.memberName,
      tokenHash: room.creator.tokenHash,
    };
    members.set(creator.tokenHash, creator);
  }
  for (const member of await readJsonLines<RelayMember>(path.join(dataDirectory, "members.jsonl"))) {
    members.set(member.tokenHash, member);
  }
  return members;
}

async function loadEvents(dataDirectory: string): Promise<Map<string, RelayEvent[]>> {
  const eventsByRoom = new Map<string, RelayEvent[]>();
  for (const event of await readJsonLines<RelayEvent>(path.join(dataDirectory, "events.jsonl"))) {
    const roomEvents = eventsByRoom.get(event.roomId) ?? [];
    roomEvents.push(event);
    eventsByRoom.set(event.roomId, roomEvents);
  }
  return eventsByRoom;
}

async function loadAcknowledgements(dataDirectory: string): Promise<Set<string>> {
  const acknowledgements = await readJsonLines<{ memberId: string; eventId: string }>(
    path.join(dataDirectory, "acknowledgements.jsonl"),
  );
  return new Set(
    acknowledgements.map(({ memberId, eventId }) => acknowledgementKey(memberId, eventId)),
  );
}

function acknowledgementKey(memberId: string, eventId: string): string {
  return `${memberId}:${eventId}`;
}

async function readJsonLines<T>(filePath: string): Promise<T[]> {
  try {
    const content = await readFile(filePath, "utf8");
    return content
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as T);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}
