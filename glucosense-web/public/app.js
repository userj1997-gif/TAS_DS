/* ============================================================
   GlucoSense AI — Frontend SPA Controller (Views 00, 01A, 01B, 01C, 02)
   ============================================================ */

const STORAGE_KEY = "glucosense_screening_history_v1";
const GAUGE_CIRCUMFERENCE = 2 * Math.PI * 72; // r=72 -> 452.389

const SMOKE_LABELS = {
  never: "Tidak Pernah",
  former: "Mantan Perokok",
  current: "Aktif Merokok",
  "not current": "Tidak Aktif",
  ever: "Pernah Merokok",
  "No Info": "Tidak Ada Info",
};

// Initial seed records matching Figma 00 & 02 designs when localStorage is empty
const SEED_HISTORY = [
  {
    id: "GS-2026-0842",
    timestamp: "2026-11-25T21:20:00",
    dateShort: "25 Nov 2026",
    dateTime: "25 Nov 2026, 21:20",
    dateBullet: "25 Nov 2026 • 21:20",
    dateFull: "25 November 2026, 21:20 WIB",
    model_name: "Active Ensemble (XGB + DT)",
    probability_pct: 84.2,
    prediction: 1,
    risk_tier: "high",
    risk_badge: "TERINDIKASI DIABETES — RISIKO TINGGI",
    short_status: "Risiko Tinggi (84.2%)",
    advice_pill: "Saran: Segera Konsultasi Dokter",
    summary:
      "Profil klinis menunjukkan indikasi kuat risiko Diabetes Melitus yang dipicu oleh lonjakan kadar HbA1c, gula darah tinggi, serta kategori BMI obesitas.",
    conclusion_note:
      "Kombinasi HbA1c (7.8%) dan Gula Darah (220 mg/dL) berada di atas ambang klinis diabetes sehingga mendominasi skor prediksi.",
    triggers: ["HbA1c ≥ 6.5%", "Gula Darah ≥ 200 mg/dL", "BMI Obesitas"],
    input: {
      gender: "Male",
      age: 62,
      hypertension: 1,
      heart_disease: 0,
      smoking_history: "former",
      bmi: 31.4,
      HbA1c_level: 7.8,
      blood_glucose_level: 220,
    },
  },
  {
    id: "GS-2026-0839",
    timestamp: "2026-11-24T14:15:00",
    dateShort: "24 Nov 2026",
    dateTime: "24 Nov 2026, 14:15",
    dateBullet: "24 Nov 2026 • 14:15",
    dateFull: "24 November 2026, 14:15 WIB",
    model_name: "Active Ensemble (XGB + DT)",
    probability_pct: 38.5,
    prediction: 0,
    risk_tier: "medium",
    risk_badge: "WASPADA — RISIKO SEDANG (PRADIABETES)",
    short_status: "Risiko Sedang (38.5%)",
    advice_pill: "Saran: Pantau Berkala & Cek Lab",
    summary:
      "Profil klinis menunjukkan indikasi risiko sedang yang berada di zona kewaspadaan. Perbaikan pola makan dan pemantauan berkala sangat disarankan.",
    conclusion_note:
      "Nilai HbA1c (6.6%) dan Gula Darah (140 mg/dL) menempatkan profil di zona waspada; intervensi gaya hidup dini sangat efektif.",
    triggers: ["HbA1c ≥ 6.5%", "Gula Darah ≥ 140 mg/dL", "BMI Overweight"],
    input: {
      gender: "Female",
      age: 54,
      hypertension: 0,
      heart_disease: 0,
      smoking_history: "never",
      bmi: 27.8,
      HbA1c_level: 6.6,
      blood_glucose_level: 140,
    },
  },
  {
    id: "GS-2026-0831",
    timestamp: "2026-11-20T09:40:00",
    dateShort: "20 Nov 2026",
    dateTime: "20 Nov 2026, 09:40",
    dateBullet: "20 Nov 2026 • 09:40",
    dateFull: "20 November 2026, 09:40 WIB",
    model_name: "Active Ensemble (XGB + DT)",
    probability_pct: 16.2,
    prediction: 0,
    risk_tier: "low",
    risk_badge: "TIDAK DIABETES — RISIKO RENDAH",
    short_status: "Risiko Rendah (16.2%)",
    advice_pill: "Saran: Pertahankan Gaya Hidup Sehat",
    summary:
      "Profil klinis saat ini berada di bawah ambang risiko diabetes (50%). Pertahankan pola makan seimbang dan aktivitas fisik rutin.",
    conclusion_note:
      "Indikator utama HbA1c (5.0%) berada di rentang normal sehingga skor probabilitas risiko diabetes tergolong rendah.",
    triggers: ["Gula Darah ≥ 140 mg/dL"],
    input: {
      gender: "Female",
      age: 36,
      hypertension: 0,
      heart_disease: 0,
      smoking_history: "never",
      bmi: 23.1,
      HbA1c_level: 5.0,
      blood_glucose_level: 155,
    },
  },
  {
    id: "GS-2026-0824",
    timestamp: "2026-11-18T16:05:00",
    dateShort: "18 Nov 2026",
    dateTime: "18 Nov 2026, 16:05",
    dateBullet: "18 Nov 2026 • 16:05",
    dateFull: "18 November 2026, 16:05 WIB",
    model_name: "Active Ensemble (XGB + DT)",
    probability_pct: 79.4,
    prediction: 1,
    risk_tier: "high",
    risk_badge: "TERINDIKASI DIABETES — RISIKO TINGGI",
    short_status: "Risiko Tinggi (79.4%)",
    advice_pill: "Saran: Segera Konsultasi Dokter",
    summary:
      "Profil klinis menunjukkan indikasi kuat risiko Diabetes Melitus yang dipicu oleh lonjakan kadar HbA1c dan gula darah tinggi.",
    conclusion_note:
      "Kombinasi HbA1c (7.2%) dan Gula Darah (205 mg/dL) berada di atas ambang klinis diabetes.",
    triggers: ["HbA1c ≥ 6.5%", "Gula Darah ≥ 200 mg/dL", "Hipertensi"],
    input: {
      gender: "Male",
      age: 58,
      hypertension: 1,
      heart_disease: 0,
      smoking_history: "former",
      bmi: 29.6,
      HbA1c_level: 7.2,
      blood_glucose_level: 205,
    },
  },
  {
    id: "GS-2026-0815",
    timestamp: "2026-11-15T10:30:00",
    dateShort: "15 Nov 2026",
    dateTime: "15 Nov 2026, 10:30",
    dateBullet: "15 Nov 2026 • 10:30",
    dateFull: "15 November 2026, 10:30 WIB",
    model_name: "Active Ensemble (XGB + DT)",
    probability_pct: 8.1,
    prediction: 0,
    risk_tier: "low",
    risk_badge: "TIDAK DIABETES — RISIKO RENDAH",
    short_status: "Risiko Rendah (8.1%)",
    advice_pill: "Saran: Pertahankan Gaya Hidup Sehat",
    summary:
      "Seluruh indikator klinis utama berada dalam rentang normal. Pertahankan gaya hidup sehat dan pemeriksaan rutin.",
    conclusion_note:
      "HbA1c (5.2%), Gula Darah (110 mg/dL), dan BMI (21.4) seluruhnya berada dalam batas ideal.",
    triggers: ["Indikator Terkendali"],
    input: {
      gender: "Female",
      age: 29,
      hypertension: 0,
      heart_disease: 0,
      smoking_history: "never",
      bmi: 21.4,
      HbA1c_level: 5.2,
      blood_glucose_level: 110,
    },
  },
];

