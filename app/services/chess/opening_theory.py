"""Opening book, annotated examples, and analysis of visited positions."""
from __future__ import annotations

import asyncio
import csv
import io
import json
import logging
import os
import re
import unicodedata
from collections import defaultdict
from functools import lru_cache
from pathlib import Path

import chess
import httpx
from sqlalchemy import select

from .analysis import BASE_NODES, DEEP_NODES, display_eval, expected, line_steps, material, quick_eval
from .archive import read_pgn
from .insights import opening_family
from .models import ChessGame
from .opening_lessons import LESSONS, TRAPS
from .tactics import coaching_evidence, evidence_text

BOOK = Path("data/chess-opening-catalog.tsv")
BOOK_SOURCE = "https://raw.githubusercontent.com/lichess-org/chess-openings/master/"
logger = logging.getLogger(__name__)
FAMILY_LABELS = {
    "carokanndefense": "Защита Каро–Канн",
    "siciliandefense": "Сицилианская защита",
    "italiangame": "Итальянская партия",
    "frenchdefense": "Французская защита",
    "queensgambit": "Ферзевый гамбит",
    "ruylopez": "Испанская партия",
    "petrovdefense": "Русская партия",
    "philidordefense": "Защита Филидора",
    "scandinaviandefense": "Скандинавская защита",
    "londonsystem": "Лондонская система",
    "kingsindiandefense": "Староиндийская защита",
    "englishopening": "Английское начало",
}


def san_game(sequence, board=None):
    board = board.copy() if board is not None else chess.Board()
    for san in sequence.split():
        board.push_san(san)
    return board


def play_game(moves):
    board = chess.Board()
    for uci in moves:
        board.push_uci(uci)
    return board


def label_at(board, move):
    return f"{board.fullmove_number}{'.' if board.turn else '…'}{board.san(move)}"


def describe_line(board, *, name, eco="", note="", source="catalog"):
    moves = list(board.move_stack)
    start = board.root()
    san = []
    for move in moves:
        san.append(label_at(start, move) if start.turn or not san else start.san(move))
        start.push(move)
    return {"name": name, "eco": eco, "note": note, "source": source,
            "moves": [move.uci() for move in moves], "san": " ".join(san)}


def family_key(name):
    name = opening_family(name).casefold().replace("defence", "defense")
    name = unicodedata.normalize("NFKD", name).replace("petrov's", "petrov").replace("russian game", "petrov defense")
    key = "".join(char for char in name if char.isascii() and char.isalnum()) or name
    return {"ruylopezopening": "ruylopez", "spanishgame": "ruylopez", "petrovsdefense": "petrovdefense"}.get(key, key)


def name_key(name):
    normalized = name.casefold().replace("defence", "defense").replace("'", "").replace("’", "")
    return re.sub(r"[\W_]+", " ", normalized).strip()


@lru_cache(maxsize=1)
def load_catalog(stamp):
    source = defaultdict(list)
    for family, name, eco, sequence, note in LESSONS:
        board = san_game(sequence)
        line = describe_line(board, name=name, eco=eco, note=note, source="lesson")
        source[family_key(family)].append({**line, "family": opening_family(family)})
    if stamp is not None:
        with BOOK.open(encoding="utf-8", newline="") as file:
            for row in csv.DictReader(file, delimiter="\t"):
                game = read_pgn(row["pgn"])
                if game and not game.errors:
                    board = game.end().board()
                    line = describe_line(board, name=row["name"], eco=row["eco"])
                    source[family_key(row["name"])].append({**line, "family": opening_family(row["name"])})
    return source


def book_stamp():
    try:
        return BOOK.stat().st_mtime_ns
    except FileNotFoundError:
        return None


@lru_cache(maxsize=1)
def catalog_listing(stamp):
    families = []
    for key, lines in load_catalog(stamp).items():
        family = lines[0]["family"]
        variations = {}
        for line in lines:
            variations.setdefault((name_key(line["name"]), line["eco"]), {
                "name": line["name"], "eco": line["eco"],
            })
        families.append({"name": family, "label": FAMILY_LABELS.get(key, family),
                         "variations": sorted(variations.values(), key=lambda row: (row["eco"], row["name"]))})
    return {"families": families, "complete": stamp is not None}


