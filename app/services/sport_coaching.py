"""Prepare the limited workout data visible to an athlete's coach."""
import json
from hashlib import sha256

from app.services.sport_catalog import SHARED_EXERCISES

COMPLETED = {"done", "partial"}


def workout_result(document, day):
    session = document["sessions"][day]
    plan = session["plan"]
    planned = {item["id"]: item for item in session["originalPlan"]["exercises"]}
    performed = [item["id"] for item in plan["exercises"]]
    exercises = []
    for exercise_id in dict.fromkeys([*planned, *performed]):
        definition = document["exercises"].get(exercise_id) or SHARED_EXERCISES.get(exercise_id, {})
        override = document["exerciseOverrides"].get(exercise_id, {})
        target = planned.get(exercise_id)
        sets = [
            {"weight": item["weight"], "reps": item["reps"]} if item["done"] else None
            for item in session["sets"].get(exercise_id, [])
        ]
        exercises.append({
            "name": override.get("name") or definition.get("name", exercise_id),
            "planned_sets": target["sets"] if target else 0,
            "planned_reps": target["reps"] if target else None,
            "sets": sets if any(sets) else [],
        })
    return {
        "id": session["workoutId"], "day": day, "title": plan["title"],
        "status": session["status"], "duration": session["duration"], "exercises": exercises,
    }


def result_version(result):
    data = json.dumps(result, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return sha256(data.encode()).hexdigest()
