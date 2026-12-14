# Sprint Board

**Sprint aktif:** 4 (Selesai Sprint 0–4 · Rilis Final)   **Tanggal:** 2026-12-07 s.d. 2026-12-20
**Sprint Goal:** Pemilik punya dashboard ringkasan penuh, laporan bulanan + export Excel/PDF, upload file desain, dan backup rutin bulanan; sistem lolos UAT dan siap dipakai.

| Story/Tugas | Role | Poin | Status | Catatan |
|---|---|:-:|---|---|
| Sprint 0–3 (US-01 s.d. US-16) | All | 60 | Done | Tag `v0.1-sprint-1`, `v0.2-sprint-2`, `v0.3-sprint-3` |
| US-17 Dashboard ringkasan penuh | Back-end / Front-end | 5 | Done | `/` KPI + Recharts + deadline + stok |
| US-18 Laporan omzet & bahan | Back-end / Front-end | 5 | Done | `/laporan` |
| US-19 Export Excel/PDF | Back-end | 3 | Done | `/api/reports/export/excel` & `/api/reports/export/pdf` |
| US-20 Upload file desain | Back-end / Front-end | 3 | Done | `/api/orders/:id/files` |
| NFR Backup All & Rutin Bulanan | Back-end / Front-end / QA | – | Done | `/backup` + `.json.gz` + SHA-256 + cron bulanan |
| Regression test, UAT & Demo pemilik | QA / PO | – | Done | Unit `9/9`, Integration `2/2`, E2E desktop + mobile `360px` |

Status: To do → Doing → Review → Done (Done hanya jika memenuhi Definition of Done).

**Poin Done kumulatif:** 76 / 76    **Velocity sprint terakhir:** 16
