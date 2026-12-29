"""Authenticated chess study workspace."""
import asyncio
import json
from datetime import datetime
from pathlib import Path
from typing import Annotated, Literal

import chess
import httpx

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import PlainTextResponse, RedirectResponse, StreamingResponse
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel, Field
from sqlalchemy import func, literal, select, update
from sqlalchemy.dialects.sqlite import insert

from app.auth import get_current_user, has_service_access
from app.database import async_session
from app.services.chess import drill_state, drills, endgame_course, insights, opening_theory, puzzle_rating, puzzle_review, puzzles
from app.services.chess.archive import profile_from_url
from app.services.chess.models import ChessGame, ChessLineScore, ChessOpeningAnalysis, ChessProfile
from app.services.chess.tactics import evidence_text, refresh_legacy_evidence

router = APIRouter(prefix="/chess", tags=["chess"])
templates = Jinja2Templates(directory=Path(__file__).resolve().parents[1] / "templates")
Period = Literal["day", "week", "month", "quarter", "half", "year", "all"]
Speed = Literal["all", "bullet", "blitz", "rapid", "classical", "daily", "ultraBullet", "other"]
Color = Literal["all", "white", "black"]
Result = Literal["all", "win", "draw", "loss", "unknown"]


UciMove = Annotated[str, Field(pattern=r"^[a-h][1-8][a-h][1-8][qrbn]?$")]
DrillId = Annotated[str, Field(pattern=r"^[0-9a-f]{32}$")]


class DrillStart(BaseModel):
    game_id: int | None = Field(default=None, ge=0, le=2147483647)
    mode: Literal["master", "evaluation", "tactics"]
    pgn: str = Field(default="", max_length=180_000)
    side: Literal["both", "white", "black"] = "both"
    seen: list[Annotated[str, Field(max_length=110)]] = Field(default_factory=list, max_length=30)


class DrillRound(BaseModel):
    round: int = Field(ge=0, le=600)


class DrillAnswer(DrillRound):
    move: UciMove | None = None
    band: Literal[-2, -1, 0, 1, 2] | None = None
    intent: Literal["attack", "defense", "quiet"] | None = None
    note: str = Field(default="", max_length=500)


class OpeningPosition(BaseModel):
    family: str = Field(min_length=1, max_length=180)
    moves: list[UciMove] = Field(max_length=200)
    compare: UciMove | None = None
    poll: bool = False


class ProfileLink(BaseModel):
    url: str = Field(min_length=1, max_length=240)


async def require_user(request: Request):
    user = await get_current_user(request)
    if not user:
        raise HTTPException(401, "Войдите в аккаунт.")
    if not await has_service_access(user.id, "chess"):
        raise HTTPException(403, "Нет доступа к шахматному тьютору.")
    return user


async def owned_profile(session, user_id, profile_id):
    profile = await session.scalar(select(ChessProfile).where(
        ChessProfile.id == profile_id, ChessProfile.user_id == user_id,
    ))
    if not profile:
        raise HTTPException(404, "Профиль не найден.")
    return profile


async def owned_game(session, user_id, game_id):
    game = await session.scalar(select(ChessGame).join(ChessProfile).where(
        ChessGame.id == game_id, ChessProfile.user_id == user_id,
    ))
    if not game:
        raise HTTPException(404, "Партия не найдена.")
    return game


def profile_data(profile):
    return {key: getattr(profile, key) for key in ("id", "platform", "username", "sync_state", "sync_error")} | {
        "last_sync": profile.last_sync.isoformat() + "Z" if profile.last_sync else None,
    }


@router.get("")
@router.get("/", include_in_schema=False)
async def index(request: Request):
    user = await get_current_user(request)
    if not user:
        return RedirectResponse("/login", status_code=302)
    if not await has_service_access(user.id, "chess"):
        return RedirectResponse("/", status_code=302)
    root = Path(__file__).resolve().parents[1] / "static" / "chess" / "vendor" / "cm-chessboard"
    return templates.TemplateResponse(request=request, name="chess/index.html", context={
        "has_cm_board": (root / "src" / "Chessboard.js").is_file(),
    })


