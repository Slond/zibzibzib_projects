import asyncio
import json
from datetime import datetime, timezone

import chess
import chess.engine
import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.database import Base, User, utcnow
from app.services.chess import archive, insights, worker
from app.services.chess.analysis import review_game, score_line
from app.services.chess.models import ChessGame, ChessLineScore, ChessProfile
from app.services.chess.tactics import evidence_text, motifs, refresh_legacy_evidence

FEN = "r2q3k/ppp3pp/8/4N3/2B5/8/PPP2PPP/R2Q2K1 w - - 0 1"
PGN = f'''[Event "Test"]
[White "Student"]
[Black "Opponent"]
[Result "0-1"]
[SetUp "1"]
[FEN "{FEN}"]
[ECO "C50"]
[Opening "Italian Game"]

1. Nf3 {{ [%clk 0:00:09] }} 0-1
'''


def test_profile_links_are_normalized_and_locked_to_provider():
    assert archive.profile_from_url("Chess.com/member/Student/") == ("chesscom", "student")
    assert archive.profile_from_url("https://lichess.org/@/Student") == ("lichess", "student")
    for url in (
        "https://chess.com.other.test/member/student",
        "https://chess.com@other.test/member/student",
        "https://chess.com:8000/member/student",
        "https://lichess.org/redirect?next=/@/student",
    ):
        with pytest.raises(ValueError):
            archive.profile_from_url(url)


def test_calendar_periods_clamp_month_end():
    end = datetime(2024, 5, 31, 12, tzinfo=timezone.utc)
    assert insights.since_period("quarter", end) == datetime(2024, 2, 29, 12, tzinfo=timezone.utc)
    assert insights.since_period("all", end) is None


class TestEngine:
    __test__ = False
    id = {"name": "Stockfish fixture"}

    async def analyse(self, board, limit, *, multipv=None, root_moves=None):
        if board.turn == chess.BLACK:
            return {"score": chess.engine.PovScore(chess.engine.Cp(500), chess.BLACK), "pv": []}
        nudge = board.parse_san("Nf3")
        fork = board.parse_san("Nf7+")
        a = {"score": chess.engine.PovScore(chess.engine.Cp(500), chess.WHITE), "pv": [fork]}
        b = {"score": chess.engine.PovScore(chess.engine.Cp(-500), chess.WHITE), "pv": [nudge]}
        if multipv:
            return [a, b]
        return b if root_moves else a


async def chesscom_fixture(request):
    base = "/pub/player/student/games"
    if request.url.path == base + "/archives":
        return httpx.Response(200, json={"archives": ["https://api.chess.com" + base + "/2026/12"]})
    assert request.url.path == base + "/2026/12"
    raw = {
        "url": "https://www.chess.com/game/live/12345",
        "pgn": PGN, "rated": True, "end_time": int(utcnow().timestamp()),
        "time_class": "rapid", "rules": "chess",
        "white": {"username": "Student", "rating": 1400},
        "black": {"username": "Opponent", "rating": 1410},
    }
    return httpx.Response(200, json={"games": [raw, raw]})


