# done (family-center)

Self-hosted family virtual personal assistant. Aggregates calendars, emails, school/sports schedules, party invitations, and tasks into one console. Bidirectional chat over Telegram and SMS. AI-generated weekly digests and conflict alerts. MCP server exposes family data to Gemini and other MCP clients.

## Stack

- **Frontend**: Vite + React + TypeScript
- **Backend**: Node + Express + TypeScript, Drizzle ORM on SQLite
- **AI**: Google Gemini (gemini-3.5-flash) via @google/genai (chat agent + digest + invitation parser)
- **Queues**: BullMQ + Redis; node-cron for scheduling
- **Channels**: Telegram (telegraf) + Twilio SMS; WhatsApp later
- **Deployment**: Docker Compose behind Caddy on a self-hosted server

## Layout

The repository is structured as a unified monorepo containing both the metadata specifications and implementation layers:

```
done/
├── AGENTS.md                  ← agent conventions and registry rules
├── vision.html                ← product narrative and vision
├── ROADMAP.md                 ← workflow-organized execution plan
├── kanban.html                ← execution kanban board
├── assets/                    ← doc assets and images
│
├── agents/                    ← specifications for subagents in the swarm
├── testing/                   ← agentic browser e2e framework
├── shared/                    ← shared types consumed by every package
├── server/                    ← Express API, integrations, sync workers, chat agent, MCP tool registry
├── web/                       ← Vite + React dashboard
├── mcp/                       ← MCP server (separate process, shares registry with server)
└── docker/                    ← Dockerfiles + Caddyfile (Caddy reverse proxy configurations)
```

## Getting started

```sh
cp .env.example .env
# Fill in MASTER_KEY (openssl rand -hex 32), HOUSEHOLD_PASSPHRASE,
# GEMINI_API_KEY, GOOGLE_CLIENT_ID/SECRET, TELEGRAM_BOT_TOKEN,
# TWILIO_*, etc.

pnpm install
pnpm typecheck
pnpm db:generate
docker compose up -d --build
```

Visit https://family.local (or your `PUBLIC_BASE_URL`), enter the household passphrase, then connect integrations from Settings.

## Implementation status

Foundation pass complete — every cross-cutting interface, type, DB table, and Docker service is locked. See `/Users/alexandrabergin/.gemini/antigravity/brain/1b0e8601-4783-4a4a-a7a8-e73900160ec8/implementation_plan.md` for the swarm execution plan covering Wave 1 (Google Calendar, Gmail, Weather, MCP read tools, Telegram, Twilio SMS, chat agent + write tools, Today view), Wave 2 (invitation parser, TeamSnap, SignupGenius, Todoist, smart alerts, more views), and Wave 3 (WhatsApp, Drive, weekly digest, settings UI, ops).

