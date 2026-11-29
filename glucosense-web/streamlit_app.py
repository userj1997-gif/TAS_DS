"""GlucoSense — Aplikasi Web Skrining Risiko Diabetes Melitus (Streamlit Cloud)."""

from __future__ import annotations

import csv
import io
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
import streamlit as st

ROOT_DIR = Path(__file__).resolve().parent
MODEL_PATH = ROOT_DIR / "models" / "glucosense_grand_champion.joblib"
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

# Bridge Streamlit secrets into environment variables for api/db.py (TiDB Cloud)
for _k in ("TIDB_HOST", "TIDB_PORT", "TIDB_USER", "TIDB_PASSWORD", "TIDB_DATABASE"):
    try:
        if _k in st.secrets and not os.getenv(_k):
            os.environ[_k] = str(st.secrets[_k])
    except Exception:
        pass

try:
    from api.db import is_db_configured, list_screening_records, save_screening_record
except Exception:
    def is_db_configured() -> bool:
        return False
    def list_screening_records(limit: int = 200) -> list[dict[str, Any]]:
        return []
    def save_screening_record(record: dict[str, Any]) -> bool:
        return False


# ==================== PAGE CONFIG & THEME CSS ====================
st.set_page_config(
    page_title="GlucoSense — Skrining Risiko Diabetes Melitus",
    page_icon="💧",
    layout="wide",
    initial_sidebar_state="expanded",
)

st.markdown(
    """
<style>
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');

html, body, [class*="css"] {
  font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif !important;
}
.stApp { background-color: #F4F7F8; color: #131C20; }
[data-testid="stSidebar"] {
  background-color: #FFFFFF;
  border-right: 1px solid #E2ECEE;
}
.block-container { padding-top: 1.6rem; padding-bottom: 2.5rem; max-width: 1320px; }

.gs-title-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 4px; }
.gs-title { font-size: 26px; font-weight: 800; color: #131C20; letter-spacing: -0.02em; margin: 0; }
.gs-lime-pill {
  background: #D9F93D; color: #131C20; font-size: 20px; font-weight: 800;
  padding: 2px 12px; border-radius: 8px; display: inline-block;
}
.gs-sub { color: #647780; font-size: 13.5px; margin-bottom: 18px; }

.gs-hero {
  background: linear-gradient(135deg, #0D5C63 0%, #09484E 100%);
  border-radius: 20px; padding: 28px 32px; color: #FFFFFF; margin-bottom: 20px;
}
.gs-hero-badge {
  display: inline-block; background: rgba(255,255,255,0.14); color: #D9F93D;
  font-size: 11px; font-weight: 700; letter-spacing: 0.06em;
  padding: 5px 12px; border-radius: 999px; margin-bottom: 12px;
}
.gs-hero h2 { font-size: 28px; font-weight: 800; margin: 0 0 10px 0; color: #FFFFFF; }
.gs-hero p { font-size: 14px; color: rgba(255,255,255,0.86); max-width: 660px; margin: 0; }

.gs-card {
  background: #FFFFFF; border: 1px solid #E2ECEE; border-radius: 16px;
  padding: 20px; box-shadow: 0 2px 10px rgba(13, 92, 99, 0.03); margin-bottom: 16px;
}
.gs-card h3 { font-size: 16px; font-weight: 700; color: #131C20; margin: 0 0 12px 0; }

.gs-guide-box {
  background: #F4F9F9; border: 1px solid #E2ECEE; border-radius: 14px; padding: 14px 16px;
}
.gs-guide-lime { background: #F7FDE2; border-color: #DCEEA0; }
.gs-guide-lbl { font-size: 12px; color: #647780; font-weight: 600; }
.gs-guide-val { font-size: 21px; font-weight: 800; color: #0D5C63; margin: 4px 0; }
.gs-guide-sub { font-size: 11px; color: #647780; }

.gs-pill {
  display: inline-block; padding: 4px 11px; border-radius: 999px;
  font-size: 11.5px; font-weight: 700; white-space: nowrap;
}
.pill-high { background: #FEE2E2; color: #DC2626; }
.pill-medium { background: #ECFCCB; color: #3F6212; }
.pill-low { background: #D1FAE5; color: #047857; }
.pill-warn { background: #FEF3C7; color: #B45309; }
.pill-neutral { background: #EEF2F6; color: #475569; }

.gs-factor-list {
  border-left: 3.5px solid #D9F93D; padding-left: 16px;
  display: flex; flex-direction: column; gap: 12px; margin-top: 8px;
}
.gs-factor-item { display: flex; align-items: flex-start; gap: 10px; }
.gs-dot { width: 9px; height: 9px; border-radius: 999px; margin-top: 6px; flex-shrink: 0; }
.dot-danger { background: #DC2626; }
.dot-warn { background: #D97706; }
.dot-safe { background: #15803D; }
.gs-factor-title { font-size: 13.5px; font-weight: 700; color: #131C20; }
.gs-factor-desc { font-size: 13.5px; color: #475569; line-height: 1.5; }

.gs-bar-row { margin-bottom: 10px; }
.gs-bar-top { display: flex; justify-content: space-between; font-size: 12.5px; font-weight: 700; margin-bottom: 4px; }
.gs-bar-track { height: 10px; background: #EAF1F2; border-radius: 999px; overflow: hidden; }
.gs-bar-fill { height: 100%; border-radius: 999px; background: #0D5C63; }

.gs-callout-mint {
  background: #EFFAF7; border: 1px solid #CBEBE3; border-radius: 12px;
  padding: 10px 14px; font-size: 12.5px; font-weight: 600; color: #0D5C63; margin-top: 10px;
}
.gs-callout-lime {
  background: #F7FDE4; border: 1px solid #DFEEAA; border-radius: 12px;
  padding: 10px 14px; font-size: 12.5px; font-weight: 600; color: #365314; margin-top: 10px;
}
.gs-disclaimer { font-size: 11.5px; color: #647780; margin-top: 12px; }

div.stButton > button[kind="primary"] {
  background-color: #0D5C63 !important; color: #FFFFFF !important;
  border-radius: 12px !important; font-weight: 700 !important; border: none !important;
  padding: 0.55rem 1.2rem !important;
}
div.stButton > button[kind="primary"]:hover { background-color: #09484E !important; }
</style>
""",
    unsafe_allow_html=True,
)


