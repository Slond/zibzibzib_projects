"""Read the published puzzle catalog and play solutions one move at a time."""
from contextlib import contextmanager
import os
from pathlib import Path
import random
import sqlite3

import chess

from .puzzle_import import BANDS

BAND_LABELS = ("До 1000", "1000–1399", "1400–1799", "1800–2199", "2200 и выше")
THEMES = {
    "mix": "Все темы",
    "opening": "Дебют", "middlegame": "Миттельшпиль", "endgame": "Эндшпиль",
    "pawnEndgame": "Пешечный эндшпиль", "rookEndgame": "Ладейный эндшпиль",
    "bishopEndgame": "Слоновый эндшпиль", "knightEndgame": "Коневой эндшпиль",
    "queenEndgame": "Ферзевый эндшпиль", "queenRookEndgame": "Ферзь и ладья",
    "mate": "Матовые комбинации", "mateIn1": "Мат в один", "mateIn2": "Мат в два",
    "mateIn3": "Мат в три", "mateIn4": "Мат в четыре", "mateIn5": "Мат в пять и более",
    "backRankMate": "Мат по последней горизонтали", "smotheredMate": "Спёртый мат",
    "arabianMate": "Арабский мат", "anastasiaMate": "Мат Анастасии", "bodenMate": "Мат Бодена",
    "doubleBishopMate": "Мат двумя слонами", "dovetailMate": "Ласточкин хвост",
    "hookMate": "Крюковой мат", "killBoxMate": "Мат в клетке", "vukovicMate": "Мат Вуковича",
    "fork": "Вилка", "pin": "Связка", "skewer": "Сквозная атака", "discoveredAttack": "Вскрытое нападение",
    "doubleCheck": "Двойной шах", "hangingPiece": "Незащищённая фигура", "trappedPiece": "Пойманная фигура",
    "deflection": "Отвлечение", "attraction": "Завлечение", "interference": "Перекрытие",
    "intermezzo": "Промежуточный ход", "captureTheDefender": "Уничтожение защитника",
    "sacrifice": "Жертва", "clearance": "Освобождение линии или поля", "xRayAttack": "Рентген",
    "zugswang": "Цугцванг", "zugzwang": "Цугцванг", "quietMove": "Тихий ход", "defensiveMove": "Защитный ход",
    "advancedPawn": "Далеко продвинутая пешка", "promotion": "Превращение пешки", "underPromotion": "Превращение в слабую фигуру",
    "enPassant": "Взятие на проходе", "castling": "Рокировка", "exposedKing": "Открытый король",
    "kingsideAttack": "Атака на королевском фланге", "queensideAttack": "Атака на ферзевом фланге",
    "attackingF2F7": "Атака f2 или f7", "equality": "Спасение равной позиции", "advantage": "Получение преимущества",
    "crushing": "Решающий перевес", "oneMove": "Один ход", "short": "Короткие", "long": "Длинные", "veryLong": "Очень длинные",
    "master": "Партии мастеров", "masterVsMaster": "Мастер против мастера", "superGM": "Партии супергроссмейстеров",
}
GROUPS = (
    ("Стадия партии", ("opening", "middlegame", "endgame", "pawnEndgame", "rookEndgame", "bishopEndgame",
                      "knightEndgame", "queenEndgame", "queenRookEndgame")),
    ("Матовые комбинации", tuple(key for key in THEMES if key.startswith("mate") or key.endswith("Mate"))),
    ("Длина решения", ("oneMove", "short", "long", "veryLong")),
    ("Тип партии", ("master", "masterVsMaster", "superGM")),
)

class CatalogUnavailable(Exception):
    pass


@contextmanager
def database():
    path = Path(os.getenv("CHESS_PUZZLE_DB", "data/chess-puzzles.sqlite3"))
    try:
        db = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, check_same_thread=False)
    except sqlite3.OperationalError as error:
        raise CatalogUnavailable from error
    db.row_factory = sqlite3.Row
    try:
        yield db
    finally:
        db.close()


def topic_label(tag):
    if tag.startswith("opening:"):
        return tag.split(":", 1)[1].replace("_", " ")
    return THEMES.get(tag, tag)


def catalog(db):
    rows = db.execute("""SELECT g.tag, sum(c.total) AS total FROM groups g
                         JOIN counts c ON c.theme=g.number GROUP BY g.number""")
    counts = {row["tag"]: row["total"] for row in rows}
    defined = {key for _, keys in GROUPS for key in keys} | {"mix"}
    groups = (("Без фильтра", ("mix",)), *GROUPS,
              ("Тактика и стратегия", sorted((key for key in counts.keys() - defined if not key.startswith("opening:")), key=topic_label)),
              ("По дебюту", sorted((key for key in counts if key.startswith("opening:")), key=topic_label)))
    return {
        "total": counts.get("mix", 0),
        "groups": [{"label": name, "topics": [{"id": key, "label": topic_label(key), "count": counts[key]}
                   for key in keys if key in counts]} for name, keys in groups],
        "levels": [{"id": "any", "label": "Любая сложность"}, *(
            {"id": key, "label": label} for (key, _), label in zip(BANDS, BAND_LABELS)
        )],
    }


