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
