"""Coaching access, private fields, and the lifetime of a workout review."""
import asyncio
import os
import subprocess
import sys
from pathlib import Path


def test_coaching_flow(tmp_path):
    root = Path(__file__).resolve().parents[1]
    env = {
        **os.environ, "SECRET_KEY": "coaching-test-only",
        "DATABASE_URL": f"sqlite+aiosqlite:///{tmp_path}/sport.db",
        "ACTIVITY_DIR": str(tmp_path / "activity"), "AWG_DB": str(tmp_path / "awg.db"),
    }
    result = subprocess.run(
        [sys.executable, str(Path(__file__).resolve())],
        cwd=root, env={**env, "PYTHONPATH": os.pathsep.join([str(root), env.get("PYTHONPATH", "")])},
        capture_output=True, text=True, check=False, timeout=30,
    )
    assert result.returncode == 0, result.stdout + result.stderr


async def exercise_coaching_flow():
    import json
    from copy import deepcopy
    from datetime import date, timedelta

    import httpx
    from bs4 import BeautifulSoup
    from sqlalchemy import select

    from app.auth import (
        create_session_token,
        delete_user,
        revoke_service_access,
        serializer,
    )
    from app.database import (
        Service,
        SportCoachLink,
        SportCoachReview,
        SportWorkspace,
        User,
        UserServiceAccess,
        async_session,
        init_db,
    )
    from app.main import app
    from app.services.sport import empty_workspace, today

    await init_db()
    now = date.fromisoformat(today())
    days = [(now - timedelta(days=offset)).isoformat() for offset in (0, 1, 29, 30, 4)]
    completed, partial, boundary, excluded, planned = days

    def workout(title, *, status="done"):
        plan = {
            "title": title, "place": "Личный адрес зала", "minutes": 30, "desc": "Приватное описание",
            "exercises": [{"id": "row", "sets": 2, "reps": "10", "rest": 60, "note": "Личная заметка упражнения"}],
        }
        return {
            "template": "upper", "originalTemplate": "upper", "plan": plan, "originalPlan": deepcopy(plan),
            "status": status, "duration": 25, "note": "Личная заметка журнала",
            "sets": {} if status == "planned" else {"row": [
                {"weight": "24", "reps": "10", "done": True},
                {"weight": "987.65" if status == "partial" else "23.5", "reps": "10", "done": status == "done"},
            ]},
        }

    async with async_session() as session:
        service_id = await session.scalar(select(Service.id).where(Service.slug == "sport"))
        athlete, coach, stranger, admin = [
            User(email=f"{name}@example.test", name=name, password_hash="unused", must_change_password=False,
                 is_admin=(name == "admin")) for name in ("athlete", "coach", "stranger", "admin")
        ]
        session.add_all([athlete, coach, stranger, admin])
        await session.flush()
        session.add_all([UserServiceAccess(user_id=user.id, service_id=service_id) for user in (athlete, coach, stranger)])
        state = empty_workspace()
        state["sessions"] = {
            completed: workout("Сегодняшняя тренировка"), partial: workout("Частичная тренировка", status="partial"),
            boundary: workout("Тренировка на границе периода"), excluded: workout("Старая тренировка"),
            planned: workout("Личный черновик", status="planned"),
        }
        session.add(SportWorkspace(user_id=athlete.id, revision=0, document=json.dumps(state)))
        await session.commit()

    transport = httpx.ASGITransport(app=app)

    def client(user):
        return httpx.AsyncClient(transport=transport, base_url="http://test", cookies={"session": create_session_token(user)})

    def field(response, name):
        element = BeautifulSoup(response.text, "html.parser").find("input", attrs={"name": name})
        return element["value"]

    async def post(browser, path, fields, page):
        return await browser.post(path, data={**fields, "csrf_token": field(page, "csrf_token")})

    root = "/sport/coaching"
    student = f"{root}/students/{athlete.id}"
    invite = {"email": coach.email.upper(), "history": "last_30_days"}
    async with client(athlete) as a, client(coach) as c, client(stranger) as s, client(admin) as admin_client:
        start = (await a.get("/sport/api/state")).json()
        workout_id = start["state"]["sessions"][completed]["workoutId"]
        session_url = f"{student}/workouts/{workout_id}"
        assert (await c.get(student)).status_code == 404
        assert (await admin_client.get(student)).status_code == 404
        assert (await a.post(f"{root}/invitations", data=invite)).status_code == 403
        assert (await post(a, f"{root}/invitations", invite, await a.get(root))).status_code == 303
        pending = await c.get(f"{root}/students")
        assert "Приглашает тебя тренером" in pending.text
        assert (await c.get(session_url)).status_code == 404
        assert (await s.post(f"{student}/invitation", data={"action": "accept"},
                             headers={"x-csrf-token": serializer.dumps({"csrf": stranger.session_key})})).status_code == 404
        assert (await post(c, f"{student}/invitation", {"action": "accept"}, pending)).headers["location"] == student
        listing = await c.get(student)
        for visible in ("Сегодняшняя тренировка", "Частичная тренировка", "Тренировка на границе периода"):
            assert visible in listing.text
        for private in ("Старая тренировка", "Личный черновик"):
            assert private not in listing.text
        for day in (excluded, planned):
            hidden = start["state"]["sessions"][day]["workoutId"]
            assert (await c.get(f"{student}/workouts/{hidden}")).status_code == 404
        partial_id = start["state"]["sessions"][partial]["workoutId"]
        assert "987,65" not in (await c.get(f"{student}/workouts/{partial_id}")).text
        review_form = await c.get(session_url)
        assert review_form.headers["cache-control"] == "private, no-store"
        assert "23,5 кг × 10" in review_form.text
        for private in ("Личная заметка", "Личный адрес", "Приватное описание"):
            assert private not in review_form.text
        assert (await admin_client.get(session_url)).status_code == 404
        assert (await s.get(session_url)).status_code == 404
        assert (await c.get("/sport/api/state")).json()["state"]["sessions"] == {}

        review = {"version": field(review_form, "version"), "comment": "<b>Разобрали тягу</b>"}
        assert (await post(c, session_url, review, review_form)).status_code == 303
        feedback_path = f"{root}/feedback/{workout_id}"
        feedback = await a.get(feedback_path)
        assert "&lt;b&gt;Разобрали тягу&lt;/b&gt;" in feedback.text
        assert "Прошлая версия" not in feedback.text
        assert (await a.get("/sport/api/state")).json()["revision"] == start["revision"]
        assert workout_id in (await a.get("/sport")).text.split('"reviewedWorkouts":', 1)[1].split(']', 1)[0]
        assert (await s.get(feedback_path)).status_code == 404

        async def edit_workout(edit):
            payload = (await a.get("/sport/api/state")).json()
            exercise = payload["state"]["sessions"][completed]
            edit(exercise)
            result = await a.put("/sport/api/state", json={"state": payload["state"], "revision": payload["revision"]},
                                 headers={"x-csrf-token": a.cookies.get("csrf_token")})
            assert result.status_code == 200, result.text

        await edit_workout(lambda item: item.update(note="Другая личная заметка"))
        assert field(await c.get(session_url), "version") == review["version"]
        await edit_workout(lambda item: item["sets"]["row"][1].update(weight="28"))
        assert "Результаты обновлены" in (await c.get(student)).text
        detail = await c.get(session_url)
        assert "28 кг × 10" in detail.text and "23,5 кг × 10" in detail.text
        stale = await post(c, session_url, {**review, "comment": "Черновик разбора"}, review_form)
        assert stale.status_code == 409 and "Черновик разбора" in stale.text
        assert "Прошлая версия" in (await a.get(feedback_path)).text
        assert (await post(c, session_url, {"version": field(stale, "version"), "comment": "Новый отзыв"}, stale)).status_code == 303
        assert "Новый отзыв" in (await a.get(feedback_path)).text

        assert (await post(a, f"{root}/coaches/{coach.id}/remove", {}, await a.get(root))).status_code == 303
        assert (await c.get(session_url)).status_code == 404
        assert (await post(c, session_url, review, review_form)).status_code == 404
        assert "Новый отзыв" in (await a.get(feedback_path)).text
        await post(a, f"{root}/invitations", {**invite, "history": "from_today"}, await a.get(root))
        await post(c, f"{student}/invitation", {"action": "accept"}, await c.get(f"{root}/students"))
        assert "Частичная тренировка" not in (await c.get(student)).text
        assert (await c.get(session_url)).status_code == 200
        await revoke_service_access(athlete.id, service_id)
        assert (await c.get(session_url)).status_code == 404

    await delete_user(coach.id)
    async with async_session() as session:
        assert await session.get(SportCoachLink, (athlete.id, coach.id)) is None
        assert await session.get(SportCoachReview, (athlete.id, workout_id, coach.id)) is None


async def run_and_close_database():
    from app.database import engine

    try:
        await exercise_coaching_flow()
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(run_and_close_database())
