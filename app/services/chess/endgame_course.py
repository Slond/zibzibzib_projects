"""Build lesson timelines and practice positions from the authored curriculum."""
from functools import lru_cache

import chess

from .endgame_coaching import COMPARISON_NOTES, MAIN_NOTES
from .endgame_lessons import CHAPTERS

CHAPTER_NAMES = {key: title for key, title, _, _ in CHAPTERS}
LESSONS = {lesson.key: (key, lesson) for key, _, _, lessons in CHAPTERS for lesson in lessons}
ORDER = list(LESSONS)
VARIANTS = ("Урок", "Зеркально по вертикалям", "За другой цвет", "За другой цвет · зеркально")

PIECES = {
    chess.PAWN: ("Пешка", "пешку"),
    chess.KNIGHT: ("Конь", "коня"),
    chess.BISHOP: ("Слон", "слона"),
    chess.ROOK: ("Ладья", "ладью"),
    chess.QUEEN: ("Ферзь", "ферзя"),
    chess.KING: ("Король", "короля"),
}


def catalog():
    return {
        "variants": list(VARIANTS),
        "chapters": [
            {"id": key, "title": title, "description": description,
             "lessons": [{"id": lesson.key, "title": lesson.title, "goal": lesson.goal} for lesson in lessons]}
            for key, title, description, lessons in CHAPTERS
        ],
    }


def _square(square, variant):
    if variant & 1:
        square ^= 7
    if variant & 2:
        square = chess.square_mirror(square)
    return square


def _move(move, variant):
    return chess.Move(_square(move.from_square, variant), _square(move.to_square, variant), promotion=move.promotion)


def _board(lesson):
    board = chess.Board.empty()
    for piece in lesson.layout.split():
        board.set_piece_at(chess.parse_square(piece[1:]), chess.Piece.from_symbol(piece[0]))
    board.turn = lesson.turn == "w"
    if not board.is_valid():
        raise ValueError(f"Invalid lesson position {lesson.key}: {board.status()}")
    return board


def _outcome(board):
    if board.is_checkmate():
        return "Мат"
    if board.is_stalemate():
        return "Пат"
    if board.is_insufficient_material():
        return "Ничья. Недостаточно фигур для мата"
    return ""


def _description(board, move):
    actor = PIECES[board.piece_type_at(move.from_square)][0]
    target = chess.square_name(move.to_square)
    if move.promotion:
        return f"Пешка превращается в {PIECES[move.promotion][1]} на {target}."
    victim = board.piece_type_at(move.to_square)
    if victim:
        return f"{actor} берёт {PIECES[victim][1]} на {target}."
    if board.gives_check(move):
        return f"{actor} на {target} даёт шах."
    return f"{actor} идёт на {target}."


def _practice_moves(board):
    result = {}
    if not board.is_game_over():
        for move in board.legal_moves:
            after = board.copy(stack=False)
            after.push(move)
            result[move.uci()] = {"fen": after.fen(), "san": board.san(move), "outcome": _outcome(after)}
    return result


def _timeline(original, shown, line, variant, *, practice=False, coaching):
    result = [{"fen": shown.fen(), "legal": _practice_moves(shown) if practice else {}}]
    player = shown.turn
    for index, san in enumerate(line.split(), 1):
        if original.is_game_over():
            raise ValueError(f"Moves after the end of the lesson line: {line}")
        base_move = original.parse_san(san)
        if san != original.san(base_move):
            raise ValueError(f"Incorrect SAN {san} in {line}")
        move = _move(base_move, variant)
        notation = shown.san(move)
        comment = coaching.get(index) if variant == 0 else None
        description = _description(shown, move)
        original.push(base_move)
        shown.push(move)
        result.append({
            "fen": shown.fen(), "uci": move.uci(), "san": notation, "outcome": _outcome(shown),
            "comment": comment or description, "explained": bool(comment),
            "legal": _practice_moves(shown) if practice and shown.turn == player else {},
        })
    return result


@lru_cache(maxsize=256)
def details(key, variant):
    chapter, lesson = LESSONS[key]
    original = _board(lesson)
    shown = original.transform(chess.flip_horizontal) if variant & 1 else original.copy()
    if variant & 2:
        shown = shown.mirror()
    main_notes = dict(enumerate(MAIN_NOTES[key], 1))
    main = _timeline(original.copy(), shown.copy(), lesson.main, variant, practice=True, coaching=main_notes)
    shared = 0
    for primary, alternative in zip(lesson.main.split(), lesson.mistake.split()):
        if primary != alternative:
            break
        shared += 1
    notes = {index: main_notes[index] for index in range(1, shared + 1)}
    notes.update(COMPARISON_NOTES.get(key, {}))
    # Give the reason at the first decision even when the illustrated reply comes later.
    notes.setdefault(shared + 1, lesson.correction)
    contrast = _timeline(original.copy(), shown.copy(), lesson.mistake, variant, coaching=notes)
    split = shared + 1
    index = ORDER.index(key)
    return {
        "id": key, "chapter": CHAPTER_NAMES[chapter], "title": lesson.title, "goal": lesson.goal,
        "orientation": "white" if shown.turn else "black", "rule": lesson.rule,
        "explanation": lesson.explanation, "correction": lesson.correction, "hint": lesson.hint,
        "main": main, "contrast": contrast, "split": split,
        "next": ORDER[index + 1] if index + 1 < len(ORDER) else None,
    }