@router.get("/drills")
async def drills_page(request: Request):
    user = await get_current_user(request)
    if not user:
        return RedirectResponse("/login", status_code=302)
    if not await has_service_access(user.id, "chess"):
        return RedirectResponse("/", status_code=302)
    board = Path(__file__).resolve().parents[1] / "static/chess/vendor/cm-chessboard/src/Chessboard.js"
    return templates.TemplateResponse(request=request, name="chess/drills.html", context={"has_cm_board": board.is_file()})


@router.get("/api/drills/games")
def search_games(q: str = "", user=Depends(require_user)):
    return drills.catalog(query=q[:120])


@router.post("/api/drills")
async def start_drill(payload: DrillStart, user=Depends(require_user)):
    try:
        if payload.mode == "master":
            pgn = payload.pgn
            if payload.game_id is not None:
                pgn = await asyncio.to_thread(drills.catalog, game_id=payload.game_id)
            item = await asyncio.to_thread(drills.master_game, pgn, payload.side)
        else:
            item = await drills.random_drill(payload.mode, set(payload.seen))
    except ValueError as error:
        raise HTTPException(422, str(error)) from None
    except drills.EngineUnavailable as error:
        raise HTTPException(503, str(error)) from None
    session = await asyncio.to_thread(drill_state.create, user.id, payload.mode, item)
    return drills.frame(session)


async def load_drill(user_id, identity):
    session = await asyncio.to_thread(drill_state.get, user_id, identity)
    if session is None:
        raise HTTPException(404, "Тренировка истекла или недоступна. Начни заново.")
    return session


@router.post("/api/drills/{identity}/answer")
async def answer_drill(identity: DrillId, payload: DrillAnswer, user=Depends(require_user)):
    session = await load_drill(user.id, identity)
    finished = session["mode"] == "master" and session["round"] >= len(session["payload"]["checkpoints"])
    if session["round"] != payload.round or finished:
        raise HTTPException(409, "Позиция уже изменилась.")
    if session["feedback"] is not None:
        return drills.frame(session)
    try:
        feedback = await drills.evaluate_answer(session, payload.move, payload.band, payload.intent, payload.note.strip())
    except ValueError as error:
        raise HTTPException(422, str(error)) from None
    except drills.EngineUnavailable as error:
        raise HTTPException(503, str(error)) from None
    current = await asyncio.to_thread(drill_state.answer, user.id, identity, payload.round, feedback)
    if current is None or current["round"] != payload.round:
        raise HTTPException(409, "Позиция уже изменилась.")
    return drills.frame(current)


@router.post("/api/drills/{identity}/next")
async def next_drill(identity: DrillId, payload: DrillRound, user=Depends(require_user)):
    session = await load_drill(user.id, identity)
    if session["mode"] == "master":
        if session["round"] == payload.round + 1:
            return drills.frame(session)
        if session["round"] == payload.round and session["feedback"] is not None:
            current = await asyncio.to_thread(drill_state.advance, user.id, identity, payload.round)
            if current and current["round"] == payload.round + 1:
                return drills.frame(current)
    raise HTTPException(409, "Сначала ответь в текущей позиции.")


@router.get("/api/profiles")
async def profiles(user=Depends(require_user)):
    async with async_session() as session:
        rows = await session.scalars(select(ChessProfile).where(ChessProfile.user_id == user.id).order_by(ChessProfile.id.desc()))
        return [profile_data(row) for row in rows]


@router.post("/api/profiles", status_code=202)
async def add_profile(payload: ProfileLink, user=Depends(require_user)):
    try:
        platform, username = profile_from_url(payload.url)
    except ValueError as error:
        raise HTTPException(422, str(error)) from None
    async with async_session() as session:
        statement = insert(ChessProfile).values(user_id=user.id, platform=platform, username=username)
        await session.execute(statement.on_conflict_do_nothing(index_elements=["user_id", "platform", "username"]))
        profile = await session.scalar(select(ChessProfile).where(
            ChessProfile.user_id == user.id, ChessProfile.platform == platform, ChessProfile.username == username,
        ))
        await session.commit()
        return profile_data(profile)