# ==================== MODEL LOADING & CLINICAL LOGIC ====================
@st.cache_resource
def load_model_artifact() -> dict[str, Any]:
    loaded = joblib.load(MODEL_PATH)
    if isinstance(loaded, dict) and "model" in loaded:
        return loaded
    return {
        "model": loaded,
        "model_name": "XGBoost (Tuning)",
        "model_full_name": "XGBoost Classifier (Tuning: lr=0.1, depth=3, n_est=200)",
        "threshold": 0.5,
        "metrics": {
            "accuracy": 0.9232,
            "precision": 0.5395,
            "recall": 0.8827,
            "f1_score": 0.6696,
            "roc_auc": 0.9781,
            "pr_auc": 0.8851,
        },
    }


SMOKE_MAP = {
    "Tidak Pernah": "never",
    "Mantan Perokok": "former",
    "Aktif Merokok": "current",
    "Tidak Aktif": "not current",
    "Tidak Ada Info": "No Info",
}
SMOKE_REV = {v: k for k, v in SMOKE_MAP.items()}
SMOKE_REV["ever"] = "Pernah Merokok"


def bmi_category(bmi: float) -> tuple[str, str]:
    if bmi < 18.5:
        return "Underweight", "warn"
    if bmi < 25.0:
        return "Normal", "safe"
    if bmi < 30.0:
        return "Overweight", "warn"
    return "Obesitas", "danger"


