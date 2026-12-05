"""Analytics and training plans over the same period and time control."""
from __future__ import annotations

import calendar
import json
from collections import defaultdict
from datetime import timedelta

from sqlalchemy import case, func, select

from app.database import utcnow

from .tactics import THEMES, refresh_legacy_evidence
from .archive import read_pgn
from .models import ChessGame

PERIODS = {"day": 1, "week": 7, "month": 1, "quarter": 3, "half": 6, "year": 12, "all": 0}
SPEEDS = ("bullet", "blitz", "rapid", "classical", "daily", "ultraBullet", "other")


def since_period(period, now=None):
    now = now or utcnow()
    if period == "all":
        return None
    if period in {"day", "week"}:
        return now - timedelta(days=PERIODS[period])
    month_index = now.year * 12 + now.month - 1 - PERIODS[period]
    year, month = divmod(month_index, 12)
    month += 1
    return now.replace(year=year, month=month, day=min(now.day, calendar.monthrange(year, month)[1]))


def cohort(profile_id, period, speed):
    where = [ChessGame.profile_id == profile_id]
    start = since_period(period)
    if start is not None:
        where.append(ChessGame.played_at >= start)
    if speed != "all":
        if speed == "other":
            where.append(ChessGame.speed.notin_(SPEEDS[:-1]))
        else:
            where.append(ChessGame.speed == speed)
    return where


def counts():
    return {key: 0 for key in ("win", "draw", "loss", "unknown")}


def brilliant_moves():
    return func.coalesce(func.json_extract(ChessGame.analysis, "$.grades.brilliant"), 0)


PUBLIC = (
    ChessGame.id, ChessGame.played_at, ChessGame.url, ChessGame.speed, ChessGame.variant,
    ChessGame.color, ChessGame.result, ChessGame.opponent, ChessGame.rating, ChessGame.rated,
    ChessGame.time_control, ChessGame.opening, ChessGame.eco, ChessGame.plies, ChessGame.analysis_state,
    brilliant_moves().label("brilliant"),
)


def game_card(row):
    data = dict(row._mapping)
    data["played_at"] = data["played_at"].isoformat() + "Z"
    return data


async def summary(session, where):
    outcomes = counts()
    modes = defaultdict(counts)
    colors = defaultdict(counts)
    result_groups = await session.execute(select(
        ChessGame.speed, ChessGame.color, ChessGame.result, func.count(),
    ).where(*where).group_by(ChessGame.speed, ChessGame.color, ChessGame.result))
    for mode, color, result, count in result_groups:
        outcomes[result] += count
        modes[mode if mode in SPEEDS else "other"][result] += count
        colors[color][result] += count
    metrics = (await session.execute(select(
        func.coalesce(func.sum(ChessGame.plies), 0),
        func.coalesce(func.max(ChessGame.plies), 0),
        func.count(case((ChessGame.analysis_state == "ready", 1))),
        func.count(case((ChessGame.rated.is_(True), 1))),
        func.count(case((ChessGame.analysis_state.in_(("queued", "running")), 1))),
        func.count(case((ChessGame.analysis_state == "error", 1))),
        func.count(case((ChessGame.analysis_state == "skipped", 1))),
    ).where(*where))).one()
    grade_names = ("best", "brilliant", "good", "inaccuracy", "mistake", "blunder")
    grades = (await session.execute(select(*(
        func.coalesce(func.sum(func.json_extract(ChessGame.analysis, "$.grades." + key)), 0)
        for key in grade_names
    )).where(*where, ChessGame.analysis_state == "ready"))).one()
    return dict(zip(("plies", "longest", "reviewed", "rated", "pending", "errors", "skipped"), metrics)) | {
        "total": sum(outcomes.values()), "results": outcomes, "modes": dict(modes), "colors": dict(colors),
        "grades": dict(zip(grade_names, grades)),
    }


