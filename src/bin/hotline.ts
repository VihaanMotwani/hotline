#!/usr/bin/env node

import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { runCodexTask } from "../codex/app-server-client.ts";
import { integrateTaskWorktree, prepareTaskWorktree } from "../git/worktrees.ts";
import { startRelayServer } from "../relay/server.ts";

interface RoomMembershipResponse {
  roomId: string;
  memberId: string;
  memberToken: string;
  inviteCode?: string;
}

const execute = promisify(execFile);

async function main(): Promise<void> {
  const arguments_ = process.argv.slice(2);
  if (arguments_[0] === "setup") {
    await setupCodex(parseFlags(arguments_.slice(1)));
    return;
  }
  if (arguments_[0] === "status") {
    await showStatus(parseFlags(arguments_.slice(1)));
    return;
  }
  if (arguments_[0] === "dashboard") {
    await showDashboard(parseFlags(arguments_.slice(1)));
    return;
  }
  if (arguments_[0] === "pause" || arguments_[0] === "resume") {
    await setPaused(arguments_[0] === "pause", parseFlags(arguments_.slice(1)));
    return;
  }
  if (arguments_[0] === "connect") {
    const flags = parseFlags(arguments_.slice(1));
    if (flags.has("once")) await connectOnce(flags);
    else await connectContinuously(flags);
    return;
  }
  if (arguments_[0] === "relay" && arguments_[1] === "start") {
    await runRelay(parseFlags(arguments_.slice(2)));
    return;
  }
  if (arguments_[0] === "invite" && arguments_[1] === "inspect") {
    const invite = arguments_[2];
    if (!invite) throw new Error("Usage: hotline invite inspect INVITE [--json]");
    const flags = parseFlags(arguments_.slice(3));
    const invitation = parseInvitation(invite);
    const output = {
      relayUrl: invitation.relayUrl,
      roomId: invitation.roomId,
      repository: invitation.repository,
    };
    process.stdout.write(
      flags.has("json")
        ? `${JSON.stringify(output)}\n`
        : [
            `Relay: ${output.relayUrl}`,
            `Room: ${output.roomId}`,
            `Repository: ${output.repository}`,
          ].join("\n") + "\n",
    );
    return;
  }
  const action = arguments_[1];
  if (arguments_[0] !== "room" || (action !== "create" && action !== "join")) {
    throw new Error(
      "Usage: hotline room create --relay URL --name NAME [--repo URL] | hotline room join INVITE --name NAME",
    );
  }

  const inviteArgument =
    action === "join" && arguments_[2] && !arguments_[2].startsWith("--")
      ? arguments_[2]
      : undefined;
  const flags = parseFlags(arguments_.slice(inviteArgument ? 3 : 2));
  const invitation = inviteArgument ? parseInvitation(inviteArgument) : undefined;
  const relayUrl = (invitation?.relayUrl ?? requiredFlag(flags, "relay")).replace(/\/$/, "");
  const memberName = requiredFlag(flags, "name");
  const repository =
    invitation?.repository ?? optionalFlag(flags, "repo") ?? (await detectRepository());

  const roomId =
    action === "join" ? invitation?.roomId ?? requiredFlag(flags, "room") : undefined;
  const inviteCode =
    action === "join" ? invitation?.inviteCode ?? requiredFlag(flags, "invite") : undefined;
  const endpoint = action === "create" ? "/v1/rooms" : `/v1/rooms/${roomId}/join`;
  const response = await fetch(`${relayUrl}${endpoint}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ memberName, repository, inviteCode }),
  });
  const body = (await response.json()) as RoomMembershipResponse & { error?: string };
  if (!response.ok) {
    throw new Error(body.error ?? `Relay returned HTTP ${response.status}`);
  }

  const configDirectory = path.join(process.cwd(), ".hotline");
  await mkdir(configDirectory, { recursive: true });
  await writeFile(
    path.join(configDirectory, "config.json"),
    `${JSON.stringify(
      {
        relayUrl,
        roomId: body.roomId,
        memberId: body.memberId,
        memberName,
        memberToken: body.memberToken,
        repository,
      },
      null,
      2,
    )}\n`,
    { encoding: "utf8", mode: 0o600 },
  );
  await excludeLocalHotlineDirectory(process.cwd());

  if (flags.has("json")) {
    const output =
      action === "create"
        ? {
            roomId: body.roomId,
            inviteCode: body.inviteCode,
            invite: createInvitation({
              relayUrl,
              roomId: body.roomId,
              inviteCode: requiredInviteCode(body),
              repository,
            }),
            dashboardUrl: createDashboardUrl({
              relayUrl,
              roomId: body.roomId,
              memberToken: body.memberToken,
            }),
          }
        : { roomId: body.roomId, memberName };
    process.stdout.write(`${JSON.stringify(output)}\n`);
  } else {
    const message =
      action === "create"
        ? [
            `Room ${body.roomId} created.`,
            "Share this one-time invite with your teammate:",
            createInvitation({
              relayUrl,
              roomId: body.roomId,
              inviteCode: requiredInviteCode(body),
              repository,
            }),
            "Watch the room live:",
            createDashboardUrl({
              relayUrl,
              roomId: body.roomId,
              memberToken: body.memberToken,
            }),
          ].join("\n\n")
        : `Joined room ${body.roomId} as ${memberName}`;
    process.stdout.write(`${message}\n`);
  }
}

interface HotlineInvitation {
  relayUrl: string;
  roomId: string;
  inviteCode: string;
  repository: string;
}

function createInvitation(invitation: HotlineInvitation): string {
  const url = new URL("hotline://join");
  url.searchParams.set("relay", invitation.relayUrl);
  url.searchParams.set("room", invitation.roomId);
  url.searchParams.set("invite", invitation.inviteCode);
  url.searchParams.set("repo", invitation.repository);
  return url.toString();
}

function parseInvitation(value: string): HotlineInvitation {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Invalid Hotline invite");
  }
  if (url.protocol !== "hotline:" || url.hostname !== "join") {
    throw new Error("Invalid Hotline invite");
  }
  const requiredParameter = (name: string): string => {
    const item = url.searchParams.get(name);
    if (!item) throw new Error("Invalid Hotline invite");
    return item;
  };
  return {
    relayUrl: requiredParameter("relay"),
    roomId: requiredParameter("room"),
    inviteCode: requiredParameter("invite"),
    repository: requiredParameter("repo"),
  };
}

function requiredInviteCode(response: RoomMembershipResponse): string {
  if (!response.inviteCode) throw new Error("Relay response is missing an invite code");
  return response.inviteCode;
}

function createDashboardUrl(config: Pick<HotlineConfig, "relayUrl" | "roomId" | "memberToken">): string {
  return `${config.relayUrl.replace(/\/$/, "")}/rooms/${encodeURIComponent(config.roomId)}#token=${encodeURIComponent(config.memberToken)}`;
}

async function showDashboard(flags: Map<string, string | true>): Promise<void> {
  const config = await readConfig();
  const dashboardUrl = createDashboardUrl(config);
  process.stdout.write(
    flags.has("json") ? `${JSON.stringify({ dashboardUrl })}\n` : `${dashboardUrl}\n`,
  );
}

async function showStatus(flags: Map<string, string | true>): Promise<void> {
  const config = await readConfig();
  const response = await fetch(`${config.relayUrl}/v1/rooms/${config.roomId}/status`, {
    headers: { authorization: `Bearer ${config.memberToken}` },
  });
  const body = (await response.json()) as {
    peer?: { memberId: string; memberName: string; status: string } | null;
    error?: string;
  };
  if (!response.ok) throw new Error(body.error ?? `Relay returned HTTP ${response.status}`);
  const status = {
    roomId: config.roomId,
    memberName: config.memberName,
    paused: config.paused ?? false,
    peer: body.peer ?? null,
  };
  process.stdout.write(
    flags.has("json") ? `${JSON.stringify(status)}\n` : `${JSON.stringify(status, null, 2)}\n`,
  );
}

async function setPaused(
  paused: boolean,
  flags: Map<string, string | true>,
): Promise<void> {
  const configPath = hotlineConfigPath();
  const config = await readConfig();
  config.paused = paused;
  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  const result = { type: paused ? "connector.paused" : "connector.resumed" };
  process.stdout.write(
    flags.has("json")
      ? `${JSON.stringify(result)}\n`
      : paused
        ? "Hotline connector paused.\n"
        : "Hotline connector resumed.\n",
  );
}

async function setupCodex(flags: Map<string, string | true>): Promise<void> {
  const command = process.env.HOTLINE_CODEX_CLI_COMMAND ?? "codex";
  const baseArguments = parseCodexArguments(process.env.HOTLINE_CODEX_CLI_ARGS_JSON) ?? [];
  const authentication = await runExternal(command, [...baseArguments, "login", "status"]);
  if (!`${authentication.stdout}\n${authentication.stderr}`.includes("ChatGPT")) {
    throw new Error("Codex must be signed in with ChatGPT subscription access");
  }
  const mcpPath = fileURLToPath(new URL("./hotline-mcp.js", import.meta.url));
  await runExternal(command, [
    ...baseArguments,
    "mcp",
    "add",
    "hotline",
    "--",
    process.execPath,
    mcpPath,
  ]);
  const result = {
    type: "setup.ready",
    authentication: "ChatGPT",
    mcpServer: "hotline",
  };
  process.stdout.write(
    flags.has("json")
      ? `${JSON.stringify(result)}\n`
      : "Hotline is connected to your ChatGPT-authenticated Codex installation.\n",
  );
}

async function runExternal(
  command: string,
  arguments_: string[],
): Promise<{ stdout: string; stderr: string }> {
  try {
    return await execute(command, arguments_, { encoding: "utf8", env: process.env });
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr?.trim();
    throw new Error(stderr || `${command} exited unsuccessfully`);
  }
}

async function runRelay(flags: Map<string, string | true>): Promise<void> {
  const hostValue = flags.get("host");
  const portValue = flags.get("port");
  const host = typeof hostValue === "string" ? hostValue : "127.0.0.1";
  const configuredPort = typeof portValue === "string" ? portValue : process.env.PORT;
  const port = configuredPort === undefined ? 8787 : Number.parseInt(configuredPort, 10);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error("PORT or --port must be an integer between 0 and 65535");
  }
  const relay = await startRelayServer({
    dataDirectory: requiredFlag(flags, "data-dir"),
    host,
    port,
  });
  if (flags.has("json")) {
    process.stdout.write(`${JSON.stringify({ type: "relay.ready", url: relay.url })}\n`);
  } else {
    process.stdout.write(`Hotline relay ready at ${relay.url}\n`);
  }
  await new Promise<void>((resolve) => {
    process.once("SIGINT", resolve);
    process.once("SIGTERM", resolve);
  });
  await relay.close();
}