@router.post("/api/profiles/{profile_id}/sync", status_code=202)
async def sync_profile(profile_id: int, user=Depends(require_user)):
    async with async_session() as session:
        await owned_profile(session, user.id, profile_id)
        await session.execute(update(ChessProfile).where(
            ChessProfile.id == profile_id, ChessProfile.sync_state.in_(("error", "ready")),
        ).values(sync_state="queued", sync_error=None, retry_at=None))
        await session.commit()
    return {"queued": True}


@router.get("/api/profiles/{profile_id}/overview")
async def overview(profile_id: int, period: Period = "month", speed: Speed = "all",
                   rating_speed: str | None = Query(None, max_length=24), user=Depends(require_user)):
    async with async_session() as session:
        profile = await owned_profile(session, user.id, profile_id)
        where = insights.cohort(profile_id, period, speed)
        summary = await insights.summary(session, where)
        return {
            "profile": profile_data(profile), "summary": summary,
            "timeline": await insights.timeline(
                session, where, period, speed, rating_speed, rating_where=insights.cohort(profile_id, period, "all"),
            ),
            "openings": await insights.openings(session, where),
        }


@router.get("/api/endgames")
async def endgames(user=Depends(require_user)):
    return endgame_course.catalog() | {"learner": user.id}


@router.get("/api/endgames/{lesson_id}")
async def endgame_lesson(lesson_id: str, variant: int = Query(0, ge=0, le=3), user=Depends(require_user)):
    if lesson_id not in endgame_course.LESSONS:
        raise HTTPException(404, "Урок не найден.")
    return endgame_course.details(lesson_id, variant)


@router.get("/api/opening-catalog")
async def opening_catalog(user=Depends(require_user)):
    return await asyncio.to_thread(opening_theory.catalog_listing, opening_theory.book_stamp())


@router.get("/api/opening-study")
async def catalog_study(
    family: str = Query(min_length=1, max_length=180), variation: str | None = Query(None, max_length=180),
    eco: str | None = Query(None, max_length=4), user=Depends(require_user),
):
    study = await asyncio.to_thread(opening_theory.book_study, family, variation, eco)
    if not study["lines"]:
        raise HTTPException(404, "Дебют не найден в каталоге.")
    return study


@router.get("/api/profiles/{profile_id}/opening-study")
async def opening_study(
    profile_id: int, family: str = Query(min_length=1, max_length=180),
    variation: str | None = Query(None, max_length=180), eco: str | None = Query(None, max_length=4),
    period: Period = "all", speed: Speed = "all", color: Color = "all", user=Depends(require_user),
):
    async with async_session() as session:
        await owned_profile(session, user.id, profile_id)
        where = insights.cohort(profile_id, period, speed)
        where = await insights.family_filter(session, where, family)
        if color != "all":
            where.append(ChessGame.color == color)
        if variation:
            where.append(ChessGame.opening == variation)
        if eco:
            where.append(ChessGame.eco == eco)
        return await opening_theory.study(session, where, family, variation, eco)


@router.post("/api/opening-position")
async def opening_position(payload: OpeningPosition, user=Depends(require_user)):
    position = {}
    if not payload.poll:
        try:
            board = opening_theory.play_game(payload.moves)
            if payload.compare:
                board.parse_uci(payload.compare)
        except ValueError as error:
            raise HTTPException(422, "В этой позиции сделан недопустимый ход.") from error
        opening_moves = await asyncio.to_thread(opening_theory.known_moves, payload.family, board)
        position = {"positions": insights.position_steps(board.root(), board.move_stack), "notes": opening_theory.position_notes(board),
                    "legal": [move.uci() for move in board.legal_moves] if not board.is_game_over() else [],
                    "book": opening_moves}
    history = " ".join(payload.moves)
    compare = payload.compare or ""
    conditions = (ChessOpeningAnalysis.play == history, ChessOpeningAnalysis.compare == compare)
    async with async_session() as session:
        task = await session.scalar(select(ChessOpeningAnalysis).where(*conditions))
        if task is not None:
            return {**position, "status": task.analysis_state, "analysis": json.loads(task.analysis) if task.analysis else None}
        if payload.poll:
            return {"status": "busy", "analysis": None}
        pending = select(func.count()).select_from(ChessOpeningAnalysis).where(
            ChessOpeningAnalysis.analysis_state.in_(("queued", "running")),
        ).scalar_subquery()
        request = select(
            literal(history), literal(compare), literal("queued"), literal(0),
        ).where(pending < 24)
        inserted = await session.execute(insert(ChessOpeningAnalysis).from_select(
            ["play", "compare", "analysis_state", "attempts"], request,
        ).on_conflict_do_nothing(index_elements=["play", "compare"]))
        await session.commit()
        return {**position, "status": "queued" if inserted.rowcount else "busy", "analysis": None}


