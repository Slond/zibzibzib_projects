FROM python:3.11-slim-bookworm AS chess-runtime

RUN sed -i 's|http://deb.debian.org/|https://deb.debian.org/|g' /etc/apt/sources.list.d/debian.sources \
    && apt-get -o Acquire::Retries=3 -o Acquire::https::No-Cache=true -o APT::Update::Error-Mode=any update \
    && apt-get install -y --no-install-recommends stockfish zstd \
    && rm -rf /var/lib/apt/lists/*
ENV CHESS_STOCKFISH=/usr/games/stockfish

FROM chess-runtime AS app-base

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app/ ./app/
COPY clients/activity/ ./clients/activity/
COPY migrations/ ./migrations/
COPY alembic.ini ./

FROM app-base AS chess-worker
CMD ["python", "-m", "app.services.chess.worker"]

FROM app-base AS web

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8199"]