interface HotlineConfig {
  relayUrl: string;
  roomId: string;
  memberId: string;
  memberName: string;
  memberToken: string;
  repository: string;
  cursor?: number;
  workerThreadId?: string;
  workerDirectory?: string;
  verificationCommand?: string[];
  paused?: boolean;
}

async function connectOnce(
  flags: Map<string, string | true>,
  suppressEmptyOutput = false,
): Promise<void> {
  const configPath = hotlineConfigPath();
  const config = await readConfig();
  if (config.paused) {
    if (flags.has("json") && !suppressEmptyOutput) process.stdout.write("[]\n");
    return;
  }
  const response = await fetch(
    `${config.relayUrl}/v1/rooms/${config.roomId}/events?after=${config.cursor ?? 0}`,
    { headers: { authorization: `Bearer ${config.memberToken}` } },
  );
  const body = (await response.json()) as {
    events?: Array<{
      eventId: string;
      sequence: number;
      type: string;
      payload: Record<string, unknown>;
    }>;
    error?: string;
  };
  if (!response.ok || !body.events) {
    throw new Error(body.error ?? `Relay returned HTTP ${response.status}`);
  }
  for (const event of body.events) {
    if (event.type === "task.delegated") {
      try {
        const worktree =
          process.env.HOTLINE_SKIP_GIT === "1"
            ? { directory: process.cwd() }
            : await prepareTaskWorktree({
                repositoryRoot: process.cwd(),
                memberName: config.memberName,
                taskId: event.eventId,
              });
        const result = await runCodexTask({
          cwd: worktree.directory,
          title: requiredString(event.payload, "title"),
          instructions: requiredString(event.payload, "instructions"),
          hotlineConfigPath: configPath,
          threadId: config.workerThreadId,
          command: process.env.HOTLINE_CODEX_COMMAND,
          arguments: parseCodexArguments(process.env.HOTLINE_CODEX_ARGS_JSON),
        });
        config.workerThreadId = result.threadId;
        config.workerDirectory = worktree.directory;
        const integration =
          "branch" in worktree
            ? await integrateTaskWorktree({
                repositoryRoot: process.cwd(),
                worktree,
                taskId: event.eventId,
                verificationCommand: config.verificationCommand,
              })
            : {};
        await sendEvent(config, "task.completed", {
          taskEventId: event.eventId,
          ...result,
          ...integration,
        });
      } catch (error) {
        await sendEvent(config, "task.blocked", {
          taskEventId: event.eventId,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
    if (
      event.type === "message.sent" ||
      event.type === "task.reported" ||
      event.type === "review.requested"
    ) {
      const turn = coordinationTurn(event.type, event.payload);
      const result = await runCodexTask({
        cwd: config.workerDirectory ?? process.cwd(),
        title: turn.title,
        instructions: turn.instructions,
        hotlineConfigPath: configPath,
        threadId: config.workerThreadId,
        command: process.env.HOTLINE_CODEX_COMMAND,
        arguments: parseCodexArguments(process.env.HOTLINE_CODEX_ARGS_JSON),
      });
      config.workerThreadId = result.threadId;
      await sendEvent(config, "message.delivered", {
        messageEventId: event.eventId,
        sourceEventType: event.type,
        ...result,
      });
    }
    await acknowledgeEvent(config, event.eventId);
  }
  const latestSequence = body.events.at(-1)?.sequence;
  if (latestSequence !== undefined) {
    config.cursor = latestSequence;
    await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
  }
  if (flags.has("json") && (!suppressEmptyOutput || body.events.length > 0)) {
    process.stdout.write(`${JSON.stringify(body.events)}\n`);
  } else if (!flags.has("json")) {
    for (const event of body.events) process.stdout.write(`${JSON.stringify(event)}\n`);
  }
}

function hotlineConfigPath(): string {
  return path.join(process.cwd(), ".hotline/config.json");
}

async function readConfig(): Promise<HotlineConfig> {
  return JSON.parse(await readFile(hotlineConfigPath(), "utf8")) as HotlineConfig;
}

async function connectContinuously(flags: Map<string, string | true>): Promise<void> {
  const pollValue = flags.get("poll-ms");
  const pollMilliseconds =
    typeof pollValue === "string" ? Number.parseInt(pollValue, 10) : 1_000;
  if (!Number.isFinite(pollMilliseconds) || pollMilliseconds < 10) {
    throw new Error("--poll-ms must be an integer of at least 10");
  }
  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  if (flags.has("json")) {
    process.stdout.write(`${JSON.stringify({ type: "connector.ready" })}\n`);
  } else {
    process.stdout.write("Hotline connector ready.\n");
  }
  try {
    while (!stopping) {
      await connectOnce(flags, true);
      if (!stopping) await new Promise((resolve) => setTimeout(resolve, pollMilliseconds));
    }
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}

async function sendEvent(
  config: HotlineConfig,
  type: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const response = await fetch(`${config.relayUrl}/v1/rooms/${config.roomId}/events`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${config.memberToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ type, payload }),
  });
  const body = (await response.json()) as { error?: string };
  if (!response.ok) throw new Error(body.error ?? `Relay returned HTTP ${response.status}`);
}

async function acknowledgeEvent(config: HotlineConfig, eventId: string): Promise<void> {
  const response = await fetch(
    `${config.relayUrl}/v1/rooms/${config.roomId}/events/${eventId}/ack`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${config.memberToken}` },
    },
  );
  const body = (await response.json()) as { error?: string };
  if (!response.ok) throw new Error(body.error ?? `Relay returned HTTP ${response.status}`);
}

function requiredString(value: Record<string, unknown>, key: string): string {
  const item = value[key];
  if (typeof item !== "string" || item.length === 0) {
    throw new Error(`Received task is missing ${key}`);
  }
  return item;
}

function coordinationTurn(
  type: "message.sent" | "task.reported" | "review.requested",
  payload: Record<string, unknown>,
): { title: string; instructions: string } {
  if (type === "message.sent") {
    return {
      title: "Follow-up message from your Hotline peer",
      instructions: requiredString(payload, "message"),
    };
  }
  if (type === "task.reported") {
    return {
      title: "Task update from your Hotline peer",
      instructions: [
        `Status: ${requiredString(payload, "status")}`,
        `Summary: ${requiredString(payload, "summary")}`,
      ].join("\n"),
    };
  }
  const branch = typeof payload.branch === "string" ? `\nBranch: ${payload.branch}` : "";
  return {
    title: "Review request from your Hotline peer",
    instructions: `Review request: ${requiredString(payload, "summary")}${branch}`,
  };
}

function parseCodexArguments(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const parsed = JSON.parse(value) as unknown;
  if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === "string")) {
    throw new Error("HOTLINE_CODEX_ARGS_JSON must be a JSON array of strings");
  }
  return parsed;
}

async function excludeLocalHotlineDirectory(repositoryRoot: string): Promise<void> {
  const gitDirectory = path.join(repositoryRoot, ".git");
  try {
    const stats = await import("node:fs/promises").then(({ stat }) => stat(gitDirectory));
    if (!stats.isDirectory()) return;
    const excludePath = path.join(gitDirectory, "info", "exclude");
    const current = await readFile(excludePath, "utf8").catch(() => "");
    if (current.split("\n").includes(".hotline/")) return;
    await mkdir(path.dirname(excludePath), { recursive: true });
    await appendFile(excludePath, `${current.endsWith("\n") || current.length === 0 ? "" : "\n"}.hotline/\n`, "utf8");
  } catch {
    // Non-Git directories remain useful for relay-only development and tests.
  }
}

function parseFlags(arguments_: string[]): Map<string, string | true> {
  const flags = new Map<string, string | true>();
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (!argument?.startsWith("--")) {
      throw new Error(`Unexpected argument: ${argument ?? ""}`);
    }
    const name = argument.slice(2);
    if (name === "json" || name === "once") {
      flags.set(name, true);
      continue;
    }
    const value = arguments_[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for --${name}`);
    }
    flags.set(name, value);
    index += 1;
  }
  return flags;
}

function requiredFlag(flags: Map<string, string | true>, name: string): string {
  const value = flags.get(name);
  if (typeof value !== "string") {
    throw new Error(`Missing required flag --${name}`);
  }
  return value;
}

function optionalFlag(flags: Map<string, string | true>, name: string): string | undefined {
  const value = flags.get(name);
  return typeof value === "string" ? value : undefined;
}

async function detectRepository(): Promise<string> {
  try {
    const result = await runExternal("git", ["remote", "get-url", "origin"]);
    const repository = result.stdout.trim();
    if (repository) return repository;
  } catch {
    // The user-facing error below covers non-Git directories and missing origins.
  }
  throw new Error("Missing --repo and unable to detect the Git origin from this directory");
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