async def import_catalog():
    """Fetch the CC0 Lichess opening-name dataset once. The last good copy stays usable."""
    if BOOK.is_file():
        return
    async with httpx.AsyncClient(timeout=12, follow_redirects=False) as client:
        while not BOOK.is_file():
            try:
                rows = []
                for letter in "abcde":
                    response = await client.get(BOOK_SOURCE + letter + ".tsv")
                    response.raise_for_status()
                    reader = csv.DictReader(io.StringIO(response.text), delimiter="\t")
                    if reader.fieldnames != ["eco", "name", "pgn"]:
                        raise ValueError("Unexpected opening TSV fields")
                    section = list(reader)
                    if not section or any(
                        not row.get("eco") or row["eco"][0].lower() != letter or not row.get("name") or not row.get("pgn")
                        for row in section
                    ):
                        raise ValueError("Incomplete opening TSV data")
                    rows.extend(section)
                BOOK.parent.mkdir(parents=True, exist_ok=True)
                temporary = BOOK.with_name(f".{BOOK.name}.{os.getpid()}")
                with temporary.open("w", encoding="utf-8", newline="") as file:
                    writer = csv.DictWriter(file, delimiter="\t", fieldnames=["eco", "name", "pgn"])
                    writer.writeheader()
                    writer.writerows(rows)
                temporary.replace(BOOK)
            except (httpx.HTTPError, ValueError, OSError) as error:
                logger.warning("Opening catalog unavailable (%s); trying again in five minutes", type(error).__name__)
                await asyncio.sleep(300)


@lru_cache(maxsize=16)
def indexed_family(family, stamp):
    """Build an index of book continuations by actual position, including transpositions."""
    nodes = defaultdict(dict)
    for line in load_catalog(stamp).get(family, ()):
        board = chess.Board()
        for uci in line["moves"]:
            move = chess.Move.from_uci(uci)
            nodes[board.epd()].setdefault(uci, {"uci": uci, "san": board.san(move), "name": line["name"]})
            board.push(move)
    return nodes


def known_moves(family, board):
    return list(indexed_family(family_key(family), book_stamp()).get(board.epd(), {}).values())


def example_traps(family):
    result = []
    for book_family, title, prefix, sequence, alternative, detail, prevention in TRAPS:
        if family_key(book_family) != family:
            continue
        board = san_game(prefix)
        reply = san_game(sequence, board)
        bad = reply.move_stack[len(board.move_stack)]
        good = board.parse_san(alternative)
        result.append({
            "title": title, "detail": detail, "prevention": prevention, "source": "lesson",
            "moves": [move.uci() for move in board.move_stack], "bad": bad.uci(), "label": label_at(board, bad),
            "reply": [move.uci() for move in reply.move_stack[len(board.move_stack):]],
            "good": [good.uci()], "good_label": label_at(board, good),
        })
    return result


def preferred_line(lines, variation, eco, archive_positions):
    target = name_key(variation or "")
    if not target:
        return min(range(len(lines)), key=lambda i: (len(lines[i]["moves"]), i), default=None)
    exact = [i for i, line in enumerate(lines) if name_key(line["name"]) == target and (not eco or line["eco"] == eco)]
    if exact:
        return min(exact, key=lambda i: len(lines[i]["moves"]))
    prefixes = [i for i, line in enumerate(lines) if target.startswith(name_key(line["name"]) + " ") and line["eco"] == eco]
    if prefixes:
        return max(prefixes, key=lambda i: len(lines[i]["moves"]))
    matches = [i for i, line in enumerate(lines) if (not eco or line["eco"] == eco)
               and play_game(lines[i]["moves"]).epd() in archive_positions]
    return max(matches, key=lambda i: len(lines[i]["moves"]), default=None)


def explain_archive(board, observation):
    reply = observation.get("response", [])
    if not reply:
        return "", []
    try:
        move = chess.Move.from_uci(reply[0]["uci"])
        if move not in board.legal_moves:
            return "", []
        after = board.copy()
        after.push(move)
        first = label_at(board, move)
    except (KeyError, ValueError):
        return "", []
    if after.is_checkmate():
        return f"Соперник играет {first} и ставит мат.", reply
    evidence = next((fact for fact in observation.get("evidence", []) if fact["kind"] == "allowed"), None)
    if evidence:
        return f"Ответ соперника — {first}. {evidence_text(evidence)}", reply
    san = " ".join(step["san"] for step in reply[:3])
    return f"Сильный ответ соперника — {first}. Продолжение Stockfish: {san}.", reply


