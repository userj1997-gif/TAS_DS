"""GlucoSense — Streamlit Cloud Launcher rendering the 1:1 GlucoSense Web UI
powered directly by models/glucosense_grand_champion.joblib (XGBoost Tuning) + optional TiDB Cloud.
"""

from __future__ import annotations

import json
import math
import os
import sys
from pathlib import Path
from typing import Any

import joblib
import streamlit as st
import streamlit.components.v1 as components

ROOT_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = ROOT_DIR / "public"
MODEL_PATH = ROOT_DIR / "models" / "glucosense_grand_champion.joblib"
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

# Bridge Streamlit Cloud secrets to environment variables for api/db.py (TiDB Cloud)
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


st.set_page_config(
    page_title="GlucoSense — Skrining Risiko Diabetes Melitus",
    page_icon="💧",
    layout="wide",
    initial_sidebar_state="collapsed",
)

# Hide all Streamlit chrome so the embedded GlucoSense UI fills 100% of the viewport cleanly
st.markdown(
    """
<style>
  #MainMenu, header, footer, [data-testid="stHeader"], [data-testid="stToolbar"],
  [data-testid="stSidebar"], [data-testid="collapsedControl"] {
    display: none !important;
  }
  .stApp, .main, .block-container {
    margin: 0 !important;
    padding: 0 !important;
    max-width: 100vw !important;
    width: 100vw !important;
    height: 100vh !important;
    overflow: hidden !important;
    background: #F4F7F8 !important;
  }
  iframe {
    position: fixed !important;
    inset: 0 !important;
    width: 100vw !important;
    height: 100vh !important;
    border: none !important;
    display: block !important;
  }
</style>
""",
    unsafe_allow_html=True,
)


@st.cache_resource
def export_joblib_bundle(model_mtime: float, model_size: int) -> dict[str, Any]:
    """Load glucosense_grand_champion.joblib and export exact XGBoost trees + scaler + OHE."""
    loaded = joblib.load(MODEL_PATH)
    if isinstance(loaded, dict) and "model" in loaded:
        art = loaded
    else:
        art = {
            "model": loaded,
            "model_name": "XGBoost (Hyper Tuning)",
            "model_full_name": "XGBoost Classifier (Hyper Tuning: lr=0.05, depth=6, n_est=150, sub=0.75, col=0.7, mcw=5, lam=2.0, thr=0.5581)",
            "threshold": 0.5581,
            "metrics": {
                "accuracy": 0.9374,
                "precision": 0.6024,
                "recall": 0.8550,
                "f1_score": 0.7068,
                "roc_auc": 0.9780,
                "pr_auc": 0.8849,
            },
        }

    model = art["model"]
    pre = model.named_steps["preprocessor"]
    clf = model.named_steps["classifier"]
    num_pipe = pre.named_transformers_.get("numerik") or pre.named_transformers_["num"]
    cat_pipe = pre.named_transformers_.get("kategori") or pre.named_transformers_["cat"]
    scaler = num_pipe.named_steps["scaler"]
    ohe = cat_pipe.named_steps["onehot"]

    booster = clf.get_booster()
    cfg = json.loads(booster.save_config())
    base_score_raw = cfg["learner"]["learner_model_param"]["base_score"]
    base_score = float(str(base_score_raw).strip("[]"))
    base_margin = math.log(base_score / (1.0 - base_score))

    def _compact_tree(node: dict[str, Any]) -> Any:
        if "leaf" in node:
            return round(float(node["leaf"]), 6)
        f_idx = int(str(node["split"]).lstrip("f"))
        thresh = float(node["split_condition"])
        ch = {c["nodeid"]: c for c in node["children"]}
        return [
            f_idx,
            thresh,
            _compact_tree(ch[node["yes"]]),
            _compact_tree(ch[node["no"]]),
        ]

    trees = [_compact_tree(json.loads(t)) for t in booster.get_dump(dump_format="json")]

    return {
        "model_name": art.get("model_name", "XGBoost (Tuning)"),
        "model_full_name": art.get("model_full_name", "XGBoost Classifier (Tuning: lr=0.1, depth=3, n_est=200)"),
        "threshold": float(art.get("threshold", 0.5)),
        "metrics": art.get("metrics", {}),
        "scaler_mean": [float(v) for v in scaler.mean_],
        "scaler_scale": [float(v) for v in scaler.scale_],
        "ohe_categories": [[str(x) for x in cats] for cats in ohe.categories_],
        "base_margin": base_margin,
        "trees": trees,
    }