// Global state
let historyRecords = [];
let activeResultRecord = null;
let selectedHistoryId = null;
let historyFilter = "all";
let historyPage = 1;
const PAGE_SIZE = 5;
let chart1Mode = "corr";
let chart3Mode = "age";
let previewDebounce = null;
let healthInfo = {
  model_name: "Active Ensemble (XGB + DT)",
  model_full_name: "XGBoost + Decision Tree (Bobot 30:70)",
  accuracy_pct: 93.11,
  metrics: { accuracy: 0.9311, precision: 0.5743, recall: 0.8473, f1_score: 0.6846, roc_auc: 0.9753, pr_auc: 0.8781 },
};

// ==================== STORAGE HELPERS ====================
function loadHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {
    console.warn("localStorage read failed", e);
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(SEED_HISTORY));
  return [...SEED_HISTORY];
}

function saveHistory() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(historyRecords));
  } catch (e) {
    console.warn("localStorage save failed", e);
  }
}

function formatNowDates() {
  const now = new Date();
  const monthsShort = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const monthsFull = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
  const d = now.getDate();
  const ms = monthsShort[now.getMonth()];
  const mf = monthsFull[now.getMonth()];
  const y = now.getFullYear();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  return {
    timestamp: now.toISOString(),
    dateShort: `${d} ${ms} ${y}`,
    dateTime: `${d} ${ms} ${y}, ${hh}:${mm}`,
    dateBullet: `${d} ${ms} ${y} • ${hh}:${mm}`,
    dateFull: `${d} ${mf} ${y}, ${hh}:${mm} WIB`,
  };
}

function bmiCategory(bmi) {
  if (bmi < 18.5) return { label: "Underweight", tone: "warn" };
  if (bmi < 25) return { label: "Normal", tone: "safe" };
  if (bmi < 30) return { label: "Overweight", tone: "warn" };
  return { label: "Obesitas", tone: "danger" };
}

function genderId(g) {
  if (g === "Male") return "Laki-laki";
  if (g === "Female") return "Perempuan";
  return "Lainnya";
}

function riskPillClass(tier) {
  if (tier === "high") return "risk-high";
  if (tier === "medium") return "risk-medium";
  return "risk-low";
}

function tonePillClass(tone) {
  if (tone === "danger") return "risk-high";
  if (tone === "warn") return "risk-warn";
  if (tone === "safe") return "risk-low";
  return "risk-neutral";
}

function setGauge(arcId, pct) {
  const el = document.getElementById(arcId);
  if (!el) return;
  const clamped = Math.max(0, Math.min(100, pct));
  const offset = GAUGE_CIRCUMFERENCE * (1 - clamped / 100);
  el.style.strokeDasharray = `${GAUGE_CIRCUMFERENCE}`;
  el.style.strokeDashoffset = `${offset}`;
}

// Derive full indicators/factors/recommendations for seeded records that don't store them verbatim
function enrichRecord(rec) {
  const inp = rec.input;
  const bmiInfo = bmiCategory(inp.bmi);
  const smokeTxt = SMOKE_LABELS[inp.smoking_history] || inp.smoking_history;

  const indicators = rec.indicators || [
    {
      name: "Kadar HbA1c",
      target: "< 5.7%",
      value: `${Number(inp.HbA1c_level).toFixed(1)}%`,
      status: inp.HbA1c_level >= 6.5 ? "Tinggi (Indikasi Diabetes)" : inp.HbA1c_level >= 5.7 ? "Perlu Pantauan" : "Normal",
      tone: inp.HbA1c_level >= 6.5 ? "danger" : inp.HbA1c_level >= 5.7 ? "warn" : "safe",
    },
    {
      name: "Gula Darah (Blood Glucose)",
      target: "< 140 mg/dL",
      value: `${Math.round(inp.blood_glucose_level)} mg/dL`,
      status: inp.blood_glucose_level >= 200 ? "Tinggi" : inp.blood_glucose_level >= 140 ? "Normal-Tinggi" : "Normal",
      tone: inp.blood_glucose_level >= 200 ? "danger" : inp.blood_glucose_level >= 140 ? "warn" : "safe",
    },
    {
      name: "BMI (Indeks Massa Tubuh)",
      target: "18.5 – 24.9",
      value: `${Number(inp.bmi).toFixed(1)} kg/m²`,
      status: bmiInfo.label,
      tone: bmiInfo.tone,
    },
    {
      name: "Riwayat Hipertensi",
      target: "Tidak",
      value: inp.hypertension ? "Ya" : "Tidak",
      status: inp.hypertension ? "Faktor Risiko" : "Aman",
      tone: inp.hypertension ? "warn" : "safe",
    },
    {
      name: "Penyakit Jantung",
      target: "Tidak",
      value: inp.heart_disease ? "Ya" : "Tidak",
      status: inp.heart_disease ? "Faktor Risiko" : "Aman",
      tone: inp.heart_disease ? "danger" : "safe",
    },
    {
      name: "Riwayat Merokok",
      target: "Tidak Pernah",
      value: smokeTxt,
      status: inp.smoking_history === "never" ? "Aman" : inp.smoking_history === "No Info" ? "Netral" : "Risiko Ringan",
      tone: inp.smoking_history === "never" ? "safe" : inp.smoking_history === "No Info" ? "neutral" : "warn",
    },
  ];

  const factors = rec.factors || [
    {
      title: `Kadar HbA1c (${Number(inp.HbA1c_level).toFixed(1)}%)`,
      score: Math.min(95, Math.max(20, Math.round(((inp.HbA1c_level - 4.0) / 4.5) * 95))),
      impact_label: inp.HbA1c_level >= 6.5 ? "Dampak Sangat Besar" : "Dampak Sedang",
      tone: inp.HbA1c_level >= 6.5 ? "danger" : "warn",
    },
    {
      title: `Kadar Gula Darah (${Math.round(inp.blood_glucose_level)} mg/dL)`,
      score: Math.min(92, Math.max(18, Math.round(((inp.blood_glucose_level - 80) / 200) * 92))),
      impact_label: inp.blood_glucose_level >= 200 ? "Dampak Besar" : "Dampak Sedang",
      tone: inp.blood_glucose_level >= 200 ? "danger" : "warn",
    },
    {
      title: `BMI ${bmiInfo.label} & Usia (${Math.round(inp.age)} thn)`,
      score: Math.min(75, Math.max(20, Math.round(((inp.bmi - 18) / 22) * 45 + ((inp.age - 18) / 62) * 35))),
      impact_label: "Dampak Sedang",
      tone: "warn",
    },
    {
      title: inp.hypertension ? "Riwayat Hipertensi" : `Riwayat Merokok (${smokeTxt})`,
      score: inp.hypertension ? 42 : 24,
      impact_label: "Faktor Pendukung",
      tone: "info",
    },
  ];

  const recommendations = rec.recommendations || [
    {
      num: "01",
      title: "Pemeriksaan Medis",
      body:
        rec.risk_tier === "high"
          ? "Lakukan uji laboratorium resmi (Gula Darah Puasa / Tes Toleransi Glukosa) dan konsultasikan hasil ini ke dokter."
          : "Lakukan pemeriksaan kesehatan berkala setiap 3–6 bulan untuk memantau tren kadar gula darah dan HbA1c.",
    },
    {
      num: "02",
      title: "Kontrol Pola Makan",
      body: "Kurangi asupan gula tambahan dan karbohidrat sederhana, serta perbanyak konsumsi serat harian.",
    },
    {
      num: "03",
      title: "Aktivitas Fisik",
      body: "Mulai olahraga intensitas ringan-sedang secara rutin (minimal 150 menit/minggu) untuk menjaga sensitivitas insulin.",
    },
  ];

  return { ...rec, indicators, factors, recommendations };
}

