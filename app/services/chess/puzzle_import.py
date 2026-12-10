"""Import the Lichess CC0 puzzle archive to a self-contained SQLite catalog."""
import argparse
from collections import Counter
import csv
from itertools import islice
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import tempfile
import time

BANDS = (("starter", 1000), ("easy", 1400), ("medium", 1800), ("hard", 2200), ("expert", 10_000))
SOURCE = "https://database.lichess.org/#puzzles"
REQUIRED = {"PuzzleId", "FEN", "Moves", "Rating", "RatingDeviation", "Popularity", "NbPlays", "Themes", "GameUrl", "OpeningTags"}
ID = re.compile(r"[0-9A-Za-z]{5}")
TAG = re.compile(r"[a-zA-Z][a-zA-Z0-9_]{0,79}")
UCI = re.compile(r"[a-h][1-8][a-h][1-8][qrbn]?")

SCHEMA = """
CREATE TABLE puzzles (
    id INTEGER PRIMARY KEY, source_id TEXT NOT NULL, fen TEXT NOT NULL, moves TEXT NOT NULL,
    rating INTEGER NOT NULL, popularity INTEGER NOT NULL, plays INTEGER NOT NULL, game_url TEXT NOT NULL,
    themes TEXT NOT NULL, openings TEXT NOT NULL
);
CREATE TABLE membership (theme INTEGER NOT NULL, band INTEGER NOT NULL, puzzle INTEGER NOT NULL);
CREATE TABLE groups (number INTEGER PRIMARY KEY, tag TEXT NOT NULL UNIQUE);
CREATE TABLE counts (theme INTEGER NOT NULL, band INTEGER NOT NULL, total INTEGER NOT NULL, PRIMARY KEY(theme, band)) WITHOUT ROWID;
CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
"""

def import_archive(archive: Path, output: Path, *, limit=0, min_plays=0, min_popularity=-100):
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".puzzle-import-", dir=output.parent) as temporary:
        temp = Path(temporary) / "puzzles.sqlite3"
        connection = sqlite3.connect(temp)
        try:
            connection.executescript("""
            PRAGMA journal_mode=OFF;
            PRAGMA synchronous=OFF;
            PRAGMA temp_store=FILE;
            PRAGMA cache_size=-96000;
            """ + SCHEMA)
            themes = {"mix": 0}
            counts = Counter()
            imported = skipped = 0
            proc = subprocess.Popen(["zstd", "-dc", str(archive.resolve())], stdout=subprocess.PIPE, text=True, encoding="utf-8")
            try:
                reader = csv.DictReader(proc.stdout)
                if not REQUIRED.issubset(reader.fieldnames or ()):
                    raise ValueError("Invalid Lichess puzzle CSV header")
                while not limit or imported < limit:
                    rows = list(islice(reader, 20_000))
                    if not rows:
                        break
                    records = []
                    membership = []
                    for row in rows:
                        try:
                            source_id, fen, moves = row["PuzzleId"], row["FEN"], row["Moves"]
                            plays, popularity, rating = (int(row[key]) for key in ("NbPlays", "Popularity", "Rating"))
                            if plays < min_plays or popularity < min_popularity:
                                continue
                            parts = moves.split()
                            if not ID.fullmatch(source_id) or len(fen.split()) != 6 or not 0 <= rating < BANDS[-1][1] or len(parts) < 2 or len(parts) % 2 or not all(map(UCI.fullmatch, parts)):
                                raise ValueError("Invalid puzzle row")
                            tags = tuple(dict.fromkeys(tag for tag in row["Themes"].split() if TAG.fullmatch(tag)))
                            openings = tuple(dict.fromkeys(tag for tag in row["OpeningTags"].split() if TAG.fullmatch(tag)))
                            # The first opening tag identifies the family, the rest name variations.
                            group_ids = [0] + [themes.setdefault(tag, len(themes)) for tag in (*tags, *("opening:" + name for name in openings[:1])) if tag != "mix"]
                        except (KeyError, TypeError, ValueError, AttributeError):
                            skipped += 1
                            continue
                        imported += 1
                        band = next(index for index, (_, ceiling) in enumerate(BANDS) if rating < ceiling)
                        records.append((imported, source_id, fen, moves, rating, popularity, plays, row["GameUrl"], " ".join(tags), " ".join(openings)))
                        membership.extend((group, band, imported) for group in group_ids)
                        counts.update((group, band) for group in group_ids)
                        if limit and imported >= limit:
                            break
                    connection.executemany("INSERT INTO puzzles VALUES (?,?,?,?,?,?,?,?,?,?)", records)
                    connection.executemany("INSERT INTO membership VALUES (?,?,?)", membership)
                    connection.commit()
                    if imported and imported % 500_000 < len(records):
                        print(f"Imported {imported:,} puzzles", flush=True)
                if limit and imported >= limit and proc.poll() is None:
                    proc.terminate()
                status = proc.wait()
                if status != 0 and not(limit and imported >= limit and status in (-15, 141)):
                    raise RuntimeError(f"zstd failed with status {status}")
            finally:
                proc.stdout.close()
                if proc.poll() is None:
                    proc.terminate()
                    proc.wait()
            if not imported:
                raise ValueError("No puzzles matched the import")
            print("Building theme and difficulty indexes", flush=True)
            connection.execute("CREATE UNIQUE INDEX puzzle_source ON puzzles(source_id)")
            connection.execute("CREATE UNIQUE INDEX membership_group ON membership(theme, band, puzzle)")
            connection.executemany("INSERT INTO groups VALUES (?,?)", ((number, tag) for tag, number in themes.items()))
            connection.executemany("INSERT INTO counts VALUES (?,?,?)", ((group, band, total) for (group, band), total in counts.items()))
            connection.executemany("INSERT INTO metadata VALUES (?,?)", (
                ("schema", "1"), ("source", SOURCE), ("total", str(imported)), ("skipped", str(skipped)),
                ("imported_at", str(int(time.time()))),
            ))
            connection.commit()
            assert connection.execute("SELECT sum(total) FROM counts WHERE theme=0").fetchone()[0] == imported
        finally:
            connection.close()
        os.replace(temp, output)
    return imported, skipped


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--limit", type=int, default=0, help="0 imports the full archive")
    parser.add_argument("--min-plays", type=int, default=0)
    parser.add_argument("--min-popularity", type=int, default=-100)
    args = parser.parse_args()
    if args.limit < 0 or args.min_plays < 0 or not -100 <= args.min_popularity <= 100:
        parser.error("invalid filters")
    total, skipped = import_archive(args.archive, args.output, limit=args.limit, min_plays=args.min_plays, min_popularity=args.min_popularity)
    print(f"Ready: {total:,} puzzles. Invalid rows skipped: {skipped:,}")


if __name__ == "__main__":
    main()
