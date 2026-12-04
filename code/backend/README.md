# Sparq backend

Voice backend built on [Pipecat](https://docs.pipecat.ai): microphone → STT → LLM (with tools) → TTS → speaker, over WebRTC.

## Run

```bash
cp code/backend/.env.example code/backend/.env
cd code
docker compose up --build                                # frontend + backend, providers from .env
docker compose -f docker-compose.local-ai.yml up --build # everything local incl. Ollama, no API keys
```

Open http://localhost:7860. The first start downloads a few GB of models; they are kept in Docker volumes.

## Configure

All settings are explained in [.env.example](.env.example). Choose a provider per part and fill in only the keys of the cloud providers you use. Restart with `docker compose up` after a change.

When you change `TTS_PROVIDER`, change `TTS_VOICE` too.

Docker on a Mac cannot use the GPU. For faster answers, run Ollama on the Mac itself and set `OLLAMA_BASE_URL=http://host.docker.internal:11434/v1`, or choose a cloud LLM.

## Extend

```
main.py            entry point: loads .env, checks config, starts the server
app/config.py      settings from .env
app/services.py    STT / LLM / TTS per provider
app/bot.py         the voice pipeline per session
app/tools/         actions the assistant can take
```

- **Actions:** add a module to `app/tools/` and list its function in `TOOLS` in `app/tools/__init__.py`.
- **Providers:** see the note at the top of `app/services.py`.

## Security

There is no login and the TURN password is fixed. Both are only acceptable because the ports are bound to `127.0.0.1`. Add authentication, HTTPS and a private TURN password before exposing this to a network.

Piper is GPL-3.0 licensed; keep that in mind if you distribute the Docker image.