async def openings(session, where):
    grouped = await session.execute(select(
        ChessGame.opening, ChessGame.eco, ChessGame.color, ChessGame.result, func.count(),
    ).where(*where).group_by(ChessGame.opening, ChessGame.eco, ChessGame.color, ChessGame.result))
    result = {}
    for name, eco, color, outcome, count in grouped:
        row = result.setdefault((name, eco), {"name": name, "eco": eco, "total": 0, "results": counts(), "colors": {}})
        row["total"] += count
        row["results"][outcome] += count
        row["colors"].setdefault(color, counts())[outcome] += count
    return sorted(result.values(), key=lambda row: (-row["total"], row["name"], row["eco"]))


async def timeline(session, where, period, speed):
    monthly = period in {"half", "year", "all"}
    frame = "%Y-%m" if monthly else "%Y-%m-%d"
    if period == "day":
        frame = "%Y-%m-%dT%H:00"
    bucket = func.strftime(frame, ChessGame.played_at)
    rows = await session.execute(select(bucket, func.count()).where(*where).group_by(bucket).order_by(bucket))
    activity = [{"time": stamp, "value": count} for stamp, count in rows]
    rated_where = [*where, ChessGame.rated.is_(True), ChessGame.rating.is_not(None)]
    if speed in {"all", "other"}:
        speed = await session.scalar(select(ChessGame.speed).where(*rated_where).group_by(
            ChessGame.speed
        ).order_by(func.count().desc(), ChessGame.speed).limit(1))
    if speed is None:
        return {"activity": activity, "rating": [], "rating_speed": None}
    rank = func.row_number().over(
        partition_by=bucket, order_by=(ChessGame.played_at.desc(), ChessGame.id.desc())
    ).label("rank")
    sample = select(bucket.label("stamp"), ChessGame.rating.label("rating"), rank).where(
        *rated_where, ChessGame.speed == speed,
    ).subquery()
    rating = await session.execute(select(sample.c.stamp, sample.c.rating).where(sample.c.rank == 1).order_by(sample.c.stamp))
    return {"activity": activity, "rating": [{"time": stamp, "value": value} for stamp, value in rating], "rating_speed": speed}


async def plan(session, where):
    aggregates = {}
    records = await session.stream(select(ChessGame.id, func.json_extract(ChessGame.analysis, "$.version"),
        func.json_extract(ChessGame.analysis, "$.observations")).where(
        *where, ChessGame.analysis_state == "ready",
    ).order_by(ChessGame.played_at.desc()).execution_options(yield_per=50))
    async for game_id, version, raw in records:
        themes_seen = set()
        for move in json.loads(raw):
            facts = move["evidence"] if (version or 1) >= 2 else refresh_legacy_evidence(move)
            for evidence in facts:
                key = evidence["theme"]
                name, rule = THEMES[key]
                group = aggregates.setdefault(key, {
                    "key": key, "name": name, "rule": rule, "games": 0, "mistakes": 0, "loss": 0,
                    "allowed": 0, "missed": 0, "examples": [],
                })
                if key not in themes_seen:
                    group["games"] += 1
                    themes_seen.add(key)
                group["mistakes"] += 1
                group["loss"] += move["loss"]
                if evidence["kind"] in {"allowed", "missed"}:
                    group[evidence["kind"]] += 1
                example = {
                    "game_id": game_id, "ply": move["ply"], "text": evidence["text"],
                    "kind": evidence["kind"], "weight": move["loss"], "exercise": bool(evidence["line"]),
                }
                group["examples"] = sorted(
                    [*group["examples"], example], key=lambda item: item["weight"], reverse=True
                )[:6]
    return sorted(aggregates.values(), key=lambda item: (-item["loss"], -item["games"], item["key"]))


def positions(pgn):
    game = read_pgn(pgn)
    if not game:
        return []
    board = game.board()
    result = [{"fen": board.fen(), "san": None, "uci": None, "turn": board.turn, "number": board.fullmove_number}]
    for move in game.mainline_moves():
        san = board.san(move)
        turn, number = board.turn, board.fullmove_number
        board.push(move)
        result.append({"fen": board.fen(), "san": san, "uci": move.uci(), "turn": turn, "number": number})
    return result