def test_archive_queue_analysis_and_period_views(tmp_path, monkeypatch):
    async def exercise():
        engine = create_async_engine("sqlite+aiosqlite:///" + str(tmp_path / "chess.db"))
        sessions = async_sessionmaker(engine, expire_on_commit=False)
        monkeypatch.setattr(worker, "async_session", sessions)
        try:
            async with engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)
            async with sessions() as session:
                user = User(email="student@example.test", password_hash="unused", is_admin=False)
                session.add(user)
                await session.flush()
                session.add(ChessProfile(user_id=user.id, platform="chesscom", username="student"))
                await session.commit()
            async with httpx.AsyncClient(transport=httpx.MockTransport(chesscom_fixture)) as client:
                token = await worker.claim_next(ChessProfile, ChessProfile.sync_state == "queued", (ChessProfile.id,), {
                    "sync_state": "running",
                })
                assert token is not None
                await worker.sync_profile(client, token)

            async with sessions() as session:
                assert await session.scalar(select(func.count()).select_from(ChessGame)) == 1
                profile = await session.get(ChessProfile, token.id)
                assert profile.sync_state == "ready"
                game = await session.scalar(select(ChessGame))
                assert game.plies == 1
                assert game.result == "loss"
                assert game.pgn == PGN

            result = await review_game(TestEngine(), game.pgn, game.color)
            critical = result["observations"][0]
            assert critical["grade"] == "blunder"
            assert critical["best"][0]["san"] == "Nf7+"
            assert {fact["theme"] for fact in critical["evidence"]} == {"double_attack", "clock"}
            assert len(insights.positions(PGN)) == 2

            async with sessions() as session:
                game.analysis_state = "ready"
                game.analysis = json.dumps(result)
                session.add(game)
                await session.commit()
                where = insights.cohort(profile.id, "week", "rapid")
                overview = await insights.summary(session, where)
                assert overview["total"] == overview["reviewed"] == 1
                assert overview["results"]["loss"] == 1
                assert overview["grades"]["blunder"] == 1
                assert (await insights.openings(session, where))[0]["eco"] == "C50"
                assert (await insights.timeline(session, where, "week", "all"))["rating"][0]["value"] == 1400
                assert (await insights.summary(session, insights.cohort(profile.id, "week", "bullet")))["total"] == 0
                themes = await insights.plan(session, where)
                fork = next(theme for theme in themes if theme["key"] == "double_attack")
                assert fork["missed"] == fork["games"] == 1
                assert fork["examples"][0]["exercise"]

                other = archive.normalize("chesscom", "student", {
                    "url": "https://www.chess.com/game/live/12346", "pgn": PGN, "rated": True,
                    "end_time": int(utcnow().timestamp()), "time_class": "blitz", "rules": "chess",
                    "white": {"username": "Student", "rating": 1200}, "black": {"username": "Opponent"},
                })
                session.add(ChessGame(profile_id=profile.id, **other))
                await session.commit()
                timeline = await insights.timeline(session, where, "week", "rapid", "blitz",
                                                   rating_where=insights.cohort(profile.id, "week", "all"))
                assert set(timeline["rating_speeds"]) == {"rapid", "blitz"}
                assert timeline["rating"][0]["value"] == 1200
                assert timeline["activity"][0]["value"] == 1
                start = utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
                assert (await insights.summary(session, insights.game_filters(where, start, min_moves=1, max_moves=1)))["total"] == 1
                assert (await insights.summary(session, insights.game_filters(where, end=start)))["total"] == 0
                assert (await insights.summary(session, insights.game_filters(where, min_moves=2)))["total"] == 0
                family = await insights.family_filter(session, where, "Italian Game")
                assert (await insights.summary(session, family))["total"] == 1

                task = ChessLineScore(game_id=game.id, ply=1, kind="best",
                                      positions=json.dumps([FEN, critical["best"][0]["fen"]]))
                session.add(task)
                await session.commit()
            claim = await worker.next_analysis(ChessLineScore, (ChessLineScore.id,))
            assert claim.id == task.id and claim.attempts == 1
            scores = await score_line(TestEngine(), json.loads(claim.positions))
            assert [score["cp"] for score in scores] == [500, -500]
            assert await worker.update_claim(ChessLineScore, claim, analysis_state="ready", scores=json.dumps(scores))
            assert await worker.next_analysis(ChessLineScore, (ChessLineScore.id,)) is None
        finally:
            await engine.dispose()

    asyncio.run(exercise())