def run_prediction(inp: dict[str, Any]) -> dict[str, Any]:
    art = load_model_artifact()
    model = art["model"]
    threshold = float(art.get("threshold", 0.5))

    row = pd.DataFrame([inp])
    prob = float(model.predict_proba(row)[0, 1])
    prob_pct = round(prob * 100.0, 1)
    pred = int(prob >= threshold)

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

    hba1c = float(inp["HbA1c_level"])
    glu = int(round(float(inp["blood_glucose_level"])))
    bmi = float(inp["bmi"])
    age = int(round(float(inp["age"])))
    hyp = int(inp["hypertension"])
    hd = int(inp["heart_disease"])
    smoke_code = str(inp["smoking_history"])
    smoke_id = SMOKE_REV.get(smoke_code, smoke_code)
    bmi_cat, bmi_tone = bmi_category(bmi)

    # 6 indicator rows
    hba_st, hba_tn = (
        ("Tinggi (Indikasi Diabetes)", "danger")
        if hba1c >= 6.5
        else (("Perlu Pantauan", "warn") if hba1c >= 5.7 else ("Normal", "safe"))
    )
    glu_st, glu_tn = (
        ("Tinggi", "danger")
        if glu >= 200
        else (("Normal-Tinggi", "warn") if glu >= 140 else (("Rendah (Hipoglikemia)", "warn") if glu < 70 else ("Normal", "safe")))
    )

    indicators = [
        {"name": "Kadar HbA1c", "target": "< 5.7%", "value": f"{hba1c:.1f}%", "status": hba_st, "tone": hba_tn},
        {"name": "Gula Darah (Blood Glucose)", "target": "70 – 139 mg/dL", "value": f"{glu} mg/dL", "status": glu_st, "tone": glu_tn},
        {"name": "BMI (Indeks Massa Tubuh)", "target": "18.5 – 24.9", "value": f"{bmi:.1f} kg/m²", "status": bmi_cat, "tone": bmi_tone},
        {"name": "Riwayat Hipertensi", "target": "Tidak", "value": "Ya" if hyp else "Tidak", "status": "Faktor Risiko" if hyp else "Aman", "tone": "warn" if hyp else "safe"},
        {"name": "Penyakit Jantung", "target": "Tidak", "value": "Ya" if hd else "Tidak", "status": "Faktor Risiko" if hd else "Aman", "tone": "danger" if hd else "safe"},
        {"name": "Riwayat Merokok", "target": "Tidak Pernah", "value": smoke_id, "status": "Aman" if smoke_code == "never" else ("Netral" if smoke_code == "No Info" else "Risiko Ringan"), "tone": "safe" if smoke_code == "never" else ("neutral" if smoke_code == "No Info" else "warn")},
    ]

    # Priority-ordered clinical factors (hospital Indonesian, zero ML jargon)
    factors: list[dict[str, Any]] = []
    if hba1c >= 6.5:
        factors.append({"title": f"Kadar HbA1c ({hba1c:.1f}%)", "score": int(np.clip(72 + (hba1c - 6.5) * 10, 74, 96)), "impact_label": "Perhatian Utama", "tone": "danger", "detail": f"Kadar HbA1c ({hba1c:.1f}%) berada di atas ambang normal (<5,7%) — menjadi perhatian klinis utama yang perlu evaluasi lanjutan."})
    elif hba1c >= 5.7:
        factors.append({"title": f"Kadar HbA1c ({hba1c:.1f}%)", "score": 56, "impact_label": "Perlu Pantauan", "tone": "warn", "detail": f"Kadar HbA1c ({hba1c:.1f}%) berada pada rentang pradiabetes (5,7–6,4%) — perlu pemantauan berkala."})
    else:
        factors.append({"title": f"Kadar HbA1c ({hba1c:.1f}%)", "score": 22, "impact_label": "Normal", "tone": "safe", "detail": f"Kadar HbA1c ({hba1c:.1f}%) berada dalam batas normal (<5,7%)."})

    if glu >= 200:
        factors.append({"title": f"Kadar Gula Darah ({glu} mg/dL)", "score": int(np.clip(70 + (glu - 200) * 0.25, 72, 94)), "impact_label": "Dampak Besar", "tone": "danger", "detail": f"Gula darah ({glu} mg/dL) tergolong tinggi (≥200 mg/dL) dan sangat memengaruhi peningkatan risiko."})
    elif glu >= 140:
        factors.append({"title": f"Kadar Gula Darah ({glu} mg/dL)", "score": 52, "impact_label": "Perlu Pantauan", "tone": "warn", "detail": f"Gula darah ({glu} mg/dL) berada di rentang waspada (140–199 mg/dL) — disarankan pemantauan rutin."})
    elif glu < 70:
        factors.append({"title": f"Kadar Gula Darah ({glu} mg/dL)", "score": 48, "impact_label": "Hipoglikemia", "tone": "warn", "detail": f"Kadar gula darah ({glu} mg/dL) berada di bawah batas normal (<70 mg/dL) — perlu perhatian medis."})
    else:
        factors.append({"title": f"Kadar Gula Darah ({glu} mg/dL)", "score": 20, "impact_label": "Normal", "tone": "safe", "detail": f"Kadar gula darah ({glu} mg/dL) masih dalam batas normal (<140 mg/dL)."})

    if bmi >= 25.0 or age >= 45:
        factors.append({"title": f"BMI {bmi_cat} ({bmi:.1f}) & Usia ({age} thn)", "score": int(np.clip(38 + max(bmi - 24, 0) * 2.2 + max(age - 40, 0) * 0.5, 40, 76)), "impact_label": "Dampak Sedang", "tone": "danger" if bmi >= 30 else "warn", "detail": f"BMI {bmi:.1f} ({bmi_cat}) dan usia {age} tahun memberi kontribusi tambahan terhadap risiko metabolik."})
    else:
        factors.append({"title": f"BMI {bmi_cat} ({bmi:.1f}) & Usia ({age} thn)", "score": 20, "impact_label": "Terkendali", "tone": "safe", "detail": f"BMI {bmi:.1f} ({bmi_cat}) dan profil usia {age} tahun mendukung tingkat risiko yang terkendali."})

    comorb = [x for x, flag in [("hipertensi", hyp), ("penyakit jantung", hd)] if flag]
    if comorb or smoke_code in ("current", "former", "ever"):
        c_txt = f"Adanya riwayat {' dan '.join(comorb)}" if comorb else f"Riwayat merokok ({smoke_id.lower()})"
        if comorb and smoke_code in ("current", "former", "ever"):
            c_txt += f" serta status {smoke_id.lower()}"
        factors.append({"title": "Komorbid & Gaya Hidup", "score": 52 if comorb else 36, "impact_label": "Faktor Pendukung", "tone": "danger" if hd else "warn", "detail": f"{c_txt} menjadi faktor pendukung yang perlu diwaspadai."})

    sev_rank = {"danger": 0, "warn": 1, "safe": 2}
    factors.sort(key=lambda x: sev_rank.get(x["tone"], 2))

    if risk_tier == "high":
        recos = [
            ("01", "Pemeriksaan Medis", "Lakukan uji laboratorium resmi (Gula Darah Puasa / Tes Toleransi Glukosa) dan konsultasikan hasil ini ke dokter."),
            ("02", "Kontrol Pola Makan", "Kurangi asupan gula tambahan dan karbohidrat sederhana, serta perbanyak konsumsi serat harian."),
            ("03", "Aktivitas Fisik", "Mulai olahraga intensitas ringan-sedang secara rutin (minimal 150 menit/minggu) untuk membantu menurunkan BMI."),
        ]
    elif risk_tier == "medium":
        recos = [
            ("01", "Pemeriksaan Medis", "Jadwalkan cek ulang HbA1c dan gula darah puasa dalam 1–3 bulan ke depan untuk memantau tren kadar gula."),
            ("02", "Kontrol Pola Makan", "Pilih makanan dengan indeks glikemik rendah, batasi minuman manis, dan jaga porsi karbohidrat seimbang."),
            ("03", "Aktivitas Fisik", "Lakukan jalan cepat, bersepeda, atau latihan kekuatan minimal 30 menit per hari sebanyak 5 hari seminggu."),
        ]
    else:
        recos = [
            ("01", "Pemeriksaan Medis", "Lakukan skrining kesehatan berkala setiap 6–12 bulan untuk memastikan indikator metabolik tetap optimal."),
            ("02", "Kontrol Pola Makan", "Pertahankan pola makan gizi seimbang kaya sayur, protein berkualitas, dan batasi konsumsi gula berlebih."),
            ("03", "Aktivitas Fisik", "Pertahankan rutinitas olahraga 150 menit/minggu serta tidur cukup untuk menjaga sensitivitas insulin."),
        ]

    wib = timezone(timedelta(hours=7))
    now = datetime.now(wib)
    m_short = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]
    m_full = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"]
    rec_id = f"GS-{now.year}-{int(now.timestamp() * 1000) % 90000 + 10000}"

    return {
        "id": rec_id,
        "timestamp": now.strftime("%Y-%m-%dT%H:%M:%S"),
        "dateShort": f"{now.day} {m_short[now.month - 1]} {now.year}",
        "dateTime": f"{now.day} {m_short[now.month - 1]} {now.year}, {now:%H:%M}",
        "dateFull": f"{now.day} {m_full[now.month - 1]} {now.year}, {now:%H:%M} WIB",
        "prediction": pred,
        "probability_pct": prob_pct,
        "risk_tier": risk_tier,
        "risk_badge": risk_badge,
        "short_status": short_status,
        "advice_pill": advice_pill,
        "summary": summary,
        "input": inp,
        "indicators": indicators,
        "factors": factors,
        "recommendations": recos,
    }


