"""Server-side attempts and Elo-style ratings for the puzzle trainer."""
from contextlib import contextmanager
import json
import os
from pathlib import Path
import sqlite3
from uuid import uuid4

from . import puzzles

CALIBRATION = 10


@contextmanager
def state():
    path = Path(os.getenv("CHESS_PUZZLE_DB", "data/chess-puzzles.sqlite3")).with_name("chess-puzzle-ratings.sqlite3")
    db = sqlite3.connect(path, timeout=10)
    db.row_factory = sqlite3.Row
    try:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS rating (
                user_id INTEGER PRIMARY KEY, points REAL NOT NULL, played INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS attempt (
                user_id INTEGER PRIMARY KEY, token TEXT NOT NULL, puzzle TEXT NOT NULL,
                step INTEGER NOT NULL DEFAULT 0, helped INTEGER NOT NULL DEFAULT 0,
                hint INTEGER NOT NULL DEFAULT 0, last_answer TEXT
            );
            CREATE TABLE IF NOT EXISTS rated_puzzle (
                user_id INTEGER NOT NULL, puzzle TEXT NOT NULL, PRIMARY KEY(user_id, puzzle)
            ) WITHOUT ROWID;
        """)
        with db:
            db.execute("BEGIN IMMEDIATE")
            yield db
    finally:
        db.close()


def profile(db, user_id):
    row = db.execute("SELECT points, played FROM rating WHERE user_id=?", (user_id,)).fetchone()
    if row is None:
        return None
    return {"rating": round(row["points"]), "calibration": min(row["played"], CALIBRATION), "target": CALIBRATION}


def completed(user_id, identity):
    with state() as db:
        return db.execute(
            "SELECT 1 FROM rated_puzzle WHERE user_id=? AND puzzle=?", (user_id, identity)
        ).fetchone() is not None


def initialize(db, user_id, recent):
    seed = round(sum(recent) / len(recent)) if recent else 800
    db.execute("INSERT OR IGNORE INTO rating(user_id, points) VALUES (?,?)", (user_id, seed))
    return profile(db, user_id)


def start(db, user_id, row):
    token = uuid4().hex
    db.execute("""INSERT INTO attempt(user_id, token, puzzle) VALUES (?,?,?)
               ON CONFLICT(user_id) DO UPDATE SET token=excluded.token, puzzle=excluded.puzzle,
               step=0, helped=0, hint=0, last_answer=NULL""", (user_id, token, row["source_id"]))
    return puzzles.start(row) | {"attempt": token}


def score(db, user_id, row, solved):
    old = db.execute("SELECT points, played FROM rating WHERE user_id=?", (user_id,)).fetchone()
    inserted = db.execute("INSERT OR IGNORE INTO rated_puzzle VALUES (?,?)", (user_id, row["source_id"]))
    if not inserted.rowcount:
        return {"profile": profile(db, user_id), "delta": 0, "rated": False}
    points, played = old
    expected = 1 / (1 + 10 ** ((row["rating"] - points) / 400))
    next_points = max(100, points + (64 if played < CALIBRATION else 32) * (int(solved) - expected))
    db.execute("UPDATE rating SET points=?, played=played+1 WHERE user_id=?", (next_points, user_id))
    return {"profile": profile(db, user_id), "delta": round(next_points) - round(points), "rated": True}


def action(db, user_id, row, token, step, kind, move):
    attempt = db.execute(
        "SELECT * FROM attempt WHERE user_id=? AND token=? AND puzzle=?", (user_id, token, row["source_id"])
    ).fetchone()
    if attempt is None:
        raise ValueError("Эта попытка больше не активна. Начни новую задачу.")
    current = attempt["step"]
    if attempt["last_answer"] and (current == -1 or step == current - 1):
        return json.loads(attempt["last_answer"])
    if step != current:
        raise ValueError("Позиция изменилась. Начни новую задачу.")
    helped, hinted = bool(attempt["helped"]), bool(attempt["hint"])
    if kind == "hint":
        helped = True
        if hinted:
            result = puzzles.play(row, step, "next")
            result["shown"] = True
        else:
            result = puzzles.play(row, step, "hint")
            hinted = True
    elif kind == "skip":
        result = {"done": True, "game_url": row["game_url"]}
    else:
        result = puzzles.play(row, step, kind, move)
        helped = helped or result.get("status") == "wrong"

    terminal = kind in ("reveal", "skip") or result.get("done", False)
    next_step = current
    previous_answer = attempt["last_answer"]
    if terminal:
        result |= score(db, user_id, row, kind not in ("skip", "reveal") and not helped)
        next_step = -1
        previous_answer = json.dumps(result)
    elif result.get("status") == "correct":
        next_step += 1
        hinted = False
        previous_answer = json.dumps(result)
    db.execute("UPDATE attempt SET step=?, helped=?, hint=?, last_answer=? WHERE user_id=?",
               (next_step, helped, hinted, previous_answer, user_id))
    return result
