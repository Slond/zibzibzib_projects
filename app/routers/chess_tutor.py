"""Authenticated chess study workspace."""
import json
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import PlainTextResponse, RedirectResponse, StreamingResponse
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.dialects.sqlite import insert

from app.auth import get_current_user, has_service_access
from app.database import async_session
from app.services.chess import insights
from app.services.chess.archive import profile_from_url
from app.services.chess.models import ChessGame, ChessProfile
from app.services.chess.tactics import refresh_legacy_evidence

router = APIRouter(prefix="/chess", tags=["chess"])
templates = Jinja2Templates(directory=Path(__file__).resolve().parents[1] / "templates")
Period = Literal["day", "week", "month", "quarter", "half", "year", "all"]
Speed = Literal["all", "bullet", "blitz", "rapid", "classical", "daily", "ultraBullet", "other"]
Color = Literal["all", "white", "black"]
Result = Literal["all", "win", "draw", "loss", "unknown"]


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
async def overview(profile_id: int, period: Period = "month", speed: Speed = "all", user=Depends(require_user)):
    async with async_session() as session:
        profile = await owned_profile(session, user.id, profile_id)
        where = insights.cohort(profile_id, period, speed)
        summary = await insights.summary(session, where)
        return {
            "profile": profile_data(profile), "summary": summary,
            "timeline": await insights.timeline(session, where, period, speed),
            "openings": await insights.openings(session, where),
        }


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
    user=Depends(require_user),
):
    async with async_session() as session:
        await owned_profile(session, user.id, profile_id)
        where = insights.cohort(profile_id, period, speed)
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
        rows = await session.execute(select(*insights.PUBLIC).where(*where).order_by(
            ChessGame.played_at.desc(), ChessGame.id.desc(),
        ).offset(offset).limit(limit))
        return {"total": total, "games": [insights.game_card(row) for row in rows]}


@router.get("/api/profiles/{profile_id}/pgn")
async def download_archive(
    profile_id: int, period: Period = "all", speed: Speed = "all", user=Depends(require_user),
):
    async with async_session() as session:
        profile = await owned_profile(session, user.id, profile_id)

    async def archive():
        async with async_session() as session:
            rows = await session.stream_scalars(select(ChessGame.pgn).where(
                *insights.cohort(profile_id, period, speed)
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
        return {
            "id": record.id, "opponent": record.opponent, "color": record.color, "result": record.result,
            "speed": record.speed, "opening": record.opening, "analysis_state": record.analysis_state, "url": record.url,
            "positions": positions, "analysis": analysis,
        }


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