def render_gauge_svg(prob_pct: float, size: int = 160, dark_bg: bool = True) -> str:
    circ = 2 * 3.14159 * 72
    offset = circ * (1 - max(0.0, min(100.0, prob_pct)) / 100.0)
    track = "rgba(255,255,255,0.16)" if dark_bg else "#D8E7E9"
    arc = "#D9F93D" if dark_bg else "#0D5C63"
    txt_col = "#FFFFFF" if dark_bg else "#0D5C63"
    sub_col = "rgba(255,255,255,0.78)" if dark_bg else "#647780"
    return f"""
    <div style="position:relative;width:{size}px;height:{size}px;margin:0 auto;display:grid;place-items:center;">
      <svg viewBox="0 0 180 180" width="{size}" height="{size}" style="transform:rotate(-90deg);">
        <circle cx="90" cy="90" r="72" fill="none" stroke="{track}" stroke-width="14"/>
        <circle cx="90" cy="90" r="72" fill="none" stroke="{arc}" stroke-width="14"
                stroke-linecap="round" stroke-dasharray="{circ:.2f}" stroke-dashoffset="{offset:.2f}"/>
      </svg>
      <div style="position:absolute;text-align:center;">
        <div style="font-size:{int(size*0.21)}px;font-weight:800;color:{txt_col};line-height:1.1;">{prob_pct:.1f}%</div>
        <div style="font-size:11px;color:{sub_col};">Probabilitas Risiko</div>
      </div>
    </div>
    """


def build_printable_html_report(rec: dict[str, Any]) -> str:
    inp = rec["input"]
    g_id = "Laki-laki" if inp["gender"] == "Male" else "Perempuan"
    bmi_cat, _ = bmi_category(float(inp["bmi"]))
    smoke_id = SMOKE_REV.get(str(inp["smoking_history"]), str(inp["smoking_history"]))
    ind_rows = "".join(
        f"<tr><td><strong>{i['name']}</strong></td><td style='color:#0D5C63;font-weight:700;'>{i['value']}</td>"
        f"<td style='color:#647780;'>{i['target']}</td><td style='text-align:right;'>{i['status']}</td></tr>"
        for i in rec["indicators"]
    )
    fac_rows = "".join(
        f"<div style='border:1px solid #E2ECEE;border-radius:10px;padding:10px;'>"
        f"<strong>{f['title']}</strong> <span style='float:right;color:#0D5C63;font-weight:700;'>{f['impact_label']}</span>"
        f"<p style='margin:6px 0 0;font-size:12px;color:#475569;'>{f['detail']}</p></div>"
        for f in rec["factors"]
    )
    reco_rows = "".join(
        f"<div style='border:1px solid #E2ECEE;border-radius:10px;padding:10px;'>"
        f"<strong style='color:#0D5C63;'>{num} &bull; {t}</strong>"
        f"<p style='margin:6px 0 0;font-size:12px;color:#475569;'>{b}</p></div>"
        for num, t, b in rec["recommendations"]
    )
    return f"""<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8">
    <title>Laporan GlucoSense #{rec['id']}</title>
    <style>
      @page {{ size: A4 portrait; margin: 10mm; }}
      body {{ font-family: 'Segoe UI', Arial, sans-serif; color: #131C20; max-width: 794px; margin: 0 auto; padding: 20px; }}
      .head {{ display:flex; justify-content:space-between; border-bottom:3px solid #0D5C63; padding-bottom:10px; }}
      .bar {{ display:grid; grid-template-columns:repeat(4,1fr); gap:10px; background:#F6FAFA; border:1px solid #E2ECEE; border-radius:10px; padding:10px; margin:14px 0; font-size:12px; }}
      .sum {{ display:flex; gap:18px; align-items:center; border:1.5px solid #0D5C63; background:#F3FAFA; border-radius:12px; padding:14px; }}
      table {{ width:100%; border-collapse:collapse; font-size:12px; margin-top:8px; }}
      th, td {{ padding:7px 10px; border-bottom:1px solid #E2ECEE; text-align:left; }}
      th {{ background:#F4F8F9; color:#647780; }}
      .grid2 {{ display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:8px; }}
      .grid3 {{ display:grid; grid-template-columns:repeat(3,1fr); gap:10px; margin-top:8px; }}
      h3 {{ color:#0D5C63; font-size:14px; margin:16px 0 6px; }}
      .foot {{ margin-top:16px; background:#F6FAFA; border:1px solid #E2ECEE; border-radius:10px; padding:10px; font-size:11px; color:#647780; }}
    </style></head><body>
      <div class="head">
        <div><strong style="font-size:20px;color:#0D5C63;">GlucoSense</strong><div style="font-size:12px;color:#647780;">Laporan Hasil Skrining Risiko Diabetes Melitus</div></div>
        <div style="text-align:right;font-size:11.5px;color:#647780;"><strong>ID Laporan: #{rec['id']}</strong><br>Tanggal Cetak: {rec['dateFull']}</div>
      </div>
      <div class="bar">
        <div>Jenis Kelamin<br><strong>{g_id}</strong></div>
        <div>Usia<br><strong>{int(round(inp['age']))} Tahun</strong></div>
        <div>BMI<br><strong>{float(inp['bmi']):.1f} kg/m² ({bmi_cat})</strong></div>
        <div>Merokok<br><strong>{smoke_id}</strong></div>
      </div>
      <div class="sum">
        <div style="min-width:110px;text-align:center;"><strong style="font-size:28px;color:#0D5C63;">{rec['probability_pct']:.1f}%</strong><div style="font-size:11px;color:#647780;">Probabilitas</div></div>
        <div><strong style="color:#0D5C63;">{rec['risk_badge']}</strong><p style="margin:6px 0 0;font-size:12.5px;">{rec['summary']}</p></div>
      </div>
      <h3>1. Rincian Indikator Kesehatan</h3>
      <table><thead><tr><th>Parameter</th><th>Hasil Input</th><th>Nilai Rujukan</th><th style="text-align:right;">Status</th></tr></thead><tbody>{ind_rows}</tbody></table>
      <h3>2. Faktor Paling Memengaruhi Prediksi</h3>
      <div class="grid2">{fac_rows}</div>
      <h3>3. Rekomendasi Langkah Selanjutnya</h3>
      <div class="grid3">{reco_rows}</div>
      <div class="foot"><strong>PERHATIAN:</strong> Hasil ini merupakan skrining awal berbasis sistem pendukung keputusan klinis (GlucoSense) dan <strong>BUKAN</strong> merupakan pengganti diagnosis dokter.</div>
      <script>window.onload = () => window.print();</script>
    </body></html>"""


