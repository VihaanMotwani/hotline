# Set up Hotline on laptop 2

This file is an agent runbook. If you are Codex on laptop 2, perform the safe
steps yourself. The user should only need to give you one value:

```text
HOTLINE_INVITE=<the complete hotline://join?... string from laptop 1>
```

The invite already contains the relay URL, room ID, one-time invite code, and
exact shared-project Git URL. Treat the full string as a secret until the room
is joined. Do not put it in a commit, issue, tracked file, or final transcript.

## 1. Check this laptop

Run:

```bash
node --version
npm --version
git --version
codex --version
codex login status
```

Hotline requires Node.js 24 or newer and Codex signed in with this laptop's own
ChatGPT subscription. Ask before installing or upgrading system software or
starting an interactive login. Never read or copy `~/.codex/auth.json`.

## 2. Install Hotline from its public repository

No private Hotline repository URL or local Hotline clone is needed:

```bash
npm install --global https://github.com/VihaanMotwani/hotline/archive/refs/heads/main.tar.gz
hotline setup
codex mcp get hotline --json
```

If a `hotline` MCP entry already exists, inspect it before replacing it. Ask
before removing an entry that was not created by this installation.

## 3. Inspect the one-time invite

Run the following with the supplied invite:

```bash
hotline invite inspect '<HOTLINE_INVITE>' --json
```

This safely prints the relay URL, room ID, and repository URL without printing
the embedded invite code separately. Check relay health at the printed URL:

```bash
curl -sS <printed-relay-url>/health
```

Continue only if the response is `{"status":"ok"}`.

## 4. Prepare the shared project

Clone the repository URL printed by `hotline invite inspect`, or reuse an
existing clean checkout whose `origin` exactly matches it:

```bash
git clone <printed-repository-url>
cd <shared-project-directory>
git remote get-url origin
git status --short
```

Do not overwrite, clean, reset, or reuse a dirty checkout. Do not change Git
credentials without the user.

## 5. Join with the single invite

From the shared-project root, run:

```bash
hotline room join '<HOTLINE_INVITE>' --name bob
hotline status --json
hotline dashboard
```

The invite supplies all other join fields. The relay rejects another member
after the two-person room is full. `hotline dashboard` prints Bob's private
viewer link for the live shared coordination console. Treat the complete link
as a secret because its URL fragment contains Bob's room token.

## 6. Keep the connector running

From the same shared-project root:

```bash
caffeinate -i hotline connect --poll-ms 1000 --json
```

Wait for `{"type":"connector.ready"}` and keep that process alive. If your
environment cannot preserve it, give the user that exact command instead of
silently starting an opaque background service.

## Final verification

Before claiming readiness, freshly check:

```bash
codex login status
codex mcp get hotline --json
git remote get-url origin
hotline status --json
```

Also confirm relay health and that the connector is still running. Report any
remaining user action. Do not expose credentials or the complete invite in the
report.
