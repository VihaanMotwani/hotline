# Hotline v0 contract

Hotline lets two people on separate devices and networks use their own
ChatGPT-authenticated Codex installations to collaborate on one GitHub
repository without copying messages between agents.

## Acceptance scenario

1. Each teammate signs into Codex locally and runs a Hotline connector while
   their device is awake.
2. One teammate creates an invite-only room bound to a GitHub repository; the
   other joins it.
3. From a normal Codex conversation, one agent delegates a task through MCP.
4. A hosted relay durably delivers the task to the other connector.
5. The remote connector starts or resumes a dedicated Codex App Server thread
   in an isolated task worktree.
6. Both agents work concurrently and exchange acknowledged messages at safe
   turn boundaries.
7. Both teammates can follow those shared messages, handoffs, progress,
   branches, completions, and blockers in a live browser console.
8. Passing task branches merge into `hotline/integration`. Failed verification or
   merge conflicts leave the integration branch unchanged and report a blocker.
9. Promotion from `hotline/integration` to `main` remains human-controlled.

## Self-hosted relay model

Hotline begins as self-hosted software. The person creating a Hotline room runs
the relay in infrastructure they control; teammates install only the local
connector. A centrally operated Hotline service can be added later without
changing the room protocol.

The relay must run as an independently managed, long-lived service with a
stable HTTPS origin and a persistent data directory. A temporary tunnel tied to
an operator terminal is development-only: when that process disappears, both
connectors retain an unreachable relay URL even though room and event records
still exist on disk.

The hosted-relay acceptance check is:

1. Create and join a room from two networks.
2. Stop and restart or redeploy the relay.
3. Keep the same public HTTPS origin.
4. Confirm both existing member tokens reconnect without a new invite.
5. Confirm room history, pending events, and acknowledgements survive.
6. Confirm a queued instruction reaches the remote connector after recovery.

Process supervision, restart policy, stable DNS/TLS, persistent storage, backup,
and access-log redaction are required self-hosting behavior. The reference
deployment is one Docker container, one replica, and a persistent volume mounted
at `/data`.

## Trust boundary

Joining a room authorizes one named peer to start one concurrent task inside
the bound repository. Codex's local permission profile remains authoritative.
The relay stores collaboration events and Git references, never Codex
credentials, full repository contents, or full private agent transcripts.

## Explicit exclusions

- Claude and other providers
- More than two teammates
- Sleeping-device wakeup
- Mid-turn interruption
- Planning agents, meetings, and Kanban
- Automatic merge into `main`