# ==================== SESSION STATE INIT ====================
if "page" not in st.session_state:
    st.session_state.page = "Home"
if "history" not in st.session_state:
    loaded_db = []
    if is_db_configured():
        try:
            loaded_db = list_screening_records(limit=200)
        except Exception:
            loaded_db = []
    st.session_state.history = loaded_db
if "active_result" not in st.session_state:
    st.session_state.active_result = st.session_state.history[0] if st.session_state.history else None


# ==================== SIDEBAR NAVIGATION ====================
with st.sidebar:
    st.markdown(
        """
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:18px;">
          <div style="width:40px;height:40px;border-radius:999px;background:#0D5C63;display:grid;place-items:center;color:#D9F93D;font-weight:800;font-size:18px;">💧</div>
          <div>
            <div style="font-size:17px;font-weight:800;color:#0D5C63;line-height:1.1;">GlucoSense</div>
            <div style="font-size:11px;color:#647780;">Skrining Risiko Diabetes</div>
          </div>
        </div>
        """,
        unsafe_allow_html=True,
    )
    pages = ["Home", "Prediksi Risiko", "Analitik Faktor Risiko", "Riwayat Skrining"]
    chosen = st.radio(
        "Navigasi",
        pages,
        index=pages.index(st.session_state.page),
        label_visibility="collapsed",
    )
    if chosen != st.session_state.page:
        st.session_state.page = chosen
        st.rerun()

    st.divider()
    with st.expander("ℹ️ Tentang Model & CRISP-DM"):
        art = load_model_artifact()
        m = art.get("metrics", {})
        st.caption(
            f"**Model:** {art.get('model_name', 'XGBoost (Tuning)')}\n\n"
            f"- Accuracy: **{m.get('accuracy', 0.9232)*100:.2f}%**\n"
            f"- Recall (Diabetes): **{m.get('recall', 0.8827)*100:.2f}%**\n"
            f"- F1-Score: **{m.get('f1_score', 0.6696):.4f}**\n"
            f"- ROC-AUC: **{m.get('roc_auc', 0.9781):.4f}**\n"
            f"- PR-AUC: **{m.get('pr_auc', 0.8851):.4f}**\n\n"
            "*Alat bantu skrining awal, bukan pengganti diagnosis dokter.*"
        )


# ==================== PAGE 00: HOME ====================
if st.session_state.page == "Home":
    st.markdown(
        """
        <div class="gs-title-row">
          <h1 class="gs-title">SELAMAT DATANG DI</h1>
          <span class="gs-lime-pill">GLUCOSENSE</span>
        </div>
        <div class="gs-sub">Pantau risiko diabetes lebih awal berdasarkan indikator gula darah, HbA1c, dan gaya hidup Anda.</div>
        <div class="gs-hero">
          <span class="gs-hero-badge">SKRINING CEPAT</span>
          <h2>Cek Risiko Diabetes Anda dalam Hitungan Detik</h2>
          <p>Masukkan kadar gula darah, HbA1c, BMI, dan riwayat kesehatan untuk mendapatkan analisis indikasi risiko serta rekomendasi langkah selanjutnya.</p>
        </div>
        """,
        unsafe_allow_html=True,
    )
    if st.button("Mulai Cek Risiko Sekarang →", type="primary"):
        st.session_state.page = "Prediksi Risiko"
        st.rerun()

    c1, c2 = st.columns([1.35, 1], gap="medium")
    with c1:
        st.markdown(
            """
            <div class="gs-card">
              <h3>Panduan Cepat Batas Sehat</h3>
              <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;">
                <div class="gs-guide-box">
                  <div class="gs-guide-lbl">HbA1c Normal</div>
                  <div class="gs-guide-val">&lt; 5.7%</div>
                  <div class="gs-guide-sub">Rata-rata gula 2–3 bulan</div>
                </div>
                <div class="gs-guide-box gs-guide-lime">
                  <div class="gs-guide-lbl">Gula Darah</div>
                  <div class="gs-guide-val">&lt; 140 mg/dL</div>
                  <div class="gs-guide-sub">Kadar glukosa sewaktu</div>
                </div>
                <div class="gs-guide-box">
                  <div class="gs-guide-lbl">BMI Ideal</div>
                  <div class="gs-guide-val">18.5 – 24.9</div>
                  <div class="gs-guide-sub">Indeks Massa Tubuh</div>
                </div>
              </div>
            </div>
            """,
            unsafe_allow_html=True,
        )
    with c2:
        latest = st.session_state.history[0] if st.session_state.history else None
        if latest:
            inp = latest["input"]
            g_id = "Laki-laki" if inp["gender"] == "Male" else "Perempuan"
            pill_cls = f"pill-{latest['risk_tier']}"
            st.markdown(
                f"""
                <div class="gs-card">
                  <h3>Hasil Skrining Terakhir</h3>
                  <div style="background:#F4F9F9;border:1px solid #E2ECEE;border-radius:12px;padding:14px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                      <span class="gs-pill {pill_cls}">{latest['short_status'].upper()}</span>
                      <span style="font-size:12px;color:#647780;"><strong>{g_id}</strong> &bull; {int(round(inp['age']))} Thn</span>
                    </div>
                    <div style="font-size:13px;font-weight:700;color:#0D5C63;">
                      HbA1c {float(inp['HbA1c_level']):.1f}% &nbsp;|&nbsp; Glukosa {int(round(inp['blood_glucose_level']))} mg/dL &nbsp;|&nbsp; BMI {float(inp['bmi']):.1f}
                    </div>
                  </div>
                </div>
                """,
                unsafe_allow_html=True,
            )
        else:
            st.markdown(
                """
                <div class="gs-card">
                  <h3>Hasil Skrining Terakhir</h3>
                  <div style="color:#647780;font-size:13px;padding:12px 0;">
                    Belum ada riwayat skrining tersimpan. Klik <strong>Mulai Cek Risiko Sekarang</strong> untuk mencoba prediksi pertama Anda.
                  </div>
                </div>
                """,
                unsafe_allow_html=True,
            )


