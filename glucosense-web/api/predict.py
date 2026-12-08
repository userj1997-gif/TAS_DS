from __future__ import annotations

import os
import sys
import time
from pathlib import Path
from typing import Any, Literal

import joblib
import numpy as np
import pandas as pd
import xgboost as xgb
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

try:
    from .db import is_db_configured, list_screening_records, save_screening_record
except ImportError:
    from api.db import is_db_configured, list_screening_records, save_screening_record


# Compatibility adapter in case a custom notebook-exported .joblib uses ClassificationAdapter
class ClassificationAdapter:
    def __init__(self, estimator: Any = None, threshold: float = 0.5):
        self.estimator = estimator
        self.threshold = threshold

    def predict_proba(self, X: Any) -> np.ndarray:
        if hasattr(self.estimator, "predict_proba"):
            return self.estimator.predict_proba(X)
        scores = np.clip(self.estimator.decision_function(X), -500, 500)
        probs = 1.0 / (1.0 + np.exp(-scores))
        return np.column_stack([1.0 - probs, probs])

    def predict(self, X: Any) -> np.ndarray:
        probs = self.predict_proba(X)[:, 1]
        return (probs >= self.threshold).astype(int)


# Register adapter on __main__ for pickle safety if a notebook artifact references __main__.ClassificationAdapter
main_mod = sys.modules.get("__main__")
if main_mod is not None and not hasattr(main_mod, "ClassificationAdapter"):
    setattr(main_mod, "ClassificationAdapter", ClassificationAdapter)


BASE_DIR = Path(__file__).resolve().parent.parent
MODEL_PATH = BASE_DIR / "models" / "glucosense_grand_champion.joblib"

_ARTIFACT: dict[str, Any] | None = None


def load_artifact() -> dict[str, Any]:
    global _ARTIFACT
    if _ARTIFACT is not None:
        return _ARTIFACT

    if not MODEL_PATH.exists():
        raise RuntimeError(f"Model file not found at {MODEL_PATH}")

    loaded = joblib.load(MODEL_PATH)
    if isinstance(loaded, dict) and "model" in loaded:
        _ARTIFACT = loaded
    else:
        _ARTIFACT = {
            "model": loaded,
            "model_name": "XGBoost (Hyper Tuning)",
            "model_full_name": "XGBoost Classifier (Hyper Tuning: lr=0.05, depth=6, n_est=150, sub=0.75, col=0.7, mcw=5, lam=2.0, thr=0.5581)",
            "threshold": 0.5581,
            "features": [
                "gender",
                "age",
                "hypertension",
                "heart_disease",
                "smoking_history",
                "bmi",
                "HbA1c_level",
                "blood_glucose_level",
            ],
            "metrics": {
                "accuracy": 0.9374,
                "precision": 0.6024,
                "recall": 0.8550,
                "f1_score": 0.7068,
                "roc_auc": 0.9780,
                "pr_auc": 0.8849,
            },
        }
    return _ARTIFACT


