"""Play a master game, evaluate a position, or distinguish tactics from quiet play."""
import asyncio
from contextlib import asynccontextmanager
from functools import lru_cache
import json
from pathlib import Path
import random
import sqlite3
from contextlib import closing

import chess
import chess.engine

from . import analysis, puzzles
from .archive import read_pgn

NODES = 85_000
WINNING = 180
BETTER = 45
ENGINE_SLOTS = asyncio.Semaphore(2)
DEFAULT_POSITION = Path(__file__).with_name("drill_positions.json")
TACTICS_THEMES = ("mate", "fork", "hangingPiece", "deflection", "discoveredAttack")
DEFENSE_THEMES = ("defensiveMove", "equality")
INTENTS = ("attack", "defense", "quiet")


class EngineUnavailable(Exception):
    pass


@asynccontextmanager
async def engine_for_drill():
    try:
        await asyncio.wait_for(ENGINE_SLOTS.acquire(), timeout=5)
    except TimeoutError as error:
        raise EngineUnavailable("Stockfish занят. Попробуй ещё раз.") from error
    transport = None
    try:
        async with asyncio.timeout(15):
            transport, engine = await analysis.start_engine()
            yield engine
    except (OSError, chess.engine.EngineError, TimeoutError) as error:
        raise EngineUnavailable("Stockfish сейчас недоступен. Попробуй ещё раз.") from error
    finally:
        if transport is not None:
            transport.close()
        ENGINE_SLOTS.release()


def catalog(query=None, game_id=None):
    path = Path("data/masters.sqlite3")
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        if query is not None:
            words = query.lower().replace(",", " ").split()[:6]
            where = " AND ".join("instr(search, ?) > 0" for word in words) or "1"
            rows = db.execute(f"SELECT id,label FROM games WHERE {where} ORDER BY id LIMIT 40", words)
            return [{"id": key, "label": label} for key, label in rows]
        if game_id == 0:
            game_id = random.randint(1, db.execute("SELECT max(id) FROM games").fetchone()[0])
        row = db.execute("SELECT pgn FROM games WHERE id=?", (game_id,)).fetchone()
        if not row:
            raise ValueError("Партия не найдена.")
        return row[0]


def master_game(pgn, side):
    game = read_pgn(pgn.strip().lstrip("\ufeff"))
    if not game:
        raise ValueError("Не удалось прочитать PGN. Проверь заголовки и запись ходов.")
    board = game.board()
    if type(board) is not chess.Board or board.chess960 or not board.is_valid():
        raise ValueError("Загрузи партию в стандартные шахматы с легальной начальной позицией.")
    moves = list(game.mainline_moves())
    if not 1 <= len(moves) <= 600:
        raise ValueError("В партии должен быть хотя бы один ход и не более 600 полуходов.")

    initial = board.fen()
    candidates = []
    for index, move in enumerate(moves):
        if (side == "both" or (side == "white") == board.turn) and board.legal_moves.count() > 1:
            candidates.append(index)
        board.push(move)
    if not candidates:
        raise ValueError("За выбранную сторону нет ни одной позиции с выбором хода.")
    first = 10 if len(moves) >= 24 else 2
    checkpoints = []
    target = first
    for index in candidates:
        if index >= target:
            checkpoints.append(index)
            target = index + (7 if side == "both" else 8)
    if not checkpoints:
        checkpoints.append(candidates[-1])
    return {
        "fen": initial, "moves": [move.uci() for move in moves], "checkpoints": checkpoints,
        "white": game.headers.get("White", "?")[:100], "black": game.headers.get("Black", "?")[:100],
        "event": game.headers.get("Event", "?")[:100],
    }


@lru_cache(maxsize=1)
def position_bank():
    return json.loads(DEFAULT_POSITION.read_text(encoding="utf-8"))


def choose_position(intent, excluded):
    bank = position_bank()
    positions = bank[intent]
    choices = [item for item in positions if item["fen"] not in excluded]
    return random.choice(choices or positions)


