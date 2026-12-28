"""Load the game behind a catalog puzzle for an in-app replay."""
from io import StringIO
import re

import chess
from chess.pgn import read_headers
import httpx

from . import insights, puzzles
from .archive import HTTP_HEADERS, LICHESS


class GameUnavailable(Exception):
    pass


async def replay(row):
    match = re.fullmatch(r"https://lichess\.org/([A-Za-z0-9]{8})(?:/(?:white|black))?/?(?:#\d+)?", row["game_url"])
    if not match:
        raise GameUnavailable("Для этой задачи нет записи партии.")

    async with httpx.AsyncClient(headers=HTTP_HEADERS, timeout=8) as client:
        response = await client.get(
            f"{LICHESS}/game/export/{match[1]}",
            params={"clocks": "false", "evals": "false"},
            headers={"Accept": "application/x-chess-pgn"},
        )
        if response.status_code in (404, 410):
            raise GameUnavailable("Запись этой партии больше недоступна на Lichess.")
        response.raise_for_status()

    positions = insights.positions(response.text)
    if len(positions) < 2:
        raise GameUnavailable("В записи этой партии нет доступных ходов.")
    headers = read_headers(StringIO(response.text))
    puzzle = puzzles.start(row)
    position = puzzle["position"]
    target = chess.Board(position["fen"]).ply() - chess.Board(positions[0]["fen"]).ply()
    # Use the setup move and resulting position. The same position can occur more than once.
    fen = position["fen"].split()[:4]
    matches = (
        step for step, played in enumerate(positions)
        if played["uci"] == position["uci"] and played["fen"].split()[:4] == fen
    )
    return {
        "positions": positions,
        "step": min(matches, key=lambda step: abs(step - target), default=None),
        "orientation": puzzle["orientation"],
        "white": headers.get("White", "?"),
        "black": headers.get("Black", "?"),
        "result": headers.get("Result", "*"),
    }