def series(db, theme, level, size, exclude):
    key = db.execute("SELECT number FROM groups WHERE tag=?", (theme,)).fetchone()
    if key is None or level not in {"any", *(name for name, _ in BANDS)}:
        return []
    number = key[0]
    bands = db.execute("SELECT band, total FROM counts WHERE theme=? AND total>0", (number,)).fetchall()
    if level != "any":
        bands = [row for row in bands if BANDS[row["band"]][0] == level]
    highest = db.execute("SELECT max(id) FROM puzzles").fetchone()[0]
    if not bands or highest is None:
        return []

    excluded = set(exclude)
    chosen = []
    weights = [row["total"] for row in bands]
    for _ in range(size * 2):
        band = random.choices(bands, weights=weights)[0]["band"]
        pivot = random.randint(1, highest)
        for sign in (">=", "<"):
            matches = db.execute(f"""SELECT p.source_id FROM membership m JOIN puzzles p ON p.id=m.puzzle
                WHERE m.theme=? AND m.band=? AND m.puzzle {sign} ? ORDER BY m.puzzle LIMIT ?""",
                (number, band, pivot, len(excluded) + size))
            selected = next((row[0] for row in matches if row[0] not in excluded), None)
            if selected is not None:
                chosen.append(selected)
                excluded.add(selected)
                break
        if len(chosen) >= size:
            break
    # Exhaust the selected bands when a narrowly filtered group has a small number of tasks.
    if len(chosen) < size:
        for entry in bands:
            matches = db.execute("""SELECT p.source_id FROM membership m JOIN puzzles p ON p.id=m.puzzle
                WHERE m.theme=? AND m.band=? ORDER BY m.puzzle LIMIT ?""",
                (number, entry["band"], len(excluded) + size))
            for row in matches:
                if row[0] not in excluded:
                    chosen.append(row[0])
                    excluded.add(row[0])
                    if len(chosen) == size:
                        return chosen
    return chosen


def puzzle_row(db, identity):
    return db.execute("SELECT * FROM puzzles WHERE source_id=?", (identity,)).fetchone()


def position(board, move):
    san = board.san(move)
    board.push(move)
    return {"fen": board.fen(), "uci": move.uci(), "san": san}


def start(row):
    board = chess.Board(row["fen"])
    setup = position(board, board.parse_uci(row["moves"].split()[0]))
    return {"id": row["source_id"], "initial_fen": row["fen"], "position": setup,
            "orientation": "white" if board.turn else "black", "rating": row["rating"],
            "topics": [topic_label(key) for key in row["themes"].split()], "plays": row["plays"],
            "solution_length": len(row["moves"].split()) // 2}


def play(row, step, action, uci=None):
    moves = row["moves"].split()
    index = 1 + 2 * step
    if index >= len(moves):
        raise ValueError("Позиция уже решена.")
    board = chess.Board(row["fen"])
    for past in moves[:index]:
        board.push(board.parse_uci(past))
    expected = board.parse_uci(moves[index])
    if action == "hint":
        return {"square": chess.square_name(expected.from_square)}
    if action == "reveal":
        return {"solution": [position(board, board.parse_uci(move)) for move in moves[index:]],
                "game_url": row["game_url"]}

    try:
        played = expected if action == "next" else board.parse_uci(uci)
    except ValueError:
        return {"status": "illegal"}
    if played != expected:
        if not board.gives_check(played):
            return {"status": "wrong"}
        after = board.copy(stack=False)
        after.push(played)
        if not after.is_checkmate():
            return {"status": "wrong"}
    player_position = position(board, played)
    done = index == len(moves) - 1 or board.is_checkmate()
    response = None if done else position(board, board.parse_uci(moves[index + 1]))
    return {"status": "correct", "position": player_position, "reply": response, "done": done,
            "game_url": row["game_url"] if done else None}


def near_rating(db, theme, rating, size, exclude):
    # Search indexed difficulty groups near the player's level before widening.
    ranges = [(low, high - 1) for low, (_, high) in zip(
        (0, *(ceiling for _, ceiling in BANDS[:-1])), BANDS)]
    distance = lambda i: max(ranges[i][0] - rating, rating - ranges[i][1], 0)
    candidates = []
    for i in sorted(range(len(BANDS)), key=distance):
        if candidates and distance(i) > 200 and len(candidates) >= size:
            break
        ids = series(db, theme, BANDS[i][0], max(30, size * 3), exclude)
        candidates.extend(puzzle_row(db, identity) for identity in ids)
    candidates.sort(key=lambda row: abs(row["rating"] - rating))
    return [row["source_id"] for row in candidates[:size]]
