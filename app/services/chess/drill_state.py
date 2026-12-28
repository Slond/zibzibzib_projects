"""Short-lived, private training sessions shared by application processes."""
from contextlib import contextmanager
import json
import os
from pathlib import Path
import sqlite3
from time import time
from uuid import uuid4

LIFETIME = 24 * 60 * 60
MAX_SESSIONS = 16


@contextmanager
def database():
    path = Path(os.getenv("CHESS_PUZZLE_DB", "data/chess-puzzles.sqlite3"))
    path = path.with_name("chess-drills.sqlite3")
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=5)
    db.row_factory = sqlite3.Row
    try:
        db.execute("""
            CREATE TABLE IF NOT EXISTS drill (
                id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, mode TEXT NOT NULL,
                payload TEXT NOT NULL, round INTEGER NOT NULL DEFAULT 0,
                feedback TEXT, updated INTEGER NOT NULL
            )
        """)
        db.execute("CREATE INDEX IF NOT EXISTS drill_user ON drill(user_id, updated)")
        with db:
            yield db
    finally:
        db.close()


def create(user_id, mode, payload):
    now = int(time())
    identity = uuid4().hex
    with database() as db:
        db.execute("DELETE FROM drill WHERE updated < ?", (now - LIFETIME,))
        db.execute("""
            DELETE FROM drill WHERE id IN (
                SELECT id FROM drill WHERE user_id=? ORDER BY updated DESC, rowid DESC LIMIT -1 OFFSET ?
            )
        """, (user_id, MAX_SESSIONS - 1))
        db.execute("INSERT INTO drill(id, user_id, mode, payload, updated) VALUES (?, ?, ?, ?, ?)",
                   (identity, user_id, mode, json.dumps(payload), now))
    return get(user_id, identity)


def get(user_id, identity):
    with database() as db:
        row = db.execute("SELECT * FROM drill WHERE id=? AND user_id=? AND updated>=?",
                         (identity, user_id, int(time()) - LIFETIME)).fetchone()
    if row is None:
        return None
    return {
        "id": row["id"], "mode": row["mode"], "round": row["round"],
        "payload": json.loads(row["payload"]), "feedback": json.loads(row["feedback"]) if row["feedback"] else None,
    }


def answer(user_id, identity, round_number, feedback):
    now = int(time())
    with database() as db:
        db.execute("""
            UPDATE drill SET feedback=?, updated=?
            WHERE id=? AND user_id=? AND round=? AND feedback IS NULL AND updated>=?
        """, (json.dumps(feedback), now, identity, user_id, round_number, now - LIFETIME))
    return get(user_id, identity)


def advance(user_id, identity, round_number):
    now = int(time())
    with database() as db:
        db.execute("""
            UPDATE drill SET round=round+1, feedback=NULL, updated=?
            WHERE id=? AND user_id=? AND round=? AND feedback IS NOT NULL AND updated>=?
        """, (now, identity, user_id, round_number, now - LIFETIME))
    return get(user_id, identity)
