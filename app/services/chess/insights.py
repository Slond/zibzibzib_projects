"""Analytics and training plans over the same period and time control."""
from __future__ import annotations

import calendar
import json
import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from sqlalchemy import case, func, select

from app.database import utcnow

from .tactics import THEMES, evidence_text, refresh_legacy_evidence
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


OPENING_ROOT = re.compile(
    r"^(.+?\b(?:defen[cs]e|gambit|opening|attack|system|game|debut|setup|защита|гамбит|партия|дебют)\b)",
    re.IGNORECASE,
)


def opening_family(name):
    normalized = name.replace("–", "-").replace("’", "'").split(":", 1)[0].strip()
    normalized = re.split(r"\s+\d+\.", normalized, maxsplit=1)[0]
    match = OPENING_ROOT.match(normalized)
    family = match[1] if match else normalized
    if re.fullmatch(r"Caro[- ]Kann Defen[cs]e", family, re.I):
        return "Caro–Kann Defense"
    return family


def game_filters(where, start=None, end=None, min_moves=None, max_moves=None):
    where = list(where)
    for bound, compare in ((start, ChessGame.played_at.__ge__), (end, ChessGame.played_at.__lt__)):
        if bound is not None:
            utc = bound.astimezone(timezone.utc).replace(tzinfo=None) if bound.tzinfo else bound
            where.append(compare(utc))
    if min_moves is not None:
        where.append(ChessGame.plies >= max(0, 2 * min_moves - 1))
    if max_moves is not None:
        where.append(ChessGame.plies <= 2 * max_moves)
    return where


async def family_filter(session, where, family):
    if family is None:
        return where
    names = await session.scalars(select(ChessGame.opening).where(*where).distinct())
    return [*where, ChessGame.opening.in_([name for name in names if opening_family(name) == family])]


async def openings(session, where):
    grouped = await session.execute(select(
        ChessGame.opening, ChessGame.eco, ChessGame.color, ChessGame.result, func.count(),
    ).where(*where).group_by(ChessGame.opening, ChessGame.eco, ChessGame.color, ChessGame.result))
    result = {}
    for name, eco, color, outcome, count in grouped:
        row = result.setdefault((name, eco), {"name": name, "family": opening_family(name), "eco": eco, "total": 0, "results": counts(), "colors": {}})
        row["total"] += count
        row["results"][outcome] += count
        row["colors"].setdefault(color, counts())[outcome] += count
    return sorted(result.values(), key=lambda row: (-row["total"], row["name"], row["eco"]))


def activity_points(rows, frame, monthly):
    buckets = dict(rows)
    if not buckets:
        return []
    current = datetime.strptime(next(iter(buckets)), frame)
    last = datetime.strptime(next(reversed(buckets)), frame)
    result = []
    while current <= last:
        stamp = current.strftime(frame)
        result.append({"time": stamp, "value": buckets.get(stamp, 0)})
        if monthly:
            current = (current.replace(day=28) + timedelta(days=4)).replace(day=1)
        else:
            current += timedelta(hours=1) if "%H" in frame else timedelta(days=1)
    return result


async def timeline(session, where, period, speed, rating_speed=None, *, rating_where=None):
    monthly = period in {"half", "year", "all"}
    frame = "%Y-%m" if monthly else "%Y-%m-%d"
    if period == "day":
        frame = "%Y-%m-%dT%H:00"
    bucket = func.strftime(frame, ChessGame.played_at)
    rows = await session.execute(select(bucket, func.count()).where(*where).group_by(bucket).order_by(bucket))
    activity = activity_points(rows.all(), frame, monthly)
    rated_where = [*(where if rating_where is None else rating_where), ChessGame.rated.is_(True), ChessGame.rating.is_not(None)]
    speeds = list(await session.scalars(select(ChessGame.speed).where(*rated_where).group_by(
        ChessGame.speed,
    ).order_by(func.count().desc(), ChessGame.speed)))
    speed = next((value for value in (rating_speed, speed, *speeds) if value in speeds), None)
    if speed is None:
        return {"activity": activity, "rating": [], "rating_speed": None, "rating_speeds": []}
    rank = func.row_number().over(
        partition_by=bucket, order_by=(ChessGame.played_at.desc(), ChessGame.id.desc())
    ).label("rank")
    sample = select(bucket.label("stamp"), ChessGame.rating.label("rating"), rank).where(
        *rated_where, ChessGame.speed == speed,
    ).subquery()
    rating = await session.execute(select(sample.c.stamp, sample.c.rating).where(sample.c.rank == 1).order_by(sample.c.stamp))
    return {"activity": activity, "rating": [{"time": stamp, "value": value} for stamp, value in rating], "rating_speed": speed, "rating_speeds": speeds}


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
                    "game_id": game_id, "ply": move["ply"], "text": evidence_text(evidence),
                    "kind": evidence["kind"], "weight": move["loss"], "exercise": bool(evidence["line"]),
                }
                group["examples"] = sorted(
                    [*group["examples"], example], key=lambda item: item["weight"], reverse=True
                )[:6]
    return sorted(aggregates.values(), key=lambda item: (-item["loss"], -item["games"], item["key"]))


def position_steps(board, moves):
    board = board.copy()
    result = [{"fen": board.fen(), "san": None, "uci": None, "turn": board.turn, "number": board.fullmove_number}]
    for move in moves:
        san = board.san(move)
        turn, number = board.turn, board.fullmove_number
        board.push(move)
        result.append({"fen": board.fen(), "san": san, "uci": move.uci(), "turn": turn, "number": number})
    return result


def positions(pgn):
    game = read_pgn(pgn)
    return position_steps(game.board(), game.mainline_moves()) if game else []
