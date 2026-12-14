from flask import Flask, jsonify, request, render_template
import json
import os
import sqlite3
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get("TASKTRACK_DB", BASE_DIR / "tasktrack.db"))

app = Flask(__name__)


def get_connection():
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def initialize_database():
    with get_connection() as connection:
        connection.execute("""
            CREATE TABLE IF NOT EXISTS app_state (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                state_json TEXT NOT NULL,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """)


@app.route("/")
def home():
    return render_template("index.html")


@app.route("/api/state", methods=["GET"])
def get_state():
    with get_connection() as connection:
        row = connection.execute(
            "SELECT state_json FROM app_state WHERE id = 1"
        ).fetchone()

    if row is None:
        return jsonify(state=None)

    try:
        return jsonify(state=json.loads(row["state_json"]))
    except json.JSONDecodeError:
        app.logger.exception("Saved database data contains invalid JSON.")
        return jsonify(error="Saved data is corrupted."), 500


@app.route("/api/state", methods=["PUT"])
def save_state():
    state = request.get_json(silent=True)

    if not isinstance(state, dict):
        return jsonify(error="A valid JSON object is required."), 400

    required_lists = ("users", "tasks", "notes", "classes", "posts")

    if any(not isinstance(state.get(key), list) for key in required_lists):
        return jsonify(error="The submitted data has an invalid structure."), 400

    state_json = json.dumps(state, ensure_ascii=False)

    with get_connection() as connection:
        connection.execute("""
            INSERT INTO app_state (id, state_json, updated_at)
            VALUES (1, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
                state_json = excluded.state_json,
                updated_at = CURRENT_TIMESTAMP
        """, (state_json,))

    return jsonify(ok=True)


@app.route("/health")
def health():
    return jsonify(status="ok")


initialize_database()


if __name__ == "__main__":
    app.run(
        host="127.0.0.1",
        port=int(os.environ.get("PORT", 5000)),
        debug=True
    )