"""TiDB Cloud (MySQL-compatible) helper for GlucoSense screening history."""

from __future__ import annotations

import json
import os
import ssl
from pathlib import Path
from typing import Any


def _load_local_env() -> None:
    env_path = Path(__file__).resolve().parent.parent / ".env"
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_local_env()

try:
    import pymysql
    from pymysql.cursors import DictCursor
except ImportError:  # pragma: no cover
    pymysql = None
    DictCursor = None

_TABLE_READY = False

CREATE_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS screening_records (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  record_id VARCHAR(32) NOT NULL UNIQUE,
  patient_name VARCHAR(120) DEFAULT '',
  birth_place VARCHAR(80) DEFAULT '',
  birth_date DATE NULL,
  gender VARCHAR(16) NOT NULL,
  age DECIMAL(5, 2) NOT NULL,
  hypertension TINYINT NOT NULL,
  heart_disease TINYINT NOT NULL,
  smoking_history VARCHAR(32) NOT NULL,
  bmi DECIMAL(6, 2) NOT NULL,
  hba1c_level DECIMAL(4, 2) NOT NULL,
  blood_glucose_level DECIMAL(6, 2) NOT NULL,
  prediction TINYINT NOT NULL,
  probability_pct DECIMAL(5, 2) NOT NULL,
  risk_tier VARCHAR(16) NOT NULL,
  risk_badge VARCHAR(100) NOT NULL,
  short_status VARCHAR(64) NOT NULL,
  summary TEXT,
  screened_at DATETIME NOT NULL,
  raw_json LONGTEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_screened_at (screened_at),
  INDEX idx_risk_tier (risk_tier)
) AUTO_ID_CACHE = 1
"""


def is_db_configured() -> bool:
    return bool(
        pymysql is not None
        and os.getenv("TIDB_HOST")
        and os.getenv("TIDB_USER")
        and os.getenv("TIDB_PASSWORD")
    )


def _get_connection():
    host = os.getenv("TIDB_HOST", "")
    port = int(os.getenv("TIDB_PORT", "4000"))
    user = os.getenv("TIDB_USER", "")
    password = os.getenv("TIDB_PASSWORD", "")
    database = os.getenv("TIDB_DATABASE", "glucosense")

    ssl_ctx = ssl.create_default_context()
    ssl_ctx.minimum_version = ssl.TLSVersion.TLSv1_2

    return pymysql.connect(
        host=host,
        port=port,
        user=user,
        password=password,
        database=database,
        charset="utf8mb4",
        cursorclass=DictCursor,
        ssl=ssl_ctx,
        connect_timeout=8,
        read_timeout=10,
        write_timeout=10,
        autocommit=True,
    )


def ensure_table() -> None:
    global _TABLE_READY
    if _TABLE_READY or not is_db_configured():
        return
    with _get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(CREATE_TABLE_SQL)
            for col_sql in (
                "ALTER TABLE screening_records ADD COLUMN IF NOT EXISTS patient_name VARCHAR(120) DEFAULT '' AFTER record_id",
                "ALTER TABLE screening_records ADD COLUMN IF NOT EXISTS birth_place VARCHAR(80) DEFAULT '' AFTER patient_name",
                "ALTER TABLE screening_records ADD COLUMN IF NOT EXISTS birth_date DATE NULL AFTER birth_place",
            ):
                try:
                    cur.execute(col_sql)
                except Exception:
                    pass
    _TABLE_READY = True


def save_screening_record(record: dict[str, Any]) -> bool:
    if not is_db_configured():
        return False
    ensure_table()
    inp = record.get("input", {})
    patient_name = str(record.get("patient_name") or inp.get("patient_name") or "").strip()[:120]
    birth_place = str(record.get("birth_place") or inp.get("birth_place") or "").strip()[:80]
    raw_bdate = str(record.get("birth_date") or inp.get("birth_date") or "").strip()[:10]
    birth_date = raw_bdate if len(raw_bdate) == 10 and raw_bdate[4] == "-" else None
    ts = str(record.get("timestamp", "2026-11-29T00:00:00")).replace("T", " ")[:19]
    sql = """
    INSERT INTO screening_records (
      record_id, patient_name, birth_place, birth_date,
      gender, age, hypertension, heart_disease, smoking_history,
      bmi, hba1c_level, blood_glucose_level, prediction, probability_pct,
      risk_tier, risk_badge, short_status, summary, screened_at, raw_json
    ) VALUES (
      %s, %s, %s, %s,
      %s, %s, %s, %s, %s,
      %s, %s, %s, %s, %s,
      %s, %s, %s, %s, %s, %s
    )
    ON DUPLICATE KEY UPDATE
      patient_name = VALUES(patient_name),
      birth_place = VALUES(birth_place),
      birth_date = VALUES(birth_date),
      probability_pct = VALUES(probability_pct),
      risk_tier = VALUES(risk_tier),
      raw_json = VALUES(raw_json)
    """
    params = (
        str(record["id"]),
        patient_name,
        birth_place,
        birth_date,
        str(inp.get("gender", "Female")),
        float(inp.get("age", 0)),
        int(inp.get("hypertension", 0)),
        int(inp.get("heart_disease", 0)),
        str(inp.get("smoking_history", "No Info")),
        float(inp.get("bmi", 0)),
        float(inp.get("HbA1c_level", 0)),
        float(inp.get("blood_glucose_level", 0)),
        int(record.get("prediction", 0)),
        float(record.get("probability_pct", 0)),
        str(record.get("risk_tier", "low")),
        str(record.get("risk_badge", "")),
        str(record.get("short_status", "")),
        str(record.get("summary", "")),
        ts,
        json.dumps(record, ensure_ascii=False),
    )
    with _get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
    return True


def list_screening_records(limit: int = 200) -> list[dict[str, Any]]:
    if not is_db_configured():
        return []
    ensure_table()
    sql = "SELECT raw_json FROM screening_records ORDER BY screened_at DESC, id DESC LIMIT %s"
    with _get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, (int(limit),))
            rows = cur.fetchall()
    items: list[dict[str, Any]] = []
    for r in rows:
        try:
            items.append(json.loads(r["raw_json"]))
        except Exception:
            continue
    return items
