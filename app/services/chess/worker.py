"""Durable SQLite queues for sync and Stockfish, run outside the web server."""
from __future__ import annotations

import asyncio
import json
import logging
import shutil
from datetime import timedelta
from uuid import uuid4

import httpx
from sqlalchemy import and_, or_, select, update
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.exc import OperationalError

from app.database import async_session, utcnow

from .analysis import ENGINE, review_game, score_line, start_engine
from .archive import ImportErrorMessage, RateLimited, games_from_api, normalize
from .models import ChessGame, ChessLineScore, ChessProfile

logger = logging.getLogger(__name__)
LEASE = timedelta(minutes=10)


def available(status, lease_until, now):
    return or_(status == "queued", and_(status == "running", lease_until <= now))


async def claim_next(model, condition, ordering, fields):
    now = utcnow()
    token = uuid4().hex
    task_id = select(model.id).where(condition).order_by(*ordering).limit(1).scalar_subquery()
    async with async_session() as session:
        statement = update(model).where(model.id == task_id, condition).values(
            claim=token, lease_until=now + LEASE, **fields
        ).returning(model)
        claimed = (await session.execute(statement)).scalar_one_or_none()
        await session.commit()
    return claimed


async def update_claim(model, task, **fields):
    async with async_session() as session:
        updated = await session.execute(update(model).where(
            model.id == task.id, model.claim == task.claim,
        ).values(**fields))
        await session.commit()
        return updated.rowcount == 1


async def persist_batch(task, batch):
    async with async_session() as session:
        owned = await session.execute(update(ChessProfile).where(
            ChessProfile.id == task.id, ChessProfile.claim == task.claim,
        ).values(lease_until=utcnow() + LEASE))
        if owned.rowcount != 1:
            return False
        if batch:
            await session.execute(insert(ChessGame).on_conflict_do_nothing(
                index_elements=["profile_id", "external_id"]
            ), [{**game, "profile_id": task.id} for game in batch])
        await session.commit()
    return True


async def sync_profile(client, task):
    started = utcnow()
    batch = []
    try:
        async for item in games_from_api(client, task.platform, task.username, task.last_sync):
            game = await asyncio.to_thread(normalize, task.platform, task.username, item)
            if game:
                batch.append(game)
            if len(batch) >= 50:
                if not await persist_batch(task, batch):
                    return 0
                batch.clear()
        if await persist_batch(task, batch):
            await update_claim(ChessProfile, task, sync_state="ready", last_sync=started, claim=None, lease_until=None)
    except RateLimited:
        await update_claim(
            ChessProfile, task, sync_state="queued", retry_at=utcnow() + timedelta(seconds=65),
            sync_error="Платформа ограничила запросы. Повторим через минуту.", claim=None, lease_until=None,
        )
        return 65
    except (httpx.HTTPError, ValueError, KeyError, TypeError, OverflowError) as error:
        message = str(error) if isinstance(error, ImportErrorMessage) else "Источник временно недоступен или вернул неожиданные данные. Повторите импорт."
        logger.warning("Chess archive sync failed (%s, %s)", task.platform, type(error).__name__)
        await update_claim(ChessProfile, task, sync_state="error", sync_error=message, claim=None, lease_until=None)
    return 0


async def importer():
    async with httpx.AsyncClient(timeout=httpx.Timeout(45, connect=12), follow_redirects=False) as client:
        while True:
            try:
                now = utcnow()
                selection = and_(
                    available(ChessProfile.sync_state, ChessProfile.lease_until, now),
                    or_(ChessProfile.retry_at.is_(None), ChessProfile.retry_at <= now),
                )
                task = await claim_next(ChessProfile, selection, (ChessProfile.id,), {
                    "sync_state": "running", "sync_error": None, "retry_at": None,
                })
                delay = await sync_profile(client, task) if task else 4
            except OperationalError:
                logger.debug("Waiting for chess migrations or database access")
                delay = 5
            if delay:
                await asyncio.sleep(delay)


async def next_analysis(model, ordering):
    now = utcnow()
    # A process loss consumes its lease attempt and eventually stops retrying.
    async with async_session() as session:
        await session.execute(update(model).where(
            model.analysis_state == "running", model.lease_until <= now, model.attempts >= 3,
        ).values(analysis_state="error", claim=None, lease_until=None))
        await session.commit()
    selection = and_(
        available(model.analysis_state, model.lease_until, now), model.attempts < 3,
    )
    return await claim_next(model, selection, ordering, {
        "analysis_state": "running", "attempts": model.attempts + 1,
    })


async def analyser(model, ordering):
    transport = engine = None
    line_queue = model is ChessLineScore
    try:
        while True:
            try:
                if engine is None:
                    if line_queue:
                        async with async_session() as session:
                            pending = await session.scalar(select(model.id).where(
                                available(model.analysis_state, model.lease_until, utcnow()),
                            ).limit(1))
                        if pending is None:
                            await asyncio.sleep(2)
                            continue
                    transport, engine = await asyncio.wait_for(start_engine(hash_size=32 if line_queue else 64), timeout=20)
                task = await next_analysis(model, ordering)
            except OperationalError:
                await asyncio.sleep(5)
                continue
            except Exception as error:
                logger.warning("Stockfish initialization failed (%s)", type(error).__name__)
                await asyncio.sleep(20)
                continue
            if not task:
                await asyncio.sleep(2 if line_queue else 4)
                continue
            try:
                if line_queue:
                    result = await asyncio.wait_for(score_line(engine, json.loads(task.positions)), timeout=60)
                    payload = {"scores": json.dumps(result)}
                else:
                    result = await asyncio.wait_for(review_game(engine, task.pgn, task.color), timeout=8 * 60)
                    payload = {"analysis": json.dumps(result, ensure_ascii=False)}
            except Exception as error:
                logger.warning("Chess analysis failed for %s %s (%s)", model.__name__, task.id, type(error).__name__)
                transport.close()
                transport = engine = None
                try:
                    await update_claim(model, task, analysis_state="error" if task.attempts >= 3 else "queued",
                                       claim=None, lease_until=None)
                except OperationalError:
                    logger.debug("Analysis retry will resume after the lease expires")
                await asyncio.sleep(2)
                continue
            try:
                await update_claim(model, task, analysis_state="ready", claim=None, lease_until=None, **payload)
            except OperationalError:
                logger.debug("Analysis will resume after the lease expires")
    finally:
        if transport is not None:
            transport.close()


async def main():
    if not shutil.which(ENGINE):
        logger.warning("Stockfish is unavailable; import remains active and games stay queued")
        await importer()
    else:
        await asyncio.gather(
            importer(),
            analyser(ChessGame, (ChessGame.played_at.desc(), ChessGame.id.desc())),
            analyser(ChessLineScore, (ChessLineScore.id,)),
        )


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    asyncio.run(main())
