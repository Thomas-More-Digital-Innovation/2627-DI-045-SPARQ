# Sparq backend

Voice backend built on [Pipecat](https://docs.pipecat.ai): microphone → STT → LLM (with tools) → TTS → speaker, over WebRTC. Login with email and password, users in PostgreSQL.

## Run

```bash
cp code/backend/.env.example code/backend/.env
cd code
docker compose -f docker-compose.ai.yml up --build -d   # local AI: Ollama, Speaches (Whisper), Piper
docker compose up --build -d                            # frontend + backend + database
docker compose exec backend python -m app.cli create-user you@example.com First Last --admin
```

Open http://localhost:3000 and log in. Users talk to agents: each has a name, a photo and a system prompt. Every user makes their own agents under Agents, private by default; an admin can share one with the whole organisation. There is no built-in prompt: without an agent there is no conversation. There is no public sign-up: the first admin is created with `app.cli`; admins add, change and delete other users in the app (Manage → Users).

Using only cloud providers? Set them in `.env` and skip `docker-compose.ai.yml`. The first start of the AI stack downloads a few GB of models; they are kept in Docker volumes.

Frontend development with hot reload, against a running backend:

```bash
cd code/frontend && npm install && npm run dev   # http://localhost:5173
```

## Configure

All settings are explained in [.env.example](.env.example); `CONNECTOR_SECRET` is required. The AI services are **connectors**, set up by admins in the app (Manage > AI connectors): per kind (LLM, STT, TTS) a provider, its URL and API key, and the models and voices agents may use. A new database starts with the local Whisper, Ollama and Piper of `docker-compose.ai.yml` as defaults; admins can delete them. Each agent chooses a connector per kind (or the default), a model, its language and one voice. The user's language (Settings) is the language of the app. To add a language, see `LANGUAGES` in `app/config.py` and `frontend/src/i18n.ts`.

## Code

```
main.py            entry point: checks config, creates tables, adds login, starts the server
app/config.py      languages and the rules every agent gets
app/providers.py   the Pipecat providers a connector can use, and how each is built
app/conversations.py /api/conversations: per conversation a summary, made by the agent's LLM at the end
app/apps.py        /admin/apps and /api/apps: app connectors (ready-made integrations and MCP servers), each user's own login (OAuth or token) or a shared one
app/expiry.py      /api/expiring: keys and tokens with an expiry date within a week (admins: AI and app connectors; everyone: their own tokens), for home
app/integrations/   ready-made: ICS calendar, Trello, Home Assistant, GitHub (one module each)
app/app_tools.py   per voice session: the agent's apps as tools, read/write rules, asking before changing
app/vault.py       encryption of stored secrets (CONNECTOR_SECRET)
app/connectors.py  /admin/connectors (admins) and /api/connectors: AI services, encrypted keys
app/bot.py         the voice pipeline per session
app/handover.py    switching between calling and chatting within one conversation
app/problems.py    a failing AI service, told to the user: which one, why, and when it works again
app/turns.py       whose turn it is: ignoring noise and background voices, waiting out a pause mid-sentence
app/tools/         actions the assistant can take
app/db.py          users, login sessions, agents, connectors
app/auth.py        /auth/login, /auth/logout, /auth/me (GET, PATCH)
app/admin.py       /admin/users: list, create, change, delete (admins only)
app/agents.py      /api/agents: private and shared agents, their photos, who may use or change them
app/guard.py       the guard in front of every route; adds user and agent to /start
app/cli.py         create the first admin
```

- **Actions:** add a module to `app/tools/` and list its function in `TOOLS` in `app/tools/__init__.py`.
- **Providers:** add an entry to `PROVIDERS` in `app/providers.py`; the admin screen follows.
- **Database changes:** tables are created at startup, there are no migrations yet. Changing an existing column needs a manual `ALTER TABLE` (or add Alembic).

## Security

- Only `/auth/*`, `/admin/*` (admins only), `/api/agents` (checks ownership), `/api/connectors` (names only), `/start` and the offer of your own voice session are reachable; every other route of the Pipecat runner is refused, WebSockets included. The bot gets the user and the agent from the database, never from the client; the client only names an agent, and may only use shared ones and its own.
- Connector API keys are encrypted (Fernet, `CONNECTOR_SECRET`) and never sent back to the browser; the bot reads them from the database, they are not part of the session data. A connector URL is the admin's choice and may point anywhere the backend can reach, so only give admin rights to trusted people. Models and voices an agent uses must be allowed by its connector.
- Conversations are never stored: what is said stays in memory during the session; at the end the agent's LLM summarises it and only the summary is saved (visible to that user only, who can delete it). The logs run at INFO (`LOG_LEVEL`), because Pipecat's DEBUG logs contain what is said.
- App connectors (MCP): admins add an MCP server by URL and choose what agents may do there: only read (only tools the server marks read-only), or also write, optionally only after the user agreed (enforced in code: the tool runs only when the same call was proposed before the user's last words). Each user connects their own account in Settings (OAuth with discovery, dynamic client registration and PKCE, or a personal token); tokens are encrypted and only sent to that app's URL: changing the URL or login type logs everyone out of that app. The OAuth login returns to `PUBLIC_URL`/api/apps/callback, and only completes for the user who started it. An admin can instead set one shared token for everyone. User-given links (ICS) must point to public internet addresses; the Home Assistant address is set by the admin and may be on the local network.
- Agent photos: at most 1 MB, JPEG/PNG/WebP, recognised by their bytes (not by name or declared type); served only to users who may use the agent.
- Changes (POST, PUT, PATCH) must be sent as JSON, so another site, even another port on localhost, cannot make a logged-in browser change anything. Paths with `.` or `..` segments are refused (nginx forwards paths as sent).
- Admins cannot demote or delete themselves, so there is always an admin left. Deleting a user logs them out at once.
- Passwords are hashed with Argon2. The session token is a random HttpOnly cookie (`SameSite=Lax`); only its SHA-256 is stored. After 5 failed logins for one email from one address, that address is blocked for that email for 15 minutes; after 30 failed logins from one address (all emails together), the address is blocked. So guesses from elsewhere never lock the real user out. The address comes from nginx (`X-Real-IP`, set there so browsers can't choose it); behind another proxy, have nginx take the real address from it, or everyone shares one address. Users change their password in Settings (with the current one: their other sessions end); an admin can set a new one for someone who forgot theirs (Manage → Users: all their sessions end).
- All ports are bound to `127.0.0.1`, the database is not published at all. The TURN and database passwords are fixed, which is only acceptable for that reason.
- Before exposing this to a network: HTTPS with `COOKIE_SECURE=true`, private TURN and database passwords from secrets, and a rate limit at the proxy.

Piper is GPL-3.0 licensed; keep that in mind if you distribute its Docker image.
