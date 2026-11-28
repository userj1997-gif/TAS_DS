# GlucoSense AI — Panduan Deploy ke Vercel

Aplikasi web full-stack **GlucoSense AI** siap langsung di-deploy ke **Vercel** (Frontend SPA statis + Backend Python Serverless FastAPI menggunakan `models/glucosense_grand_champion.joblib`, tanpa database eksternal karena riwayat disimpan di `localStorage`).

---

## Struktur Proyek (`glucosense-web/`)

```text
glucosense-web/
├── api/
│   └── predict.py                          # Vercel Python Serverless (FastAPI: GET /api/health, POST /api/predict)
├── models/
│   └── glucosense_grand_champion.joblib    # Model pemenang Active Ensemble (XGBoost + Decision Tree 30:70, ~41 KB)
├── public/
│   ├── index.html                          # 5 Tampilan UI Final (00, 01A, 01B, 01C A4 PDF, 02 Analitik & Riwayat)
│   ├── styles.css                          # Sistem desain GlucoSense AI + @media print A4 presisi
│   └── app.js                              # Logika SPA, live preview API, localStorage, & ekspor CSV
├── requirements.txt                        # Dependency super ramping khusus inferensi
├── vercel.json                             # Konfigurasi routing & bundling models/**
└── README_DEPLOY_VERCEL.md                 # Panduan ini
```

---

## 1. Menjalankan & Menguji di Lokal

```bash
cd glucosense-web
pip install -r requirements.txt uvicorn
uvicorn api.predict:app --reload --port 8000
```

Atau uji endpoint secara langsung via Python:
- `GET http://localhost:8000/api/health`
- `POST http://localhost:8000/api/predict`

---

## 2. Langkah Push ke GitHub

Jika ingin menjadikan `glucosense-web/` sebagai root repositori GitHub tersendiri:

```bash
cd glucosense-web
git init
git add .
git commit -m "Deploy GlucoSense AI full-stack web app"
git branch -M main
git remote add origin https://github.com/<USERNAME>/<NAMA-REPO>.git
git push -u origin main
```

> **Alternatif (monorepo):** Jika Anda push seluruh folder `c:\TAS_DS` ke GitHub, cukup atur **Root Directory = `glucosense-web`** saat mengimpor proyek di dashboard Vercel.

---

## 3. Deploy ke Vercel (Gratis & Otomatis)

### Opsi A — Melalui Dashboard Vercel (Direkomendasikan)
1. Buka [vercel.com/new](https://vercel.com/new) dan login dengan akun GitHub Anda.
2. Pilih repositori **GlucoSense AI** yang baru saja di-push.
3. Pada pengaturan **Configure Project**:
   - **Framework Preset:** `Other`
   - **Root Directory:** `.` (atau `glucosense-web` jika monorepo)
   - **Output Directory:** `public`
4. Klik **Deploy** dan tunggu ~1–2 menit hingga proses build selesai.
5. Setelah live, verifikasi:
   - Buka `https://<domain-anda>.vercel.app/api/health` → pastikan mengembalikan `"status": "ok"`.
   - Buka `https://<domain-anda>.vercel.app/` → coba halaman `00`, `01A`, `01B`, preview cetak PDF `01C`, dan `02`.

### Opsi B — Melalui Vercel CLI
```bash
npm i -g vercel
cd glucosense-web
vercel --prod
```

---

## Catatan Penting Vercel Serverless
- `vercel.json` sudah menyertakan `"includeFiles": "models/**"` agar file `models/glucosense_grand_champion.joblib` (40,8 KB) ikut terbungkus di dalam fungsi Python serverless.
- `requirements.txt` hanya memuat library inferensi inti (`fastapi`, `joblib`, `scikit-learn`, `numpy`, `pandas`, `xgboost`, `pydantic`) tanpa `matplotlib`, `seaborn`, atau `jupyter` agar ukuran bundle tetap ramping.
- **Disclaimer Medis:** Aplikasi ini adalah alat bantu skrining awal berbasis Machine Learning dan bukan pengganti diagnosis dokter.
