/* ============================================================
   GlucoSense — Frontend SPA Controller (Views 00, 01A, 01B, 01C, 02)
   ============================================================ */

const STORAGE_KEY = "glucosense_screening_history_v3";
const DEFAULT_PAGE_TITLE = document.title;
const GAUGE_CIRCUMFERENCE = 2 * Math.PI * 72; // r=72 -> 452.389

const SMOKE_LABELS = {
  never: "Tidak Pernah",
  former: "Mantan Perokok",
  current: "Aktif Merokok",
  "not current": "Tidak Aktif",
  ever: "Pernah Merokok",
  "No Info": "Tidak Ada Info",
};

// Default 150 seed records are loaded from /seed_history.js (SEED_HISTORY)

// Optional date filter on History page (YYYY-MM-DD, empty = all dates)
let historyDateFilter = "";

// Global state
let historyRecords = [];
let activeResultRecord = null;
let selectedHistoryId = null;
let historyFilter = "all";
let historyPage = 1;
const PAGE_SIZE = 10;
let chart1Mode = "corr";
let chart3Mode = "age";
let trendDays = 7;
let trendVolumeChart = null;
let trendClinicalChart = null;
let previewDebounce = null;
let healthInfo = {
  model_name: "XGBoost (Hyper Tuning)",
  model_full_name: "XGBoost Classifier (Hyper Tuning: lr=0.05, depth=6, n_est=150, sub=0.75, col=0.7, mcw=5, lam=2.0, thr=0.5581)",
  accuracy_pct: 93.74,
  metrics: { accuracy: 0.9374, precision: 0.6024, recall: 0.855, f1_score: 0.7068, roc_auc: 0.978, pr_auc: 0.8849 },
};

// ==================== STORAGE HELPERS ====================
function loadHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.warn("localStorage read failed", e);
  }
  return typeof SEED_HISTORY !== "undefined" ? SEED_HISTORY.slice() : [];
}

function saveHistory() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(historyRecords));
  } catch (e) {
    console.warn("localStorage save failed", e);
  }
}

function formatDateFromIso(isoDate) {
  const now = new Date();
  const parts = (isoDate || now.toISOString().slice(0, 10)).split("-").map(Number);
  const y = parts[0] || now.getFullYear();
  const mIdx = (parts[1] || now.getMonth() + 1) - 1;
  const d = parts[2] || now.getDate();
  const monthsShort = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const monthsFull = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
  const ms = monthsShort[mIdx] || "Nov";
  const mf = monthsFull[mIdx] || "November";
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  return {
    timestamp: `${y}-${String(mIdx + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}T${hh}:${mm}:00`,
    dateShort: `${d} ${ms} ${y}`,
    dateTime: `${d} ${ms} ${y}, ${hh}:${mm}`,
    dateBullet: `${d} ${ms} ${y} • ${hh}:${mm}`,
    dateFull: `${d} ${mf} ${y}, ${hh}:${mm} WIB`,
  };
}

