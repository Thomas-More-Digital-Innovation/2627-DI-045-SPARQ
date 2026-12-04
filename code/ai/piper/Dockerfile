# Piper text-to-speech over HTTP (POST /synthesize). Downloads the voice on first start
# (download_voices skips files that are already in the /data volume).
FROM python:3.12-slim

RUN pip install --no-cache-dir "piper-tts[http]==1.9.0"
RUN useradd --create-home app && install -d -o app -g app /data
USER app
WORKDIR /data

ENV VOICE=nl_NL-pim-medium
EXPOSE 5000
CMD ["sh", "-c", "python -m piper_tts.download_voices --data-dir /data \"$VOICE\" && exec python -m piper_tts.http_server -m \"$VOICE\" --data-dir /data --extra-models-dir /data --host 0.0.0.0 --port 5000"]
