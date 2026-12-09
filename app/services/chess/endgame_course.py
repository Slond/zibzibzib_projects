"""Build lesson timelines and practice positions from the authored curriculum."""
from functools import lru_cache

import chess

from .endgame_lessons import CHAPTERS

CHAPTER_NAMES = {key: title for key, title, _, _ in CHAPTERS}
LESSONS = {lesson.key: (key, lesson) for key, _, _, lessons in CHAPTERS for lesson in lessons}
ORDER = list(LESSONS)
VARIANTS = ("Урок", "Зеркально по вертикалям", "За другой цвет", "За другой цвет · зеркально")

# Explanations at the moments when the plan changes, indexed by move in the demonstration.
COACHING = {
    "reti": {
        1: "Kg7 сохраняет обе угрозы. Король направляется к пешке h5 и остаётся на маршруте к своей пешке c6.",
        5: "Ke6 меняет цель. Теперь король может поддержать пешку c6, если чёрные потратят ход на h2.",
        9: "Превращение на c8 происходит с шахом. Чёрные должны ответить на шах, несмотря на своего нового ферзя.",
    },
    "philidor": {
        1: "Ладья на b6 не пускает белого короля на шестую горизонталь. Держи барьер, пока пешка остаётся на пятой.",
        2: "Пешка пересекла барьер. Белому королю стало сложнее укрыться за ней от шахов с тыла.",
        3: "На b1 ладья готова преследовать короля снизу. Между ней и королём теперь несколько полей.",
        5: "Этот шах отгоняет короля от пешки. Если король останется рядом, продолжай шаховать с тыла.",
    },
    "lucena": {
        1: "Ладья на d4 готова встать поперёк линии шаха. Это подготовка моста.",
        3: "Король освобождает поле превращения. Соперник отвечает шахом по линии c.",
        9: "Король дошёл до пятой горизонтали и защищает b4. Теперь ладья может закрыть следующий шах.",
        11: "Ладья встаёт между королём и шахующей ладьёй. При размене король заберёт ладью, и пешка пройдёт.",
    },
    "saavedra": {
        1: "Пешка на c7 угрожает превращением. Ладья может остановить её только с темпом.",
        3: "На b5 король приближается к углу a1, пока пешка остаётся на c7. Если пойти на b7, ладья свяжет пешку ходом Rd7.",
        9: "Путь шахов закончился у c2. Теперь чёрные пробуют тактическую защиту ладьёй на d4.",
        11: "Белые угрожают матом после Ra8+. Превращение в ферзя дало бы чёрным патовый трюк с Rc4+.",
        13: "У белых угроза мата на c1, а король нападает на ладью a4. Чёрные не успевают спасти обе фигуры.",
    },
    "triangulation": {
        1: "С b4 король отходит на b3. Пешечная структура остаётся прежней.",
        3: "С a3 король готов вернуться на b4. Чёрный король возвращается на a6 раньше.",
        5: "Получилась исходная расстановка с ходом чёрных. Король вынужден уступить поле, пока пешки остаются заперты.",
    },
    "breakthrough": {
        1: "Средняя пешка вынуждает выбирать, какой крайней пешкой брать. После cxb6 откроется линия c.",
        3: "Пешка a6 уводит чёрную пешку с b6. Взятие освобождает обе соседние вертикали от блокады.",
        5: "Между пешкой c6 и полем превращения нет фигур, а чёрный король далеко.",
    },
    "vancura": {
        1: "Шах с f5 приходит сбоку с большой дистанции. Белый король не может ответить ходом на шестую горизонталь рядом со своей пешкой.",
        3: "Ладья возвращается на f6 и снова держит пешку a6 под боем. Если король идёт вперёд, готовь следующий боковой шах.",
    },
    "queen-staircase": {
        1: "Шах с e4 заставляет чёрного короля отойти. Ферзь может менять вертикали, сохраняя давление.",
        3: "Ферзь переходит ближе к первой горизонтали с очередным шахом.",
        7: "Ферзь на c3 даёт шах по линии c. Чёрный король закрывает собственной пешке поле превращения d1.",
        9: "У белых появился один свободный темп для короля. После нового движения чёрного короля ферзь возобновит шахи.",
    },
    "underpromotion": {
        1: "Ладья закрывает восьмую горизонталь и оставляет королю поле a6. Партия продолжается.",
        3: "Король уже держит b5, b6 и b7, а ладья даёт шах по линии a.",
    },
}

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


def _timeline(original, shown, line, variant, *, practice=False, coaching=None):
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
        comment = (coaching or {}).get(index) if variant == 0 else None
        description = _description(shown, move)
        original.push(base_move)
        shown.push(move)
        result.append({
            "fen": shown.fen(), "uci": move.uci(), "san": notation, "outcome": _outcome(shown),
            "comment": comment or description,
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
    main = _timeline(original.copy(), shown.copy(), lesson.main, variant, practice=True, coaching=COACHING.get(key))
    contrast = _timeline(original.copy(), shown.copy(), lesson.mistake, variant)
    split = next((i for i, (a, b) in enumerate(zip(main, contrast)) if a.get("uci") != b.get("uci")), 1)
    index = ORDER.index(key)
    return {
        "id": key, "chapter": CHAPTER_NAMES[chapter], "title": lesson.title, "goal": lesson.goal,
        "orientation": "white" if shown.turn else "black", "rule": lesson.rule,
        "explanation": lesson.explanation, "correction": lesson.correction, "hint": lesson.hint,
        "main": main, "contrast": contrast, "split": split,
        "next": ORDER[index + 1] if index + 1 < len(ORDER) else None,
    }
