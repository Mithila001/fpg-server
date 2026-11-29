"""SQLite storage for generation jobs and their ordered event streams."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

from pydantic import TypeAdapter

from app.contracts import JobEvent, JobSnapshot

EVENT = TypeAdapter(JobEvent)


class JobStore:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.connection = sqlite3.connect(path, timeout=5, isolation_level=None)
        self.connection.row_factory = sqlite3.Row
        self.connection.execute("PRAGMA foreign_keys = ON")
        self.connection.execute("PRAGMA journal_mode = WAL")
        self.connection.execute("PRAGMA busy_timeout = 5000")
        version = self.connection.execute("PRAGMA user_version").fetchone()[0]
        if version not in (0, 1):
            raise RuntimeError(f"Unsupported job database schema version {version}")
        if version == 0:
            self.connection.executescript("""
                BEGIN IMMEDIATE;
                CREATE TABLE generation_jobs (
                    id TEXT PRIMARY KEY,
                    state TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    request TEXT NOT NULL,
                    configuration TEXT NOT NULL,
                    snapshot TEXT NOT NULL,
                    last_sequence INTEGER NOT NULL DEFAULT 0,
                    terminal INTEGER NOT NULL DEFAULT 0 CHECK (terminal IN (0, 1))
                );
                CREATE TABLE generation_events (
                    job_id TEXT NOT NULL REFERENCES generation_jobs(id) ON DELETE CASCADE,
                    sequence INTEGER NOT NULL,
                    event TEXT NOT NULL,
                    PRIMARY KEY (job_id, sequence)
                );
                CREATE INDEX generation_jobs_retention
                    ON generation_jobs(terminal, updated_at);
                PRAGMA user_version = 1;
                COMMIT;
            """)

    def create(self, job_id: str, timestamp: str, request: dict, configuration: dict,
               snapshot: dict, event: dict) -> None:
        JobSnapshot.model_validate(snapshot)
        envelope = EVENT.validate_python({**event, "job_id": job_id, "sequence": 1,
                                          "timestamp": timestamp}).model_dump(mode="json")
        with self.connection:
            self.connection.execute("BEGIN IMMEDIATE")
            try:
                self.connection.execute(
                    "INSERT INTO generation_jobs VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0)",
                    (job_id, snapshot["state"], timestamp, timestamp, json.dumps(request),
                     json.dumps(configuration), json.dumps(snapshot)),
                )
                self.connection.execute(
                    "INSERT INTO generation_events VALUES (?, 1, ?)",
                    (job_id, json.dumps(envelope)),
                )
                self.connection.commit()
            except BaseException:
                self.connection.rollback()
                raise

    def append(self, job_id: str, timestamp: str, snapshot: dict, event: dict,
               terminal: bool = False) -> int:
        return self.append_many(job_id, timestamp, snapshot, [event], terminal)[-1]

    def append_many(self, job_id: str, timestamp: str, snapshot: dict, events: list[dict],
                    terminal: bool = False) -> list[int]:
        JobSnapshot.model_validate(snapshot)
        self.connection.execute("BEGIN IMMEDIATE")
        try:
            row = self.connection.execute(
                "SELECT last_sequence, terminal FROM generation_jobs WHERE id = ?", (job_id,)
            ).fetchone()
            if row is None:
                raise KeyError(job_id)
            if row["terminal"]:
                raise ValueError("Job is already terminal")
            sequence = row["last_sequence"]
            sequences = []
            for event in events:
                sequence += 1
                envelope = EVENT.validate_python({**event, "job_id": job_id, "sequence": sequence,
                                                  "timestamp": timestamp}).model_dump(mode="json")
                self.connection.execute(
                    "INSERT INTO generation_events VALUES (?, ?, ?)",
                    (job_id, sequence, json.dumps(envelope)),
                )
                sequences.append(sequence)
            self.connection.execute(
                """UPDATE generation_jobs SET state = ?, updated_at = ?, snapshot = ?,
                   last_sequence = ?, terminal = ? WHERE id = ?""",
                (snapshot["state"], timestamp, json.dumps(snapshot), sequence, int(terminal), job_id),
            )
            self.connection.commit()
            return sequences
        except BaseException:
            self.connection.rollback()
            raise

    def get(self, job_id: str):
        row = self.connection.execute(
            "SELECT * FROM generation_jobs WHERE id = ?", (job_id,)
        ).fetchone()
        return dict(row) if row else None

    def events(self, job_id: str, after: int, limit: int = 256) -> list[dict]:
        rows = self.connection.execute(
            """SELECT event FROM generation_events WHERE job_id = ? AND sequence > ?
               ORDER BY sequence LIMIT ?""",
            (job_id, after, limit),
        )
        return [json.loads(row["event"]) for row in rows]

    def close(self) -> None:
        self.connection.close()

    def nonterminal(self) -> list[dict]:
        return [dict(row) for row in self.connection.execute(
            "SELECT * FROM generation_jobs WHERE terminal = 0 ORDER BY created_at"
        )]

    def expire(self, before: str, reserved: set[str]) -> None:
        rows = self.connection.execute(
            "SELECT id FROM generation_jobs WHERE terminal = 1 AND updated_at < ?", (before,)
        )
        for row in rows:
            if row["id"] not in reserved:
                self.connection.execute("DELETE FROM generation_jobs WHERE id = ?", (row["id"],))
