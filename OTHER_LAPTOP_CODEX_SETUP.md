# Hotline: instructions for Codex on laptop 2

You are setting up laptop 2 as the second member of a two-agent Hotline. Work
through this document in order. Perform safe checks and setup autonomously, but
do not invent missing values, copy credentials from another machine, or claim
the laptop is ready without running the final checks.

## Goal

At the end:

- This laptop uses its own ChatGPT-authenticated Codex subscription.
- The Hotline CLI and MCP server are installed from the public Hotline repo.
- This laptop can reach the relay running on laptop 1 or a hosted server.
- The exact shared project repository is cloned locally.
- This laptop has joined the supplied two-person room as `bob`.
- A persistent Hotline connector is running from the shared project checkout.

Do not run a delegated coding task yourself. Laptop 1 will initiate the smoke
task after setup.

## Values you need

Ask the user for any value that has not been supplied. Ask only for the missing
values and never guess them.

```text
SHARED_PROJECT_REPO_URL=<exact Git URL both teammates will use>
RELAY_URL=<reachable relay base URL, with no trailing slash>
ROOM_ID=<room ID created on laptop 1>
INVITE_CODE=<invite code created on laptop 1>
MEMBER_NAME=bob
```

Treat the invite code as a secret. Do not put it in a tracked file, terminal
transcript summary, issue, commit, or chat message to anyone other than the user
who supplied it.

## Safety boundaries

You may:

- Inspect versions, authentication status, MCP configuration, Git state, and
  relay health.
- Clone Hotline's public repository and the confirmed shared project.
- Run `npm ci`, `npm link`, `hotline setup`, and `hotline room join`.
- Start the connector in a persistent terminal session.

Pause and ask the user before:

- Installing or upgrading Node.js, Git, Codex, Tailscale, or another system
  package.
- Starting an interactive ChatGPT or GitHub login.
- Changing firewall, VPN, or router settings.
- Deleting or replacing an existing MCP server that was not created by this
  Hotline installation.
- Overwriting, cleaning, resetting, or otherwise changing a dirty checkout.

Never read, copy, print, or transfer `~/.codex/auth.json`. Never ask for the
other laptop's ChatGPT credentials. Never force-push or merge into `main`.

## 1. Check prerequisites

Run:

```bash
node --version
npm --version
git --version
codex --version
codex login status
```

Requirements:

- Node.js 24 or newer.
- `codex login status` must report that Codex is logged in using ChatGPT.

If Node is too old or a command is missing, pause and ask before installing it.
If Codex is signed out or using an API key, ask the user to run `codex login`
and complete the browser flow using this laptop's own ChatGPT subscription.
Then rerun `codex login status`.

## 2. Clone and install Hotline

Choose a normal development directory and clone the public Hotline source.

```bash
git clone https://github.com/VihaanMotwani/hotline.git
cd hotline
npm ci
npm link
command -v hotline
```

If the clone directory has a different name, use that actual directory. If a
checkout already exists, inspect `git status --short` and
`git remote get-url origin` before using it. Do not overwrite a dirty checkout.

Inspect whether Hotline MCP is already registered:

```bash
codex mcp get hotline --json
```

If it is absent, run:

```bash
hotline setup
codex mcp get hotline --json
```

If it already exists, verify that it is an stdio server whose command points to
this Hotline installation. If it is stale, explain what is stale and ask the
user before running `codex mcp remove hotline` followed by `hotline setup`.

## 3. Verify relay connectivity

Substitute the confirmed relay URL:

```bash
curl -sS <RELAY_URL>/health
```

Expected body:

```json
{"status":"ok"}
```

Do not proceed if this fails. Report the exact error. If the relay URL is a
private Tailscale address, confirm this laptop is connected to the intended
tailnet before suggesting firewall changes.

## 4. Prepare the shared project checkout

Clone using the exact URL supplied by the user:

```bash
git clone <SHARED_PROJECT_REPO_URL>
cd <actual-shared-project-directory>
git remote get-url origin
git status --short
```

The reported origin URL must exactly equal `SHARED_PROJECT_REPO_URL`, including
whether it uses SSH or HTTPS. The checkout must not contain unrelated local
changes. Confirm that this laptop's Git credentials can push to the repository;
do not alter Git credentials without the user's participation.

## 5. Join the room

Run this from the root of the shared project checkout, substituting all values:

```bash
hotline room join \
  --relay <RELAY_URL> \
  --room <ROOM_ID> \
  --invite <INVITE_CODE> \
  --name bob \
  --repo <SHARED_PROJECT_REPO_URL>
```

Do not save the full command in a tracked script because it contains the invite
code. After joining, run:

```bash
hotline status --json
```

Confirm the room ID, local member name, and peer information are correct.

## 6. Start the connector

Still from the shared project root, start this in a persistent terminal or PTY:

```bash
caffeinate -i hotline connect --poll-ms 1000 --json
```

Wait for a line containing:

```json
{"type":"connector.ready"}
```

Keep that process running. If your environment cannot preserve a long-running
terminal after you finish, do not improvise with an opaque background service.
Give the user the exact command above and ask them to keep that terminal open.

## 7. Final verification

Before saying the laptop is ready, freshly verify all of the following:

```bash
codex login status
codex mcp get hotline --json
curl -sS <RELAY_URL>/health
git remote get-url origin
hotline status --json
```

Also confirm the persistent connector emitted `connector.ready` and remains
running.

Your final report must state:

- The Node and Codex versions.
- That authentication is ChatGPT-based, without exposing any credential.
- The Hotline MCP server status.
- The relay health result.
- The exact shared-project origin URL.
- The joined room ID and member name.
- Whether the connector is still running.
- Any step that still requires the user.

Do not call the setup complete if any check is missing or failed.