def archive_study(rows):
    lines, errors, reached = {}, {}, set()
    for game in rows:
        pgn = read_pgn(game.pgn)
        if not pgn or pgn.errors or pgn.board().fen() != chess.STARTING_FEN:
            continue
        analysis = json.loads(game.analysis) if game.analysis else {}
        observations = {move["ply"]: move for move in analysis.get("observations", [])
                        if move.get("grade") == "blunder" and move.get("ply", 25) <= 24 and move.get("response")}
        board = pgn.board()
        seen = set()
        for ply, move in enumerate(pgn.mainline_moves(), 1):
            if ply > 24:
                break
            moves = [m.uci() for m in board.move_stack]
            label = label_at(board, move)
            key = board.epd(), move.uci()
            board.push(move)
            if ply <= 16:
                reached.add(board.epd())
            observation = observations.get(ply)
            if observation is None or key in seen:
                continue
            seen.add(key)
            detail, replies = explain_archive(board, observation)
            if not replies:
                continue
            example = errors.setdefault(key, {
                "title": "Резкое ухудшение оценки", "label": label, "source": "archive", "moves": moves,
                "bad": move.uci(), "reply": [move.uci(), *(step["uci"] for step in replies)],
                "good": [step["uci"] for step in observation.get("best", [])], "good_label": "",
                "detail": detail, "prevention": "", "game_id": game.id, "loss": observation["loss"], "count": 0,
            })
            example["count"] += 1
        if game.opening not in lines:
            sample = pgn.board()
            for move in list(pgn.mainline_moves())[:12]:
                sample.push(move)
            lines[game.opening] = describe_line(sample, name=game.opening, eco=game.eco, source="archive")
    return list(lines.values()), sorted(errors.values(), key=lambda row: (-row["count"], -row["loss"]))[:10], reached


async def study(session, where, family, variation, eco):
    query = select(ChessGame.id, ChessGame.pgn, ChessGame.opening, ChessGame.eco, ChessGame.analysis).where(
        *where, ChessGame.variant == "standard",
    ).order_by(ChessGame.played_at.desc(), ChessGame.id.desc()).limit(200)
    rows = (await session.execute(query)).all()
    return await asyncio.to_thread(book_study, family, variation, eco, rows)


def book_study(family, variation, eco, rows=()):
    key = family_key(family)
    archive_lines, errors, reached = archive_study(rows)
    book = load_catalog(book_stamp())
    lines = list(book.get(key, ()))
    if not lines and eco:
        target = name_key(family)
        lines = [line for section in book.values() for line in section
                 if line["eco"] == eco and name_key(line["name"]).startswith(target + " ")]
    selected = preferred_line(lines, variation, eco, reached) if lines else None
    if variation:
        fallback = next((line for line in archive_lines if line["name"] == variation), None)
        if fallback and (selected is None or not any(name_key(line["name"]) == name_key(variation) for line in lines)):
            lines = [*lines, fallback]
            if selected is None:
                selected = len(lines) - 1
    if not lines:
        lines = archive_lines
    if selected is None and lines:
        selected = preferred_line(lines, variation, eco, reached)
        if selected is None:
            selected = 0
    return {"name": variation or family, "family": family, "selected": selected, "lines": lines,
            "mistakes": [*example_traps(key), *errors], "sample": len(rows)}