function formatNowDates() {
  const now = new Date();
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return formatDateFromIso(iso);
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
      target: "70 – 139 mg/dL",
      value: `${Math.round(inp.blood_glucose_level)} mg/dL`,
      status: inp.blood_glucose_level >= 200 ? "Tinggi" : inp.blood_glucose_level >= 140 ? "Normal-Tinggi" : inp.blood_glucose_level < 70 ? "Rendah (Hipoglikemia)" : "Normal",
      tone: inp.blood_glucose_level >= 200 ? "danger" : inp.blood_glucose_level >= 140 || inp.blood_glucose_level < 70 ? "warn" : "safe",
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
  } else if (view === "history") {
    document.getElementById("nav-history").classList.add("active");
    renderHistorySection();
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function exportAnalyticsPdf() {
  document.body.classList.add("printing-analytics");
  const cleanup = () => {
    document.body.classList.remove("printing-analytics");
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
  setTimeout(cleanup, 1500);
}

// ==================== VIEW 00: HOME ====================
function renderHome() {
  const latest = historyRecords[0];
  const latestBox = document.getElementById("home-latest-box");
  const latestDate = document.getElementById("home-latest-date");
  const latestBtn = document.getElementById("home-latest-detail-btn");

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
    if (latestBtn) {
      latestBtn.textContent = "Lihat Detail Hasil →";
      latestBtn.onclick = openLatestResult;
    }
  } else {
    latestDate.textContent = "Belum ada data";
    latestBox.innerHTML = `
      <div class="muted-label" style="padding:6px 0;">
        Belum ada riwayat skrining tersimpan. Coba lakukan prediksi pertama Anda untuk melihat ringkasan di sini.
      </div>
    `;
    if (latestBtn) {
      latestBtn.textContent = "Mulai Skrining →";
      latestBtn.onclick = () => navigateTo("form");
    }
  }

  const tbody = document.getElementById("home-recent-tbody");
  if (historyRecords.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="5" style="text-align:center;color:#647780;padding:24px;">
          Belum ada riwayat pengecekan. Silakan klik <strong>Mulai Cek Risiko Sekarang</strong> untuk menambahkan data riwayat.
        </td>
      </tr>`;
  } else {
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
function getPatientMeta(rec) {
  const inp = rec?.input || {};
  const name = (rec?.patient_name || inp.patient_name || "").trim();
  const place = (rec?.birth_place || inp.birth_place || "").trim();
  const bdate = (rec?.birth_date || inp.birth_date || "").trim();
  let ttl = "";
  if (place && bdate) ttl = `${place}, ${formatDateFromIso(bdate).dateShort}`;
  else if (bdate) ttl = formatDateFromIso(bdate).dateShort;
  else if (place) ttl = place;
  return { name, place, bdate, ttl };
}

function syncAgeFromBirthDate() {
  const bdate = document.getElementById("inp-birth-date")?.value || "";
  if (!bdate) return;
  const parts = bdate.split("-").map(Number);
  if (parts.length !== 3) return;
  const dob = new Date(parts[0], parts[1] - 1, parts[2]);
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const mDiff = today.getMonth() - dob.getMonth();
  if (mDiff < 0 || (mDiff === 0 && today.getDate() < dob.getDate())) age -= 1;
  if (age >= 1 && age <= 110) {
    document.getElementById("inp-age").value = age;
    syncFormBadges();
    scheduleLivePreview();
  }
}

function validateFormInputs(requireIdentity = false) {
  const errors = [];
  const invalidIds = [];

  const nameEl = document.getElementById("inp-patient-name");
  const placeEl = document.getElementById("inp-birth-place");
  const dateEl = document.getElementById("inp-birth-date");
  const bmiEl = document.getElementById("inp-bmi");
  const ageEl = document.getElementById("inp-age");

  // Clear previous invalid highlights
  [nameEl, placeEl, dateEl, bmiEl, ageEl].forEach((el) => el?.classList.remove("input-invalid"));

  const patient_name = (nameEl?.value || "").trim();
  const birth_place = (placeEl?.value || "").trim();
  const birth_date = (dateEl?.value || "").trim();

  const rawBmi = (bmiEl?.value ?? "").toString().trim();
  const bmiNum = rawBmi === "" ? NaN : Number(rawBmi);
  const rawAge = (ageEl?.value ?? "").toString().trim();
  const ageNum = rawAge === "" ? NaN : Number(rawAge);

  if (requireIdentity) {
    if (!patient_name) {
      errors.push("Nama Lengkap Pasien wajib diisi.");
      invalidIds.push(nameEl);
    }
    if (!birth_place) {
      errors.push("Tempat Lahir wajib diisi.");
      invalidIds.push(placeEl);
    }
    if (!birth_date) {
      errors.push("Tanggal Lahir wajib diisi.");
      invalidIds.push(dateEl);
    }
  }

  if (Number.isNaN(bmiNum) || bmiNum < 10 || bmiNum > 95) {
    errors.push("BMI wajib diisi dengan nilai valid antara 10 – 95 kg/m².");
    invalidIds.push(bmiEl);
  }
  if (Number.isNaN(ageNum) || ageNum < 1 || ageNum > 110) {
    errors.push("Usia wajib diisi dengan nilai valid antara 1 – 110 tahun.");
    invalidIds.push(ageEl);
  }

  return { valid: errors.length === 0, errors, invalidIds, bmiNum, ageNum };
}

function showFormErrors(errors, invalidIds = []) {
  const box = document.getElementById("form-error-box");
  if (!box) return;
  if (!errors.length) {
    box.style.display = "none";
    box.innerHTML = "";
    return;
  }
  invalidIds.forEach((el) => el?.classList.add("input-invalid"));
  box.innerHTML = `
    <strong>⚠ Data belum lengkap atau tidak valid:</strong>
    <ul>${errors.map((e) => `<li>${e}</li>`).join("")}</ul>
  `;
  box.style.display = "block";
}

function renderInvalidPreviewState() {
  document.getElementById("preview-pct").textContent = "—";
  setGauge("preview-gauge-arc", 0);
  const pill = document.getElementById("preview-status-pill");
  pill.textContent = "PRATINJAU MENUNGGU INPUT VALID";
  pill.className = "preview-status-pill is-high";
  document.getElementById("preview-summary").textContent =
    "Masukkan nilai BMI (10–95 kg/m²) dan Usia (1–110 tahun) yang valid untuk menampilkan estimasi risiko.";
  const list = document.getElementById("preview-factors-list");
  list.innerHTML = `
    <li class="factor-row-item">
      <span class="factor-dot fdot-danger"></span>
      <div class="factor-text-col">
        <span class="factor-title-bold">Menunggu Indikator Medis Valid</span>
        <span class="factor-desc-clinical">Periksa kembali kolom BMI dan Usia pada formulir di sebelah kiri.</span>
      </div>
    </li>`;
}

function getFormPayload(isSubmit = false) {
  const gender = document.querySelector("#seg-gender .seg-btn.active")?.dataset.val || "Female";
  const hypertension = Number(document.querySelector("#seg-hypertension .seg-btn.active")?.dataset.val || 0);
  const heart_disease = Number(document.querySelector("#seg-heart .seg-btn.active")?.dataset.val || 0);
  const smoking_history = document.querySelector("#seg-smoking .seg-btn.active")?.dataset.val || "never";
  const age = Number(document.getElementById("inp-age").value);
  const bmi = Number(document.getElementById("inp-bmi").value);
  const HbA1c_level = Number(document.getElementById("inp-hba1c").value);
  const blood_glucose_level = Number(document.getElementById("inp-glucose").value);
  const patient_name = (document.getElementById("inp-patient-name")?.value || "").trim();
  const birth_place = (document.getElementById("inp-birth-place")?.value || "").trim();
  const birth_date = (document.getElementById("inp-birth-date")?.value || "").trim();

  return {
    gender, age, hypertension, heart_disease, smoking_history, bmi, HbA1c_level, blood_glucose_level,
    patient_name, birth_place, birth_date, save: Boolean(isSubmit),
  };
}

function syncFormBadges() {
  const p = getFormPayload();

  // Slider track fills
  const gluEl = document.getElementById("inp-glucose");
  const gluPct = ((p.blood_glucose_level - 40) / (300 - 40)) * 100;
  gluEl.style.background = `linear-gradient(to right, #0D5C63 ${gluPct}%, #DCE8EA ${gluPct}%)`;
  document.getElementById("form-glu-val").textContent = Math.round(p.blood_glucose_level);

  const gluBadge = document.getElementById("form-glu-badge");
  if (p.blood_glucose_level >= 200) {
    gluBadge.textContent = "Tinggi";
    gluBadge.className = "status-pill pill-danger-soft";
  } else if (p.blood_glucose_level >= 140) {
    gluBadge.textContent = "Waspada / Normal-Tinggi";
    gluBadge.className = "status-pill pill-lime";
  } else if (p.blood_glucose_level < 70) {
    gluBadge.textContent = "Rendah (Hipoglikemia)";
    gluBadge.className = "status-pill pill-danger-soft";
  } else {
    gluBadge.textContent = "Normal";
    gluBadge.className = "status-pill pill-safe-soft";
  }

  const hbaEl = document.getElementById("inp-hba1c");
  const hbaPct = ((p.HbA1c_level - 3.5) / (9.0 - 3.5)) * 100;
  hbaEl.style.background = `linear-gradient(to right, #0D5C63 ${hbaPct}%, #DCE8EA ${hbaPct}%)`;
  document.getElementById("form-hba1c-val").textContent = p.HbA1c_level.toFixed(1);

  const bmiValid = !Number.isNaN(p.bmi) && p.bmi >= 10 && p.bmi <= 95;
  const bmiBadge = document.getElementById("form-bmi-badge");
  if (!bmiValid) {
    bmiBadge.textContent = "Tidak Valid";
    bmiBadge.className = "status-pill pill-danger-soft";
  } else {
    const bmiInfo = bmiCategory(p.bmi);
    bmiBadge.textContent = bmiInfo.label;
    bmiBadge.className = `status-pill ${bmiInfo.tone === "danger" ? "pill-danger-soft" : bmiInfo.tone === "safe" ? "pill-safe-soft" : "pill-lime"}`;
  }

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
  } else if (p.blood_glucose_level < 70) {
    mGlu.textContent = "Rendah";
    mGlu.className = "mini-badge badge-danger";
  } else {
    mGlu.textContent = "Normal";
    mGlu.className = "mini-badge badge-safe";
  }

  const mBmi = document.getElementById("prev-mini-bmi-badge");
  if (!bmiValid) {
    document.getElementById("prev-mini-bmi").textContent = "—";
    mBmi.textContent = "Tidak Valid";
    mBmi.className = "mini-badge badge-danger";
  } else {
    const bmiInfo = bmiCategory(p.bmi);
    document.getElementById("prev-mini-bmi").textContent = p.bmi.toFixed(1);
    mBmi.textContent = bmiInfo.label;
    mBmi.className = `mini-badge ${bmiInfo.tone === "danger" ? "badge-danger" : bmiInfo.tone === "safe" ? "badge-safe" : "badge-soft"}`;
  }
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
    .slice(0, 4)
    .map((f) => {
      const dotCls =
        f.tone === "danger" ? "fdot-danger" : f.tone === "warn" ? "fdot-warn" : f.tone === "safe" ? "fdot-safe" : "fdot-info";
      return `
        <li class="factor-row-item">
          <span class="factor-dot ${dotCls}"></span>
          <div class="factor-text-col">
            <span class="factor-title-bold">${f.title}</span>
            <span class="factor-desc-clinical">${f.detail || ""}</span>
          </div>
        </li>`;
    })
    .join("");
}

function scheduleLivePreview() {
  syncFormBadges();
  clearTimeout(previewDebounce);
  const check = validateFormInputs(false);
  if (!check.valid) {
    renderInvalidPreviewState();
    return;
  }
  showFormErrors([]);
  previewDebounce = setTimeout(async () => {
    try {
      const data = await callPredictApi(getFormPayload(false));
      updateLivePreviewUI(data);
    } catch (err) {
      console.warn("Live preview API unavailable:", err);
    }
  }, 180);
}

async function submitPrediction() {
  const check = validateFormInputs(true);
  if (!check.valid) {
    showFormErrors(check.errors, check.invalidIds);
    const medicalCheck = validateFormInputs(false);
    if (!medicalCheck.valid) renderInvalidPreviewState();
    document.getElementById("form-error-box")?.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  showFormErrors([]);
  const btn = document.getElementById("btn-submit-predict");
  const txt = document.getElementById("btn-submit-text");
  btn.disabled = true;
  txt.textContent = "Menganalisis dengan GlucoSense...";

  try {
    const payload = { ...getFormPayload(), save: true };
    const data = await callPredictApi(payload);
    const dates = formatNowDates();
    const idNum = String(Math.floor(1000 + Math.random() * 9000));
    const record = enrichRecord({
      id: data.id || `GS-2026-${idNum}`,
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
  const pm = getPatientMeta(rec);
  const resProfEl = document.getElementById("res-profile-line");
  const baseLine = `${genderId(inp.gender)} &bull; ${Math.round(inp.age)} Tahun &bull; BMI ${Number(inp.bmi).toFixed(1)}`;
  resProfEl.innerHTML = pm.name
    ? `<div style="font-size:15px;font-weight:800;color:#FFFFFF;margin-bottom:2px;">${pm.name}</div>${pm.ttl ? `<div style="font-size:11.5px;color:rgba(255,255,255,0.78);margin-bottom:4px;">${pm.ttl}</div>` : ""}<div>${baseLine}</div>`
    : baseLine;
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

  // 4 Impact bars (with clinical status dot + description)
  document.getElementById("res-factors-bars").innerHTML = rec.factors
    .map((f, idx) => {
      const fillCls = f.tone === "danger" ? "" : f.tone === "warn" ? "f-med" : "f-low";
      const dotCls =
        f.tone === "danger" ? "fdot-danger" : f.tone === "warn" ? "fdot-warn" : f.tone === "safe" ? "fdot-safe" : "fdot-info";
      return `
        <div>
          <div class="impact-item-top">
            <span style="display:inline-flex;align-items:center;gap:8px;">
              <span class="factor-dot ${dotCls}" style="margin-top:0;"></span>
              <span>${f.title}</span>
            </span>
            <span class="risk-pill ${tonePillClass(f.tone)}">${f.impact_label}</span>
          </div>
          <div class="impact-track">
            <div class="impact-fill ${fillCls}" style="width:${f.score}%"></div>
          </div>
          ${f.detail ? `<div style="font-size:12.5px;color:#475569;margin-top:5px;line-height:1.45;">${f.detail}</div>` : ""}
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

  const pm = getPatientMeta(rec);
  const sheetEl = document.getElementById("a4-sheet-content");
  sheetEl.classList.remove("a4-sheet-multi");
  document.title = pm.name ? `Laporan_GlucoSense_${pm.name.replace(/\s+/g, "_")}` : DEFAULT_PAGE_TITLE;
  sheetEl.innerHTML = `
    <div class="a4-head">
      <div class="a4-brand">
        <div class="a4-logo-box">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path d="M12 2.75C12 2.75 6 9.5 6 14.25C6 17.5637 8.68629 20.25 12 20.25C15.3137 20.25 18 17.5637 18 14.25C18 9.5 12 2.75 12 2.75Z" stroke="#D9F93D" stroke-width="2"/>
            <circle cx="12" cy="14.5" r="2.2" fill="#D9F93D"/>
          </svg>
        </div>
        <div>
          <div class="a4-brand-name">GlucoSense</div>
          <div class="a4-brand-sub">Laporan Hasil Skrining Risiko Diabetes Melitus</div>
        </div>
      </div>
      <div class="a4-meta">
        <div><strong>ID Laporan: #${rec.id}</strong></div>
        <div>Tanggal Cetak: ${rec.dateFull || rec.dateTime}</div>
      </div>
    </div>

    ${pm.name || pm.ttl ? `<div class="a4-profile-bar" style="margin-bottom:8px;">
      <div>Nama Lengkap<strong>${pm.name || "-"}</strong></div>
      <div>Tempat, Tanggal Lahir<strong>${pm.ttl || "-"}</strong></div>
    </div>` : ""}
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
        <div style="font-size:10px;font-weight:800;letter-spacing:0.06em;color:#0D5C63;margin-bottom:5px;">KESIMPULAN SKRINING</div>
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
          (f) => {
            const dotCls =
              f.tone === "danger" ? "fdot-danger" : f.tone === "warn" ? "fdot-warn" : f.tone === "safe" ? "fdot-safe" : "fdot-info";
            const fillCls = f.tone === "danger" ? "" : f.tone === "warn" ? "f-med" : "f-low";
            const lblColor = f.tone === "danger" ? "#DC2626" : f.tone === "warn" ? "#D97706" : "#15803D";
            return `
        <div class="a4-factor-box">
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;font-weight:700;margin-bottom:5px;">
            <span style="display:inline-flex;align-items:center;gap:6px;">
              <span class="factor-dot ${dotCls}" style="margin-top:0;width:7px;height:7px;"></span>
              <span>${f.title}</span>
            </span>
            <span style="color:${lblColor};">${f.impact_label}</span>
          </div>
          <div class="impact-track" style="height:6px;margin-bottom:5px;">
            <div class="impact-fill ${fillCls}" style="width:${f.score}%"></div>
          </div>
          ${f.detail ? `<div style="font-size:10.5px;color:#475569;line-height:1.4;">${f.detail}</div>` : ""}
        </div>`;
          }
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
        <strong>PERHATIAN:</strong> Hasil ini merupakan skrining awal berbasis sistem pendukung keputusan klinis (GlucoSense) dan <strong>BUKAN</strong> merupakan pengganti diagnosis dokter.
      </div>
    </div>
  `;

  const modal = document.getElementById("modal-pdf");
  modal.classList.add("open");
  const vp = modal.querySelector(".a4-viewport");
  if (vp) vp.scrollTop = 0;
}

function closePdfModal() {
  document.getElementById("modal-pdf").classList.remove("open");
  document.getElementById("a4-sheet-content")?.classList.remove("a4-sheet-multi");
  document.title = DEFAULT_PAGE_TITLE;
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
  { label: "Penyakit Jantung (Ya)", pct: 32.14, text: "32,14%", cls: "" },
  { label: "Hipertensi (Ya)", pct: 27.90, text: "27,90%", cls: "" },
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
      <div class="hbar-row" style="grid-template-columns:160px 1fr 64px;">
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
  const avgHba = total ? (historyRecords.reduce((s, r) => s + Number(r.input.HbA1c_level), 0) / total).toFixed(1).replace(".", ",") + "%" : "—";
  const avgGlu = total ? Math.round(historyRecords.reduce((s, r) => s + Number(r.input.blood_glucose_level), 0) / total) + " mg/dL" : "—";

  document.getElementById("history-mini-kpis").innerHTML = `
    <span class="mkpi-pill mkpi-mint">Total: <strong>${total}</strong></span>
    <span class="mkpi-pill mkpi-red"><span class="dot-red"></span>Risiko Tinggi: <strong>${highCount}</strong></span>
    <span class="mkpi-pill">Rata-rata HbA1c: <strong>${avgHba}</strong></span>
    <span class="mkpi-pill">Gula Darah: <strong>${avgGlu}</strong></span>
  `;

  // Update "Semua (N)" button label
  const allBtn = document.querySelector('#history-filter-pills .fpill[data-filter="all"]');
  if (allBtn) allBtn.textContent = `Semua (${total})`;

  // Filter & sort
  const q = (document.getElementById("history-search")?.value || "").trim().toLowerCase();
  const sortBy = document.getElementById("history-sort")?.value || "newest";

  let filtered = historyRecords.filter((r) => {
    if (historyFilter !== "all" && r.risk_tier !== historyFilter) return false;
    if (historyDateFilter) {
      const recDate = (r.timestamp || "").slice(0, 10);
      if (recDate !== historyDateFilter) return false;
    }
    if (q) {
      const pm = getPatientMeta(r);
      const hay = `${r.dateTime} ${pm.name} ${pm.ttl} ${genderId(r.input.gender)} ${r.input.age} ${r.short_status} ${r.input.HbA1c_level} ${r.input.blood_glucose_level}`.toLowerCase();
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
      .map((r) => {
        const pm = getPatientMeta(r);
        const profileHtml = pm.name
          ? `<strong>${pm.name}</strong><div style="font-size:11px;color:#647780;">${genderId(r.input.gender)}, ${Math.round(r.input.age)} thn${pm.ttl ? ` &bull; ${pm.ttl}` : ""}</div>`
          : `<strong>${genderId(r.input.gender)}, ${Math.round(r.input.age)} thn</strong>`;
        return `
      <tr class="${r.id === selectedHistoryId ? "row-selected" : ""}" onclick="selectHistoryRow('${r.id}')">
        <td>${r.dateTime}</td>
        <td>${profileHtml}</td>
        <td class="td-teal">${Number(r.input.HbA1c_level).toFixed(1)}%</td>
        <td class="td-teal">${Math.round(r.input.blood_glucose_level)} mg/dL</td>
        <td>${Number(r.input.bmi).toFixed(1)}</td>
        <td class="text-right"><span class="risk-pill ${riskPillClass(r.risk_tier)}">${r.short_status}</span></td>
      </tr>`;
      })
      .join("");
  }

  const endIdx = Math.min(filtered.length, startIdx + PAGE_SIZE);
  document.getElementById("history-count-label").textContent =
    filtered.length > 0 ? `Menampilkan ${startIdx + 1}–${endIdx} dari ${filtered.length} riwayat` : "0 riwayat ditemukan";

  // Pagination controls (maksimal 3 tombol angka terlihat)
  const maxVisible = 3;
  let startPage = Math.max(1, historyPage - 1);
  let endPage = Math.min(totalPages, startPage + maxVisible - 1);
  if (endPage - startPage + 1 < maxVisible) {
    startPage = Math.max(1, endPage - maxVisible + 1);
  }

  let pgHtml = `<button class="pg-btn" ${historyPage <= 1 ? "disabled" : ""} onclick="goHistoryPage(${historyPage - 1})">&lt;</button>`;
  for (let p = startPage; p <= endPage; p++) {
    pgHtml += `<button class="pg-btn ${p === historyPage ? "active" : ""}" onclick="goHistoryPage(${p})">${p}</button>`;
  }
  pgHtml += `<button class="pg-btn" ${historyPage >= totalPages ? "disabled" : ""} onclick="goHistoryPage(${historyPage + 1})">&gt;</button>`;
  document.getElementById("history-pagination").innerHTML = pgHtml;

  // Render right detail panel
  const selected = filtered.find((r) => r.id === selectedHistoryId);
  renderHistoryDetailPanel(selected);

  // Render Analitik Tren Skrining charts & sync period dropdown labels
  renderHistoryTrends();
  updatePeriodMenuLabels();
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById("gs-toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

function getFilterDisplayInfo() {
  if (historyFilter === "high") return { label: "Risiko Tinggi", slug: "Risiko_Tinggi" };
  if (historyFilter === "medium") return { label: "Risiko Sedang", slug: "Risiko_Sedang" };
  if (historyFilter === "low") return { label: "Risiko Rendah", slug: "Risiko_Rendah" };
  return { label: "Semua", slug: "Semua" };
}

function updatePeriodMenuLabels() {
  const { label } = getFilterDisplayInfo();
  document.querySelectorAll("[data-period-badge]").forEach((el) => {
    el.textContent = label;
  });
}

function togglePeriodMenu(ev) {
  if (ev) ev.stopPropagation();
  updatePeriodMenuLabels();
  document.getElementById("period-dropdown")?.classList.toggle("open");
}

function openPeriodPdfReport(days) {
  document.getElementById("period-dropdown")?.classList.remove("open");

  const today = new Date();
  today.setHours(23, 59, 59, 999);
  const startDt = new Date(today);
  startDt.setHours(0, 0, 0, 0);
  startDt.setDate(startDt.getDate() - (days - 1));

  const toIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const startIso = toIso(startDt);
  const endIso = toIso(today);

  const items = historyRecords.filter((r) => {
    const recIso = (r.timestamp || "").slice(0, 10);
    if (!recIso || recIso < startIso || recIso > endIso) return false;
    if (historyFilter !== "all" && r.risk_tier !== historyFilter) return false;
    return true;
  });

  if (items.length === 0) {
    showToast("Tidak ada data skrining untuk kategori dan periode ini");
    return;
  }

  const { label: filterLabel, slug: filterSlug } = getFilterDisplayInfo();
  const monthsShort = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const fmtShort = (d) => `${d.getDate()} ${monthsShort[d.getMonth()]} ${d.getFullYear()}`;
  const rangeText = `${fmtShort(startDt)} – ${fmtShort(today)}`;
  const printDateText = formatNowDates().dateFull;

  const total = items.length;
  const avgHba = (items.reduce((s, r) => s + Number(r.input.HbA1c_level), 0) / total).toFixed(1).replace(".", ",");
  const avgGlu = Math.round(items.reduce((s, r) => s + Number(r.input.blood_glucose_level), 0) / total);
  const avgBmi = (items.reduce((s, r) => s + Number(r.input.bmi), 0) / total).toFixed(1).replace(".", ",");

  const lowCount = items.filter((r) => r.risk_tier === "low").length;
  const medCount = items.filter((r) => r.risk_tier === "medium").length;
  const highCount = items.filter((r) => r.risk_tier === "high").length;

  const breakdownHtml =
    historyFilter === "all"
      ? `
      <div class="a4-breakdown-bar">
        <span class="risk-pill risk-low">Risiko Rendah: ${lowCount}</span>
        <span class="risk-pill risk-medium">Risiko Sedang: ${medCount}</span>
        <span class="risk-pill risk-high">Risiko Tinggi: ${highCount}</span>
      </div>`
      : "";

  const rowsHtml = items
    .map((r, idx) => {
      const pm = getPatientMeta(r);
      const prof = pm.name
        ? `<strong>${pm.name}</strong><br/><span style="font-size:10px;color:#647780;">${genderId(r.input.gender)}, ${Math.round(r.input.age)} thn${pm.ttl ? ` • ${pm.ttl}` : ""}</span>`
        : `<strong>${genderId(r.input.gender)}, ${Math.round(r.input.age)} thn</strong>`;
      return `
      <tr>
        <td>${idx + 1}</td>
        <td>${r.dateTime}</td>
        <td>${prof}</td>
        <td class="td-teal">${Number(r.input.HbA1c_level).toFixed(1)}%</td>
        <td class="td-teal">${Math.round(r.input.blood_glucose_level)} mg/dL</td>
        <td>${Number(r.input.bmi).toFixed(1)}</td>
        <td class="text-right"><span class="risk-pill ${riskPillClass(r.risk_tier)}" style="font-size:10px;padding:3px 8px;">${r.short_status}</span></td>
      </tr>`;
    })
    .join("");

  const sheetEl = document.getElementById("a4-sheet-content");
  sheetEl.classList.add("a4-sheet-multi");
  sheetEl.innerHTML = `
    <div class="a4-head">
      <div class="a4-brand">
        <div class="a4-logo">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <path d="M12 2.75C12 2.75 6 9.5 6 14.25C6 17.5637 8.68629 20.25 12 20.25C15.3137 20.25 18 17.5637 18 14.25C18 9.5 12 2.75 12 2.75Z" stroke="#D9F93D" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            <circle cx="12" cy="14.5" r="2.2" fill="#D9F93D"/>
          </svg>
        </div>
        <div>
          <h2 style="font-size:16px;margin:0;">Laporan Ringkas Skrining GlucoSense</h2>
          <div style="font-size:11px;color:#647780;">Rekapitulasi Periode ${days} Hari Terakhir</div>
        </div>
      </div>
      <div class="a4-meta">
        <div><strong>Periode:</strong> ${rangeText}</div>
        <div><strong>Kategori:</strong> ${filterLabel}</div>
        <div><strong>Dicetak:</strong> ${printDateText}</div>
      </div>
    </div>

    <div class="a4-sec-title">1. Ringkasan Statistik (${filterLabel})</div>
    <div class="a4-kpi-grid">
      <div class="a4-kpi-box">
        <div class="kpi-lbl">Total Pasien</div>
        <div class="kpi-val">${total}</div>
      </div>
      <div class="a4-kpi-box">
        <div class="kpi-lbl">Rata-rata HbA1c</div>
        <div class="kpi-val">${avgHba}%</div>
      </div>
      <div class="a4-kpi-box">
        <div class="kpi-lbl">Rata-rata Gula Darah</div>
        <div class="kpi-val">${avgGlu} mg/dL</div>
      </div>
      <div class="a4-kpi-box">
        <div class="kpi-lbl">Rata-rata BMI</div>
        <div class="kpi-val">${avgBmi}</div>
      </div>
    </div>
    ${breakdownHtml}

    <div class="a4-sec-title">2. Daftar Pasien Terfilter (${total} Catatan)</div>
    <table class="a4-table">
      <thead>
        <tr>
          <th>No</th>
          <th>Tanggal &amp; Waktu</th>
          <th>Profil Pasien</th>
          <th>HbA1c</th>
          <th>Gula Darah</th>
          <th>BMI</th>
          <th class="text-right">Status Prediksi (%)</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="a4-footer">
      <div class="a4-disclaimer-box">
        <strong>PERHATIAN:</strong> Laporan ini disusun otomatis dari data skrining awal GlucoSense (${healthInfo.model_name || "XGBoost (Hyper Tuning)"}) dan <strong>BUKAN</strong> merupakan pengganti diagnosis medis profesional.
      </div>
    </div>
  `;

  document.title = `Laporan_GlucoSense_${filterSlug}_${days}Hari_${endIso}`;
  const modal = document.getElementById("modal-pdf");
  modal.classList.add("open");
  const vp = modal.querySelector(".a4-viewport");
  if (vp) vp.scrollTop = 0;
}

function setTrendRange(days) {
  trendDays = days === 30 ? 30 : 7;
  document.querySelectorAll("#trend-range-toggle button").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.days) === trendDays);
  });
  renderHistoryTrends();
}

function buildTrendSeries(days) {
  const monthsShort = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const byDate = {};
  historyRecords.forEach((r) => {
    const iso = (r.timestamp || "").slice(0, 10);
    if (!iso) return;
    if (!byDate[iso]) {
      byDate[iso] = { low: 0, medium: 0, high: 0, gluSum: 0, hbaSum: 0, count: 0 };
    }
    const bucket = byDate[iso];
    if (r.risk_tier === "high") bucket.high += 1;
    else if (r.risk_tier === "medium") bucket.medium += 1;
    else bucket.low += 1;

    const glu = Number(r.input?.blood_glucose_level);
    const hba = Number(r.input?.HbA1c_level);
    if (!Number.isNaN(glu) && !Number.isNaN(hba)) {
      bucket.gluSum += glu;
      bucket.hbaSum += hba;
      bucket.count += 1;
    }
  });

  const anchor = new Date();
  anchor.setHours(0, 0, 0, 0);

  const labels = [];
  const lowData = [];
  const medData = [];
  const highData = [];
  const avgGluData = [];
  const avgHbaData = [];
  const counts = [];

  for (let offset = days - 1; offset >= 0; offset--) {
    const dt = new Date(anchor);
    dt.setDate(anchor.getDate() - offset);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const d = String(dt.getDate()).padStart(2, "0");
    const iso = `${y}-${m}-${d}`;
    labels.push(`${dt.getDate()} ${monthsShort[dt.getMonth()]}`);

    const b = byDate[iso];
    if (!b) {
      lowData.push(0);
      medData.push(0);
      highData.push(0);
      avgGluData.push(null);
      avgHbaData.push(null);
      counts.push(0);
    } else {
      lowData.push(b.low);
      medData.push(b.medium);
      highData.push(b.high);
      counts.push(b.count);
      avgGluData.push(b.count ? Number((b.gluSum / b.count).toFixed(1)) : null);
      avgHbaData.push(b.count ? Number((b.hbaSum / b.count).toFixed(2)) : null);
    }
  }

  return { labels, lowData, medData, highData, avgGluData, avgHbaData, counts };
}

const hba1cRefLinePlugin = {
  id: "hba1cRefLine",
  afterDatasetsDraw(chart) {
    const yScale = chart.scales?.yHba1c;
    const area = chart.chartArea;
    if (!yScale || !area) return;
    const yPos = yScale.getPixelForValue(5.7);
    if (yPos < area.top || yPos > area.bottom) return;

    const ctx = chart.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = "rgba(124, 58, 237, 0.55)";
    ctx.moveTo(area.left, yPos);
    ctx.lineTo(area.right, yPos);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(124, 58, 237, 0.85)";
    ctx.font = "600 10px 'Plus Jakarta Sans', sans-serif";
    ctx.textAlign = "right";
    ctx.fillText("Normal HbA1c (5.7%)", area.right - 4, yPos - 5);
    ctx.restore();
  },
};

function renderHistoryTrends() {
  if (typeof Chart === "undefined") return;
  const volCanvas = document.getElementById("chart-trend-volume");
  const clinCanvas = document.getElementById("chart-trend-clinical");
  if (!volCanvas || !clinCanvas) return;

  const series = buildTrendSeries(trendDays);
  const maxTicks = trendDays === 30 ? 10 : 7;

  if (trendVolumeChart) {
    trendVolumeChart.data.labels = series.labels;
    trendVolumeChart.data.datasets[0].data = series.lowData;
    trendVolumeChart.data.datasets[1].data = series.medData;
    trendVolumeChart.data.datasets[2].data = series.highData;
    trendVolumeChart.options.scales.x.ticks.maxTicksLimit = maxTicks;
    trendVolumeChart.update();
  } else {
    trendVolumeChart = new Chart(volCanvas, {
      type: "bar",
      data: {
        labels: series.labels,
        datasets: [
          {
            label: "Risiko Rendah",
            data: series.lowData,
            backgroundColor: "#34D399",
            borderRadius: 4,
            borderSkipped: false,
          },
          {
            label: "Risiko Sedang",
            data: series.medData,
            backgroundColor: "#FBBF24",
            borderRadius: 4,
            borderSkipped: false,
          },
          {
            label: "Risiko Tinggi",
            data: series.highData,
            backgroundColor: "#F87171",
            borderRadius: 4,
            borderSkipped: false,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 450 },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: {
            position: "bottom",
            labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, pointStyle: "rectRounded", font: { family: "'Plus Jakarta Sans', sans-serif", size: 11, weight: "600" } },
          },
          tooltip: {
            backgroundColor: "#0F2A30",
            padding: 10,
            cornerRadius: 10,
            callbacks: {
              footer(items) {
                const total = items.reduce((sum, it) => sum + (it.parsed.y || 0), 0);
                return `Total Skrining: ${total} pasien`;
              },
            },
          },
        },
        scales: {
          x: {
            stacked: true,
            grid: { display: false },
            ticks: { maxTicksLimit: maxTicks, color: "#647780", font: { size: 11 } },
          },
          y: {
            stacked: true,
            beginAtZero: true,
            ticks: { precision: 0, color: "#647780", font: { size: 11 } },
            grid: { color: "#EEF3F5" },
          },
        },
      },
    });
  }

  if (trendClinicalChart) {
    trendClinicalChart.data.labels = series.labels;
    trendClinicalChart.data.datasets[0].data = series.avgGluData;
    trendClinicalChart.data.datasets[1].data = series.avgHbaData;
    trendClinicalChart.$sampleCounts = series.counts;
    trendClinicalChart.options.scales.x.ticks.maxTicksLimit = maxTicks;
    trendClinicalChart.update();
  } else {
    trendClinicalChart = new Chart(clinCanvas, {
      type: "line",
      plugins: [hba1cRefLinePlugin],
      data: {
        labels: series.labels,
        datasets: [
          {
            label: "Rata-rata Gula Darah (mg/dL)",
            data: series.avgGluData,
            yAxisID: "yGlucose",
            borderColor: "#0D5C63",
            backgroundColor: "rgba(13, 92, 99, 0.12)",
            borderWidth: 2.4,
            pointRadius: 3.5,
            pointHoverRadius: 5.5,
            tension: 0.3,
            spanGaps: true,
          },
          {
            label: "Rata-rata HbA1c (%)",
            data: series.avgHbaData,
            yAxisID: "yHba1c",
            borderColor: "#7C3AED",
            backgroundColor: "rgba(124, 58, 237, 0.12)",
            borderWidth: 2.4,
            pointRadius: 3.5,
            pointHoverRadius: 5.5,
            tension: 0.3,
            spanGaps: true,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 450 },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: {
            position: "bottom",
            labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, pointStyle: "circle", font: { family: "'Plus Jakarta Sans', sans-serif", size: 11, weight: "600" } },
          },
          tooltip: {
            backgroundColor: "#0F2A30",
            padding: 10,
            cornerRadius: 10,
            callbacks: {
              label(ctx) {
                const v = ctx.parsed.y;
                if (v === null || v === undefined) return `${ctx.dataset.label}: Tidak ada data`;
                return ctx.dataset.yAxisID === "yHba1c"
                  ? `Rata-rata HbA1c: ${v.toFixed(2)}%`
                  : `Rata-rata Gula Darah: ${v.toFixed(1)} mg/dL`;
              },
              footer(items) {
                const idx = items[0]?.dataIndex ?? 0;
                const n = trendClinicalChart?.$sampleCounts?.[idx] ?? 0;
                return `Jumlah Sampel: ${n} pasien`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { maxTicksLimit: maxTicks, color: "#647780", font: { size: 11 } },
          },
          yGlucose: {
            type: "linear",
            position: "left",
            title: { display: true, text: "Gula Darah (mg/dL)", color: "#0D5C63", font: { size: 11, weight: "700" } },
            ticks: { color: "#0D5C63", font: { size: 11 } },
            grid: { color: "#EEF3F5" },
          },
          yHba1c: {
            type: "linear",
            position: "right",
            min: 3.5,
            suggestedMax: 9.0,
            title: { display: true, text: "HbA1c (%)", color: "#7C3AED", font: { size: 11, weight: "700" } },
            ticks: { color: "#7C3AED", font: { size: 11 } },
            grid: { drawOnChartArea: false },
          },
        },
      },
    });
    trendClinicalChart.$sampleCounts = series.counts;
  }
}

function selectHistoryRow(id) {
  selectedHistoryId = id;
  renderHistorySection();
}

function goHistoryPage(p) {
  historyPage = p;
  renderHistorySection();
}

function clearHistoryDate() {
  historyDateFilter = "";
  const inp = document.getElementById("history-date-input");
  const txt = document.getElementById("history-date-text");
  const clr = document.getElementById("history-date-clear");
  if (inp) inp.value = "";
  if (txt) txt.textContent = "Pilih Tanggal";
  if (clr) clr.style.display = "none";
  historyPage = 1;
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

  const pm = getPatientMeta(rec);
  panel.innerHTML = `
    <div>
      <div class="card-head">
        <h3>Detail Hasil Terpilih</h3>
        <span class="muted-label">${rec.dateBullet}</span>
      </div>

      <div class="detail-summary-box">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
          <span class="risk-pill ${riskPillClass(rec.risk_tier)}">${rec.short_status.toUpperCase()}</span>
        </div>
        ${pm.name ? `<div style="font-size:13.5px;font-weight:800;color:#0F2A30;margin-bottom:2px;">${pm.name}</div>` : ""}
        ${pm.ttl ? `<div style="font-size:11.5px;color:#647780;margin-bottom:4px;">TTL: ${pm.ttl}</div>` : ""}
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
  const headers = ["ID", "Tanggal", "Nama Lengkap", "Tempat Lahir", "Tanggal Lahir", "Jenis Kelamin", "Usia", "HbA1c (%)", "Gula Darah (mg/dL)", "BMI", "Hipertensi", "Penyakit Jantung", "Merokok", "Probabilitas (%)", "Status"];
  const rows = historyRecords.map((r) => {
    const pm = getPatientMeta(r);
    return [
      r.id,
      `"${r.dateTime}"`,
      `"${pm.name}"`,
      `"${pm.place}"`,
      `"${pm.bdate}"`,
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
    ];
  });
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
    <div class="im-box"><div class="im-lbl">Accuracy</div><div class="im-val">${(Number(m.accuracy || 0.9374) * 100).toFixed(2)}%</div></div>
    <div class="im-box"><div class="im-lbl">F1-Score (Kelas 1)</div><div class="im-val">${Number(m.f1_score || 0.7068).toFixed(4)}</div></div>
    <div class="im-box"><div class="im-lbl">Recall (Sensitivitas)</div><div class="im-val">${(Number(m.recall || 0.8550) * 100).toFixed(2)}%</div></div>
    <div class="im-box"><div class="im-lbl">Precision</div><div class="im-val">${(Number(m.precision || 0.6024) * 100).toFixed(2)}%</div></div>
    <div class="im-box"><div class="im-lbl">ROC-AUC</div><div class="im-val">${Number(m.roc_auc || 0.9780).toFixed(4)}</div></div>
    <div class="im-box"><div class="im-lbl">PR-AUC</div><div class="im-val">${Number(m.pr_auc || 0.8849).toFixed(4)}</div></div>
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

async function syncHistoryFromTiDB() {
  try {
    const res = await fetch("/api/history");
    if (!res.ok) return;
    const data = await res.json();
    if (data.source === "tidb" && Array.isArray(data.items) && data.items.length > 0) {
      const seen = new Set(data.items.map((r) => r.id));
      const merged = [...data.items, ...historyRecords.filter((r) => !seen.has(r.id))];
      historyRecords = merged;
      saveHistory();
      selectedHistoryId = historyRecords[0]?.id || null;
      renderHistorySection();
    }
  } catch (e) {
    console.warn("TiDB history sync skipped:", e);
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

  // Bind history date picker
  const histDateInput = document.getElementById("history-date-input");
  const histDatePill = document.getElementById("history-date-pill");
  const histDateText = document.getElementById("history-date-text");
  const histDateClear = document.getElementById("history-date-clear");
  if (histDateInput) {
    histDateInput.addEventListener("change", (e) => {
      historyDateFilter = e.target.value || "";
      if (histDateText) {
        histDateText.textContent = historyDateFilter ? formatDateFromIso(historyDateFilter).dateShort : "Pilih Tanggal";
      }
      if (histDateClear) {
        histDateClear.style.display = historyDateFilter ? "grid" : "none";
      }
      historyPage = 1;
      renderHistorySection();
    });
  }
  if (histDatePill && histDateInput) {
    histDatePill.addEventListener("click", () => {
      if (typeof histDateInput.showPicker === "function") {
        try { histDateInput.showPicker(); } catch (_) {}
      }
    });
  }

  // Close modals on backdrop click & close period dropdown on outside click
  document.addEventListener("click", (e) => {
    const wrap = document.getElementById("period-report-wrap");
    if (wrap && !wrap.contains(e.target)) {
      document.getElementById("period-dropdown")?.classList.remove("open");
    }
  });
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
  syncHistoryFromTiDB();
});
