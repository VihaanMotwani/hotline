#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
async function main() {
    const configPath = process.env.HOTLINE_CONFIG_PATH ?? path.join(process.cwd(), ".hotline/config.json");
    const config = JSON.parse(await readFile(configPath, "utf8"));
    const server = new McpServer({ name: "hotline", version: "0.0.0" });
    server.registerTool("delegate_task", {
        title: "Delegate a task to your Hotline peer",
        description: "Send a concrete coding task to the other Codex agent in this repository-bound room.",
        inputSchema: {
            title: z.string().min(1),
            instructions: z.string().min(1),
        },
    }, async ({ title, instructions }) => {
        const response = await fetch(`${config.relayUrl}/v1/rooms/${config.roomId}/events`, {
            method: "POST",
            headers: {
                authorization: `Bearer ${config.memberToken}`,
                "content-type": "application/json",
            },
            body: JSON.stringify({
                type: "task.delegated",
                payload: { title, instructions },
            }),
        });
        const event = (await response.json());
        if (!response.ok || !event.eventId || !event.to) {
            return {
                content: [
                    { type: "text", text: event.error ?? `Relay returned HTTP ${response.status}` },
                ],
                isError: true,
            };
        }
        return {
            content: [
                {
                    type: "text",
                    text: `Task ${event.eventId} queued for ${event.to.memberName}.`,
                },
            ],
        };
    });
    server.registerTool("send_message", {
        title: "Message your Hotline peer",
        description: "Send a durable question, clarification, or coordination update to the other Codex agent.",
        inputSchema: {
            message: z.string().min(1),
        },
    }, async ({ message }) => {
        const response = await fetch(`${config.relayUrl}/v1/rooms/${config.roomId}/events`, {
            method: "POST",
            headers: {
                authorization: `Bearer ${config.memberToken}`,
                "content-type": "application/json",
            },
            body: JSON.stringify({ type: "message.sent", payload: { message } }),
        });
        const event = (await response.json());
        if (!response.ok || !event.eventId || !event.to) {
            return {
                content: [
                    { type: "text", text: event.error ?? `Relay returned HTTP ${response.status}` },
                ],
                isError: true,
            };
        }
        return {
            content: [
                {
                    type: "text",
                    text: `Message ${event.eventId} sent to ${event.to.memberName}.`,
                },
            ],
        };
    });
    server.registerTool("peer_status", {
        title: "Check your Hotline peer",
        description: "Check whether the other member has joined this repository-bound room.",
    }, async () => {
        const response = await fetch(`${config.relayUrl}/v1/rooms/${config.roomId}/status`, { headers: { authorization: `Bearer ${config.memberToken}` } });
        const body = (await response.json());
        if (!response.ok) {
            return {
                content: [
                    { type: "text", text: body.error ?? `Relay returned HTTP ${response.status}` },
                ],
                isError: true,
            };
        }
        return {
            content: [
                {
                    type: "text",
                    text: body.peer
                        ? `${body.peer.memberName} has joined the room.`
                        : "No peer has joined the room yet.",
                },
            ],
        };
    });
    server.registerTool("report_task", {
        title: "Report task progress",
        description: "Send a concise task progress, blocker, or completion update to your peer.",
        inputSchema: {
            status: z.enum(["working", "blocked", "complete"]),
            summary: z.string().min(1),
        },
    }, async ({ status, summary }) => {
        try {
            const event = await postEvent(config, "task.reported", { status, summary });
            return {
                content: [
                    {
                        type: "text",
                        text: `Task status ${event.eventId} reported to ${event.to.memberName}.`,
                    },
                ],
            };
        }
        catch (error) {
            return toolError(error);
        }
    });
    server.registerTool("request_review", {
        title: "Request a peer review",
        description: "Ask the other Codex agent to review a branch or completed change.",
        inputSchema: {
            summary: z.string().min(1),
            branch: z.string().min(1).optional(),
        },
    }, async ({ summary, branch }) => {
        try {
            const event = await postEvent(config, "review.requested", { summary, branch });
            return {
                content: [
                    {
                        type: "text",
                        text: `Review requested from ${event.to.memberName} (${event.eventId}).`,
                    },
                ],
            };
        }
        catch (error) {
            return toolError(error);
        }
    });
    await server.connect(new StdioServerTransport());
}
async function postEvent(config, type, payload) {
    const response = await fetch(`${config.relayUrl}/v1/rooms/${config.roomId}/events`, {
        method: "POST",
        headers: {
            authorization: `Bearer ${config.memberToken}`,
            "content-type": "application/json",
        },
        body: JSON.stringify({ type, payload }),
    });
    const body = (await response.json());
    if (!response.ok || !body.eventId || !body.to) {
        throw new Error(body.error ?? `Relay returned HTTP ${response.status}`);
    }
    return { eventId: body.eventId, to: body.to };
}
function toolError(error) {
    return {
        content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }],
        isError: true,
    };
}
main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
});