# ==================== PAGE 01: PREDIKSI RISIKO & HASIL ====================
elif st.session_state.page == "Prediksi Risiko":
    st.markdown(
        """
        <div class="gs-title-row">
          <h1 class="gs-title">PREDIKSI RISIKO</h1>
          <span class="gs-lime-pill">DIABETES &amp; GULA DARAH</span>
        </div>
        <div class="gs-sub">Masukkan kadar gula darah, HbA1c, BMI, dan riwayat kesehatan untuk mengetahui status risiko diabetes.</div>
        """,
        unsafe_allow_html=True,
    )

    col_form, col_prev = st.columns([1.45, 1], gap="large")
    with col_form:
        st.markdown("#### 1. Indikator Utama (Gula Darah & Fisik)")
        glucose = st.slider("Kadar Gula Darah (mg/dL)", min_value=40, max_value=300, value=140, step=1)
        c_hba, c_bmi = st.columns(2)
        with c_hba:
            hba1c = st.slider("Kadar HbA1c (%)", min_value=3.5, max_value=9.0, value=6.6, step=0.1)
        with c_bmi:
            bmi = st.number_input("BMI (kg/m²)", min_value=10.0, max_value=95.0, value=27.3, step=0.1)

        st.markdown("#### 2. Profil & Riwayat Kesehatan")
        c_age, c_gen = st.columns(2)
        with c_age:
            age = st.number_input("Usia (Tahun)", min_value=1, max_value=110, value=54, step=1)
        with c_gen:
            gender_ui = st.radio("Jenis Kelamin", ["Perempuan", "Laki-laki"], horizontal=True)

        c_hyp, c_hd = st.columns(2)
        with c_hyp:
            hyp_ui = st.radio("Riwayat Hipertensi", ["Tidak", "Ya"], horizontal=True)
        with c_hd:
            hd_ui = st.radio("Penyakit Jantung", ["Tidak", "Ya"], horizontal=True)

        smoke_ui = st.selectbox("Riwayat Merokok", list(SMOKE_MAP.keys()), index=0)

        payload = {
            "gender": "Male" if gender_ui == "Laki-laki" else "Female",
            "age": float(age),
            "hypertension": 1 if hyp_ui == "Ya" else 0,
            "heart_disease": 1 if hd_ui == "Ya" else 0,
            "smoking_history": SMOKE_MAP[smoke_ui],
            "bmi": float(bmi),
            "HbA1c_level": float(hba1c),
            "blood_glucose_level": float(glucose),
        }

        live_res = run_prediction(payload)

        if st.button("Prediksi & Simpan ke Riwayat →", type="primary", use_container_width=True):
            st.session_state.history.insert(0, live_res)
            st.session_state.active_result = live_res
            if is_db_configured():
                try:
                    save_screening_record(live_res)
                except Exception:
                    pass
            st.success(f"Hasil skrining tersimpan (#{live_res['id']})! Lihat rincian lengkap di bawah.")

    with col_prev:
        pill_bg = "#FEE2E2;color:#DC2626" if live_res["risk_tier"] == "high" else "#D9F93D;color:#131C20"
        st.markdown(
            f"""
            <div style="background:linear-gradient(145deg,#0D5C63,#09454B);border-radius:20px;padding:22px;color:#FFF;text-align:center;margin-bottom:14px;">
              <div style="display:inline-block;background:rgba(255,255,255,0.12);color:#D9F93D;font-size:11px;font-weight:700;padding:4px 12px;border-radius:999px;margin-bottom:10px;">HASIL PREDIKSI</div>
              {render_gauge_svg(live_res['probability_pct'], size=156, dark_bg=True)}
              <div style="margin-top:12px;"><span style="background:{pill_bg};font-size:12px;font-weight:800;padding:7px 16px;border-radius:999px;display:inline-block;">{live_res['risk_badge']}</span></div>
              <p style="font-size:12.5px;color:rgba(255,255,255,0.88);margin:10px 0 0;">{live_res['summary']}</p>
            </div>
            """,
            unsafe_allow_html=True,
        )

        fac_html = "".join(
            f"""<div class="gs-factor-item">
                  <span class="gs-dot dot-{f['tone']}"></span>
                  <div>
                    <div class="gs-factor-title">{f['title']}</div>
                    <div class="gs-factor-desc">{f['detail']}</div>
                  </div>
                </div>"""
            for f in live_res["factors"]
        )
        st.markdown(
            f"""
            <div class="gs-card">
              <h3>Faktor Paling Berpengaruh</h3>
              <div class="gs-factor-list">{fac_html}</div>
              <div class="gs-disclaimer">*Hasil ini merupakan skrining awal berbasis sistem pendukung keputusan klinis dan bukan pengganti diagnosis dokter.</div>
            </div>
            """,
            unsafe_allow_html=True,
        )

    # Full Clinical Breakdown & Printable A4 Report Download (01B + 01C)
    st.divider()
    st.markdown("### Rincian Indikator Kesehatan & Rekomendasi Langkah Selanjutnya")
    d1, d2 = st.columns([1.15, 1], gap="medium")
    with d1:
        df_ind = pd.DataFrame(
            [{"Parameter": i["name"], "Hasil Input": i["value"], "Target Normal": i["target"], "Status": i["status"]} for i in live_res["indicators"]]
        )
        st.dataframe(df_ind, use_container_width=True, hide_index=True)
    with d2:
        for num, title, body in live_res["recommendations"]:
            st.markdown(
                f"""<div class="gs-card" style="padding:14px 16px;margin-bottom:10px;">
                    <strong style="color:#0D5C63;">{num} &bull; {title}</strong>
                    <div style="font-size:13px;color:#475569;margin-top:4px;">{body}</div>
                </div>""",
                unsafe_allow_html=True,
            )

    html_report = build_printable_html_report(live_res)
    st.download_button(
        label="📄 Unduh Laporan Cetak A4 (HTML → Print to PDF)",
        data=html_report.encode("utf-8"),
        file_name=f"Laporan_GlucoSense_{live_res['id']}.html",
        mime="text/html",
    )