def test_lichess_stream_normalization():
    async def exercise():
        async def respond(request):
            assert request.url.path == "/api/games/user/student"
            assert request.url.params["pgnInJson"] == "true"
            assert request.headers["accept"] == "application/x-ndjson"
            raw = {
                "id": "ABc9xy12", "createdAt": 1770000000000, "pgn": PGN, "winner": "black",
                "status": "resign", "speed": "correspondence", "variant": "standard",
                "players": {"white": {"user": {"id": "student"}}, "black": {"user": {"id": "opponent"}}},
                "opening": {"eco": "C50", "name": "Italian Game"},
            }
            return httpx.Response(200, content=json.dumps(raw) + "\n")

        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            items = [raw async for raw in archive.games_from_api(client, "lichess", "student", None)]
        game = archive.normalize("lichess", "student", items[0])
        assert game["external_id"] == "ABc9xy12"
        assert game["speed"] == "daily"
        assert game["plies"] == 1

    asyncio.run(exercise())



def test_capture_of_pinned_piece_is_not_called_hanging():
    board = chess.Board("k7/1b6/8/8/5q2/5N2/6K1/8 b - - 0 1")
    facts = motifs(board, [board.parse_san("Qxf3+")])
    pin = next(item for item in facts if item["theme"] == "pin")
    assert "Ферзь берёт коня на f3" in pin["text"]
    assert "король на g2" in pin["text"]
    assert all(item["theme"] != "hanging" for item in facts)


def test_cached_fork_is_reclassified_without_stockfish():
    board = chess.Board(FEN)
    move = board.parse_san("Nf7+")
    board.push(move)
    old = {
        "grade": "blunder", "ply": 1, "san": "Nf3", "best": [
            {"san": "Nf7+", "uci": "e5f7", "fen": board.fen()},
        ], "response": [], "evidence": [{"kind": "missed", "fen": FEN, "theme": "fork", "text": "Old"}],
    }
    facts = refresh_legacy_evidence(old)
    assert [fact["theme"] for fact in facts] == ["double_attack"]
    assert "Конь с f7" in facts[0]["text"]
    assert facts[0]["step"] == 0


def test_both_sides_of_a_tactical_example_can_be_exercises(tmp_path):
    async def exercise():
        engine = create_async_engine("sqlite+aiosqlite:///" + str(tmp_path / "plan.db"))
        sessions = async_sessionmaker(engine, expire_on_commit=False)
        try:
            async with engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)
            async with sessions() as session:
                user = User(email="tactics@example.test", password_hash="unused")
                session.add(user)
                await session.flush()
                profile = ChessProfile(user_id=user.id, platform="lichess", username="student")
                session.add(profile)
                await session.flush()
                record = archive.normalize("lichess", "student", {
                    "id": "ABc9xy12", "createdAt": 1770000000000, "pgn": PGN, "winner": "black",
                    "status": "resign", "speed": "blitz", "variant": "standard",
                    "players": {"white": {"user": {"id": "student"}}, "black": {"user": {"id": "opponent"}}},
                })
                record["analysis_state"] = "ready"
                record["analysis"] = json.dumps({
                    "version": 2, "grades": {"brilliant": 1}, "observations": [{
                        "ply": 1, "loss": 20, "evidence": [
                            {"kind": "missed", "theme": "double_attack", "text": "Missed", "line": [{"uci": "e5f7"}]},
                            {"kind": "allowed", "theme": "hanging", "text": "Allowed", "line": [{"uci": "d8f6"}]},
                            {"kind": "context", "theme": "clock", "text": "Clock", "line": []},
                        ],
                    }],
                })
                session.add(ChessGame(profile_id=profile.id, **record))
                await session.commit()
                conditions = insights.cohort(profile.id, "all", "all")
                plan = await insights.plan(session, conditions)
                assert {theme["key"]: theme["examples"][0]["exercise"] for theme in plan} == {
                    "double_attack": True, "hanging": True, "clock": False,
                }
                result = await session.execute(select(*insights.PUBLIC).where(*conditions, insights.brilliant_moves() > 0))
                assert insights.game_card(result.one())["brilliant"] == 1
        finally:
            await engine.dispose()
    asyncio.run(exercise())