// ==================== NAVIGATION ====================
function navigateTo(view) {
  document.querySelectorAll(".page-view").forEach((el) => el.classList.remove("active"));
  document.querySelectorAll(".nav-btn").forEach((el) => el.classList.remove("active"));

  const target = document.getElementById(`view-${view}`);
  if (target) target.classList.add("active");

  if (view === "home") {
    document.getElementById("nav-home").classList.add("active");
    renderHome();
  } else if (view === "form" || view === "result") {
    document.getElementById("nav-predict").classList.add("active");
    if (view === "form") scheduleLivePreview();
  } else if (view === "analytics") {
    document.getElementById("nav-analytics").classList.add("active");
    renderAnalyticsCharts();
    renderHistorySection();
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ==================== VIEW 00: HOME ====================
function renderHome() {
  const { dateShort } = formatNowDates();
  document.getElementById("home-today-text").textContent = dateShort;
  document.getElementById("home-model-acc").textContent = `Akurasi Model ${healthInfo.accuracy_pct}%`;
  document.getElementById("home-model-name").textContent = healthInfo.model_name;

  const latest = historyRecords[0];
  const latestBox = document.getElementById("home-latest-box");
  const latestDate = document.getElementById("home-latest-date");

  if (latest) {
    latestDate.textContent = latest.dateBullet;
    latestBox.innerHTML = `
      <div class="latest-top-row">
        <span class="risk-pill ${riskPillClass(latest.risk_tier)}">${latest.short_status.toUpperCase()}</span>
        <span class="muted-label"><strong>${genderId(latest.input.gender)}</strong> &bull; ${Math.round(latest.input.age)} Thn</span>
      </div>
      <div class="latest-metrics">
        HbA1c ${Number(latest.input.HbA1c_level).toFixed(1)}% &nbsp;|&nbsp; Glukosa ${Math.round(latest.input.blood_glucose_level)} mg/dL &nbsp;|&nbsp; BMI ${Number(latest.input.bmi).toFixed(1)}
      </div>
    `;
  }

  const tbody = document.getElementById("home-recent-tbody");
  tbody.innerHTML = historyRecords
    .slice(0, 3)
    .map(
      (r) => `
      <tr style="cursor:pointer" onclick="openResultById('${r.id}')">
        <td>${r.dateShort}</td>
        <td><strong>${genderId(r.input.gender)}, ${Math.round(r.input.age)} thn</strong></td>
        <td class="td-teal">${Number(r.input.HbA1c_level).toFixed(1)}%</td>
        <td class="td-teal">${Math.round(r.input.blood_glucose_level)} mg/dL</td>
        <td class="text-right"><span class="risk-pill ${riskPillClass(r.risk_tier)}">${r.short_status}</span></td>
      </tr>`
    )
    .join("");
}

function openLatestResult() {
  if (historyRecords[0]) openResultById(historyRecords[0].id);
}

function openResultById(id) {
  const found = historyRecords.find((r) => r.id === id);
  if (!found) return;
  activeResultRecord = enrichRecord(found);
  renderResultView(activeResultRecord);
  navigateTo("result");
}

// ==================== VIEW 01A: INTERACTIVE FORM ====================
function getFormPayload() {
  const gender = document.querySelector("#seg-gender .seg-btn.active")?.dataset.val || "Female";
  const hypertension = Number(document.querySelector("#seg-hypertension .seg-btn.active")?.dataset.val || 0);
  const heart_disease = Number(document.querySelector("#seg-heart .seg-btn.active")?.dataset.val || 0);
  const smoking_history = document.querySelector("#seg-smoking .seg-btn.active")?.dataset.val || "never";
  const age = Math.min(110, Math.max(1, Number(document.getElementById("inp-age").value) || 35));
  const bmi = Math.min(95, Math.max(10, Number(document.getElementById("inp-bmi").value) || 24.0));
  const HbA1c_level = Number(document.getElementById("inp-hba1c").value) || 5.5;
  const blood_glucose_level = Number(document.getElementById("inp-glucose").value) || 120;

  return { gender, age, hypertension, heart_disease, smoking_history, bmi, HbA1c_level, blood_glucose_level };
}

function syncFormBadges() {
  const p = getFormPayload();

  // Slider track fills
  const gluEl = document.getElementById("inp-glucose");
  const gluPct = ((p.blood_glucose_level - 80) / (300 - 80)) * 100;
  gluEl.style.background = `linear-gradient(to right, #0D5C63 ${gluPct}%, #DCE8EA ${gluPct}%)`;
  document.getElementById("form-glu-val").textContent = Math.round(p.blood_glucose_level);

  const gluBadge = document.getElementById("form-glu-badge");
  if (p.blood_glucose_level >= 200) {
    gluBadge.textContent = "Tinggi";
    gluBadge.className = "status-pill pill-danger-soft";
  } else if (p.blood_glucose_level >= 140) {
    gluBadge.textContent = "Waspada / Normal-Tinggi";
    gluBadge.className = "status-pill pill-lime";
  } else {
    gluBadge.textContent = "Normal";
    gluBadge.className = "status-pill pill-safe-soft";
  }

  const hbaEl = document.getElementById("inp-hba1c");
  const hbaPct = ((p.HbA1c_level - 3.5) / (9.0 - 3.5)) * 100;
  hbaEl.style.background = `linear-gradient(to right, #0D5C63 ${hbaPct}%, #DCE8EA ${hbaPct}%)`;
  document.getElementById("form-hba1c-val").textContent = p.HbA1c_level.toFixed(1);

  const bmiInfo = bmiCategory(p.bmi);
  const bmiBadge = document.getElementById("form-bmi-badge");
  bmiBadge.textContent = bmiInfo.label;
  bmiBadge.className = `status-pill ${bmiInfo.tone === "danger" ? "pill-danger-soft" : bmiInfo.tone === "safe" ? "pill-safe-soft" : "pill-lime"}`;

  // Update 3 right mini cards immediately
  document.getElementById("prev-mini-hba1c").textContent = `${p.HbA1c_level.toFixed(1)}%`;
  const mHba = document.getElementById("prev-mini-hba1c-badge");
  if (p.HbA1c_level >= 6.5) {
    mHba.textContent = "Tinggi";
    mHba.className = "mini-badge badge-danger";
  } else if (p.HbA1c_level >= 5.7) {
    mHba.textContent = "Perlu Pantauan";
    mHba.className = "mini-badge badge-lime";
  } else {
    mHba.textContent = "Normal";
    mHba.className = "mini-badge badge-safe";
  }

  document.getElementById("prev-mini-glu").textContent = `${Math.round(p.blood_glucose_level)} mg/dL`;
  const mGlu = document.getElementById("prev-mini-glu-badge");
  if (p.blood_glucose_level >= 200) {
    mGlu.textContent = "Tinggi";
    mGlu.className = "mini-badge badge-danger";
  } else if (p.blood_glucose_level >= 140) {
    mGlu.textContent = "Normal-Tinggi";
    mGlu.className = "mini-badge badge-soft";
  } else {
    mGlu.textContent = "Normal";
    mGlu.className = "mini-badge badge-safe";
  }

  document.getElementById("prev-mini-bmi").textContent = p.bmi.toFixed(1);
  const mBmi = document.getElementById("prev-mini-bmi-badge");
  mBmi.textContent = bmiInfo.label;
  mBmi.className = `mini-badge ${bmiInfo.tone === "danger" ? "badge-danger" : bmiInfo.tone === "safe" ? "badge-safe" : "badge-soft"}`;
}

function stepAge(delta) {
  const el = document.getElementById("inp-age");
  const next = Math.min(110, Math.max(1, (Number(el.value) || 40) + delta));
  el.value = next;
  scheduleLivePreview();
}

function setSegmentValue(groupId, val) {
  document.querySelectorAll(`#${groupId} .seg-btn`).forEach((b) => {
    b.classList.toggle("active", b.dataset.val === String(val));
  });
}

function applyPreset(type) {
  document.querySelectorAll(".btn-preset").forEach((b) => b.classList.remove("active"));
  document.getElementById(`preset-${type}`)?.classList.add("active");

  if (type === "normal") {
    document.getElementById("inp-glucose").value = 110;
    document.getElementById("inp-hba1c").value = 5.2;
    document.getElementById("inp-bmi").value = 22.4;
    document.getElementById("inp-age").value = 32;
    setSegmentValue("seg-gender", "Female");
    setSegmentValue("seg-hypertension", 0);
    setSegmentValue("seg-heart", 0);
    setSegmentValue("seg-smoking", "never");
  } else if (type === "high") {
    document.getElementById("inp-glucose").value = 220;
    document.getElementById("inp-hba1c").value = 7.8;
    document.getElementById("inp-bmi").value = 31.4;
    document.getElementById("inp-age").value = 62;
    setSegmentValue("seg-gender", "Male");
    setSegmentValue("seg-hypertension", 1);
    setSegmentValue("seg-heart", 0);
    setSegmentValue("seg-smoking", "former");
  } else {
    document.getElementById("inp-glucose").value = 140;
    document.getElementById("inp-hba1c").value = 6.6;
    document.getElementById("inp-bmi").value = 27.3;
    document.getElementById("inp-age").value = 54;
    setSegmentValue("seg-gender", "Female");
    setSegmentValue("seg-hypertension", 0);
    setSegmentValue("seg-heart", 0);
    setSegmentValue("seg-smoking", "never");
  }
  syncFormBadges();
  scheduleLivePreview();
}

async function callPredictApi(payload) {
  const res = await fetch("/api/predict", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`API HTTP ${res.status}`);
  return await res.json();
}

function updateLivePreviewUI(data) {
  document.getElementById("preview-pct").textContent = `${Number(data.probability_pct).toFixed(1)}%`;
  setGauge("preview-gauge-arc", data.probability_pct);

  const pill = document.getElementById("preview-status-pill");
  if (data.risk_tier === "high") {
    pill.textContent = "TERINDIKASI DIABETES (RISIKO TINGGI)";
    pill.className = "preview-status-pill is-high";
  } else if (data.risk_tier === "medium") {
    pill.textContent = "WASPADA (RISIKO SEDANG)";
    pill.className = "preview-status-pill";
  } else {
    pill.textContent = "TIDAK DIABETES (RISIKO RENDAH)";
    pill.className = "preview-status-pill";
  }

  document.getElementById("preview-summary").textContent = data.summary;

  const list = document.getElementById("preview-factors-list");
  list.innerHTML = (data.factors || [])
    .slice(0, 3)
    .map((f) => `<li>&bull; ${f.detail || f.title}</li>`)
    .join("");
}

function scheduleLivePreview() {
  syncFormBadges();
  clearTimeout(previewDebounce);
  previewDebounce = setTimeout(async () => {
    try {
      const data = await callPredictApi(getFormPayload());
      updateLivePreviewUI(data);
    } catch (err) {
      console.warn("Live preview API unavailable:", err);
    }
  }, 180);
}

async function submitPrediction() {
  const btn = document.getElementById("btn-submit-predict");
  const txt = document.getElementById("btn-submit-text");
  btn.disabled = true;
  txt.textContent = "Menganalisis dengan GlucoSense AI...";

  try {
    const payload = getFormPayload();
    const data = await callPredictApi(payload);
    const dates = formatNowDates();
    const idNum = String(Math.floor(1000 + Math.random() * 9000));
    const record = enrichRecord({
      id: `GS-2026-${idNum}`,
      ...dates,
      ...data,
    });

    historyRecords.unshift(record);
    saveHistory();
    selectedHistoryId = record.id;
    activeResultRecord = record;

    renderResultView(record);
    navigateTo("result");
  } catch (err) {
    alert(`Gagal memanggil API prediksi: ${err.message}. Pastikan server /api/predict aktif.`);
  } finally {
    btn.disabled = false;
    txt.textContent = "Prediksi Risiko Diabetes";
  }
}

// ==================== VIEW 01B: RESULT ====================
function renderResultView(rawRec) {
  const rec = enrichRecord(rawRec);
  const inp = rec.input;

  document.getElementById("res-pct").textContent = `${Number(rec.probability_pct).toFixed(1)}%`;
  setGauge("res-gauge-arc", rec.probability_pct);

  const badge = document.getElementById("res-status-badge");
  badge.textContent = (rec.risk_tier === "high" ? "⚠ " : "✓ ") + rec.risk_badge;
  badge.className = `result-status-pill ${
    rec.risk_tier === "high" ? "pill-danger" : rec.risk_tier === "medium" ? "pill-warn-hero" : "pill-safe-hero"
  }`;

  document.getElementById("res-summary").textContent = rec.summary;
  document.getElementById("res-profile-line").textContent = `${genderId(inp.gender)} • ${Math.round(inp.age)} Tahun • BMI ${Number(inp.bmi).toFixed(1)}`;
  document.getElementById("res-advice-pill").textContent = rec.advice_pill;

  // 6 Indicator rows
  document.getElementById("res-indicators-list").innerHTML = rec.indicators
    .map(
      (ind) => `
      <div class="ind-row">
        <div>
          <div class="ind-name">${ind.name}</div>
          <div class="ind-target">Target Normal: ${ind.target}</div>
        </div>
        <div class="ind-val">${ind.value}</div>
        <span class="risk-pill ${tonePillClass(ind.tone)}">${ind.status}</span>
      </div>`
    )
    .join("");

  // 4 Impact bars
  document.getElementById("res-factors-bars").innerHTML = rec.factors
    .map((f, idx) => {
      const fillCls = idx <= 1 ? "" : idx === 2 ? "f-med" : "f-low";
      return `
        <div>
          <div class="impact-item-top">
            <span>${f.title}</span>
            <span class="risk-pill ${tonePillClass(f.tone)}">${f.impact_label}</span>
          </div>
          <div class="impact-track">
            <div class="impact-fill ${fillCls}" style="width:${f.score}%"></div>
          </div>
        </div>`;
    })
    .join("");

  document.getElementById("res-conclusion-box").innerHTML = `&bull; ${rec.conclusion_note}`;

  // 3 Recommendation cards
  const icons = ["+", "&#9752;", "&#9829;"];
  document.getElementById("res-reco-grid").innerHTML = rec.recommendations
    .map(
      (rc, idx) => `
      <div class="reco-item">
        <div class="reco-title">
          <span class="reco-icon">${icons[idx] || rc.num}</span>
          <span>${rc.title}</span>
        </div>
        <p class="reco-body">${rc.body}</p>
      </div>`
    )
    .join("");
}

// ==================== MODAL 01C: A4 PDF REPORT ====================
function openPdfPreview(record) {
  if (!record) return;
  const rec = enrichRecord(record);
  const inp = rec.input;
  const bmiInfo = bmiCategory(inp.bmi);
  const smokeTxt = SMOKE_LABELS[inp.smoking_history] || inp.smoking_history;

  const gaugeDash = GAUGE_CIRCUMFERENCE * (1 - Math.min(100, Math.max(0, rec.probability_pct)) / 100);

  document.getElementById("a4-sheet-content").innerHTML = `
    <div class="a4-head">
      <div class="a4-brand">
        <div class="a4-logo-box">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path d="M12 2.75C12 2.75 6 9.5 6 14.25C6 17.5637 8.68629 20.25 12 20.25C15.3137 20.25 18 17.5637 18 14.25C18 9.5 12 2.75 12 2.75Z" stroke="#D9F93D" stroke-width="2"/>
            <circle cx="12" cy="14.5" r="2.2" fill="#D9F93D"/>
          </svg>
        </div>
        <div>
          <div class="a4-brand-name">GlucoSense AI</div>
          <div class="a4-brand-sub">Laporan Hasil Skrining Risiko Diabetes Melitus</div>
        </div>
      </div>
      <div class="a4-meta">
        <div><strong>ID Laporan: #${rec.id}</strong></div>
        <div>Tanggal Cetak: ${rec.dateFull || rec.dateTime}</div>
        <div class="a4-model">Model AI: ${rec.model_name || healthInfo.model_name}</div>
      </div>
    </div>

    <div class="a4-profile-bar">
      <div>Jenis Kelamin<strong>${genderId(inp.gender)}</strong></div>
      <div>Usia<strong>${Math.round(inp.age)} Tahun</strong></div>
      <div>Indeks Massa Tubuh (BMI)<strong>${Number(inp.bmi).toFixed(1)} kg/m&sup2; (${bmiInfo.label})</strong></div>
      <div>Riwayat Merokok<strong>${smokeTxt}</strong></div>
    </div>

    <div class="a4-summary-box">
      <div class="a4-gauge">
        <svg viewBox="0 0 180 180">
          <circle class="gauge-track" cx="90" cy="90" r="72"/>
          <circle class="gauge-arc" cx="90" cy="90" r="72" style="stroke-dasharray:${GAUGE_CIRCUMFERENCE};stroke-dashoffset:${gaugeDash};"/>
        </svg>
        <div class="gauge-center">
          <div class="a4-gauge-val">${Number(rec.probability_pct).toFixed(1)}%</div>
          <div class="a4-gauge-sub">Probabilitas</div>
        </div>
      </div>
      <div>
        <div style="font-size:10px;font-weight:800;letter-spacing:0.06em;color:#0D5C63;margin-bottom:5px;">KESIMPULAN SKRINING AI</div>
        <div class="risk-pill ${riskPillClass(rec.risk_tier)}" style="margin-bottom:8px;">${rec.risk_badge}</div>
        <p style="font-size:11.5px;color:#334155;line-height:1.5;">${rec.summary}</p>
      </div>
    </div>

    <div class="a4-sec-title">1. Rincian Indikator Kesehatan</div>
    <table class="a4-table">
      <thead>
        <tr>
          <th>Parameter</th>
          <th>Hasil Input</th>
          <th>Nilai Rujukan Normal</th>
          <th class="text-right">Status</th>
        </tr>
      </thead>
      <tbody>
        ${rec.indicators
          .map(
            (ind) => `
          <tr>
            <td><strong>${ind.name}</strong></td>
            <td class="td-teal">${ind.value}</td>
            <td style="color:#647780;">${ind.target}</td>
            <td class="text-right"><span class="risk-pill ${tonePillClass(ind.tone)}" style="font-size:10.5px;padding:3px 9px;">${ind.status}</span></td>
          </tr>`
          )
          .join("")}
      </tbody>
    </table>

    <div class="a4-sec-title">2. Faktor Paling Memengaruhi Prediksi</div>
    <div class="a4-factors-grid">
      ${rec.factors
        .map(
          (f, idx) => `
        <div class="a4-factor-box">
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;font-weight:700;margin-bottom:6px;">
            <span>${f.title}</span>
            <span style="color:${f.tone === "danger" ? "#DC2626" : f.tone === "warn" ? "#B45309" : "#0D5C63"};">${f.impact_label}</span>
          </div>
          <div class="impact-track" style="height:7px;">
            <div class="impact-fill ${idx === 2 ? "f-med" : idx === 3 ? "f-low" : ""}" style="width:${f.score}%"></div>
          </div>
        </div>`
        )
        .join("")}
    </div>

    <div class="a4-sec-title">3. Rekomendasi Langkah Selanjutnya</div>
    <div class="a4-reco-grid">
      ${rec.recommendations
        .map(
          (rc) => `
        <div class="a4-reco-box">
          <div class="a4-reco-head"><span class="a4-num">${rc.num}</span><span>${rc.title}</span></div>
          <div>${rc.body}</div>
        </div>`
        )
        .join("")}
    </div>

    <div class="a4-footer">
      <div class="a4-disclaimer-box">
        <strong>PERHATIAN:</strong> Dokumen ini dihasilkan secara otomatis oleh sistem skrining berbasis Machine Learning (GlucoSense AI) sebagai alat bantu deteksi dini dan <strong>BUKAN</strong> merupakan diagnosis medis resmi.
      </div>
      <div class="a4-qr-wrap">
        <div><strong>Verifikasi Laporan</strong><span>Hal 1 dari 1</span></div>
        <svg width="46" height="46" viewBox="0 0 36 36" fill="none">
          <rect x="1" y="1" width="34" height="34" rx="4" stroke="#0D5C63" stroke-width="1.5"/>
          <rect x="4" y="4" width="10" height="10" rx="1.5" stroke="#0D5C63" stroke-width="2"/>
          <rect x="7" y="7" width="4" height="4" fill="#0D5C63"/>
          <rect x="22" y="4" width="10" height="10" rx="1.5" stroke="#0D5C63" stroke-width="2"/>
          <rect x="25" y="7" width="4" height="4" fill="#0D5C63"/>
          <rect x="4" y="22" width="10" height="10" rx="1.5" stroke="#0D5C63" stroke-width="2"/>
          <rect x="7" y="25" width="4" height="4" fill="#0D5C63"/>
          <rect x="17" y="17" width="4" height="4" fill="#0D5C63"/>
          <rect x="23" y="18" width="3" height="3" fill="#0D5C63"/>
          <rect x="28" y="22" width="4" height="4" fill="#0D5C63"/>
          <rect x="18" y="26" width="5" height="5" fill="#0D5C63"/>
          <rect x="26" y="28" width="5" height="3" fill="#0D5C63"/>
        </svg>
      </div>
    </div>
  `;

  document.getElementById("modal-pdf").classList.add("open");
}

function closePdfModal() {
  document.getElementById("modal-pdf").classList.remove("open");
}

// ==================== VIEW 02: ANALYTICS CHARTS ====================
const CHART1_DATA = [
  { label: "Glukosa Darah", corr: 0.420, orVal: 5.24, orText: "OR 5,24×", cls: "", lime: true },
  { label: "Kadar HbA1c", corr: 0.401, orVal: 13.29, orText: "OR 13,29×", cls: "", lime: true },
  { label: "Usia", corr: 0.258, orVal: 3.05, orText: "OR 3,05×", cls: "c-mid", lime: false },
  { label: "Indeks Massa Tubuh (BMI)", corr: 0.214, orVal: 2.00, orText: "OR 2,00×", cls: "c-mid", lime: false },
  { label: "Riwayat Hipertensi", corr: 0.198, orVal: 1.92, orText: "OR 1,92×", cls: "c-mid", lime: false },
  { label: "Penyakit Jantung", corr: 0.172, orVal: 1.97, orText: "OR 1,97×", cls: "c-mid", lime: false },
  { label: "Riwayat Merokok", corr: 0.140, orVal: 1.10, orText: "OR 1,10×", cls: "c-light", lime: false },
  { label: "Jenis Kelamin", corr: 0.038, orVal: 0.80, orText: "—", cls: "c-slate", lime: false },
];

const CHART2_DATA = [
  { title: "Kadar HbA1c", diff: "Selisih +1,53%", sVal: "5,40%", dVal: "6,93%", sPct: 58, dPct: 86 },
  { title: "Glukosa Darah", diff: "Selisih +61,2 mg/dL", sVal: "132,85 mg/dL", dVal: "194,09 mg/dL", sPct: 54, dPct: 88 },
  { title: "Usia Rata-rata", diff: "Selisih +20,8 th", sVal: "40,12 tahun", dVal: "60,95 tahun", sPct: 52, dPct: 84 },
  { title: "BMI Rata-rata", diff: "Selisih +5,1 kg/m²", sVal: "26,89 kg/m²", dVal: "31,99 kg/m²", sPct: 62, dPct: 82 },
];

const CHART3_AGE = [
  { lbl: "<18 th", val: 0.48, text: "0,48%", cls: "v-muted" },
  { lbl: "18–29 th", val: 1.26, text: "1,26%", cls: "v-muted" },
  { lbl: "30–44 th", val: 4.17, text: "4,17%", cls: "v-low" },
  { lbl: "45–59 th", val: 10.92, text: "10,92%", cls: "v-mid" },
  { lbl: "60–74 th", val: 19.90, text: "19,90%", cls: "v-peak" },
  { lbl: "75–80 th", val: 19.30, text: "19,30%", cls: "" },
];

const CHART3_BMI = [
  { lbl: "Q1 (<23.6)", val: 2.38, text: "2,38%", cls: "v-muted" },
  { lbl: "Q2 (23.6–27.3)", val: 6.34, text: "6,34%", cls: "v-low" },
  { lbl: "Q3 (27.3–29.6)", val: 9.96, text: "9,96%", cls: "v-mid" },
  { lbl: "Q4 Obesitas", val: 17.67, text: "17,67%", cls: "v-peak" },
];

const CHART4_DATA = [
  { label: "Penyakit Jantung (Ya)", pct: 32.14, text: "32,14% (vs 7,53%)", cls: "" },
  { label: "Hipertensi (Ya)", pct: 27.90, text: "27,90% (vs 6,93%)", cls: "" },
  { label: "Mantan Perokok (former)", pct: 17.00, text: "17,00%", cls: "c-mid" },
  { label: "Pernah Merokok (ever)", pct: 11.79, text: "11,79%", cls: "c-mid" },
  { label: "Berhenti (not current)", pct: 10.70, text: "10,70%", cls: "c-mid" },
  { label: "Perokok Aktif (current)", pct: 10.21, text: "10,21%", cls: "c-light" },
  { label: "Tidak Pernah (never)", pct: 9.53, text: "9,53%", cls: "c-light" },
  { label: "Tanpa Info (No Info)", pct: 4.06, text: "4,06%", cls: "c-slate" },
];

function renderAnalyticsCharts() {
  // Chart 1
  const maxC1 = chart1Mode === "corr" ? 0.48 : 14.5;
  document.getElementById("chart1-bars").innerHTML = CHART1_DATA.map((d) => {
    const w = Math.min(100, Math.round(((chart1Mode === "corr" ? d.corr : d.orVal) / maxC1) * 100));
    return `
      <div class="hbar-row">
        <span class="hbar-label">${d.label}</span>
        <div class="hbar-track"><div class="hbar-fill ${d.cls}" style="width:${w}%"></div></div>
        <div class="hbar-metrics">
          <span>${d.corr.toFixed(3).replace(".", ",")}</span>
          <span class="or-badge ${d.lime ? "or-lime" : ""}">${d.orText}</span>
        </div>
      </div>`;
  }).join("");

  // Chart 2
  document.getElementById("chart2-compare").innerHTML = CHART2_DATA.map(
    (c) => `
    <div class="cmp-card">
      <div class="cmp-head">
        <span>${c.title}</span>
        <span class="cmp-diff">${c.diff}</span>
      </div>
      <div class="cmp-bar-row">
        <span style="color:#647780;">Sehat</span>
        <div class="hbar-track" style="height:8px;"><div class="hbar-fill c-slate" style="width:${c.sPct}%"></div></div>
        <span>${c.sVal}</span>
      </div>
      <div class="cmp-bar-row">
        <strong style="text-align:left;">Diabetes</strong>
        <div class="hbar-track" style="height:8px;"><div class="hbar-fill" style="width:${c.dPct}%"></div></div>
        <strong>${c.dVal}</strong>
      </div>
    </div>`
  ).join("");

  // Chart 3
  const c3El = document.getElementById("chart3-vbars");
  const rows3 = chart3Mode === "age" ? CHART3_AGE : CHART3_BMI;
  c3El.className = `vbar-chart ${chart3Mode === "bmi" ? "cols-4" : ""}`;
  c3El.innerHTML = rows3
    .map((r) => {
      const h = Math.max(8, Math.round((r.val / 22) * 135));
      return `
      <div class="vbar-col">
        <span class="vbar-val">${r.text}</span>
        <div class="vbar-bar ${r.cls}" style="height:${h}px"></div>
        <span class="vbar-lbl">${r.lbl}</span>
      </div>`;
    })
    .join("");

  // Chart 4
  document.getElementById("chart4-bars").innerHTML = CHART4_DATA.map((d) => {
    const w = Math.min(100, Math.round((d.pct / 38) * 100));
    return `
      <div class="hbar-row" style="grid-template-columns:160px 1fr 124px;">
        <span class="hbar-label">${d.label}</span>
        <div class="hbar-track"><div class="hbar-fill ${d.cls}" style="width:${w}%"></div></div>
        <span style="text-align:right;font-size:12px;font-weight:700;color:#0D5C63;">${d.text}</span>
      </div>`;
  }).join("");
}

// ==================== VIEW 02: HISTORY SECTION ====================
function renderHistorySection() {
  // Update mini KPIs dynamically
  const total = historyRecords.length;
  const highCount = historyRecords.filter((r) => r.risk_tier === "high").length;
  const avgHba = total ? (historyRecords.reduce((s, r) => s + Number(r.input.HbA1c_level), 0) / total).toFixed(1).replace(".", ",") : "0,0";
  const avgGlu = total ? Math.round(historyRecords.reduce((s, r) => s + Number(r.input.blood_glucose_level), 0) / total) : 0;

  document.getElementById("history-mini-kpis").innerHTML = `
    <span class="mkpi-pill mkpi-mint">Total: <strong>${total}</strong></span>
    <span class="mkpi-pill mkpi-red"><span class="dot-red"></span>Risiko Tinggi: <strong>${highCount}</strong></span>
    <span class="mkpi-pill">Rata-rata HbA1c: <strong>${avgHba}%</strong></span>
    <span class="mkpi-pill">Gula Darah: <strong>${avgGlu} mg/dL</strong></span>
  `;

  // Update "Semua (N)" button label
  const allBtn = document.querySelector('#history-filter-pills .fpill[data-filter="all"]');
  if (allBtn) allBtn.textContent = `Semua (${total})`;

  // Filter & sort
  const q = (document.getElementById("history-search")?.value || "").trim().toLowerCase();
  const sortBy = document.getElementById("history-sort")?.value || "newest";

  let filtered = historyRecords.filter((r) => {
    if (historyFilter !== "all" && r.risk_tier !== historyFilter) return false;
    if (q) {
      const hay = `${r.dateTime} ${genderId(r.input.gender)} ${r.input.age} ${r.short_status} ${r.input.HbA1c_level} ${r.input.blood_glucose_level}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (sortBy === "highest") {
    filtered = [...filtered].sort((a, b) => b.probability_pct - a.probability_pct);
  } else if (sortBy === "lowest") {
    filtered = [...filtered].sort((a, b) => a.probability_pct - b.probability_pct);
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (historyPage > totalPages) historyPage = totalPages;
  const startIdx = (historyPage - 1) * PAGE_SIZE;
  const pageItems = filtered.slice(startIdx, startIdx + PAGE_SIZE);

  if (!selectedHistoryId || !filtered.some((r) => r.id === selectedHistoryId)) {
    selectedHistoryId = pageItems[0]?.id || null;
  }

  const tbody = document.getElementById("history-tbody");
  if (pageItems.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#647780;padding:28px;">Tidak ada riwayat skrining yang cocok dengan filter.</td></tr>`;
  } else {
    tbody.innerHTML = pageItems
      .map(
        (r) => `
      <tr class="${r.id === selectedHistoryId ? "row-selected" : ""}" onclick="selectHistoryRow('${r.id}')">
        <td>${r.dateTime}</td>
        <td><strong>${genderId(r.input.gender)}, ${Math.round(r.input.age)} thn</strong></td>
        <td class="td-teal">${Number(r.input.HbA1c_level).toFixed(1)}%</td>
        <td class="td-teal">${Math.round(r.input.blood_glucose_level)} mg/dL</td>
        <td>${Number(r.input.bmi).toFixed(1)}</td>
        <td class="text-right"><span class="risk-pill ${riskPillClass(r.risk_tier)}">${r.short_status}</span></td>
      </tr>`
      )
      .join("");
  }

  const endIdx = Math.min(filtered.length, startIdx + PAGE_SIZE);
  document.getElementById("history-count-label").textContent =
    filtered.length > 0 ? `Menampilkan ${startIdx + 1}–${endIdx} dari ${filtered.length} riwayat` : "0 riwayat ditemukan";

  // Pagination controls
  let pgHtml = `<button class="pg-btn" ${historyPage <= 1 ? "disabled" : ""} onclick="goHistoryPage(${historyPage - 1})">&lt;</button>`;
  for (let p = 1; p <= totalPages; p++) {
    pgHtml += `<button class="pg-btn ${p === historyPage ? "active" : ""}" onclick="goHistoryPage(${p})">${p}</button>`;
  }
  pgHtml += `<button class="pg-btn" ${historyPage >= totalPages ? "disabled" : ""} onclick="goHistoryPage(${historyPage + 1})">&gt;</button>`;
  document.getElementById("history-pagination").innerHTML = pgHtml;

  // Render right detail panel
  const selected = filtered.find((r) => r.id === selectedHistoryId);
  renderHistoryDetailPanel(selected);
}

function selectHistoryRow(id) {
  selectedHistoryId = id;
  renderHistorySection();
}

function goHistoryPage(p) {
  historyPage = p;
  renderHistorySection();
}

function renderHistoryDetailPanel(rawRec) {
  const panel = document.getElementById("history-detail-panel");
  if (!rawRec) {
    panel.innerHTML = `<div class="muted-label" style="padding:20px;text-align:center;">Pilih baris riwayat untuk melihat detail klinis.</div>`;
    return;
  }
  const rec = enrichRecord(rawRec);
  const inp = rec.input;
  const bmiInfo = bmiCategory(inp.bmi);
  const smokeTxt = SMOKE_LABELS[inp.smoking_history] || inp.smoking_history;

  panel.innerHTML = `
    <div>
      <div class="card-head">
        <h3>Detail Hasil Terpilih</h3>
        <span class="muted-label">${rec.dateBullet}</span>
      </div>

      <div class="detail-summary-box">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
          <span class="risk-pill ${riskPillClass(rec.risk_tier)}">${rec.short_status.toUpperCase()}</span>
          <span style="font-size:11px;color:#647780;">Model: ${rec.model_name || healthInfo.model_name}</span>
        </div>
        <div style="font-size:12px;color:#334155;">
          ${genderId(inp.gender)} &bull; ${Math.round(inp.age)} Thn &bull; ${smokeTxt} &bull; Hipertensi: ${inp.hypertension ? "Ya" : "Tidak"}
        </div>
      </div>

      <div class="detail-metrics-3">
        <div class="dm-box">
          <div class="dm-lbl">HbA1c</div>
          <div class="dm-val">${Number(inp.HbA1c_level).toFixed(1)}%</div>
          <div class="dm-sub">Target &lt; 5.7%</div>
        </div>
        <div class="dm-box">
          <div class="dm-lbl">Glukosa</div>
          <div class="dm-val">${Math.round(inp.blood_glucose_level)}</div>
          <div class="dm-sub">mg/dL</div>
        </div>
        <div class="dm-box">
          <div class="dm-lbl">BMI</div>
          <div class="dm-val">${Number(inp.bmi).toFixed(1)}</div>
          <div class="dm-sub">${bmiInfo.label}</div>
        </div>
      </div>

      <div style="font-size:12.5px;font-weight:700;">Faktor Pemicu Utama</div>
      <div class="trigger-pills">
        ${(rec.triggers || ["Indikator Terkendali"]).map((t) => `<span class="risk-pill ${rec.risk_tier === "high" ? "risk-high" : "risk-medium"}">${t}</span>`).join("")}
      </div>

      <div style="font-size:12.5px;font-weight:700;margin-bottom:5px;">Rekomendasi Singkat</div>
      <p style="font-size:12.5px;color:#647780;line-height:1.5;">${rec.recommendations[0].body}</p>
    </div>

    <button class="btn-download-outline" onclick="openPdfPreviewById('${rec.id}')">&darr; Unduh Laporan Ringkas</button>
  `;
}

function openPdfPreviewById(id) {
  const found = historyRecords.find((r) => r.id === id);
  if (found) openPdfPreview(found);
}

// ==================== CSV EXPORT ====================
function exportHistoryCsv() {
  const headers = ["ID", "Tanggal", "Jenis Kelamin", "Usia", "HbA1c (%)", "Gula Darah (mg/dL)", "BMI", "Hipertensi", "Penyakit Jantung", "Merokok", "Probabilitas (%)", "Status"];
  const rows = historyRecords.map((r) => [
    r.id,
    `"${r.dateTime}"`,
    genderId(r.input.gender),
    r.input.age,
    r.input.HbA1c_level,
    r.input.blood_glucose_level,
    r.input.bmi,
    r.input.hypertension ? "Ya" : "Tidak",
    r.input.heart_disease ? "Ya" : "Tidak",
    `"${SMOKE_LABELS[r.input.smoking_history] || r.input.smoking_history}"`,
    r.probability_pct,
    `"${r.short_status}"`,
  ]);
  const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `glucosense_riwayat_skrining_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ==================== INFO MODAL ====================
function openInfoModal() {
  const m = healthInfo.metrics || {};
  document.getElementById("info-metrics-grid").innerHTML = `
    <div class="im-box"><div class="im-lbl">Accuracy</div><div class="im-val">${(Number(m.accuracy || 0.9311) * 100).toFixed(2)}%</div></div>
    <div class="im-box"><div class="im-lbl">F1-Score (Kelas 1)</div><div class="im-val">${Number(m.f1_score || 0.6846).toFixed(4)}</div></div>
    <div class="im-box"><div class="im-lbl">Recall (Sensitivitas)</div><div class="im-val">${(Number(m.recall || 0.8473) * 100).toFixed(2)}%</div></div>
    <div class="im-box"><div class="im-lbl">Precision</div><div class="im-val">${(Number(m.precision || 0.5743) * 100).toFixed(2)}%</div></div>
    <div class="im-box"><div class="im-lbl">ROC-AUC</div><div class="im-val">${Number(m.roc_auc || 0.9753).toFixed(4)}</div></div>
    <div class="im-box"><div class="im-lbl">PR-AUC</div><div class="im-val">${Number(m.pr_auc || 0.8781).toFixed(4)}</div></div>
  `;
  document.getElementById("modal-info").classList.add("open");
}

function closeInfoModal() {
  document.getElementById("modal-info").classList.remove("open");
}

// ==================== INIT & EVENT LISTENERS ====================
async function initHealth() {
  try {
    const res = await fetch("/api/health");
    if (res.ok) {
      healthInfo = await res.json();
      renderHome();
    }
  } catch (e) {
    console.warn("Health endpoint not reachable yet:", e);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  historyRecords = loadHistory();
  selectedHistoryId = historyRecords[0]?.id || null;
  activeResultRecord = historyRecords[0] ? enrichRecord(historyRecords[0]) : null;

  // Bind segmented button groups
  ["seg-gender", "seg-hypertension", "seg-heart", "seg-smoking"].forEach((gid) => {
    document.querySelectorAll(`#${gid} .seg-btn`).forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(`#${gid} .seg-btn`).forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        scheduleLivePreview();
      });
    });
  });

  // Bind form sliders & numeric inputs
  ["inp-glucose", "inp-hba1c", "inp-bmi", "inp-age"].forEach((id) => {
    document.getElementById(id).addEventListener("input", scheduleLivePreview);
  });

  // Bind Chart 1 & Chart 3 toggles
  document.querySelectorAll("#toggle-chart1 button").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("#toggle-chart1 button").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      chart1Mode = b.dataset.mode;
      renderAnalyticsCharts();
    });
  });

  document.querySelectorAll("#toggle-chart3 button").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("#toggle-chart3 button").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      chart3Mode = b.dataset.mode;
      renderAnalyticsCharts();
    });
  });

  // Bind history filter controls
  document.getElementById("history-search").addEventListener("input", () => {
    historyPage = 1;
    renderHistorySection();
  });
  document.getElementById("history-sort").addEventListener("change", () => {
    historyPage = 1;
    renderHistorySection();
  });
  document.querySelectorAll("#history-filter-pills .fpill").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll("#history-filter-pills .fpill").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      historyFilter = b.dataset.filter;
      historyPage = 1;
      renderHistorySection();
    });
  });

  // Close modals on backdrop click
  ["modal-pdf", "modal-info"].forEach((mid) => {
    document.getElementById(mid).addEventListener("click", (e) => {
      if (e.target.id === mid) e.target.classList.remove("open");
    });
  });

  syncFormBadges();
  renderHome();
  renderAnalyticsCharts();
  renderHistorySection();
  initHealth();
});
