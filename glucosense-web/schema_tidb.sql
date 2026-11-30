-- Skema Database TiDB Cloud (MySQL-compatible) untuk GlucoSense
-- Jalankan di TiDB Cloud SQL Editor (atau akan dibuat otomatis oleh api/db.py)

CREATE DATABASE IF NOT EXISTS glucosense;
USE glucosense;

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
) AUTO_ID_CACHE = 1;
