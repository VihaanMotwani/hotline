# Self-hosting Hotline

Self-hosting means the relay runs in an account or machine you control. Your
teammate installs the Hotline connector but does not need access to that server.

## What the server must provide

Hotline is one small Docker service. It needs:

- one stable HTTPS hostname;
- one persistent volume mounted at `/data`;
- one running replica;
- automatic restart after a crash or host reboot; and
- a route to the container's HTTP port.

## One-click Railway deployment

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/OliSA5)

The template creates a public Hotline relay and attaches a persistent volume at
`/data`. Railway builds deployments from the public `VihaanMotwani/hotline`
repository's `main` branch.

The container listens on the hosting provider's `PORT` environment variable, or
port `8787` when that variable is absent. `GET /health` returns HTTP 200 when the
relay is ready.

Do not run multiple replicas against the same `/data` volume. The current relay
uses append-only files and keeps active state in one process.

## Run it with Docker Compose

From a Hotline checkout:

```bash
docker compose up --build --detach
curl http://127.0.0.1:8787/health
```

Useful commands:

```bash
docker compose logs --follow relay
docker compose restart relay
docker compose down
```

The service binds to `127.0.0.1` on the host intentionally. Put Caddy, nginx,
Traefik, or your cloud provider's HTTPS proxy in front of it rather than opening
port 8787 directly to the internet.

## Upgrade without losing rooms

```bash
git pull --ff-only
docker compose up --build --detach
```

Compose replaces the container but keeps the named `hotline-data` volume.

## Back up the relay

This writes a compressed copy of `/data` into the current directory:

```bash
docker compose exec --no-TTY relay tar -C /data -czf - . > hotline-backup.tgz
```

Keep the backup private. It contains room metadata, hashed member credentials,
and collaboration events. Test restoration before relying on it for recovery.

## Verify persistence

Run the same public behavior checked in CI and before releases:

```bash
npm run test:self-host
```

The check uses an isolated temporary Compose project and volume. It creates two
members and one pending message, restarts the relay, verifies history and
delivery, acknowledges the message, restarts again, and verifies it is not
redelivered. The temporary containers and volume are removed afterward.

For a linked Railway deployment, the equivalent live check is:

```bash
HOTLINE_RELAY_URL=https://your-relay.example.com \
  npm run test:self-host:railway
```

That check creates one small test room in the hosted relay and restarts the
linked `hotline-relay` service twice. It does not print room secrets.