def _build_api_bridge_js(bundle: dict[str, Any], db_items: list[dict[str, Any]], db_ok: bool) -> str:
    bundle_json = json.dumps(bundle, separators=(",", ":"))
    db_json = json.dumps(db_items, ensure_ascii=False, separators=(",", ":"))
    db_flag = "true" if db_ok else "false"

    return f"""
<script>
(function() {{
  const MODEL = {bundle_json};
  const INITIAL_DB_ITEMS = {db_json};
  const DB_CONFIGURED = {db_flag};

  function evalTree(node, x) {{
    while (Array.isArray(node)) {{
      const v = Math.fround(x[node[0]]);
      const thresh = Math.fround(node[1]);
      node = v < thresh ? node[2] : node[3];
    }}
    return node;
  }}

  function predictProb(req) {{
    const nums = [Number(req.age), Number(req.bmi), Number(req.HbA1c_level), Number(req.blood_glucose_level)];
    const x = [];
    for (let i = 0; i < 4; i++) {{
      x.push((nums[i] - MODEL.scaler_mean[i]) / MODEL.scaler_scale[i]);
    }}
    x.push(Number(req.hypertension || 0));
    x.push(Number(req.heart_disease || 0));
    const catVals = [String(req.gender || "Female"), String(req.smoking_history || "never")];
    for (let c = 0; c < MODEL.ohe_categories.length; c++) {{
      const cats = MODEL.ohe_categories[c];
      for (let j = 0; j < cats.length; j++) {{
        x.push(catVals[c] === cats[j] ? 1.0 : 0.0);
      }}
    }}
    let margin = MODEL.base_margin;
    for (let t = 0; t < MODEL.trees.length; t++) {{
      margin += evalTree(MODEL.trees[t], x);
    }}
    return 1.0 / (1.0 + Math.exp(-margin));
  }}

  function buildPredictionResponse(req) {{
    const t0 = performance.now();
    const prob = predictProb(req);
    const prob_pct = Math.round(prob * 1000) / 10;
    const thr_pct = Math.round(MODEL.threshold * 1000) / 10;
    const prediction = prob >= MODEL.threshold ? 1 : 0;

    let risk_tier, risk_badge, short_status, advice_pill, summary;
    if (prob_pct >= thr_pct) {{
      risk_tier = "high";
      risk_badge = "TERINDIKASI DIABETES — RISIKO TINGGI";
      short_status = `Risiko Tinggi (${{prob_pct.toFixed(1)}}%)`;
      advice_pill = "Saran: Segera Konsultasi Dokter";
      summary = "Profil klinis menunjukkan indikasi kuat risiko Diabetes Melitus yang dipicu oleh lonjakan kadar HbA1c, gula darah tinggi, atau kombinasi faktor risiko metabolik.";
    }} else if (prob_pct >= 25.0) {{
      risk_tier = "medium";
      risk_badge = "WASPADA — RISIKO SEDANG (PRADIABETES)";
      short_status = `Risiko Sedang (${{prob_pct.toFixed(1)}}%)`;
      advice_pill = "Saran: Pantau Berkala & Cek Lab";
      summary = "Profil klinis menunjukkan indikasi risiko sedang yang berada di zona kewaspadaan. Perbaikan pola makan, aktivitas fisik, dan pemantauan gula darah berkala sangat disarankan.";
    }} else {{
      risk_tier = "low";
      risk_badge = "TIDAK DIABETES — RISIKO RENDAH";
      short_status = `Risiko Rendah (${{prob_pct.toFixed(1)}}%)`;
      advice_pill = "Saran: Pertahankan Gaya Hidup Sehat";
      summary = `Profil klinis saat ini berada di bawah ambang risiko diabetes (${{thr_pct.toFixed(1)}}%). Pertahankan pola makan seimbang, berat badan ideal, dan pemeriksaan kesehatan rutin.`;
    }}

    const hba1c = Number(req.HbA1c_level);
    const glu = Math.round(Number(req.blood_glucose_level));
    const bmi = Number(req.bmi);
    const age = Math.round(Number(req.age));
    const hyp = Number(req.hypertension) === 1 ? 1 : 0;
    const hd = Number(req.heart_disease) === 1 ? 1 : 0;
    const smokeCode = String(req.smoking_history || "never");
    const smokeMap = {{
      never: ["Tidak Pernah", "Aman", "safe"],
      former: ["Mantan Perokok", "Risiko Ringan", "warn"],
      current: ["Aktif Merokok", "Faktor Risiko", "warn"],
      "not current": ["Tidak Aktif", "Risiko Ringan", "warn"],
      ever: ["Pernah Merokok", "Risiko Ringan", "warn"],
      "No Info": ["Tidak Ada Info", "Netral", "neutral"],
    }};
    const [smokeId, smokeSt, smokeTn] = smokeMap[smokeCode] || [smokeCode, "Netral", "neutral"];
    const bmiCat = bmi < 18.5 ? "Underweight" : bmi < 25 ? "Normal" : bmi < 30 ? "Overweight" : "Obesitas";
    const bmiTn = bmi < 18.5 ? "warn" : bmi < 25 ? "safe" : bmi < 30 ? "warn" : (risk_tier === "high" ? "danger" : "warn");

    const hbaSt = hba1c >= 6.5 ? "Tinggi (Indikasi Diabetes)" : hba1c >= 5.7 ? "Perlu Pantauan" : "Normal";
    const hbaTn = hba1c >= 6.5 ? "danger" : hba1c >= 5.7 ? "warn" : "safe";
    const gluSt = glu >= 200 ? "Tinggi" : glu >= 140 ? "Normal-Tinggi" : glu < 70 ? "Rendah (Hipoglikemia)" : "Normal";
    const gluTn = glu >= 200 ? "danger" : (glu >= 140 || glu < 70) ? "warn" : "safe";

    const indicators = [
      {{ key: "hba1c", name: "Kadar HbA1c", target: "< 5.7%", value: `${{hba1c.toFixed(1)}}%`, status: hbaSt, tone: hbaTn }},
      {{ key: "glucose", name: "Gula Darah (Blood Glucose)", target: "70 – 139 mg/dL", value: `${{glu}} mg/dL`, status: gluSt, tone: gluTn }},
      {{ key: "bmi", name: "BMI (Indeks Massa Tubuh)", target: "18.5 – 24.9", value: `${{bmi.toFixed(1)}} kg/m²`, status: bmiCat, tone: bmiTn }},
      {{ key: "hypertension", name: "Riwayat Hipertensi", target: "Tidak", value: hyp ? "Ya" : "Tidak", status: hyp ? "Faktor Risiko" : "Aman", tone: hyp ? "warn" : "safe" }},
      {{ key: "heart_disease", name: "Penyakit Jantung", target: "Tidak", value: hd ? "Ya" : "Tidak", status: hd ? "Faktor Risiko" : "Aman", tone: hd ? "danger" : "safe" }},
      {{ key: "smoking", name: "Riwayat Merokok", target: "Tidak Pernah", value: smokeId, status: smokeSt, tone: smokeTn }},
    ];

    const factors = [];
    if (hba1c >= 6.5) {{
      factors.push({{ title: `Kadar HbA1c (${{hba1c.toFixed(1)}}%)`, score: Math.min(96, Math.max(74, Math.round(72 + (hba1c - 6.5) * 10))), impact_label: "Perhatian Utama", tone: "danger", detail: `Kadar HbA1c (${{hba1c.toFixed(1)}}%) berada di atas ambang normal (<5,7%) — menjadi perhatian klinis utama yang perlu evaluasi lanjutan.` }});
    }} else if (hba1c >= 5.7) {{
      factors.push({{ title: `Kadar HbA1c (${{hba1c.toFixed(1)}}%)`, score: 56, impact_label: "Perlu Pantauan", tone: "warn", detail: `Kadar HbA1c (${{hba1c.toFixed(1)}}%) berada pada rentang pradiabetes (5,7–6,4%) — perlu pemantauan berkala.` }});
    }} else {{
      factors.push({{ title: `Kadar HbA1c (${{hba1c.toFixed(1)}}%)`, score: 22, impact_label: "Normal", tone: "safe", detail: `Kadar HbA1c (${{hba1c.toFixed(1)}}%) berada dalam batas normal (<5,7%).` }});
    }}

    if (glu >= 200) {{
      factors.push({{ title: `Kadar Gula Darah (${{glu}} mg/dL)`, score: Math.min(94, Math.max(72, Math.round(70 + (glu - 200) * 0.25))), impact_label: "Dampak Besar", tone: "danger", detail: `Gula darah (${{glu}} mg/dL) tergolong tinggi (≥200 mg/dL) dan sangat memengaruhi peningkatan risiko.` }});
    }} else if (glu >= 140) {{
      factors.push({{ title: `Kadar Gula Darah (${{glu}} mg/dL)`, score: 52, impact_label: "Perlu Pantauan", tone: "warn", detail: `Gula darah (${{glu}} mg/dL) berada di rentang waspada (140–199 mg/dL) — disarankan pemantauan rutin.` }});
    }} else if (glu < 70) {{
      factors.push({{ title: `Kadar Gula Darah (${{glu}} mg/dL)`, score: 48, impact_label: "Hipoglikemia", tone: "warn", detail: `Kadar gula darah (${{glu}} mg/dL) berada di bawah batas normal (<70 mg/dL) — perlu perhatian medis.` }});
    }} else {{
      factors.push({{ title: `Kadar Gula Darah (${{glu}} mg/dL)`, score: 20, impact_label: "Normal", tone: "safe", detail: `Kadar gula darah (${{glu}} mg/dL) masih dalam batas normal (<140 mg/dL).` }});
    }}

    if (bmi >= 25.0 || age >= 45) {{
      factors.push({{ title: `BMI ${{bmiCat}} (${{bmi.toFixed(1)}}) & Usia (${{age}} thn)`, score: Math.min(76, Math.max(40, Math.round(38 + Math.max(bmi - 24, 0) * 2.2 + Math.max(age - 40, 0) * 0.5))), impact_label: "Dampak Sedang", tone: bmi >= 30 ? "danger" : "warn", detail: `BMI ${{bmi.toFixed(1)}} (${{bmiCat}}) dan usia ${{age}} tahun memberi kontribusi tambahan terhadap risiko metabolik.` }});
    }} else {{
      factors.push({{ title: `BMI ${{bmiCat}} (${{bmi.toFixed(1)}}) & Usia (${{age}} thn)`, score: 20, impact_label: "Terkendali", tone: "safe", detail: `BMI ${{bmi.toFixed(1)}} (${{bmiCat}}) dan profil usia ${{age}} tahun mendukung tingkat risiko yang terkendali.` }});
    }}

    const comorb = [];
    if (hyp) comorb.push("hipertensi");
    if (hd) comorb.push("penyakit jantung");
    const hasSmoke = ["current", "former", "ever"].includes(smokeCode);
    if (comorb.length || hasSmoke) {{
      const detail = comorb.length && hasSmoke
        ? `Adanya riwayat ${{comorb.join(" dan ")}} serta status ${{smokeId.toLowerCase()}} menjadi faktor pendukung yang perlu diwaspadai.`
        : comorb.length
          ? `Adanya riwayat ${{comorb.join(" dan ")}} menjadi faktor pendukung yang perlu diwaspadai.`
          : `Riwayat merokok (${{smokeId.toLowerCase()}}) menjadi faktor gaya hidup yang dapat memengaruhi profil risiko metabolik.`;
      factors.push({{ title: comorb.length ? "Riwayat Komorbid" : `Riwayat Merokok (${{smokeId}})`, score: comorb.length ? 52 : 36, impact_label: "Faktor Pendukung", tone: hd ? "danger" : "warn", detail }});
    }}

    const sev = {{ danger: 0, warn: 1, safe: 2 }};
    factors.sort((a, b) => (sev[a.tone] ?? 2) - (sev[b.tone] ?? 2));

    let conclusion_note, recommendations;
    if (risk_tier === "high") {{
      conclusion_note = `Kombinasi HbA1c (${{hba1c.toFixed(1)}}%) dan Gula Darah (${{glu}} mg/dL) memerlukan evaluasi klinis lanjutan serta konfirmasi pemeriksaan laboratorium resmi.`;
      recommendations = [
        {{ num: "01", title: "Pemeriksaan Medis", body: "Lakukan uji laboratorium resmi (Gula Darah Puasa / Tes Toleransi Glukosa) dan konsultasikan hasil ini ke dokter." }},
        {{ num: "02", title: "Kontrol Pola Makan", body: "Kurangi asupan gula tambahan dan karbohidrat sederhana, serta perbanyak konsumsi serat harian." }},
        {{ num: "03", title: "Aktivitas Fisik", body: "Mulai olahraga intensitas ringan-sedang secara rutin (minimal 150 menit/minggu) untuk membantu menurunkan BMI." }},
      ];
    }} else if (risk_tier === "medium") {{
      conclusion_note = `Nilai HbA1c (${{hba1c.toFixed(1)}}%) dan Gula Darah (${{glu}} mg/dL) menempatkan pasien pada zona waspada; pemantauan rutin dan perbaikan gaya hidup sangat dianjurkan.`;
      recommendations = [
        {{ num: "01", title: "Pemeriksaan Medis", body: "Jadwalkan cek ulang HbA1c dan gula darah puasa dalam 1–3 bulan ke depan untuk memantau tren kadar gula." }},
        {{ num: "02", title: "Kontrol Pola Makan", body: "Pilih makanan dengan indeks glikemik rendah, batasi minuman manis, dan jaga porsi karbohidrat seimbang." }},
        {{ num: "03", title: "Aktivitas Fisik", body: "Lakukan jalan cepat, bersepeda, atau latihan kekuatan minimal 30 menit per hari sebanyak 5 hari seminggu." }},
      ];
    }} else {{
      conclusion_note = `Indikator klinis utama (HbA1c ${{hba1c.toFixed(1)}}% dan Gula Darah ${{glu}} mg/dL) berada dalam rentang terkendali dengan indikasi risiko diabetes yang rendah.`;
      recommendations = [
        {{ num: "01", title: "Pemeriksaan Medis", body: "Lakukan skrining kesehatan berkala setiap 6–12 bulan untuk memastikan indikator metabolik tetap optimal." }},
        {{ num: "02", title: "Kontrol Pola Makan", body: "Pertahankan pola makan gizi seimbang kaya sayur, protein berkualitas, dan batasi konsumsi gula berlebih." }},
        {{ num: "03", title: "Aktivitas Fisik", body: "Pertahankan rutinitas olahraga 150 menit/minggu serta tidur cukup untuk menjaga sensitivitas insulin." }},
      ];
    }}

    const triggers = [];
    if (hba1c >= 6.5) triggers.push("HbA1c ≥ 6.5%");
    else if (hba1c >= 5.7) triggers.push("HbA1c Pradiabetes");
    if (glu >= 200) triggers.push("Gula Darah ≥ 200 mg/dL");
    else if (glu >= 140) triggers.push("Gula Darah ≥ 140 mg/dL");
    if (bmi >= 30) triggers.push("BMI Obesitas");
    else if (bmi >= 25) triggers.push("BMI Overweight");
    if (hyp) triggers.push("Hipertensi");
    if (hd) triggers.push("Penyakit Jantung");
    if (!triggers.length) triggers.push("Indikator Terkendali");

    const now = new Date();
    const monthsShort = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
    const monthsFull = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const isoTs = `${{now.getFullYear()}}-${{String(now.getMonth() + 1).padStart(2, "0")}}-${{String(now.getDate()).padStart(2, "0")}}T${{hh}}:${{mm}}:00`;
    const idNum = String(Math.floor(10000 + Math.random() * 89999));
    return {{
      id: `GS-${{now.getFullYear()}}-${{idNum}}`,
      timestamp: isoTs,
      dateShort: `${{now.getDate()}} ${{monthsShort[now.getMonth()]}} ${{now.getFullYear()}}`,
      dateTime: `${{now.getDate()}} ${{monthsShort[now.getMonth()]}} ${{now.getFullYear()}}, ${{hh}}:${{mm}}`,
      dateBullet: `${{now.getDate()}} ${{monthsShort[now.getMonth()]}} ${{now.getFullYear()}} • ${{hh}}:${{mm}}`,
      dateFull: `${{now.getDate()}} ${{monthsFull[now.getMonth()]}} ${{now.getFullYear()}}, ${{hh}}:${{mm}} WIB`,
      prediction,
      probability: Math.round(prob * 10000) / 10000,
      probability_pct: prob_pct,
      threshold: MODEL.threshold,
      latency_ms: Math.round((performance.now() - t0) * 100) / 100,
      model_name: MODEL.model_name,
      model_full_name: MODEL.model_full_name,
      input: req,
      risk_tier,
      risk_badge,
      short_status,
      advice_pill,
      summary,
      conclusion_note,
      indicators,
      factors,
      recommendations,
      triggers: triggers.slice(0, 3),
    }};
  }}

  const origFetch = window.fetch.bind(window);
  window.fetch = async function(input, init) {{
    const url = typeof input === "string" ? input : (input && input.url) || "";
    if (url.endsWith("/api/health")) {{
      const payload = {{
        status: "ok",
        model_name: MODEL.model_name,
        model_full_name: MODEL.model_full_name,
        accuracy_pct: Math.round((MODEL.metrics.accuracy || 0.9374) * 10000) / 100,
        metrics: MODEL.metrics,
        threshold: MODEL.threshold,
        db_configured: DB_CONFIGURED,
      }};
      return new Response(JSON.stringify(payload), {{ status: 200, headers: {{ "Content-Type": "application/json" }} }});
    }}
    if (url.endsWith("/api/history")) {{
      const payload = {{ source: DB_CONFIGURED && INITIAL_DB_ITEMS.length ? "tidb" : "local", items: INITIAL_DB_ITEMS }};
      return new Response(JSON.stringify(payload), {{ status: 200, headers: {{ "Content-Type": "application/json" }} }});
    }}
    if (url.endsWith("/api/predict")) {{
      const body = init && init.body ? JSON.parse(init.body) : {{}};
      const ageVal = Number(body.age);
      const bmiVal = Number(body.bmi);
      if (Number.isNaN(bmiVal) || bmiVal < 10 || bmiVal > 95 || Number.isNaN(ageVal) || ageVal < 1 || ageVal > 110) {{
        return new Response(
          JSON.stringify({{ detail: "Input tidak valid: BMI harus 10–95 kg/m² dan Usia harus 1–110 tahun." }}),
          {{ status: 422, headers: {{ "Content-Type": "application/json" }} }}
        );
      }}
      if (body.save === true && (!String(body.patient_name || "").trim() || !String(body.birth_place || "").trim() || !String(body.birth_date || "").trim())) {{
        return new Response(
          JSON.stringify({{ detail: "Nama Lengkap Pasien, Tempat Lahir, dan Tanggal Lahir wajib diisi." }}),
          {{ status: 422, headers: {{ "Content-Type": "application/json" }} }}
        );
      }}
      const payload = buildPredictionResponse(body);
      // Only persist to TiDB Cloud when user explicitly submits (not on live slider preview)
      if (DB_CONFIGURED && body.save !== false) {{
        try {{
          window.parent.postMessage({{ type: "glucosense:save_record", record: payload }}, "*");
        }} catch (_) {{}}
      }}
      return new Response(JSON.stringify(payload), {{ status: 200, headers: {{ "Content-Type": "application/json" }} }});
    }}
    return origFetch(input, init);
  }};
}})();
</script>
"""