def position_notes(board):
    notes = []
    center = (chess.C4, chess.D4, chess.E4, chess.F4, chess.C5, chess.D5, chess.E5, chess.F5)
    for side, label in ((chess.WHITE, "Белые"), (chess.BLACK, "Чёрные")):
        pawns = board.pieces(chess.PAWN, side)
        squares = [chess.square_name(square) for square in center if square in pawns]
        if squares:
            notes.append(f"{label} держат пешки в центре на {', '.join(squares)}.")
    castled = {}
    replay = board.root()
    for move in board.move_stack:
        if replay.is_castling(move):
            castled[replay.turn] = replay.is_kingside_castling(move)
        replay.push(move)
    if len(castled) == 2 and castled[True] != castled[False]:
        notes.append("Стороны рокировали в разные стороны. Пешечное наступление на фланге может воздействовать прямо на короля.")
    for side, square, label in ((chess.WHITE, chess.D4, "белая"), (chess.BLACK, chess.D5, "чёрная")):
        pawns = board.pieces(chess.PAWN, side)
        if square in pawns and not pawns & (chess.BB_FILE_C | chess.BB_FILE_E):
            notes.append(f"На {chess.square_name(square)} стоит изолированная {label} пешка. Соседних пешек для её защиты нет.")
    if board.is_checkmate():
        notes.append("На доске мат.")
    elif board.is_check():
        notes.append("Сторона, которой предстоит ходить, под шахом.")
    return notes


def candidate_mistakes(board, good_moves):
    candidates = []
    last = board.peek() if board.move_stack else None
    for move in board.legal_moves:
        if move in good_moves:
            continue
        piece = board.piece_type_at(move.from_square)
        if last and move.to_square == last.to_square and board.is_capture(move):
            priority = 0
        elif board.is_capture(move) or board.is_castling(move) or board.gives_check(move):
            priority = 1
        elif piece in (chess.KNIGHT, chess.BISHOP) and chess.square_rank(move.from_square) in (0, 7):
            priority = 2
        elif piece == chess.PAWN and chess.square_file(move.to_square) in (2, 3, 4, 5):
            priority = 3
        else:
            continue
        candidates.append((priority, move.uci(), move))
    return [move for _, _, move in sorted(candidates)[:8]]


def verified_punishment(board, line, score):
    if len(line) < 2:
        return None
    after = play_from(board, line[:1])
    final = play_from(board, line)
    if score["mate"] is not None and final.is_checkmate():
        return "В показанной линии соперник ставит мат."
    evidence = coaching_evidence("allowed", after, line[1:], board.ply() + 1)
    side = board.turn
    if material(board, side) - material(final, side) >= 2:
        fact = next((fact for fact in evidence if fact["theme"] in ("hanging", "pin", "exchange")), None)
        return evidence_text(fact) if fact else "В показанной линии соперник выигрывает материал."
    return None


def play_from(board, line):
    after = board.copy()
    for step in line:
        after.push_uci(step["uci"])
    return after


async def analyse_position(engine, path, compare=None, *, preview=False):
    board = play_game(path.split())
    color = board.turn
    nodes = min(BASE_NODES, DEEP_NODES) if preview else DEEP_NODES
    best = await quick_eval(engine, board, nodes, multipv=3)
    candidates = [{"score": display_eval(info, chess.WHITE),
                   "line": line_steps(board, info.get("pv", []), limit=12)} for info in best if info.get("pv")]
    result = {"score": display_eval(best[0], chess.WHITE), "candidates": candidates, "mistakes": []}
    if preview and candidates:
        return {**result, "preview": True}
    if not candidates:
        return result
    optimal = expected(best[0], color, board.ply())

    async def compare_move(move):
        played = next((info for info in best if info.get("pv") and info["pv"][0] == move), None)
        if played is None:
            played = await quick_eval(engine, board, DEEP_NODES, root_moves=[move])
        loss = optimal - expected(played, color, board.ply())
        return {"score": display_eval(played, chess.WHITE),
                "line": line_steps(board, played.get("pv", []), limit=12),
                "loss": round(max(0, loss) * 100, 1)}

    if compare:
        result["comparison"] = await compare_move(chess.Move.from_uci(compare))
    elif 4 <= board.ply() <= 24 and candidates and optimal >= .28:
        obvious = {chess.Move.from_uci(item["line"][0]["uci"]) for item in candidates}
        for move in candidate_mistakes(board, obvious):
            quick = await quick_eval(engine, board, 6_000, root_moves=[move])
            if optimal - expected(quick, color, board.ply()) < .20:
                continue
            attempt = await compare_move(move)
            if attempt["loss"] < 24:
                continue
            detail = verified_punishment(board, attempt["line"], attempt["score"])
            if detail:
                result["mistakes"].append({"label": label_at(board, move), "bad": move.uci(), "detail": detail, **attempt})
                if len(result["mistakes"]) == 2:
                    break
    return result
