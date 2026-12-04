FROM python:3.12-slim

RUN useradd --create-home app && install -d -o app -g app /home/app/.cache
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY main.py ./
COPY app ./app
USER app
ENV PYTHONUNBUFFERED=1
EXPOSE 7860
CMD ["python", "main.py", "--host", "0.0.0.0"]
