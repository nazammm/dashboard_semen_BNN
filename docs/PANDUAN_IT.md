# Panduan IT — build & deploy (Windows Server + IIS, HTTPS, SQL Server)

Aplikasi = frontend React (`frontend/`) + backend ASP.NET Core 8 (`backend/Sementrack.Api`), satu paket di IIS.
Database = SQL Server, database `MARKETING_ANALIS` (skema `dbo`, `sementrack`, `auth_local`).

## 0. Status verifikasi
- Frontend: `npm run build` lolos.
- Backend: kompilasi lolos terhadap stub API (`-p:UseStubs=true`); tes parser/aturan akses 123 lulus, parser identik dengan server uji Node
  (`tools/web_mssql/server.js`) yang sudah dipakai harian terhadap database ini. Backend ASP.NET dengan paket asli
  (Microsoft.Data.SqlClient, BCrypt.Net-Next) **belum pernah dijalankan** terhadap database: langkah 1 wajib.

## 1. Verifikasi backend (mesin dengan akses NuGet)
```
cd backend
dotnet new sln -n Sementrack; dotnet sln add Sementrack.Core Sementrack.Api Sementrack.Core.Tests   # sekali saja
dotnet run --project Sementrack.Core.Tests -- cases.json node_out.json   # harus: "Gagal: 0"
dotnet build Sementrack.Api -c Release                                    # harus 0 error
```
`backend/stubs` hanya untuk pengecekan kompilasi tanpa NuGet — boleh diabaikan.

## 2. Database
Sudah disiapkan pemilik aplikasi: skrip `docs/mssql/NN_*.sql` dijalankan berurutan di SSMS (file `cek_*` / `NN_cek_*` hanya pemeriksaan).
Akun database aplikasi butuh: baca semua view `sementrack` / `dbo`, `EXECUTE` prosedur `sementrack.*`, `SELECT` fungsi tabel
`sementrack.*` / `dbo.dashboard_*`, tulis tabel `auth_local.*` (akun, sesi, hak halaman, log aktivitas).

## 3. Konfigurasi (environment variable di Application Pool; JANGAN di repo)
| Variabel | Isi |
|---|---|
| `DB_SERVER` | seperti kotak "Server name" SSMS: `NAMA`, `NAMA\INSTANCE`, atau `host,port` |
| `DB_NAME` | `MARKETING_ANALIS` (bawaan) |
| `DB_USER` / `DB_PASSWORD` | login SQL. Kosongkan `DB_USER` untuk Windows authentication (identitas Application Pool) |
| `DB_ENCRYPT` / `DB_TRUST_CERT` | bawaan `true` / `true`. Isi `DB_TRUST_CERT=false` bila SQL Server memakai sertifikat tepercaya |
| `DB_POOL_MAX` | opsional, bawaan `10` |
| `DB_TIMEOUT_SECONDS` | opsional, bawaan `300` (simpan data besar dari Kelola Data / Nazam Auto Task bisa lebih dari 1 menit) |
| `SESSION_HOURS` | `8` |
| `ALLOWED_ORIGIN` | kosongkan (satu origin) |
| `LOGIN_IP_LIMIT` | opsional, bawaan `true`. `false` HANYA bila semua pengguna terlihat dari satu IP (proxy tanpa IP asli) |
| `BOOTSTRAP_ADMIN_USER` / `BOOTSTRAP_ADMIN_PASSWORD` | hanya bila `auth_local.users` kosong (min 12 karakter); hapus setelah start pertama |

Akun yang sudah ada di `auth_local.users` (hash bcrypt) tetap dipakai.

## 4. Build paket
```
.\build.ps1        # -> folder .\publish (backend + frontend di wwwroot)
```
Sub-folder (mis. `https://bangunsukses.com/Dashboard_semen/`): build frontend dengan `$env:VITE_BASE='/Dashboard_semen/'`,
lalu jadikan `Dashboard_semen` sebuah *IIS Application* berisi folder `publish`. Kestrel tanpa IIS: set `PATH_BASE=/Dashboard_semen`.

## 5. IIS + HTTPS
1. Pasang **.NET 8 Hosting Bundle**, restart IIS.
2. Site / Application → physical path = `publish`; Application Pool **No Managed Code**.
3. Binding HTTPS dengan sertifikat bangunsukses.com (aplikasi memakai HTTPS redirect + HSTS).
4. Environment variable di Configuration Editor → `system.webServer/aspNetCore/environmentVariables`.
5. Upload data sampai 24 MB per kiriman: bila `requestFiltering/maxAllowedContentLength` diatur, minimal `26214400`.
   Hosting out-of-process: `requestTimeout` di `web.config` minimal `00:05:00`.
6. Server IIS harus bisa menjangkau SQL Server (port 1433 atau port instance).
7. Cek: `https://.../api/` → `{"ok":true,...}`, lalu login.

## 6. Keamanan (ringkas)
Sesi = token acak di `auth_local.sessions` (8 jam), password bcrypt, throttle login per akun+IP, spv/sales dipaksa server ke distributornya,
whitelist tabel/fungsi per role (`Sementrack.Core/AccessRules.cs`), header CSP/HSTS, galat database tidak dikirim ke browser.
Body request: 256 KB untuk endpoint umum; endpoint upload admin 12–24 MB. Bacaan data di-cache 10 menit (view berat 30 menit) dan
dikosongkan setiap kali data disimpan lewat aplikasi.
