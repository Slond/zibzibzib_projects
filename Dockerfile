FROM python:3.11-slim-bookworm AS app-base

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app/ ./app/
COPY clients/activity/ ./clients/activity/
COPY migrations/ ./migrations/
COPY alembic.ini ./

FROM app-base AS chess-runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends stockfish zstd \
    && rm -rf /var/lib/apt/lists/*
ENV CHESS_STOCKFISH=/usr/games/stockfish

FROM chess-runtime AS chess-worker
CMD ["python", "-m", "app.services.chess.worker"]

FROM chess-runtime AS web

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8199"]