def test_opening_family_and_capture_perspective():
    family = "Caro–Kann Defense"
    assert insights.opening_family("Caro Kann Defense Exchange Variation 3...cxd5") == family
    assert insights.opening_family("Caro-Kann Defence: Fantasy Variation") == family
    fact = {
        "theme": "hanging", "kind": "allowed", "text": "Ладья берёт слона на e2.",
        "fen": "4r2k/8/8/8/8/8/4B3/7K b - - 0 1", "line": [{"san": "Rxe2", "uci": "e8e2"}],
    }
    assert "соперник играет Rxe2 и забирает слона на e2" in evidence_text(fact)
    assert "ты не можешь" in evidence_text(fact)
    assert "забирает слона соперника" in evidence_text({**fact, "kind": "missed"})


def test_opening_lessons_and_mating_traps_are_legal():
    from app.services.chess import opening_theory as theory

    assert theory.family_key("Caro Kann Defence Exchange Variation") == theory.family_key("Caro–Kann Defense")
    for family, _, _, sequence, _ in theory.LESSONS:
        board = theory.san_game(sequence)
        assert board.is_valid(), family
    for family, _, start, punishment, alternative, *_ in theory.TRAPS:
        board = theory.san_game(start)
        line = theory.san_game(punishment, board)
        safe = theory.san_game(alternative, board)
        assert line.is_valid() and safe.is_valid(), family
        if "#" in punishment:
            assert line.is_checkmate()
    trap = theory.example_traps(theory.family_key("Caro-Kann Defense"))[0]
    assert trap["label"] == "5…Ngf6"
    assert theory.play_game([*trap["moves"], *trap["reply"]]).is_checkmate()
    assert not theory.play_game([*trap["moves"], *trap["good"]]).is_checkmate()
    first = theory.san_game("e4 c6 d4 d5")
    transposed = theory.san_game("d4 d5 e4 c6")
    assert theory.known_moves("Caro–Kann Defense", first) == theory.known_moves("Caro–Kann Defense", transposed)
    assert any(move["san"] == "e5" for move in theory.known_moves("Caro–Kann Defense", first))


def test_opening_engine_compares_the_deliberately_bad_move():
    from app.services.chess import opening_theory as theory

    trap = theory.example_traps(theory.family_key("Caro–Kann Defense"))[0]

    class Engine:
        async def analyse(self, board, limit, *, multipv=None, root_moves=None):
            if root_moves:
                assert root_moves[0].uci() == trap["bad"]
                return {"score": chess.engine.PovScore(chess.engine.Mate(-1), chess.BLACK),
                        "pv": [chess.Move.from_uci(move) for move in trap["reply"]]}
            return [{"score": chess.engine.PovScore(chess.engine.Cp(20), chess.WHITE),
                     "pv": [chess.Move.from_uci(trap["good"][0])]}]

    result = asyncio.run(theory.analyse_position(Engine(), " ".join(trap["moves"]), trap["bad"]))
    assert result["score"]["cp"] == 20
    assert result["comparison"]["score"]["mate"] == 1
    assert result["comparison"]["line"][-1]["san"] == "Nd6#"
    assert result["comparison"]["loss"] > 24


def test_opening_preview_finishes_before_searching_for_mistakes():
    from types import SimpleNamespace

    from app.services.chess import opening_theory as theory

    trap = theory.example_traps(theory.family_key("Caro–Kann Defense"))[0]
    budgets = []

    class Engine:
        async def analyse(self, board, limit, *, multipv=None, root_moves=None):
            budgets.append(limit.nodes)
            if multipv:
                return [{"score": chess.engine.PovScore(chess.engine.Cp(0), board.turn),
                         "pv": [chess.Move.from_uci(trap["good"][0])]}]
            return {"score": chess.engine.PovScore(chess.engine.Cp(0), board.turn), "pv": root_moves}

    task = SimpleNamespace(play=" ".join(trap["moves"]), compare="", analysis=None)
    engine = Engine()
    preview = asyncio.run(worker.analyse_opening_task(engine, task))
    assert budgets == [min(theory.BASE_NODES, theory.DEEP_NODES)]
    assert preview["analysis_state"] == "queued" and preview["attempts"] == 0
    analysis = json.loads(preview["analysis"])
    assert analysis["preview"] is True
    assert analysis["candidates"][0]["line"][0]["san"] == "e6"

    task.analysis = preview["analysis"]
    final = asyncio.run(worker.analyse_opening_task(engine, task))
    assert budgets[1] == theory.DEEP_NODES and len(budgets) > 2
    assert final["analysis_state"] == "ready"
    assert "preview" not in json.loads(final["analysis"])


