from __future__ import annotations

import os
import sys
import time
from pathlib import Path
from typing import Any, Literal

import joblib
import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field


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
            "model_name": "XGBoost (Tuning)",
            "model_full_name": "XGBoost Classifier (Tuning: lr=0.1, depth=3, n_est=200)",
            "threshold": 0.5,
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
                "accuracy": 0.9232,
                "precision": 0.5395,
                "recall": 0.8827,
                "f1_score": 0.6696,
                "roc_auc": 0.9781,
                "pr_auc": 0.8851,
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


def _build_clinical_analysis(req: PredictRequest, prob_pct: float) -> dict[str, Any]:
    # Risk tier classification
    if prob_pct >= 50.0:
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
            "Profil klinis saat ini berada di bawah ambang risiko diabetes (50%). "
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

    # Dynamic impact scores (4 bars)
    hba1c_score = int(np.clip((req.HbA1c_level - 4.0) / 4.5 * 95, 18, 96))
    glu_score = int(np.clip((req.blood_glucose_level - 80) / 200 * 92, 16, 92))
    bmi_age_score = int(np.clip(((req.bmi - 18) / 22 * 45) + ((req.age - 18) / 62 * 40), 15, 78))
    comorbid_score = 32 + (30 if req.hypertension else 0) + (34 if req.heart_disease else 0)
    comorbid_score = int(np.clip(comorbid_score, 14, 82))

    def _impact_meta(score: int, rank: int) -> tuple[str, str]:
        if rank == 0 and score >= 65:
            return "Dampak Sangat Besar", "danger"
        if score >= 60:
            return "Dampak Besar", "danger"
        if score >= 38:
            return "Dampak Sedang", "warn"
        return "Faktor Pendukung", "info"

    raw_factors = [
        {
            "title": (
                f"Kadar HbA1c Tinggi ({req.HbA1c_level:.1f}%)"
                if req.HbA1c_level >= 6.5
                else f"Kadar HbA1c ({req.HbA1c_level:.1f}%)"
            ),
            "score": hba1c_score,
            "detail": (
                f"Kadar HbA1c ({req.HbA1c_level:.1f}%) berada di atas ambang normal (<5.7%) — faktor penentu utama."
                if req.HbA1c_level >= 5.7
                else f"Kadar HbA1c ({req.HbA1c_level:.1f}%) berada dalam rentang normal (<5.7%)."
            ),
        },
        {
            "title": f"Kadar Gula Darah ({int(round(req.blood_glucose_level))} mg/dL)",
            "score": glu_score,
            "detail": (
                f"Kadar glukosa darah ({int(round(req.blood_glucose_level))} mg/dL) meningkat signifikan terhadap batas rujukan."
                if req.blood_glucose_level >= 140
                else f"Kadar glukosa darah ({int(round(req.blood_glucose_level))} mg/dL) masih terkendali dalam batas normal."
            ),
        },
        {
            "title": f"BMI {bmi_cat} & Usia ({int(round(req.age))} thn)",
            "score": bmi_age_score,
            "detail": f"BMI ({req.bmi:.1f} • {bmi_cat}) dan usia ({int(round(req.age))} thn) memberi kontribusi risiko metabolik.",
        },
        {
            "title": (
                "Komorbid (Hipertensi & Jantung)"
                if (req.hypertension and req.heart_disease)
                else (
                    "Riwayat Penyakit Jantung"
                    if req.heart_disease
                    else ("Riwayat Hipertensi" if req.hypertension else f"Riwayat Merokok ({smoke_id})")
                )
            ),
            "score": comorbid_score,
            "detail": (
                "Adanya riwayat komorbid kardiovaskular meningkatkan probabilitas risiko diabetes."
                if (req.hypertension or req.heart_disease)
                else "Tidak ditemukan komorbid hipertensi maupun penyakit jantung."
            ),
        },
    ]
    raw_factors.sort(key=lambda x: x["score"], reverse=True)
    factors = []
    for idx, f in enumerate(raw_factors):
        lbl, tone = _impact_meta(f["score"], idx)
        factors.append({**f, "impact_label": lbl, "tone": tone})

    # Clinical takeaway box
    if risk_tier == "high":
        conclusion_note = (
            f"Kombinasi HbA1c ({req.HbA1c_level:.1f}%) dan Gula Darah ({int(round(req.blood_glucose_level))} mg/dL) "
            "berada di atas ambang klinis diabetes sehingga mendominasi skor prediksi."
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
            f"Nilai HbA1c ({req.HbA1c_level:.1f}%) dan Gula Darah ({int(round(req.blood_glucose_level))} mg/dL) "
            "menempatkan profil di zona waspada; intervensi gaya hidup dini sangat efektif menurunkan risiko."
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
            f"Indikator utama HbA1c ({req.HbA1c_level:.1f}%) dan Gula Darah ({int(round(req.blood_glucose_level))} mg/dL) "
            "berada dalam rentang terkendali dengan probabilitas risiko diabetes yang rendah."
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

    # Short trigger pills for History detail panel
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
    }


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

        prob_pct = round(prob * 100.0, 1)
        pred_class = int(prob >= threshold)
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        clinical = _build_clinical_analysis(req, prob_pct)
        return {
            "prediction": pred_class,
            "probability": round(prob, 4),
            "probability_pct": prob_pct,
            "threshold": threshold,
            "latency_ms": latency_ms,
            "model_name": art.get("model_name", "XGBoost (Tuning)"),
            "model_full_name": art.get("model_full_name", "XGBoost Classifier (Tuning: lr=0.1, depth=3, n_est=200)"),
            "input": req.model_dump(),
            **clinical,
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Prediction error: {exc}") from exc