def catalog_candidates(intent, excluded):
    themes = list(TACTICS_THEMES if intent == "attack" else DEFENSE_THEMES)
    random.shuffle(themes)
    try:
        with puzzles.database() as db:
            for theme in themes[:3]:
                for identity in puzzles.series(db, theme, "any", 2, []):
                    row = puzzles.puzzle_row(db, identity)
                    board = chess.Board(row["fen"])
                    moves = row["moves"].split()
                    board.push_uci(moves[0])
                    if board.fen() in excluded or board.legal_moves.count() < 2:
                        continue
                    solution = [chess.Move.from_uci(uci) for uci in moves[1:]]
                    steps = analysis.line_steps(board, solution, limit=len(solution))
                    if len(steps) != len(solution):
                        continue
                    yield {"fen": board.fen(), "source": f"Каталог Lichess · {identity}",
                           "intent": intent, "solution": steps}
    except puzzles.CatalogUnavailable:
        return


def score(info, color):
    return info["score"].pov(color).score(mate_score=10_000)


def forced_gain(board, pv):
    """Net gain after the reply, so a routine exchange does not count as a tactic."""
    position = board.copy(stack=False)
    side = board.turn
    initial = analysis.material(position, side)
    for move in pv[:min(6, len(pv) - len(pv) % 2)]:
        position.push(move)
    return analysis.material(position, side) - initial


def position_intent(board, infos):
    if len(infos) < 2:
        return None
    best, alternative = (score(info, board.turn) for info in infos[:2])
    pv = infos[0]["pv"]
    if best >= 120 and best - alternative >= 75 and (best > 9000 or forced_gain(board, pv) >= 2):
        return "attack"
    if -130 <= best <= 230 and alternative <= -170 and best - alternative >= 100:
        return "defense"
    if (len(infos) == 3 and abs(best) <= 165 and best - score(infos[2], board.turn) <= 65
            and not board.is_check() and not board.gives_check(pv[0])
            and not board.is_capture(pv[0]) and not pv[0].promotion
            and all(abs(forced_gain(board, info["pv"])) < 2 for info in infos)):
        return "quiet"
    return None


async def engine_lines(engine, board, roots=None):
    lines = await engine.analyse(
        board, chess.engine.Limit(nodes=NODES), multipv=min(3, len(roots) if roots else board.legal_moves.count()),
        root_moves=roots,
    )
    return [info for info in lines if info.get("pv") and "score" in info]


async def random_drill(mode, excluded):
    if mode == "evaluation":
        return choose_position("evaluation", excluded)
    intent = random.choice(INTENTS)
    if intent != "quiet":
        candidates = await asyncio.to_thread(lambda: list(catalog_candidates(intent, excluded)))
        if candidates:
            async with engine_for_drill() as engine:
                for entry in candidates:
                    board = chess.Board(entry["fen"])
                    infos = await engine_lines(engine, board)
                    if position_intent(board, infos) == intent:
                        return entry
    return choose_position(intent, excluded) | {"intent": intent}


def replay(payload, length):
    board = chess.Board(payload["fen"])
    positions = [{"fen": board.fen(), "uci": None, "san": None, "turn": board.turn, "number": board.fullmove_number}]
    for uci in payload["moves"][:length]:
        move = board.parse_uci(uci)
        turn, number, san = board.turn, board.fullmove_number, board.san(move)
        board.push(move)
        positions.append({"fen": board.fen(), "uci": uci, "san": san, "turn": turn, "number": number})
    return board, positions


def frame(session):
    payload = session["payload"]
    mode = session["mode"]
    index = session["round"]
    feedback = session["feedback"]
    if mode != "master":
        return {"id": session["id"], "mode": mode, "round": index, "fen": payload["fen"], "feedback": feedback}

    checkpoints = payload["checkpoints"]
    done = index >= len(checkpoints)
    ply = len(payload["moves"]) if done else checkpoints[index]
    visible = ply + int(bool(feedback))
    _, positions = replay(payload, visible)
    return {
        "id": session["id"], "mode": mode, "round": index, "count": len(checkpoints),
        "fen": positions[ply]["fen"], "positions": positions, "ply": ply, "done": done,
        "white": payload["white"], "black": payload["black"], "event": payload["event"],
        "feedback": feedback,
    }


