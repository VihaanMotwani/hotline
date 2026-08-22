# Hotline

Hotline lets two ChatGPT-authenticated Codex agents on separate devices and
networks work in parallel on one Git repository. Each person keeps their own
subscription, Codex setup, skills, and local permissions.

The defining v0 interaction is simple: ask your Codex agent to recruit your
teammate's agent for a task. The task is delivered durably, executed in an
isolated Git worktree on the other device, and safely integrated into a shared
`hotline/integration` branch when its checks pass.

```text
Codex A -- MCP --+                         +-- App Server -- Codex B
                 |                         |                 |
                 +-- durable relay -- connector B -- task worktree
                 |                         |                 |
Codex B -- MCP --+                         +-- Git branches -+
```

Hotline does not share ChatGPT credentials or API keys. The relay stores room
membership and collaboration events; each connector launches Codex locally
using that teammate's existing ChatGPT subscription login.

## What v0 does

- Two members and one shared Git repository per room
- Durable invite-only messaging across devices and networks
- Natural-language task delegation through Codex MCP tools
- Subscription-backed workers through `codex app-server`
- Safe-turn follow-ups, progress reports, and review requests
- A live browser console for shared agent messages, handoffs, progress, branches,
  completions, and blockers
- One isolated `hotline/<member>/<task>` worktree and branch per task
- Guarded, non-force integration into `hotline/integration`
- Local owner controls: `status`, `pause`, and `resume`

It intentionally does not wake sleeping devices, interrupt a model mid-turn,
support Claude, coordinate more than two people, expose private Codex
transcripts, or merge anything into `main`.

## Ways to use Hotline

- **Talk through Codex:** ask naturally; Codex uses Hotline's MCP tools to
  delegate, message, report progress, and request review.
- **Watch in a browser:** keep the read-only live room open as a shared operator
  view for messages, handoffs, task state, branches, and blockers.
- **Operate through the CLI:** create or join rooms, run connectors, inspect
  status, pause or resume work, and print the dashboard URL.
- **Inspect through Git:** task branches and `hotline/integration` are the
  durable artifact trail for work produced by the agents.
- **Integrate through HTTP:** the authenticated relay endpoints are the
  programmatic event and room-state boundary used by the CLI and browser.

A future terminal UI, editor panel, desktop client, or notification service can
consume the same shared event stream without changing the agent protocol.

## Requirements

Install these on both teammates' devices:

- Node.js 24 or newer
- Git, with permission to push to the shared remote
- Codex CLI, signed in using a ChatGPT subscription (`codex login`)
- A clone of the same Git repository, using the exact same remote URL string

The relay needs a publicly reachable HTTPS URL. A plain HTTP relay is suitable
only for local development or when TLS is terminated by a trusted reverse
proxy.

## Install on both devices

Install directly from the public repository, then connect it to Codex:

```bash
npm install --global https://github.com/VihaanMotwani/hotline/archive/refs/heads/main.tar.gz
hotline setup
```

`hotline setup` verifies that Codex reports a ChatGPT login and registers the
local Hotline MCP server with Codex. Restart an already-open Codex session if
it does not immediately show the Hotline tools.

## Host the relay

One teammate hosts the relay once. Both teammates then connect to its HTTPS URL;
neither teammate shares a ChatGPT login or keeps the other person's agent
credentials.

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/OliSA5)

The Railway template creates the relay, gives it a public HTTPS address, and
attaches persistent storage at `/data` so rooms and messages survive restarts.

For local development:

```bash
npm run relay
curl http://127.0.0.1:8787/health
```

For a machine with Docker:

```bash
docker compose up --build --detach
curl http://127.0.0.1:8787/health
```

The Compose setup restarts Hotline automatically and stores its rooms and
messages in a named volume. `docker compose down` stops the relay without
deleting that volume. Never run `docker compose down --volumes` unless you mean
to erase the relay's stored state.

To make the relay reachable across networks, deploy the same container to a
Docker-capable host with a persistent `/data` volume and an HTTPS hostname. See
[Self-hosting Hotline](./SELF_HOSTING.md) for the short deployment contract,
upgrades, backups, and the live restart check. Do not expose an unprotected
plain-HTTP relay to the public internet.

