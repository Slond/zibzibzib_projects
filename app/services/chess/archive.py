"""Normalize completed public games from the two platform APIs."""
from __future__ import annotations

import io
import json
import re
from datetime import datetime, timedelta, timezone
from urllib.parse import unquote, urlsplit

import chess.pgn
import httpx

CHESSCOM = "https://api.chess.com/pub"
LICHESS = "https://lichess.org"
HTTP_HEADERS = {"User-Agent": "ZibChessTutor/1.0 (+https://github.com/Slond/zibzibzib_projects)"}
USERNAME = r"[a-zA-Z0-9_-]{2,40}"


class ImportErrorMessage(ValueError):
    pass


class RateLimited(Exception):
    pass


def profile_from_url(value: str) -> tuple[str, str]:
    value = value.strip()
    url = urlsplit(value if "://" in value else "https://" + value)
    if url.scheme.lower() not in {"http", "https"} or url.username or url.password or ":" in url.netloc:
        raise ValueError("Укажите обычную ссылку на профиль.")
    if url.hostname in {"chess.com", "www.chess.com"}:
        platform, path = "chesscom", "/member/"
    elif url.hostname in {"lichess.org", "www.lichess.org"}:
        platform, path = "lichess", "/@/"
    else:
        raise ValueError("Поддерживаются ссылки Chess.com и Lichess.org.")
    match = re.fullmatch(path + f"({USERNAME})/?", url.path)
    if not match:
        raise ValueError("Укажите ссылку вида chess.com/member/имя или lichess.org/@/имя.")
    return platform, match[1].lower()


def provider_status(response: httpx.Response) -> None:
    if response.status_code == 429:
        raise RateLimited
    if response.status_code in {404, 410}:
        raise ImportErrorMessage("Профиль или архив больше недоступен на платформе.")
    response.raise_for_status()


def read_pgn(pgn: str) -> chess.pgn.Game | None:
    try:
        game = chess.pgn.read_game(io.StringIO(pgn))
    except ValueError:
        return None
    return game if game and not game.errors else None


def utc_timestamp(value: int | float) -> datetime:
    return datetime.fromtimestamp(value, tz=timezone.utc).replace(tzinfo=None)


def normalize(platform: str, username: str, raw: dict) -> dict | None:
    pgn = raw.get("pgn")
    if not isinstance(pgn, str) or not pgn.strip():
        return None
    lichess = platform == "lichess"
    if lichess:
        game_id = raw.get("id", "")
        if not isinstance(game_id, str) or not re.fullmatch(r"[A-Za-z0-9]{8}", game_id):
            return None
        url = f"{LICHESS}/{game_id}"
        if raw.get("status") in {"created", "started", "aborted", "noStart"}:
            return None
        players = raw.get("players") or {}
        white, black = players.get("white", {}), players.get("black", {})
        names = [
            (player.get("user") or {}).get("id") or (player.get("user") or {}).get("name") or "Гость"
            for player in (white, black)
        ]
        played_at = utc_timestamp((raw.get("lastMoveAt") or raw["createdAt"]) / 1000)
        opening_data = raw.get("opening") or {}
        speed = raw.get("speed", "other")
        variant = raw.get("variant", "standard")
    else:
        path = urlsplit(raw.get("url", "")).path
        match = re.fullmatch(r"/(?:game/)?(live|daily)/(?:game/)?(\d+)/?", path)
        if not match:
            return None
        game_id = f"{match[1]}:{match[2]}"
        url = f"https://www.chess.com/game/{match[1]}/{match[2]}"
        white, black = raw.get("white", {}), raw.get("black", {})
        names = [player.get("username") or "Гость" for player in (white, black)]
        played_at = utc_timestamp(raw["end_time"])
        opening_data = {}
        speed = raw.get("time_class", "other")
        variant = "standard" if raw.get("rules", "chess") == "chess" else raw["rules"]
    if username == names[0].lower():
        color, mine, opponent = "white", white, names[1]
    elif username == names[1].lower():
        color, mine, opponent = "black", black, names[0]
    else:
        return None
    headers = chess.pgn.read_headers(io.StringIO(pgn)) or {}
    result = headers.get("Result", "*")
    if result in {"1-0", "0-1"}:
        outcome = "win" if (result == "1-0") == (color == "white") else "loss"
    elif result == "1/2-1/2":
        outcome = "draw"
    elif lichess and raw.get("winner") in {"white", "black"}:
        outcome = "win" if raw["winner"] == color else "loss"
    elif not lichess and mine.get("result") == "win":
        outcome = "win"
    elif not lichess and (black if color == "white" else white).get("result") == "win":
        outcome = "loss"
    else:
        outcome = "unknown"

    parsed = read_pgn(pgn)
    eco = opening_data.get("eco") or headers.get("ECO") or ""
    eco = eco if re.fullmatch(r"[A-E]\d{2}", eco) else ""
    opening = opening_data.get("name") or headers.get("Opening")
    eco_url = headers.get("ECOUrl") or raw.get("eco") or ""
    if not opening and isinstance(eco_url, str):
        opening = unquote(urlsplit(eco_url).path.rstrip("/").rsplit("/", 1)[-1]).replace("-", " ")
    speed = "daily" if speed == "correspondence" else speed
    plies = sum(1 for _ in parsed.mainline_moves()) if parsed else 0
    return {
        "external_id": game_id, "url": url, "played_at": played_at, "speed": speed[:24],
        "variant": variant[:32], "color": color, "result": outcome, "opponent": opponent[:80],
        "rating": mine.get("rating"), "rated": bool(raw.get("rated")),
        "time_control": (headers.get("TimeControl") or str(raw.get("time_control") or ""))[:32],
        "opening": (opening or eco or "Не определён")[:180], "eco": eco,
        "plies": plies, "pgn": pgn,
        "analysis_state": "queued" if variant == "standard" and plies else "skipped",
    }


async def games_from_api(client: httpx.AsyncClient, platform: str, username: str, last_sync: datetime | None):
    async def get(url):
        response = await client.get(url, headers=HTTP_HEADERS)
        provider_status(response)
        return response.json()

    # Network destinations are constructed from fixed hosts and validated IDs, never a submitted URL.
    if platform == "chesscom":
        base = f"{CHESSCOM}/player/{username}/games"
        archives = (await get(f"{base}/archives")).get("archives", [])
        first_month = (last_sync - timedelta(days=2)).strftime("%Y/%m") if last_sync else ""
        months = sorted({
            match[1] for url in archives
            if (match := re.fullmatch(re.escape(base) + r"/(\d{4}/(?:0[1-9]|1[0-2]))/?", url, re.I))
        }, reverse=True)
        for month in months:
            if month >= first_month:
                for game in (await get(f"{base}/{month}")).get("games", []):
                    yield game
        return

    params = {"pgnInJson": "true", "clocks": "true", "opening": "true", "finished": "true"}
    if last_sync:
        overlap = (last_sync - timedelta(days=2)).replace(tzinfo=timezone.utc)
        params["since"] = str(int(overlap.timestamp() * 1000))
    async with client.stream(
        "GET", f"{LICHESS}/api/games/user/{username}",
        headers={**HTTP_HEADERS, "Accept": "application/x-ndjson"}, params=params,
    ) as response:
        provider_status(response)
        async for line in response.aiter_lines():
            if line.strip():
                yield json.loads(line)