app = FastAPI(
    title="GlucoSense API",
    version="1.0.0",
    description="Serverless Diabetes Risk Screening API powered by GlucoSense Grand Champion model.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class PredictRequest(BaseModel):
    gender: Literal["Female", "Male", "Other"] = Field(default="Female")
    age: float = Field(..., ge=0.1, le=120.0)
    hypertension: int = Field(..., ge=0, le=1)
    heart_disease: int = Field(..., ge=0, le=1)
    smoking_history: Literal["never", "former", "current", "not current", "ever", "No Info"] = Field(
        default="never"
    )
    bmi: float = Field(..., ge=10.0, le=95.0)
    HbA1c_level: float = Field(..., ge=3.0, le=15.0)
    blood_glucose_level: float = Field(..., ge=40.0, le=450.0)
    patient_name: str = Field(default="")
    birth_place: str = Field(default="")
    birth_date: str = Field(default="")
    save: bool = Field(default=True)


def _bmi_category(bmi: float) -> tuple[str, str]:
    if bmi < 18.5:
        return "Underweight", "warn"
    if bmi < 25.0:
        return "Normal", "safe"
    if bmi < 30.0:
        return "Overweight", "warn"
    return "Obesitas", "warn"


def _smoking_label(code: str) -> tuple[str, str, str]:
    mapping = {
        "never": ("Tidak Pernah", "Aman", "safe"),
        "former": ("Mantan Perokok", "Risiko Ringan", "warn"),
        "current": ("Aktif Merokok", "Faktor Risiko", "warn"),
        "not current": ("Tidak Aktif", "Risiko Ringan", "warn"),
        "ever": ("Pernah Merokok", "Risiko Ringan", "warn"),
        "No Info": ("Tidak Ada Info", "Netral", "neutral"),
    }
    return mapping.get(code, (code, "Netral", "neutral"))


def _compute_xgb_contribs(model: Any, row: pd.DataFrame) -> dict[str, float]:
    """Compute exact per-feature TreeSHAP contributions directly from the XGBoost model in .joblib."""
    if not hasattr(model, "named_steps"):
        return {}
    pre = model.named_steps.get("preprocessor")
    clf = model.named_steps.get("classifier")
    if pre is None or clf is None or not hasattr(clf, "get_booster"):
        return {}

    X_trans = pre.transform(row)
    if hasattr(X_trans, "toarray"):
        X_trans = X_trans.toarray()
    X_arr = np.asarray(X_trans, dtype=np.float32)

    feat_names = list(pre.get_feature_names_out())
    dmat = xgb.DMatrix(X_arr)
    contribs = clf.get_booster().predict(dmat, pred_contribs=True)[0][:-1]

    grouped: dict[str, float] = {
        "HbA1c_level": 0.0,
        "blood_glucose_level": 0.0,
        "age": 0.0,
        "bmi": 0.0,
        "hypertension": 0.0,
        "heart_disease": 0.0,
        "smoking_history": 0.0,
        "gender": 0.0,
    }
    for fname, val in zip(feat_names, contribs):
        v = float(val)
        if "HbA1c_level" in fname:
            grouped["HbA1c_level"] += v
        elif "blood_glucose_level" in fname:
            grouped["blood_glucose_level"] += v
        elif "age" in fname:
            grouped["age"] += v
        elif "bmi" in fname:
            grouped["bmi"] += v
        elif "hypertension" in fname:
            grouped["hypertension"] += v
        elif "heart_disease" in fname:
            grouped["heart_disease"] += v
        elif "smoking_history" in fname:
            grouped["smoking_history"] += v
        elif "gender" in fname:
            grouped["gender"] += v
    return grouped


def _build_clinical_analysis(
    req: PredictRequest,
    prob_pct: float,
    xgb_contribs: dict[str, float] | None = None,
    threshold_pct: float = 55.8,
) -> dict[str, Any]:
    # Risk tier classification (aligned with model decision threshold)
    if prob_pct >= threshold_pct:
        risk_tier = "high"
        risk_badge = "TERINDIKASI DIABETES — RISIKO TINGGI"
        short_status = f"Risiko Tinggi ({prob_pct:.1f}%)"
        advice_pill = "Saran: Segera Konsultasi Dokter"
        summary = (
            "Profil klinis menunjukkan indikasi kuat risiko Diabetes Melitus yang dipicu oleh "
            "lonjakan kadar HbA1c, gula darah tinggi, atau kombinasi faktor risiko metabolik."
        )
    elif prob_pct >= 25.0:
        risk_tier = "medium"
        risk_badge = "WASPADA — RISIKO SEDANG (PRADIABETES)"
        short_status = f"Risiko Sedang ({prob_pct:.1f}%)"
        advice_pill = "Saran: Pantau Berkala & Cek Lab"
        summary = (
            "Profil klinis menunjukkan indikasi risiko sedang yang berada di zona kewaspadaan. "
            "Perbaikan pola makan, aktivitas fisik, dan pemantauan gula darah berkala sangat disarankan."
        )
    else:
        risk_tier = "low"
        risk_badge = "TIDAK DIABETES — RISIKO RENDAH"
        short_status = f"Risiko Rendah ({prob_pct:.1f}%)"
        advice_pill = "Saran: Pertahankan Gaya Hidup Sehat"
        summary = (
            f"Profil klinis saat ini berada di bawah ambang risiko diabetes ({threshold_pct:.1f}%). "
            "Pertahankan pola makan seimbang, berat badan ideal, dan pemeriksaan kesehatan rutin."
        )

    # 6 indicator rows
    if req.HbA1c_level >= 6.5:
        hba1c_status, hba1c_tone = "Tinggi (Indikasi Diabetes)", "danger"
    elif req.HbA1c_level >= 5.7:
        hba1c_status, hba1c_tone = "Perlu Pantauan", "warn"
    else:
        hba1c_status, hba1c_tone = "Normal", "safe"

    if req.blood_glucose_level >= 200:
        glu_status, glu_tone = "Tinggi", "danger"
    elif req.blood_glucose_level >= 140:
        glu_status, glu_tone = "Normal-Tinggi", "warn"
    elif req.blood_glucose_level < 70:
        glu_status, glu_tone = "Rendah (Hipoglikemia)", "warn"
    else:
        glu_status, glu_tone = "Normal", "safe"

    bmi_cat, bmi_tone = _bmi_category(req.bmi)
    smoke_id, smoke_status, smoke_tone = _smoking_label(req.smoking_history)

    indicators = [
        {
            "key": "hba1c",
            "name": "Kadar HbA1c",
            "target": "< 5.7%",
            "value": f"{req.HbA1c_level:.1f}%",
            "status": hba1c_status,
            "tone": hba1c_tone,
        },
        {
            "key": "glucose",
            "name": "Gula Darah (Blood Glucose)",
            "target": "< 140 mg/dL",
            "value": f"{int(round(req.blood_glucose_level))} mg/dL",
            "status": glu_status,
            "tone": glu_tone,
        },
        {
            "key": "bmi",
            "name": "BMI (Indeks Massa Tubuh)",
            "target": "18.5 – 24.9",
            "value": f"{req.bmi:.1f} kg/m²",
            "status": bmi_cat,
            "tone": "danger" if req.bmi >= 30 and risk_tier == "high" else bmi_tone,
        },
        {
            "key": "hypertension",
            "name": "Riwayat Hipertensi",
            "target": "Tidak",
            "value": "Ya" if req.hypertension == 1 else "Tidak",
            "status": "Faktor Risiko" if req.hypertension == 1 else "Aman",
            "tone": "warn" if req.hypertension == 1 else "safe",
        },
        {
            "key": "heart_disease",
            "name": "Penyakit Jantung",
            "target": "Tidak",
            "value": "Ya" if req.heart_disease == 1 else "Tidak",
            "status": "Faktor Risiko" if req.heart_disease == 1 else "Aman",
            "tone": "danger" if req.heart_disease == 1 else "safe",
        },
        {
            "key": "smoking",
            "name": "Riwayat Merokok",
            "target": "Tidak Pernah",
            "value": smoke_id,
            "status": smoke_status,
            "tone": smoke_tone,
        },
    ]

    # Clinical priority-ordered factors (HbA1c -> Gula Darah -> BMI & Usia -> Komorbid / Gaya Hidup)
    # Uses natural hospital/clinical Indonesian without ML jargon.
    factors: list[dict[str, Any]] = []

    # 1. HbA1c
    if req.HbA1c_level >= 6.5:
        factors.append(
            {
                "feature": "HbA1c_level",
                "title": f"Kadar HbA1c ({req.HbA1c_level:.1f}%)",
                "score": int(np.clip(72 + (req.HbA1c_level - 6.5) * 10, 74, 96)),
                "impact_label": "Perhatian Utama",
                "tone": "danger",
                "detail": (
                    f"Kadar HbA1c ({req.HbA1c_level:.1f}%) berada di atas ambang normal (<5,7%) "
                    "— menjadi perhatian klinis utama yang perlu evaluasi lanjutan."
                ),
            }
        )
    elif req.HbA1c_level >= 5.7:
        factors.append(
            {
                "feature": "HbA1c_level",
                "title": f"Kadar HbA1c ({req.HbA1c_level:.1f}%)",
                "score": 56,
                "impact_label": "Perlu Pantauan",
                "tone": "warn",
                "detail": (
                    f"Kadar HbA1c ({req.HbA1c_level:.1f}%) berada pada rentang pradiabetes (5,7–6,4%) "
                    "— perlu pemantauan berkala."
                ),
            }
        )
    else:
        factors.append(
            {
                "feature": "HbA1c_level",
                "title": f"Kadar HbA1c ({req.HbA1c_level:.1f}%)",
                "score": 22,
                "impact_label": "Normal",
                "tone": "safe",
                "detail": f"Kadar HbA1c ({req.HbA1c_level:.1f}%) berada dalam batas normal (<5,7%).",
            }
        )

    # 2. Gula Darah
    glu_int = int(round(req.blood_glucose_level))
    if req.blood_glucose_level >= 200:
        factors.append(
            {
                "feature": "blood_glucose_level",
                "title": f"Kadar Gula Darah ({glu_int} mg/dL)",
                "score": int(np.clip(70 + (req.blood_glucose_level - 200) * 0.25, 72, 94)),
                "impact_label": "Dampak Besar",
                "tone": "danger",
                "detail": (
                    f"Gula darah ({glu_int} mg/dL) tergolong tinggi (≥200 mg/dL) "
                    "dan sangat memengaruhi peningkatan risiko."
                ),
            }
        )
    elif req.blood_glucose_level >= 140:
        factors.append(
            {
                "feature": "blood_glucose_level",
                "title": f"Kadar Gula Darah ({glu_int} mg/dL)",
                "score": 52,
                "impact_label": "Perlu Pantauan",
                "tone": "warn",
                "detail": (
                    f"Gula darah ({glu_int} mg/dL) berada di rentang waspada (140–199 mg/dL) "
                    "— disarankan pemantauan rutin."
                ),
            }
        )
    elif req.blood_glucose_level < 70:
        factors.append(
            {
                "feature": "blood_glucose_level",
                "title": f"Kadar Gula Darah ({glu_int} mg/dL)",
                "score": 48,
                "impact_label": "Hipoglikemia",
                "tone": "warn",
                "detail": (
                    f"Kadar gula darah ({glu_int} mg/dL) berada di bawah batas normal (<70 mg/dL) "
                    "— perlu perhatian medis."
                ),
            }
        )
    else:
        factors.append(
            {
                "feature": "blood_glucose_level",
                "title": f"Kadar Gula Darah ({glu_int} mg/dL)",
                "score": 20,
                "impact_label": "Normal",
                "tone": "safe",
                "detail": f"Kadar gula darah ({glu_int} mg/dL) masih dalam batas normal (<140 mg/dL).",
            }
        )

    # 3. BMI & Usia
    age_int = int(round(req.age))
    if req.bmi >= 30.0 or req.bmi >= 25.0 or req.age >= 45:
        bmi_tone = "danger" if req.bmi >= 30.0 else "warn"
        bmi_score = int(np.clip(38 + (max(req.bmi - 24, 0) * 2.2) + (max(req.age - 40, 0) * 0.5), 40, 76))
        factors.append(
            {
                "feature": "bmi_age",
                "title": f"BMI {bmi_cat} ({req.bmi:.1f}) & Usia ({age_int} thn)",
                "score": bmi_score,
                "impact_label": "Dampak Sedang",
                "tone": bmi_tone,
                "detail": (
                    f"BMI {req.bmi:.1f} ({bmi_cat}) dan usia {age_int} tahun "
                    "memberi kontribusi tambahan terhadap risiko metabolik."
                ),
            }
        )
    else:
        factors.append(
            {
                "feature": "bmi_age",
                "title": f"BMI {bmi_cat} ({req.bmi:.1f}) & Usia ({age_int} thn)",
                "score": 20,
                "impact_label": "Terkendali",
                "tone": "safe",
                "detail": (
                    f"BMI {req.bmi:.1f} ({bmi_cat}) dan profil usia {age_int} tahun "
                    "mendukung tingkat risiko yang terkendali."
                ),
            }
        )

    # 4. Komorbid / Gaya Hidup (ditampilkan bila ada hipertensi, penyakit jantung, atau riwayat merokok aktif/mantan)
    comorbid_parts = []
    if req.hypertension == 1:
        comorbid_parts.append("hipertensi")
    if req.heart_disease == 1:
        comorbid_parts.append("penyakit jantung")
    has_smoke_risk = req.smoking_history in ("current", "former", "ever")

    if comorbid_parts or has_smoke_risk:
        if comorbid_parts and has_smoke_risk:
            c_title = "Riwayat Komorbid & Merokok"
            c_detail = (
                f"Adanya riwayat {' dan '.join(comorbid_parts)} serta status {smoke_id.lower()} "
                "menjadi faktor pendukung yang perlu diwaspadai."
            )
            c_tone = "danger" if req.heart_disease == 1 else "warn"
            c_score = 54
        elif comorbid_parts:
            c_title = f"Riwayat {' & '.join(p.title() for p in comorbid_parts)}"
            c_detail = (
                f"Adanya riwayat {' dan '.join(comorbid_parts)} menjadi faktor pendukung "
                "yang perlu diwaspadai."
            )
            c_tone = "danger" if req.heart_disease == 1 else "warn"
            c_score = 50
        else:
            c_title = f"Riwayat Merokok ({smoke_id})"
            c_detail = (
                f"Riwayat merokok ({smoke_id.lower()}) menjadi faktor gaya hidup "
                "yang dapat memengaruhi profil risiko metabolik."
            )
            c_tone = "warn"
            c_score = 36

        factors.append(
            {
                "feature": "comorbid_lifestyle",
                "title": c_title,
                "score": c_score,
                "impact_label": "Faktor Pendukung",
                "tone": c_tone,
                "detail": c_detail,
            }
        )

    # Sort so elevated clinical risks (danger -> warn -> safe) always surface first while preserving HbA1c -> Gula -> BMI -> Komorbid tie-break
    severity_rank = {"danger": 0, "warn": 1, "safe": 2}
    factors.sort(key=lambda item: severity_rank.get(item["tone"], 2))

    # Clinical takeaway box (natural hospital language)
    if risk_tier == "high":
        conclusion_note = (
            f"Kombinasi HbA1c ({req.HbA1c_level:.1f}%) dan Gula Darah ({glu_int} mg/dL) "
            "memerlukan evaluasi klinis lanjutan serta konfirmasi pemeriksaan laboratorium resmi."
        )
        recommendations = [
            {
                "num": "01",
                "title": "Pemeriksaan Medis",
                "icon": "medical",
                "body": "Lakukan uji laboratorium resmi (Gula Darah Puasa / Tes Toleransi Glukosa) dan konsultasikan hasil ini ke dokter.",
            },
            {
                "num": "02",
                "title": "Kontrol Pola Makan",
                "icon": "diet",
                "body": "Kurangi asupan gula tambahan dan karbohidrat sederhana, serta perbanyak konsumsi serat harian.",
            },
            {
                "num": "03",
                "title": "Aktivitas Fisik",
                "icon": "activity",
                "body": "Mulai olahraga intensitas ringan-sedang secara rutin (minimal 150 menit/minggu) untuk membantu menurunkan BMI.",
            },
        ]
    elif risk_tier == "medium":
        conclusion_note = (
            f"Nilai HbA1c ({req.HbA1c_level:.1f}%) dan Gula Darah ({glu_int} mg/dL) "
            "menempatkan pasien pada zona waspada; pemantauan rutin dan perbaikan gaya hidup sangat dianjurkan."
        )
        recommendations = [
            {
                "num": "01",
                "title": "Pemeriksaan Medis",
                "icon": "medical",
                "body": "Jadwalkan cek ulang HbA1c dan gula darah puasa dalam 1–3 bulan ke depan untuk memantau tren kadar gula.",
            },
            {
                "num": "02",
                "title": "Kontrol Pola Makan",
                "icon": "diet",
                "body": "Pilih makanan dengan indeks glikemik rendah, batasi minuman manis, dan jaga porsi karbohidrat seimbang.",
            },
            {
                "num": "03",
                "title": "Aktivitas Fisik",
                "icon": "activity",
                "body": "Lakukan jalan cepat, bersepeda, atau latihan kekuatan minimal 30 menit per hari sebanyak 5 hari seminggu.",
            },
        ]
    else:
        conclusion_note = (
            f"Indikator klinis utama (HbA1c {req.HbA1c_level:.1f}% dan Gula Darah {glu_int} mg/dL) "
            "berada dalam rentang terkendali dengan indikasi risiko diabetes yang rendah."
        )
        recommendations = [
            {
                "num": "01",
                "title": "Pemeriksaan Medis",
                "icon": "medical",
                "body": "Lakukan skrining kesehatan berkala setiap 6–12 bulan untuk memastikan indikator metabolik tetap optimal.",
            },
            {
                "num": "02",
                "title": "Kontrol Pola Makan",
                "icon": "diet",
                "body": "Pertahankan pola makan gizi seimbang kaya sayur, protein berkualitas, dan batasi konsumsi gula berlebih.",
            },
            {
                "num": "03",
                "title": "Aktivitas Fisik",
                "icon": "activity",
                "body": "Pertahankan rutinitas olahraga 150 menit/minggu serta tidur cukup untuk menjaga sensitivitas insulin.",
            },
        ]

    # Top clinical trigger pills for History detail panel
    triggers = []
    if req.HbA1c_level >= 6.5:
        triggers.append("HbA1c ≥ 6.5%")
    elif req.HbA1c_level >= 5.7:
        triggers.append("HbA1c Pradiabetes")
    if req.blood_glucose_level >= 200:
        triggers.append("Gula Darah ≥ 200 mg/dL")
    elif req.blood_glucose_level >= 140:
        triggers.append("Gula Darah ≥ 140 mg/dL")
    if req.bmi >= 30:
        triggers.append("BMI Obesitas")
    elif req.bmi >= 25:
        triggers.append("BMI Overweight")
    if req.hypertension == 1:
        triggers.append("Hipertensi")
    if req.heart_disease == 1:
        triggers.append("Penyakit Jantung")
    if not triggers:
        triggers.append("Indikator Terkendali")

    return {
        "risk_tier": risk_tier,
        "risk_badge": risk_badge,
        "short_status": short_status,
        "advice_pill": advice_pill,
        "summary": summary,
        "conclusion_note": conclusion_note,
        "indicators": indicators,
        "factors": factors,
        "recommendations": recommendations,
        "triggers": triggers[:3],
    }


@app.get("/api/health")
def health() -> dict[str, Any]:
    art = load_artifact()
    metrics = art.get("metrics", {})
    return {
        "status": "ok",
        "model_name": art.get("model_name", "XGBoost (Tuning)"),
        "model_full_name": art.get("model_full_name", "XGBoost Classifier (Tuning: lr=0.1, depth=3, n_est=200)"),
        "accuracy_pct": round(float(metrics.get("accuracy", 0.9309)) * 100, 2),
        "metrics": metrics,
        "threshold": float(art.get("threshold", 0.5)),
        "features": art.get("features", []),
        "db_configured": is_db_configured(),
    }


@app.get("/api/history")
def get_history() -> dict[str, Any]:
    if not is_db_configured():
        return {"source": "local", "items": []}
    try:
        items = list_screening_records(limit=200)
        return {"source": "tidb", "items": items}
    except Exception as exc:
        return {"source": "local", "items": [], "db_error": str(exc)}


@app.post("/api/history/seed")
def seed_history(payload: dict[str, Any]) -> dict[str, Any]:
    if not is_db_configured():
        return {"saved": 0, "source": "local"}
    items = payload.get("items", [])
    saved = 0
    for rec in items:
        try:
            if save_screening_record(rec):
                saved += 1
        except Exception:
            continue
    return {"saved": saved, "source": "tidb"}


@app.post("/api/predict")
def predict(req: PredictRequest) -> dict[str, Any]:
    t0 = time.perf_counter()
    try:
        art = load_artifact()
        model = art["model"]
        threshold = float(art.get("threshold", 0.5))

        row = pd.DataFrame(
            [
                {
                    "gender": req.gender,
                    "age": float(req.age),
                    "hypertension": int(req.hypertension),
                    "heart_disease": int(req.heart_disease),
                    "smoking_history": req.smoking_history,
                    "bmi": float(req.bmi),
                    "HbA1c_level": float(req.HbA1c_level),
                    "blood_glucose_level": float(req.blood_glucose_level),
                }
            ]
        )

        if hasattr(model, "predict_proba"):
            prob = float(model.predict_proba(row)[0, 1])
        else:
            score = float(np.clip(model.decision_function(row)[0], -500, 500))
            prob = float(1.0 / (1.0 + np.exp(-score)))

        xgb_contribs = _compute_xgb_contribs(model, row)
        prob_pct = round(prob * 100.0, 1)
        pred_class = int(prob >= threshold)
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        clinical = _build_clinical_analysis(
            req, prob_pct, xgb_contribs=xgb_contribs, threshold_pct=round(threshold * 100.0, 1)
        )
        from datetime import datetime, timedelta, timezone
        wib = timezone(timedelta(hours=7))
        now = datetime.now(wib)
        months_short = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]
        months_full = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"]
        rec_id = f"GS-{now.year}-{int(now.timestamp() * 1000) % 90000 + 10000}"
        date_fields = {
            "id": rec_id,
            "timestamp": now.strftime("%Y-%m-%dT%H:%M:%S"),
            "dateShort": f"{now.day} {months_short[now.month - 1]} {now.year}",
            "dateTime": f"{now.day} {months_short[now.month - 1]} {now.year}, {now:%H:%M}",
            "dateBullet": f"{now.day} {months_short[now.month - 1]} {now.year} • {now:%H:%M}",
            "dateFull": f"{now.day} {months_full[now.month - 1]} {now.year}, {now:%H:%M} WIB",
        }
        result_payload = {
            **date_fields,
            "patient_name": req.patient_name.strip(),
            "birth_place": req.birth_place.strip(),
            "birth_date": req.birth_date.strip(),
            "prediction": pred_class,
            "probability": round(prob, 4),
            "probability_pct": prob_pct,
            "threshold": threshold,
            "latency_ms": latency_ms,
            "model_name": art.get("model_name", "XGBoost (Hyper Tuning)"),
            "model_full_name": art.get("model_full_name", "XGBoost Classifier (Hyper Tuning: lr=0.05, depth=6, n_est=150, sub=0.75, col=0.7, mcw=5, lam=2.0)"),
            "input": req.model_dump(),
            **clinical,
        }
        saved_to_db = False
        if req.save and is_db_configured():
            try:
                saved_to_db = save_screening_record(result_payload)
            except Exception as db_exc:
                print(f"[GlucoSense DB Error] {db_exc}", file=sys.stderr, flush=True)
                saved_to_db = False
        result_payload["saved_to_db"] = saved_to_db
        return result_payload
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Prediction error: {exc}") from exc