@router.get("/api/profiles/{profile_id}/training")
async def training(profile_id: int, period: Period = "month", speed: Speed = "all", user=Depends(require_user)):
    async with async_session() as session:
        await owned_profile(session, user.id, profile_id)
        where = insights.cohort(profile_id, period, speed)
        return {"themes": await insights.plan(session, where)}


@router.get("/api/profiles/{profile_id}/games")
async def games(
    profile_id: int, period: Period = "month", speed: Speed = "all", color: Color = "all", result: Result = "all",
    opening: str | None = Query(None, max_length=180), eco: str | None = Query(None, max_length=4),
    limit: int = Query(25, ge=1, le=100), offset: int = Query(0, ge=0), brilliant: bool = False,
    start: datetime | None = None, end: datetime | None = None,
    min_moves: int | None = Query(None, ge=0), max_moves: int | None = Query(None, ge=0),
    order: Literal["date-desc", "date-asc", "moves-desc", "moves-asc"] = "date-desc",
    family: str | None = Query(None, max_length=180),
    user=Depends(require_user),
):
    async with async_session() as session:
        await owned_profile(session, user.id, profile_id)
        where = insights.game_filters(insights.cohort(profile_id, period, speed), start, end, min_moves, max_moves)
        where = await insights.family_filter(session, where, family)
        if color != "all":
            where.append(ChessGame.color == color)
        if result != "all":
            where.append(ChessGame.result == result)
        if brilliant:
            where.append(insights.brilliant_moves() > 0)
        if opening is not None:
            where.append(ChessGame.opening == opening)
        if eco is not None:
            where.append(ChessGame.eco == eco)
        total = await session.scalar(select(func.count()).select_from(ChessGame).where(*where))
        ordering = {
            "date-desc": (ChessGame.played_at.desc(),),
            "date-asc": (ChessGame.played_at.asc(),),
            "moves-desc": (((ChessGame.plies + 1) // 2).desc(), ChessGame.played_at.desc()),
            "moves-asc": (((ChessGame.plies + 1) // 2).asc(), ChessGame.played_at.desc()),
        }
        rows = await session.execute(select(*insights.PUBLIC).where(*where).order_by(
            *ordering[order], ChessGame.id.desc(),
        ).offset(offset).limit(limit))
        return {"total": total, "games": [insights.game_card(row) for row in rows]}


@router.get("/api/profiles/{profile_id}/pgn")
async def download_archive(
    profile_id: int, period: Period = "all", speed: Speed = "all", user=Depends(require_user),
    start: datetime | None = None, end: datetime | None = None,
    min_moves: int | None = Query(None, ge=0), max_moves: int | None = Query(None, ge=0),
):
    async with async_session() as session:
        profile = await owned_profile(session, user.id, profile_id)

    async def archive():
        async with async_session() as session:
            rows = await session.stream_scalars(select(ChessGame.pgn).where(
                *insights.game_filters(insights.cohort(profile_id, period, speed), start, end, min_moves, max_moves)
            ).order_by(ChessGame.played_at, ChessGame.id).execution_options(yield_per=50))
            async for pgn in rows:
                yield pgn.rstrip() + "\n\n"

    return StreamingResponse(archive(), media_type="application/x-chess-pgn", headers={
        "Content-Disposition": f'attachment; filename="{profile.platform}-{profile.username}-{period}.pgn"'
    })


@router.get("/api/games/{game_id}")
async def game(game_id: int, user=Depends(require_user)):
    async with async_session() as session:
        record = await owned_game(session, user.id, game_id)
        positions = insights.positions(record.pgn) if record.variant in {"standard", "chess960"} else []
        analysis = json.loads(record.analysis) if record.analysis else None
        if analysis and analysis.get("version", 1) < 2:
            for move in analysis["observations"]:
                move["evidence"] = refresh_legacy_evidence(move, positions)
        if analysis:
            for move in analysis["observations"]:
                for fact in move["evidence"]:
                    fact["text"] = evidence_text(fact)
        return {
            "id": record.id, "profile_id": record.profile_id, "opponent": record.opponent, "color": record.color, "result": record.result,
            "speed": record.speed, "opening": record.opening, "eco": record.eco, "variant": record.variant,
            "opening_family": insights.opening_family(record.opening), "analysis_state": record.analysis_state, "url": record.url,
            "positions": positions, "analysis": analysis,
        }


@router.post("/api/games/{game_id}/lines/{ply}/{kind}")
async def line_scores(game_id: int, ply: int, kind: Literal["best", "response"], user=Depends(require_user)):
    async with async_session() as session:
        record = await owned_game(session, user.id, game_id)
        analysis = json.loads(record.analysis) if record.analysis else {}
        move = next((item for item in analysis.get("observations", ()) if item["ply"] == ply), None)
        if not move or not move[kind]:
            raise HTTPException(404, "Вариант не найден.")
        filters = (ChessLineScore.game_id == game_id, ChessLineScore.ply == ply, ChessLineScore.kind == kind)
        task = await session.scalar(select(ChessLineScore).where(*filters))
        if task is None:
            positions = insights.positions(record.pgn)
            root = ply if kind == "response" else ply - 1
            if not 0 <= root < len(positions):
                raise HTTPException(404, "Начальная позиция варианта не найдена.")
            await session.execute(insert(ChessLineScore).values(
                game_id=game_id, ply=ply, kind=kind,
                positions=json.dumps([positions[root]["fen"], *(step["fen"] for step in move[kind])]),
            ).on_conflict_do_nothing(index_elements=["game_id", "ply", "kind"]))
            await session.commit()
            return {"status": "queued", "scores": None}
        return {"status": task.analysis_state, "scores": json.loads(task.scores) if task.scores else None}


@router.get("/api/games/{game_id}/pgn", response_class=PlainTextResponse)
async def download_pgn(game_id: int, user=Depends(require_user)):
    async with async_session() as session:
        record = await owned_game(session, user.id, game_id)
        return PlainTextResponse(record.pgn, headers={"Content-Disposition": f'attachment; filename="game-{game_id}.pgn"'})


@router.post("/api/games/{game_id}/retry", status_code=202)
async def retry_game(game_id: int, user=Depends(require_user)):
    async with async_session() as session:
        await owned_game(session, user.id, game_id)
        await session.execute(update(ChessGame).where(
            ChessGame.id == game_id, ChessGame.analysis_state == "error",
        ).values(analysis_state="queued", attempts=0))
        await session.commit()
    return {"queued": True}


PuzzleId = Annotated[str, Field(pattern=r"^[0-9A-Za-z]{5}$")]


class PuzzleSeries(BaseModel):
    theme: str = Field(default="mix", max_length=90)
    level: Literal["personal", "any", "starter", "easy", "medium", "hard", "expert"] = "any"
    size: Literal[1, 5, 10, 20] = 10
    calibration: bool = False
    exclude: list[PuzzleId] = Field(default_factory=list, max_length=150)


class PuzzleAction(BaseModel):
    step: int = Field(ge=0, le=100)
    action: Literal["move", "hint", "reveal", "skip"] = "move"
    move: UciMove | None = None
    attempt: Annotated[str, Field(pattern=r"^[0-9a-f]{32}$")] | None = None


def puzzle_database():
    try:
        with puzzles.database() as database:
            yield database
    except puzzles.CatalogUnavailable:
        raise HTTPException(503, "Каталог задач ещё импортируется. Попробуй позже.") from None


@router.get("/puzzles")
async def puzzle_page(request: Request):
    user = await get_current_user(request)
    if not user:
        return RedirectResponse("/login", status_code=302)
    if not await has_service_access(user.id, "chess"):
        return RedirectResponse("/", status_code=302)
    root = Path(__file__).resolve().parents[1] / "static" / "chess" / "vendor" / "cm-chessboard"
    return templates.TemplateResponse(request=request, name="chess/puzzles.html", context={
        "has_cm_board": (root / "src" / "Chessboard.js").is_file(),
    })


@router.get("/api/puzzles")
def puzzle_catalog(user=Depends(require_user), database=Depends(puzzle_database)):
    return puzzles.catalog(database)


async def ensure_puzzle_rating(user_id):
    with puzzle_rating.state() as db:
        current = puzzle_rating.profile(db, user_id)
    if current is not None:
        return current
    async with async_session() as session:
        recent = []
        for speed in ("bullet", "blitz", "rapid"):
            statement = (
                select(ChessGame.rating).join(ChessProfile, ChessProfile.id == ChessGame.profile_id)
                .where(ChessProfile.user_id == user_id, ChessGame.speed == speed,
                       ChessGame.rated.is_(True), ChessGame.rating > 0)
                .order_by(ChessGame.played_at.desc(), ChessGame.id.desc()).limit(1)
            )
            rating = await session.scalar(statement)
            if rating is not None:
                recent.append(rating)
    with puzzle_rating.state() as db:
        return puzzle_rating.initialize(db, user_id, recent)


@router.get("/api/puzzles/rating")
async def personal_puzzle_rating(user=Depends(require_user)):
    return await ensure_puzzle_rating(user.id)


@router.post("/api/puzzles/series")
async def new_puzzle_series(payload: PuzzleSeries, user=Depends(require_user), database=Depends(puzzle_database)):
    if payload.level == "personal" or payload.calibration:
        current = await ensure_puzzle_rating(user.id)
        size = payload.size
        theme = payload.theme
        exclude = payload.exclude
        if payload.calibration:
            size = current["target"] - current["calibration"]
            theme = "mix"
            with puzzle_rating.state() as db:
                done = db.execute("SELECT puzzle FROM rated_puzzle WHERE user_id=?", (user.id,))
                exclude = [row[0] for row in done]
        ids = await asyncio.to_thread(puzzles.near_rating, database, theme, current["rating"], size, exclude) if size else []
        return {"ids": ids}
    return {"ids": await asyncio.to_thread(puzzles.series, database, payload.theme, payload.level, payload.size, payload.exclude)}


def load_puzzle(database, identity):
    row = puzzles.puzzle_row(database, identity)
    if row is None:
        raise HTTPException(404, "Задача не найдена.")
    return row


@router.get("/api/puzzles/{identity}")
def first_puzzle_position(identity: PuzzleId, user=Depends(require_user), database=Depends(puzzle_database)):
    return puzzles.start(load_puzzle(database, identity))


@router.get("/api/puzzles/{identity}/game")
async def puzzle_source_game(identity: PuzzleId, user=Depends(require_user), database=Depends(puzzle_database)):
    row = load_puzzle(database, identity)
    if not await asyncio.to_thread(puzzle_rating.completed, user.id, identity):
        raise HTTPException(403, "Сначала заверши задачу.")
    try:
        return await puzzle_review.replay(row)
    except puzzle_review.GameUnavailable as error:
        raise HTTPException(404, str(error)) from None
    except httpx.HTTPError:
        raise HTTPException(503, "Не удалось загрузить партию с Lichess. Попробуй ещё раз.") from None


@router.post("/api/puzzles/{identity}/start")
async def start_rated_puzzle(identity: PuzzleId, user=Depends(require_user), database=Depends(puzzle_database)):
    row = load_puzzle(database, identity)
    await ensure_puzzle_rating(user.id)
    with puzzle_rating.state() as db:
        return puzzle_rating.start(db, user.id, row)


@router.post("/api/puzzles/{identity}/action")
def puzzle_move(identity: PuzzleId, payload: PuzzleAction, user=Depends(require_user), database=Depends(puzzle_database)):
    if payload.action == "move" and payload.move is None:
        raise HTTPException(422, "Укажи ход.")
    row = load_puzzle(database, identity)
    try:
        if payload.attempt:
            with puzzle_rating.state() as db:
                return puzzle_rating.action(db, user.id, row, payload.attempt, payload.step, payload.action, payload.move)
        if payload.action == "skip":
            return {"done": True}
        return puzzles.play(row, payload.step, payload.action, payload.move)
    except ValueError as error:
        raise HTTPException(422, str(error)) from None
