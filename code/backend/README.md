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

All settings are explained in [.env.example](.env.example). Choose a provider per part and fill in only the keys of the cloud providers you use. Each user talks in their own language (English or Dutch, set in Settings or by an admin; default English). When you change `TTS_PROVIDER`, set a voice per language (`TTS_VOICE_EN`, `TTS_VOICE_NL`). To add a language, see `LANGUAGES` in `app/config.py` and `frontend/src/i18n.ts`. Models and voice of the local AI are also set in `docker-compose.ai.yml`; keep both in sync.

## Code

```
main.py            entry point: checks config, creates tables, adds login, starts the server
app/config.py      settings from .env
app/services.py    STT / LLM / TTS per provider
app/bot.py         the voice pipeline per session
app/tools/         actions the assistant can take
app/db.py          users and login sessions
app/auth.py        /auth/login, /auth/logout, /auth/me (GET, PATCH)
app/admin.py       /admin/users: list, create, change, delete (admins only)
app/agents.py      /api/agents: private and shared agents, their photos, who may use or change them
app/guard.py       the guard in front of every route; adds user, language and agent to /start
app/cli.py         create the first admin
```

- **Actions:** add a module to `app/tools/` and list its function in `TOOLS` in `app/tools/__init__.py`.
- **Providers:** see the note at the top of `app/services.py`.
- **Database changes:** tables are created at startup, there are no migrations yet. Changing an existing column needs a manual `ALTER TABLE` (or add Alembic).

## Security

- Only `/auth/*`, `/admin/*` (admins only), `/api/agents` (checks ownership), `/start` and the offer of your own voice session are reachable; every other route of the Pipecat runner is refused, WebSockets included. The bot gets the user, their language and the agent from the database, never from the client; the client only names an agent, and may only use shared ones and its own.
- Agent photos: at most 1 MB, JPEG/PNG/WebP, recognised by their bytes (not by name or declared type); served only to users who may use the agent.
- Changes (POST, PUT, PATCH) must be sent as JSON, so another site, even another port on localhost, cannot make a logged-in browser change anything. Paths with `.` or `..` segments are refused (nginx forwards paths as sent).
- Admins cannot demote or delete themselves, so there is always an admin left. Deleting a user logs them out at once.
- Passwords are hashed with Argon2. The session token is a random HttpOnly cookie (`SameSite=Lax`); only its SHA-256 is stored. After 5 failed logins an email is locked for 15 minutes.
- All ports are bound to `127.0.0.1`, the database is not published at all. The TURN and database passwords are fixed, which is only acceptable for that reason.
- Before exposing this to a network: HTTPS with `COOKIE_SECURE=true`, private TURN and database passwords from secrets, and a rate limit at the proxy.

Piper is GPL-3.0 licensed; keep that in mind if you distribute its Docker image.
