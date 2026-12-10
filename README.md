# SEMENTRACK — Dashboard Distribusi Semen (React + ASP.NET Core + SQL Server)

| Lapisan | Teknologi |
|---|---|
| Frontend | React 18 + TypeScript + Tailwind CSS (Vite) — folder `frontend/` |
| Backend | ASP.NET Core 8 Web API (minimal API) + Microsoft.Data.SqlClient — folder `backend/` |
| Database | SQL Server `MARKETING_ANALIS`, schema `dbo`, `sementrack`, `auth_local` — skrip `docs/mssql/` |

Satu aplikasi: backend menyajikan API di `/api/*` dan hasil build frontend dari `wwwroot` (tanpa CORS).

- Cara build & deploy: [`docs/PANDUAN_IT.md`](docs/PANDUAN_IT.md)
- Catatan backend & kontrak API: [`backend/README.md`](backend/README.md)

Rahasia (password database, sertifikat) TIDAK ada di repo — diisi lewat environment variable di server.