def build_full_spa_html() -> str:
    index_html = (PUBLIC_DIR / "index.html").read_text(encoding="utf-8")
    styles_css = (PUBLIC_DIR / "styles.css").read_text(encoding="utf-8")
    seed_js = (PUBLIC_DIR / "seed_history.js").read_text(encoding="utf-8") if (PUBLIC_DIR / "seed_history.js").is_file() else ""
    app_js = (PUBLIC_DIR / "app.js").read_text(encoding="utf-8")

    st_stat = MODEL_PATH.stat()
    bundle = export_joblib_bundle(st_stat.st_mtime, st_stat.st_size)
    db_ok = is_db_configured()
    db_items: list[dict[str, Any]] = []
    if db_ok:
        try:
            db_items = list_screening_records(limit=200)
        except Exception:
            db_items = []

    bridge_js = _build_api_bridge_js(bundle, db_items, db_ok)

    # Inline styles.css, seed_history.js, bridge_js, and app.js into index.html
    html = index_html.replace('<link rel="stylesheet" href="/styles.css" />', f"<style>\n{styles_css}\n</style>")
    html = html.replace('<script src="/seed_history.js"></script>', f"<script>\n{seed_js}\n</script>")
    html = html.replace('<script src="/app.js"></script>', f"{bridge_js}\n<script>\n{app_js}\n</script>")
    return html


_glucosense_ui = components.declare_component(
    "glucosense_ui",
    path=str(ROOT_DIR / "st_bridge"),
)

if "last_saved_id" not in st.session_state:
    st.session_state.last_saved_id = None

event = _glucosense_ui(html=build_full_spa_html(), key="glucosense_main")

if isinstance(event, dict) and event.get("type") == "save_record":
    rec = event.get("record")
    if isinstance(rec, dict) and rec.get("id") and rec.get("id") != st.session_state.last_saved_id:
        if is_db_configured():
            try:
                if save_screening_record(rec):
                    st.session_state.last_saved_id = rec["id"]
            except Exception as exc:
                print(f"[GlucoSense TiDB Save Error] {exc}", file=sys.stderr, flush=True)