# ==================== PAGE 02: ANALITIK FAKTOR RISIKO ====================
elif st.session_state.page == "Analitik Faktor Risiko":
    st.markdown(
        """
        <div class="gs-title-row">
          <h1 class="gs-title">ANALITIK FAKTOR RISIKO</h1>
          <span class="gs-lime-pill">GLUCOSENSE</span>
        </div>
        <div class="gs-sub">Pemetaan pengaruh indikator kesehatan, komorbid, dan gaya hidup terhadap risiko diabetes melitus dari 100.000 catatan pasien.</div>
        """,
        unsafe_allow_html=True,
    )

    k1, k2, k3, k4 = st.columns(4)
    k1.metric("Pemicu Klinis #1", "HbA1c & Glukosa", "Dominan")
    k2.metric("Komorbid Tertinggi", "32,14%", "Penyakit Jantung")
    k3.metric("Usia Risiko Puncak", "19,90%", "60–74 th (41× vs <18)")
    k4.metric("Pengaruh Gaya Hidup", "17,00%", "Mantan Perokok")

    a1, a2 = st.columns([1.2, 1], gap="medium")
    with a1:
        st.markdown('<div class="gs-card"><h3>Tingkat Pengaruh Indikator terhadap Diabetes</h3>', unsafe_allow_html=True)
        mode1 = st.radio("Mode", ["Korelasi / Asosiasi", "Odds Ratio"], horizontal=True, label_visibility="collapsed")
        c1_data = [
            ("Glukosa Darah", 0.420, 5.24, "OR 5,24×"),
            ("Kadar HbA1c", 0.401, 13.29, "OR 13,29×"),
            ("Usia", 0.258, 3.05, "OR 3,05×"),
            ("Indeks Massa Tubuh (BMI)", 0.214, 2.00, "OR 2,00×"),
            ("Riwayat Hipertensi", 0.198, 1.92, "OR 1,92×"),
            ("Penyakit Jantung", 0.172, 1.97, "OR 1,97×"),
            ("Riwayat Merokok", 0.140, 1.10, "OR 1,10×"),
            ("Jenis Kelamin", 0.038, 0.80, "—"),
        ]
        max_v = 0.48 if mode1 == "Korelasi / Asosiasi" else 14.5
        bars_html = ""
        for lbl, corr, orv, ort in c1_data:
            w = min(100, int(((corr if mode1 == "Korelasi / Asosiasi" else orv) / max_v) * 100))
            val_txt = f"{corr:.3f}".replace(".", ",") + f" &nbsp;({ort})"
            bars_html += f"""<div class="gs-bar-row"><div class="gs-bar-top"><span>{lbl}</span><span style="color:#0D5C63;">{val_txt}</span></div><div class="gs-bar-track"><div class="gs-bar-fill" style="width:{w}%"></div></div></div>"""
        st.markdown(bars_html + '<div class="gs-callout-mint">Kadar HbA1c dan glukosa darah merupakan dua indikator paling dominan dalam membedakan risiko diabetes.</div></div>', unsafe_allow_html=True)

    with a2:
        st.markdown(
            """
            <div class="gs-card">
              <h3>Profil Rata-Rata: Sehat vs Diabetes</h3>
              <div class="gs-bar-row"><div class="gs-bar-top"><span>Kadar HbA1c</span><span style="color:#365314;">Selisih +1,53%</span></div><div style="font-size:12px;color:#647780;">Sehat: <strong>5,40%</strong> &nbsp;|&nbsp; Diabetes: <strong style="color:#0D5C63;">6,93%</strong></div></div>
              <div class="gs-bar-row"><div class="gs-bar-top"><span>Glukosa Darah</span><span style="color:#365314;">Selisih +61,2 mg/dL</span></div><div style="font-size:12px;color:#647780;">Sehat: <strong>132,85 mg/dL</strong> &nbsp;|&nbsp; Diabetes: <strong style="color:#0D5C63;">194,09 mg/dL</strong></div></div>
              <div class="gs-bar-row"><div class="gs-bar-top"><span>Usia Rata-rata</span><span style="color:#365314;">Selisih +20,8 th</span></div><div style="font-size:12px;color:#647780;">Sehat: <strong>40,12 tahun</strong> &nbsp;|&nbsp; Diabetes: <strong style="color:#0D5C63;">60,95 tahun</strong></div></div>
              <div class="gs-bar-row"><div class="gs-bar-top"><span>BMI Rata-rata</span><span style="color:#365314;">Selisih +5,1 kg/m²</span></div><div style="font-size:12px;color:#647780;">Sehat: <strong>26,89 kg/m²</strong> &nbsp;|&nbsp; Diabetes: <strong style="color:#0D5C63;">31,99 kg/m²</strong></div></div>
            </div>
            """,
            unsafe_allow_html=True,
        )

    b1, b2 = st.columns(2, gap="medium")
    with b1:
        st.markdown("#### Lonjakan Risiko Berdasarkan Usia & BMI")
        mode3 = st.radio("Kelompok", ["Kelompok Usia", "Kuartil BMI"], horizontal=True, label_visibility="collapsed")
        if mode3 == "Kelompok Usia":
            df_v = pd.DataFrame({"Kelompok": ["<18 th", "18–29 th", "30–44 th", "45–59 th", "60–74 th", "75–80 th"], "Risiko (%)": [0.48, 1.26, 4.17, 10.92, 19.90, 19.30]}).set_index("Kelompok")
        else:
            df_v = pd.DataFrame({"Kelompok": ["Q1 (<23.6)", "Q2 (23.6–27.3)", "Q3 (27.3–29.6)", "Q4 Obesitas"], "Risiko (%)": [2.38, 6.34, 9.96, 17.67]}).set_index("Kelompok")
        st.bar_chart(df_v, color="#0D5C63")
        st.markdown('<div class="gs-callout-lime">Risiko diabetes melonjak tajam mulai usia ≥ 45 tahun dan pada kelompok BMI kuartil tertinggi (7,4× lipat dibanding Q1).</div>', unsafe_allow_html=True)

    with b2:
        st.markdown("#### Pengaruh Komorbid & Gaya Hidup (Merokok)")
        c4_data = [
            ("Penyakit Jantung (Ya)", 32.14),
            ("Hipertensi (Ya)", 27.90),
            ("Mantan Perokok (former)", 17.00),
            ("Pernah Merokok (ever)", 11.79),
            ("Berhenti (not current)", 10.70),
            ("Perokok Aktif (current)", 10.21),
            ("Tidak Pernah (never)", 9.53),
            ("Tanpa Info (No Info)", 4.06),
        ]
        bars4 = "".join(
            f"""<div class="gs-bar-row"><div class="gs-bar-top"><span>{lbl}</span><span style="color:#0D5C63;">{pct:.2f}%</span></div><div class="gs-bar-track"><div class="gs-bar-fill" style="width:{int(pct/36*100)}%"></div></div></div>"""
            for lbl, pct in c4_data
        )
        st.markdown(f'<div class="gs-card">{bars4}<div class="gs-callout-mint">Pasien dengan penyakit jantung atau hipertensi memiliki risiko diabetes ~4× lebih tinggi dibanding tanpa komorbid.</div></div>', unsafe_allow_html=True)


