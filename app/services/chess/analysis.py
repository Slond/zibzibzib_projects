"""Stockfish analysis and deterministic evidence for coaching comments."""
from __future__ import annotations

import math
import os

import chess
import chess.engine

from .archive import read_pgn
from .tactics import VALUES, coaching_evidence

ENGINE = os.getenv("CHESS_STOCKFISH", "stockfish")
BASE_NODES = int(os.getenv("CHESS_BASE_NODES", "25000"))
DEEP_NODES = int(os.getenv("CHESS_DEEP_NODES", "125000"))


def expected(info: dict, color: chess.Color, ply: int) -> float:
    if "wdl" in info:
        return info["wdl"].pov(color).expectation()
    return info["score"].pov(color).wdl(model="sf", ply=max(1, ply)).expectation()


def terminal(board: chess.Board) -> dict:
    outcome = board.outcome()
    score = chess.engine.Cp(0) if outcome is None or outcome.winner is None else chess.engine.Mate(
        1 if outcome.winner == board.turn else 0
    )
    return {"score": chess.engine.PovScore(score, board.turn), "pv": []}


def display_eval(info: dict, color: chess.Color) -> dict:
    score = info["score"].pov(color)
    return {"cp": score.score(), "mate": score.mate(), "winning": int(score > chess.engine.Cp(0)) or -1}


def grade(loss: float) -> str:
    if loss >= .24:
        return "blunder"
    if loss >= .12:
        return "mistake"
    if loss >= .055:
        return "inaccuracy"
    return "good"


def line_steps(board: chess.Board, moves: list[chess.Move], limit: int = 6) -> list[dict]:
    position = board.copy(stack=False)
    steps = []
    for move in moves[:limit]:
        if move not in position.legal_moves:
            break
        san = position.san(move)
        position.push(move)
        steps.append({"san": san, "uci": move.uci(), "fen": position.fen()})
    return steps


def material(board: chess.Board, color: chess.Color) -> int:
    return sum(
        value * (len(board.pieces(piece, color)) - len(board.pieces(piece, not color)))
        for piece, value in VALUES.items()
    )


def possible_sacrifice(board: chess.Board, move: chess.Move, reply: list[chess.Move]) -> bool:
    piece = board.piece_type_at(move.from_square)
    if piece not in {chess.KNIGHT, chess.BISHOP, chess.ROOK, chess.QUEEN} or not reply:
        return False
    position = board.copy(stack=False)
    position.push(move)
    response = reply[0]
    if response.to_square != move.to_square or not position.is_capture(response):
        return False
    position.push(response)
    return material(board, board.turn) - material(position, board.turn) >= 2


async def quick_eval(engine, board: chess.Board, nodes: int, **kwargs) -> dict:
    if board.is_game_over():
        final = terminal(board)
        return [final] if "multipv" in kwargs else final
    return await engine.analyse(board, chess.engine.Limit(nodes=nodes), **kwargs)


async def review_game(engine, pgn: str, color: str) -> dict:
    game = read_pgn(pgn)
    if game is None:
        raise ValueError("Invalid PGN")
    own_color = color == "white"
    position = game.board()
    before = await quick_eval(engine, position, BASE_NODES)
    evaluation = [display_eval(before, chess.WHITE)]
    observations = []
    grades = {key: 0 for key in ("best", "brilliant", "good", "inaccuracy", "mistake", "blunder")}
    for ply, node in enumerate(game.mainline(), 1):
        move = node.move
        side = position.turn
        san = position.san(move)
        after_position = position.copy()
        after_position.push(move)
        after = await quick_eval(engine, after_position, BASE_NODES)
        initial_loss = expected(before, side, ply) - expected(after, side, ply)
        sacrifice = side == own_color and initial_loss <= .05 and possible_sacrifice(position, move, after.get("pv", []))
        assessment = grade(initial_loss)
        best_line = before.get("pv", [])
        if side == own_color and (assessment != "good" or sacrifice):
            deep = await quick_eval(engine, position, DEEP_NODES, multipv=2)
            best = deep[0]
            best_line = best.get("pv", [])
            played = next((candidate for candidate in deep if next(iter(candidate.get("pv", [])), None) == move), None)
            if played is None:
                played = await quick_eval(engine, position, DEEP_NODES, root_moves=[move])
            value = expected(played, side, ply)
            loss = max(0.0, expected(best, side, ply) - value)
            assessment = grade(loss)
            if best_line and move == best_line[0]:
                assessment = "best"
                gap = expected(best, side, ply) - expected(deep[1], side, ply) if len(deep) > 1 else 0
                if sacrifice and value >= .48 and gap >= .04 and possible_sacrifice(position, move, played.get("pv", [])[1:]):
                    assessment = "brilliant"
            if assessment != "good":
                steps = line_steps(position, best_line)
                response = line_steps(after_position, played.get("pv", [])[1:])
                evidence = []
                if assessment in {"inaccuracy", "mistake", "blunder"}:
                    if best_line and best_line[0] != move:
                        evidence.extend(coaching_evidence("missed", position, steps, ply - 1))
                    evidence.extend(coaching_evidence("allowed", after_position, response, ply))
                    clock = node.clock()
                    if clock is not None and clock <= 15:
                        evidence.append({
                            "theme": "clock", "kind": "context", "fen": position.fen(),
                            "step": ply - 1, "line": [],
                            "text": f"После сыгранного хода на часах осталось {math.ceil(clock)} сек.",
                        })
                observations.append({
                    "ply": ply, "san": san, "grade": assessment, "loss": round(loss * 100, 1),
                    "best": steps, "response": response, "evidence": evidence,
                    "text": (
                        "Движок подтвердил жертву фигуры с сохранением шансов."
                        if assessment == "brilliant" else
                        f"Сыграно {san}. Рекомендуемый ход: {steps[0]['san']}." if steps and assessment != "best"
                        else f"Сыграно {san}. Это первая линия движка."
                    ),
                })
        if side == own_color:
            if assessment == "good" and best_line and move == best_line[0]:
                assessment = "best"
            grades[assessment] += 1
        evaluation.append(display_eval(after, chess.WHITE))
        position, before = after_position, after
    return {"engine": engine.id.get("name", "Stockfish"), "version": 2, "scores": evaluation, "observations": observations, "grades": grades}


async def start_engine(hash_size=64):
    transport, engine = await chess.engine.popen_uci(ENGINE)
    try:
        options = {"Threads": 1, "Hash": hash_size, "UCI_ShowWDL": True}
        await engine.configure({name: value for name, value in options.items() if name in engine.options})
    except BaseException:
        transport.close()
        raise
    return transport, engine


async def score_line(engine, positions: list[str]) -> list[dict]:
    scores = []
    for fen in positions:
        board = chess.Board(fen)
        scores.append(display_eval(await quick_eval(engine, board, BASE_NODES), chess.WHITE))
    return scores
