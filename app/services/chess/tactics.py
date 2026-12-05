"""Board-based coaching motifs, independent of the engine's evaluation."""
from __future__ import annotations

import chess

PIECE_NAMES = {
    chess.PAWN: "пешка", chess.KNIGHT: "конь", chess.BISHOP: "слон",
    chess.ROOK: "ладья", chess.QUEEN: "ферзь", chess.KING: "король",
}
ACCUSATIVE_NAMES = {
    chess.PAWN: "пешку", chess.KNIGHT: "коня", chess.BISHOP: "слона",
    chess.ROOK: "ладью", chess.QUEEN: "ферзя", chess.KING: "короля",
}
VALUES = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 0}
SLIDERS = {chess.BISHOP, chess.ROOK, chess.QUEEN}

THEMES = {
    "double_attack": ("Двойные удары", "Ищи ход, который создаёт две угрозы одновременно."),
    "pin": ("Связки", "Ищи фигуру, за которой по той же линии стоит король или более ценная фигура."),
    "hanging": ("Фигуры под боем", "Перед ходом проверь, может ли соперник забрать фигуру без ответного взятия."),
    "exchange": ("Выгодные размены", "Посчитай, какой материал каждая сторона теряет при взятии и ответном взятии."),
    "mate": ("Матовые угрозы", "Проверь шахи обеих сторон и доступные поля отхода короля."),
    "clock": ("Цейтнот", "Сравни ошибки при малом остатке времени и с запасом времени."),
}


def pin_through(board: chess.Board, square: chess.Square, color: chess.Color):
    """Return the attacking square and exposed piece of a king or material pin."""
    for attacker in board.attackers(not color, square):
        if board.piece_type_at(attacker) not in SLIDERS or square not in board.pin(not color, attacker):
            continue
        dr = chess.square_rank(square) - chess.square_rank(attacker)
        df = chess.square_file(square) - chess.square_file(attacker)
        dr = (dr > 0) - (dr < 0)
        df = (df > 0) - (df < 0)
        rank, file = chess.square_rank(square) + dr, chess.square_file(square) + df
        while 0 <= rank < 8 and 0 <= file < 8:
            behind = chess.square(file, rank)
            piece = board.piece_at(behind)
            if piece is not None:
                if piece.color == color and (
                    piece.piece_type == chess.KING or VALUES[piece.piece_type] > VALUES[board.piece_type_at(square)]
                ):
                    return attacker, behind
                break
            rank += dr
            file += df
    return None


def motifs(board: chess.Board, pv: list[chess.Move]) -> list[dict]:
    if not pv or pv[0] not in board.legal_moves:
        return []
    move = pv[0]
    side = board.turn
    target = move.to_square
    source_piece = board.piece_type_at(move.from_square)
    captured = board.piece_type_at(target)
    position = board.copy(stack=False)
    position.push(move)
    piece = PIECE_NAMES[move.promotion or source_piece].capitalize()
    square = chess.square_name
    found = []
    if position.is_checkmate():
        return [{"theme": "mate", "text": f"{piece} на {square(target)} ставит мат."}]

    targets = [
        point for point in position.attacks(target)
        if position.color_at(point) == (not side) and position.piece_type_at(point) != chess.PAWN
    ]
    if len(targets) >= 2 and any(point not in board.attacks(move.from_square) for point in targets):
        names = [f"{ACCUSATIVE_NAMES[position.piece_type_at(point)]} на {square(point)}" for point in targets]
        targets_text = ", ".join(names[:-1]) + " и " + names[-1]
        found.append({"theme": "double_attack", "text": f"{piece} с {square(target)} атакует {targets_text}."})

    if captured and captured not in {chess.PAWN, chess.KING}:
        pin = pin_through(board, target, not side)
        prefix = f"{piece} берёт {ACCUSATIVE_NAMES[captured]} на {square(target)}."
        if pin:
            behind = pin[1]
            found.append({"theme": "pin", "text": f"{prefix} Эта фигура связана: за ней {PIECE_NAMES[board.piece_type_at(behind)]} на {square(behind)}."})
        elif not any(reply.to_square == target for reply in position.generate_legal_captures()):
            found.append({"theme": "hanging", "text": f"{prefix} Следом эту фигуру нельзя взять в ответ."})
        elif len(pv) > 1 and pv[1].to_square == target and VALUES[captured] > VALUES[move.promotion or source_piece]:
            found.append({"theme": "exchange", "text": f"{prefix} Даже после ответного взятия размен выгоден."})

    for point in targets:
        if position.piece_type_at(point) == chess.KING:
            continue
        pin = pin_through(position, point, not side)
        if pin and pin[0] == target and not pin_through(board, point, not side):
            behind = pin[1]
            found.append({"theme": "pin", "text": f"{piece} с {square(target)} связывает {ACCUSATIVE_NAMES[position.piece_type_at(point)]} на {square(point)}: за ним {PIECE_NAMES[position.piece_type_at(behind)]} на {square(behind)}."})
            break
    return found


def coaching_evidence(kind: str, board: chess.Board, line: list[dict], step: int) -> list[dict]:
    if not line:
        return []
    try:
        moves = [chess.Move.from_uci(move["uci"]) for move in line[:2]]
    except (KeyError, TypeError, ValueError):
        return []
    evidence = {}
    for fact in motifs(board, moves):
        evidence.setdefault(fact["theme"], {**fact, "kind": kind, "fen": board.fen(), "step": step, "line": line})
    return list(evidence.values())


def refresh_legacy_evidence(move: dict, positions: list[dict] | None = None) -> list[dict]:
    """Recover old examples from their stored positions and engine lines without a new engine run."""
    evidence = move["evidence"]
    if move["grade"] not in {"inaccuracy", "mistake", "blunder"}:
        return evidence
    contexts = [fact for fact in evidence if fact["kind"] == "context"]
    fens = {fact["kind"]: fact["fen"] for fact in evidence}
    ply = move["ply"]
    if positions and 0 < ply < len(positions):
        fens = {"missed": positions[ply - 1]["fen"], "allowed": positions[ply]["fen"]}
    if "missed" in fens and "allowed" not in fens:
        position = chess.Board(fens["missed"])
        try:
            position.push_san(move["san"])
        except ValueError:
            pass
        else:
            fens["allowed"] = position.fen()
    result = []
    for kind, line, step in (("missed", move["best"], ply - 1), ("allowed", move["response"], ply)):
        if kind in fens and line and not (kind == "missed" and line[0]["san"] == move["san"]):
            result.extend(coaching_evidence(kind, chess.Board(fens[kind]), line, step))
    return [*result, *contexts]


def evidence_text(evidence: dict) -> str:
    text = evidence["text"]
    if evidence["theme"] != "hanging":
        return text
    kind = evidence["kind"]
    if kind not in {"allowed", "missed"} or not evidence.get("line"):
        return text
    first = evidence["line"][0]
    try:
        board = chess.Board(evidence["fen"])
        move = chess.Move.from_uci(first["uci"])
        san = first["san"]
    except (KeyError, TypeError, ValueError):
        return text
    captured = board.piece_type_at(move.to_square)
    if captured not in ACCUSATIVE_NAMES:
        return text
    piece = ACCUSATIVE_NAMES[captured]
    square = chess.square_name(move.to_square)
    if kind == "allowed":
        return f"После твоего хода соперник играет {san} и забирает {piece} на {square}. Сразу отбить на {square} ты не можешь."
    return f"Ход {san} забирает {piece} соперника на {square}. Соперник не может сразу ответить взятием на этом поле."