def test_catalog_includes_unplayed_openings_and_selects_named_lines(tmp_path, monkeypatch):
    from app.services.chess import opening_theory as theory

    book = tmp_path / "catalog.tsv"
    monkeypatch.setattr(theory, "BOOK", book)
    fallback = theory.catalog_listing(theory.book_stamp())
    assert not fallback["complete"]
    assert any(family["label"] == "Защита Каро–Канн" for family in fallback["families"])
    book.write_text(
        "eco\tname\tpgn\nB02\tAlekhine Defense\t1. e4 Nf6\n"
        "B02\tAlekhine Defense: Scandinavian Variation\t1. e4 Nf6 2. Nc3 d5\n"
        "B02\tAlekhine Defense: Scandinavian Variation\t1. Nc3 Nf6 2. e4 d5\n",
        encoding="utf-8",
    )
    listing = theory.catalog_listing(theory.book_stamp())
    assert listing["complete"]
    alekhine = next(family for family in listing["families"] if family["name"] == "Alekhine Defense")
    assert len(alekhine["variations"]) == 2
    for family, name, eco, last_move in (
        ("Alekhine Defense", "Alekhine Defense: Scandinavian Variation", "B02", "d7d5"),
        ("Caro–Kann Defense", "Вариант с продвижением", "B12", "f1e2"),
    ):
        study = theory.book_study(family, name, eco)
        assert study["sample"] == 0
        selected = study["lines"][study["selected"]]
        assert selected["name"] == name
        assert selected["moves"][-1] == last_move


def test_endgame_course_study_and_practice_lines_are_legal():
    from app.services.chess import endgame_course

    catalog = endgame_course.catalog()
    for chapter in catalog["chapters"]:
        for lesson in chapter["lessons"]:
            for variant in range(len(catalog["variants"])):
                data = endgame_course.details(lesson["id"], variant)
                main, contrast = data["main"], data["contrast"]
                if variant == 0:
                    assert all(entry["explained"] for entry in main[1:])
                    assert contrast[data["split"]]["explained"]
                assert main[0]["fen"] == contrast[0]["fen"]
                assert main[data["split"]]["uci"] != contrast[data["split"]]["uci"]
                player = main[0]["fen"].split()[1]
                assert data["orientation"] == ("white" if player == "w" else "black")
                for branch in (main, contrast):
                    board = chess.Board(branch[0]["fen"])
                    assert board.is_valid()
                    for before, after in zip(branch, branch[1:]):
                        move = board.parse_uci(after["uci"])
                        assert board.san(move) == after["san"]
                        if branch is main and before["fen"].split()[1] == player:
                            assert before["legal"][after["uci"]]["fen"] == after["fen"]
                        board.push(move)
                        assert board.fen() == after["fen"]


def test_endgame_course_underpromotion_avoids_stalemate():
    from app.services.chess import endgame_course

    saavedra = endgame_course.details("saavedra", 0)
    split = saavedra["split"]
    assert saavedra["main"][split]["san"] == "c8=R"
    assert saavedra["contrast"][split]["san"] == "c8=Q"
    assert saavedra["contrast"][-1]["outcome"] == "Пат"


def test_philidor_explains_when_the_rook_switches_to_rear_checks():
    from app.services.chess import endgame_course

    moves = endgame_course.details("philidor", 0)["main"]
    assert moves[1]["uci"] == "h6b6" and "шестую горизонталь" in moves[1]["comment"]
    assert moves[2]["uci"] == "e5e6" and "Пора менять план" in moves[2]["comment"]
    assert moves[3]["uci"] == "b6b1" and "шаховать с тыла" in moves[3]["comment"]
