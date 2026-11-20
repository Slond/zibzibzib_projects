"""Manage coaching access and review completed workouts."""
import json
from datetime import date, timedelta, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Form, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from sqlalchemy import func, select, text

from app.auth import serializer, service_access_in_session
from app.database import (
    SportCoachLink,
    SportCoachReview,
    SportWorkspace,
    User,
    async_session,
    utcnow,
)
from app.routers.sport import require_user, templates
from app.services.sport import ZONE, WorkoutID, load_workspace, today
from app.services.sport_coaching import COMPLETED, result_version, workout_result

router = APIRouter(prefix="/sport/coaching", tags=["sport"])
SportUser = Annotated[User, Depends(require_user)]
ROOT = "/sport/coaching"
PAGE_SIZE = 30


def page(request, user, view, *, status=200, **context):
    return templates.TemplateResponse(
        request=request, name="sport/coaching.html", status_code=status,
        context={"view": view, "csrf": serializer.dumps({"csrf": user.session_key}), **context},
    )


def redirect(path):
    return RedirectResponse(path, status_code=303)


def display_name(user):
    return user.name or user.email


async def journal(session, athlete_id):
    row = await session.get(SportWorkspace, athlete_id)
    return load_workspace(json.loads(row.document), athlete_id) if row else {"sessions": {}}


async def coaching_access(session, user, athlete_id):
    link = await session.get(SportCoachLink, (athlete_id, user.id))
    if (not link or link.status != "active" or not link.visible_from
            or not await service_access_in_session(session, athlete_id, "sport")
            or not await service_access_in_session(session, user.id, "sport")):
        raise HTTPException(404, "Ученик не найден")
    return link


def completed_days(document, visible_from):
    return (day for day, workout in document["sessions"].items()
            if day >= visible_from and workout["status"] in COMPLETED)


async def coach_links(session, user_id):
    rows = await session.execute(
        select(SportCoachLink, User).join(User, User.id == SportCoachLink.coach_id)
        .where(SportCoachLink.athlete_id == user_id, SportCoachLink.status != "closed")
        .order_by(User.name, User.email)
    )
    return rows.all()


@router.get("")
async def my_coaches(request: Request, user: SportUser):
    async with async_session() as session:
        return page(request, user, "coaches", links=await coach_links(session, user.id))


@router.post("/invitations")
async def invite_coach(
    request: Request, user: SportUser, email: Annotated[str, Form(min_length=3, max_length=254)],
    history: Annotated[Literal["from_today", "last_30_days"], Form()],
):
    async with async_session() as session:
        await session.execute(text("BEGIN IMMEDIATE"))
        matches = (await session.scalars(
            select(User.id).where(func.lower(User.email) == email.strip().lower()).limit(2)
        )).all()
        coach_id = matches[0] if len(matches) == 1 else None
        error = None
        if coach_id == user.id:
            error = "Укажи email аккаунта тренера."
        elif not coach_id or not await service_access_in_session(session, coach_id, "sport"):
            error = "Укажи email аккаунта, у которого подключён «Спорт»."
        else:
            link = await session.get(SportCoachLink, (user.id, coach_id))
            if link and link.status != "closed":
                error = "Этот тренер уже подключён или получил приглашение."
        if error:
            return page(request, user, "coaches", status=422, links=await coach_links(session, user.id),
                        error=error, email=email, history=history)
        if not link:
            link = SportCoachLink(athlete_id=user.id, coach_id=coach_id)
            session.add(link)
        link.status = "pending"
        link.history_days = 30 if history == "last_30_days" else 0
        link.visible_from = None
        await session.commit()
    return redirect(ROOT)


@router.post("/coaches/{coach_id}/remove")
async def remove_coach(user: SportUser, coach_id: int):
    async with async_session() as session:
        await session.execute(text("BEGIN IMMEDIATE"))
        link = await session.get(SportCoachLink, (user.id, coach_id))
        if not link:
            raise HTTPException(404, "Приглашение не найдено")
        link.status = "closed"
        link.visible_from = None
        await session.commit()
    return redirect(ROOT)


@router.get("/students")
async def students(request: Request, user: SportUser):
    async with async_session() as session:
        await session.execute(text("BEGIN"))
        rows = await session.execute(
            select(SportCoachLink, User).join(User, User.id == SportCoachLink.athlete_id)
            .where(SportCoachLink.coach_id == user.id, SportCoachLink.status != "closed")
            .order_by(User.name, User.email)
        )
        links = [(link, athlete) for link, athlete in rows.all()
                 if await service_access_in_session(session, athlete.id, "sport")]
        return page(request, user, "students", links=links)


@router.post("/students/{athlete_id}/invitation")
async def answer_invitation(user: SportUser, athlete_id: int, action: Annotated[Literal["accept", "decline"], Form()]):
    async with async_session() as session:
        await session.execute(text("BEGIN IMMEDIATE"))
        link = await session.get(SportCoachLink, (athlete_id, user.id))
        if not link or link.status != "pending" or not await service_access_in_session(session, athlete_id, "sport"):
            raise HTTPException(404, "Приглашение не найдено")
        if action == "accept":
            link.status = "active"
            link.visible_from = date.fromisoformat(today()) - timedelta(days=max(0, link.history_days - 1))
        else:
            link.status = "closed"
        await session.commit()
    return redirect(f"{ROOT}/students/{athlete_id}" if action == "accept" else f"{ROOT}/students")