# ==================== PAGE 03: RIWAYAT SKRINING ====================
elif st.session_state.page == "Riwayat Skrining":
    st.markdown(
        """
        <div class="gs-title-row">
          <h1 class="gs-title">RIWAYAT SKRINING</h1>
          <span class="gs-lime-pill">GLUCOSENSE</span>
        </div>
        <div class="gs-sub">Pantau catatan hasil pengecekan sebelumnya, filter berdasarkan status risiko, dan unduh laporan atau CSV.</div>
        """,
        unsafe_allow_html=True,
    )

    recs = st.session_state.history
    total = len(recs)
    high_cnt = sum(1 for r in recs if r["risk_tier"] == "high")
    avg_hba = f"{np.mean([float(r['input']['HbA1c_level']) for r in recs]):.1f}%" if total else "—"
    avg_glu = f"{int(round(np.mean([float(r['input']['blood_glucose_level']) for r in recs])))} mg/dL" if total else "—"

    m1, m2, m3, m4 = st.columns(4)
    m1.metric("Total Pengecekan", total)
    m2.metric("Risiko Tinggi", high_cnt)
    m3.metric("Rata-rata HbA1c", avg_hba)
    m4.metric("Rata-rata Gula Darah", avg_glu)

    f1, f2 = st.columns([2, 1])
    with f1:
        status_filter = st.radio("Filter Status", ["Semua", "Risiko Tinggi", "Risiko Sedang", "Risiko Rendah"], horizontal=True, label_visibility="collapsed")
    with f2:
        if total > 0:
            buf = io.StringIO()
            writer = csv.writer(buf)
            writer.writerow(["ID", "Tanggal", "Gender", "Usia", "HbA1c", "Gula Darah", "BMI", "Probabilitas (%)", "Status"])
            for r in recs:
                i = r["input"]
                writer.writerow([r["id"], r["dateTime"], i["gender"], i["age"], i["HbA1c_level"], i["blood_glucose_level"], i["bmi"], r["probability_pct"], r["short_status"]])
            st.download_button("⬇ Ekspor CSV", buf.getvalue().encode("utf-8"), file_name="glucosense_riwayat_skrining.csv", mime="text/csv", use_container_width=True)

    tier_map = {"Risiko Tinggi": "high", "Risiko Sedang": "medium", "Risiko Rendah": "low"}
    filtered = [r for r in recs if status_filter == "Semua" or r["risk_tier"] == tier_map[status_filter]]

    if not filtered:
        st.info("Belum ada data riwayat yang cocok. Silakan lakukan prediksi di menu **Prediksi Risiko**.")
    else:
        rows_tbl = [
            {
                "ID": r["id"],
                "Tanggal": r["dateTime"],
                "Profil": f"{'Laki-laki' if r['input']['gender']=='Male' else 'Perempuan'}, {int(round(r['input']['age']))} thn",
                "HbA1c": f"{float(r['input']['HbA1c_level']):.1f}%",
                "Gula Darah": f"{int(round(r['input']['blood_glucose_level']))} mg/dL",
                "BMI": f"{float(r['input']['bmi']):.1f}",
                "Status Prediksi": r["short_status"],
            }
            for r in filtered
        ]
        st.dataframe(pd.DataFrame(rows_tbl), use_container_width=True, hide_index=True)

        sel_id = st.selectbox("Pilih ID untuk lihat detail & unduh laporan PDF/HTML:", [r["id"] for r in filtered])
        sel_rec = next(r for r in filtered if r["id"] == sel_id)
        st.download_button(
            label=f"📄 Unduh Laporan Ringkas (#{sel_rec['id']})",
            data=build_printable_html_report(sel_rec).encode("utf-8"),
            file_name=f"Laporan_GlucoSense_{sel_rec['id']}.html",
            mime="text/html",
        )