def evaluation_band(white_cp):
    if abs(white_cp) < BETTER:
        return 0
    direction = 1 if white_cp > 0 else -1
    return direction * (2 if abs(white_cp) >= WINNING else 1)


def candidate(board, info):
    return {"steps": analysis.line_steps(board, info["pv"]), "score": analysis.display_eval(info, chess.WHITE)}


def assessment(board, best, picked):
    chosen_score = picked["score"].pov(board.turn)
    top_score = best["score"].pov(board.turn)
    if top_score.is_mate() or chosen_score.is_mate():
        if chosen_score.is_mate() and top_score.is_mate():
            if (chosen_score > chess.engine.Cp(0)) == (top_score > chess.engine.Cp(0)):
                return "strong"
        return "strong" if chosen_score >= top_score else "missed"

    loss = max(0, top_score.score() - chosen_score.score())
    if loss <= 45:
        return "strong"
    return "playable" if loss <= 100 else "missed"


def position_points(board, principal):
    values = {"material": analysis.material(board, chess.WHITE), "check": board.is_check()}
    first = principal["pv"][0]
    if board.is_capture(first):
        idea = "capture"
    elif first.promotion:
        idea = "promotion"
    elif board.is_castling(first):
        idea = "castle"
    elif board.gives_check(first):
        idea = "check"
    else:
        idea = "placement"
    return {**values, "idea": idea, "from": chess.square_name(first.from_square), "to": chess.square_name(first.to_square)}


async def evaluate_answer(session, move_uci, band, intent, note):
    mode = session["mode"]
    payload = session["payload"]
    played = master = None
    if mode == "master":
        ply = payload["checkpoints"][session["round"]]
        board, _ = replay(payload, ply)
        master = chess.Move.from_uci(payload["moves"][ply])
    else:
        board = chess.Board(payload["fen"])

    if mode != "evaluation":
        try:
            played = board.parse_uci(move_uci or "")
        except ValueError as error:
            raise ValueError("Сделай легальный ход за сторону, которая сейчас ходит.") from error
    elif band is None:
        raise ValueError("Выбери оценку позиции.")
    if mode == "tactics" and intent is None:
        raise ValueError("Выбери, что требуется в позиции.")

    async with engine_for_drill() as engine:
        lines = await engine_lines(engine, board)
        if not lines:
            raise EngineUnavailable("Stockfish не вернул варианты. Попробуй ещё раз.")
        by_move = {info["pv"][0]: info for info in lines}
        missing = list(dict.fromkeys(move for move in (played, master) if move and move not in by_move))
        if missing:
            extra = await engine_lines(engine, board, missing)
            by_move.update({info["pv"][0]: info for info in extra})
            if any(move not in by_move for move in missing):
                raise EngineUnavailable("Stockfish не оценил этот ход. Попробуй ещё раз.")

    best = lines[0]
    result = {"alternatives": [candidate(board, info) for info in lines], "note": note}
    if played:
        result |= {"played": candidate(board, by_move[played]), "quality": assessment(board, best, by_move[played])}
    if master:
        result |= {"master": candidate(board, by_move[master]), "matched": played == master}
    else:
        result["source"] = payload["source"]
    if mode == "evaluation":
        white = score(best, chess.WHITE)
        verdict = evaluation_band(white)
        margin = min(abs(abs(white) - boundary) for boundary in (BETTER, WINNING))
        result |= {
            "band": verdict, "answer_band": band,
            "near": abs(verdict - band) == 1 and margin <= 20,
            "points": position_points(board, best),
        }
    if mode == "tactics":
        result |= {"intent": payload["intent"], "answer_intent": intent, "solution": payload.get("solution")}
    return result