@router.get("/students/{athlete_id}")
async def student_journal(request: Request, user: SportUser, athlete_id: int, before: Annotated[date | None, Query()] = None):
    async with async_session() as session:
        await session.execute(text("BEGIN"))
        link = await coaching_access(session, user, athlete_id)
        athlete = await session.get(User, athlete_id)
        document = await journal(session, athlete_id)
        days = sorted(completed_days(document, link.visible_from.isoformat()), reverse=True)
        if before:
            days = [day for day in days if day < before.isoformat()]
        results = [workout_result(document, day) for day in days[:PAGE_SIZE]]
        versions = dict((await session.execute(
            select(SportCoachReview.workout_id, SportCoachReview.workout_version).where(
                SportCoachReview.athlete_id == athlete_id, SportCoachReview.coach_id == user.id,
                SportCoachReview.workout_id.in_([result["id"] for result in results]),
            )
        )).all())
        return page(request, user, "journal", athlete_id=athlete_id, athlete_name=display_name(athlete),
                    visible_from=link.visible_from, workouts=results, versions=versions,
                    current_versions={result["id"]: result_version(result) for result in results},
                    next_before=days[PAGE_SIZE - 1] if len(days) > PAGE_SIZE else None)


async def coach_workout(session, user, athlete_id, workout_id):
    link = await coaching_access(session, user, athlete_id)
    document = await journal(session, athlete_id)
    for day in completed_days(document, link.visible_from.isoformat()):
        if document["sessions"][day]["workoutId"] == workout_id:
            return workout_result(document, day)
    raise HTTPException(404, "Тренировка не найдена")


@router.get("/students/{athlete_id}/workouts/{workout_id}")
async def review_page(request: Request, user: SportUser, athlete_id: int, workout_id: WorkoutID):
    async with async_session() as session:
        await session.execute(text("BEGIN"))
        workout = await coach_workout(session, user, athlete_id, workout_id)
        review = await session.get(SportCoachReview, (athlete_id, workout_id, user.id))
        return page(request, user, "review", athlete_id=athlete_id, workout=workout, version=result_version(workout),
                    review=review, reviewed_workout=json.loads(review.reviewed_workout) if review else None)


@router.post("/students/{athlete_id}/workouts/{workout_id}")
async def save_review(
    request: Request, user: SportUser, athlete_id: int, workout_id: WorkoutID,
    version: Annotated[str, Form(pattern=r"^[a-f0-9]{64}$")],
    comment: Annotated[str, Form(max_length=3000)] = "",
):
    async with async_session() as session:
        await session.execute(text("BEGIN IMMEDIATE"))
        workout = await coach_workout(session, user, athlete_id, workout_id)
        current_version = result_version(workout)
        review = await session.get(SportCoachReview, (athlete_id, workout_id, user.id))
        if version != current_version:
            return page(request, user, "review", status=409, athlete_id=athlete_id, workout=workout,
                        version=current_version, review=review,
                        reviewed_workout=json.loads(review.reviewed_workout) if review else None, draft=comment,
                        error="Ученик обновил результаты. Сверь их перед сохранением отзыва.")
        if not review:
            review = SportCoachReview(athlete_id=athlete_id, workout_id=workout_id, coach_id=user.id)
            session.add(review)
        review.comment = comment.strip()
        review.workout_version = current_version
        review.reviewed_workout = json.dumps(workout, ensure_ascii=False)
        review.reviewed_at = utcnow()
        await session.commit()
    return redirect(f"{ROOT}/students/{athlete_id}/workouts/{workout_id}")


@router.get("/feedback/{workout_id}")
async def athlete_feedback(request: Request, user: SportUser, workout_id: WorkoutID):
    async with async_session() as session:
        await session.execute(text("BEGIN"))
        rows = await session.execute(
            select(SportCoachReview, User).join(User, User.id == SportCoachReview.coach_id)
            .where(SportCoachReview.athlete_id == user.id, SportCoachReview.workout_id == workout_id)
            .order_by(SportCoachReview.reviewed_at.desc())
        )
        feedback = [
            (review, display_name(coach), json.loads(review.reviewed_workout),
             review.reviewed_at.replace(tzinfo=timezone.utc).astimezone(ZONE).date())
            for review, coach in rows.all()
        ]
        if not feedback:
            raise HTTPException(404, "Отзыв не найден")
        document = await journal(session, user.id)
        days = completed_days(document, "")
        day = next((day for day in days if document["sessions"][day]["workoutId"] == workout_id), None)
        current_version = result_version(workout_result(document, day)) if day else None
        return page(request, user, "feedback", feedback=feedback, current_version=current_version)