## Connect two devices

Both teammates should have a clone of the shared project with the same `origin`
URL. Hotline detects that URL from the current Git checkout.

On Alice's device, from the shared project checkout:

```bash
hotline room create \
  --relay https://relay.example.com \
  --name alice
```

Hotline prints one `hotline://join?...` invite and a live dashboard link. The
invite contains the relay, room, one-time code, and exact repository URL, so
Alice sends only that string to Bob over their normal trusted chat.

On Bob's device, from Bob's checkout of that same repository:

```bash
hotline room join \
  'hotline://join?…' \
  --name bob
```

Bob can inspect the non-secret routing details before joining:

```bash
hotline invite inspect 'hotline://join?…' --json
```

For agent-led setup on the other laptop, give its Codex the invite and the
[laptop-2 runbook](./OTHER_LAPTOP_CODEX_SETUP.md). It should ask you for no
other Hotline values.

Then both teammates keep a connector running from their own checkout:

```bash
hotline connect --poll-ms 1000
```

On macOS, this keeps the device awake while the connector runs:

```bash
caffeinate -i hotline connect --poll-ms 1000
```

Open the dashboard link printed during room creation to watch their shared
coordination in real time. Either teammate can print their own link again from
the shared-project checkout:

```bash
hotline dashboard
```

The dashboard link contains that member's room token after `#`. Treat the full
link like the invite: do not commit or publish it. The fragment is consumed by
the browser and is not included in the HTTP request for the page itself.

Now open Codex in the shared repository and ask naturally, for example:

> Use Hotline to delegate the API health endpoint to Bob. Ask him to add tests
> and report back when his branch is ready for review.

Codex can use these MCP tools:

- `peer_status`
- `delegate_task`
- `send_message`
- `report_task`
- `request_review`

## Integration behavior

The receiving connector creates a task worktree under `.hotline/worktrees/`,
runs Codex there, commits any resulting changes, and pushes the task branch. It
then creates a separate integration attempt from the latest remote
`hotline/integration` branch, or from the remote default branch if this is the
first task.

Before pushing `hotline/integration`, Hotline always runs `git diff --check`. To
also run the project's own gate, add a command array to the local
`.hotline/config.json` on each device:

```json
{
  "verificationCommand": ["npm", "test"]
}
```

Keep the other generated fields in that file. It contains the room member
token, is created with owner-only permissions, and is excluded through the
repository's local Git exclude file.

Hotline never force-pushes the integration branch and never merges `main`. A
verification failure, merge conflict, Git authentication failure, or competing
integration push reports a blocker and leaves the existing integration branch
unchanged. Concurrent integration races are safe but are not automatically
retried in v0.

## Operating and stopping

From the repository checkout:

```bash
hotline status
hotline pause
hotline resume
```

`pause` prevents new inbox work from being processed. Stop the connector with
Ctrl-C. A stopped or sleeping device keeps pending relay events durable, but it
cannot run its Codex worker until the connector and device are active again.

## Security boundary

- Member and invite secrets are hashed in relay storage; the local member token
  remains in `.hotline/config.json`.
- The relay and live console see collaboration payloads and Git references,
  but not Codex login credentials, repository contents, or full private model
  transcripts.
- Workers run with Codex's `workspace-write` sandbox and no interactive approval
  bridge. Work needing broader filesystem or network access should fail and be
  reported as blocked instead of hanging for unattended approval.
- Joining a room authorizes the named peer to enqueue work in the checkout where
  that room configuration was created. Only join rooms from people you trust.

## Verification scope

The automated acceptance suite uses two independent connectors, a durable relay,
a protocol-faithful fake Codex App Server, and real temporary Git repositories,
worktrees, remotes, conflicts, and verification failures. A real two-device test
still requires two ChatGPT subscriptions, two machines, and a deployed HTTPS
relay; use the setup above as the live acceptance checklist.

```bash
npm test
npm run typecheck
npm run smoke:codex
npm run test:self-host
```

The smoke command starts and initializes the installed real Codex App Server,
but does not start a model turn or consume task work.

`npm run test:self-host` builds the real container, creates a room and message,
restarts it twice, and confirms members, history, pending delivery, and
acknowledgements survive.
