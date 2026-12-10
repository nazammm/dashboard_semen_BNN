# SEMENTRACK API (ASP.NET Core 8, SQL Server)

Port dari `tools/web_mssql/server.js` (server uji yang dipakai harian terhadap database yang sama); kontrak API identik.
Folder: Sementrack.Core (aturan akses, parser query, throttle login — tanpa paket luar), Sementrack.Core.Tests (uji),
Sementrack.Api (Web API), stubs (HANYA untuk cek kompilasi tanpa NuGet: `dotnet build Sementrack.Api -p:UseStubs=true`).

## Jalankan
    dotnet run --project Sementrack.Core.Tests -- cases.json node_out.json   # parser vs server.js + aturan akses
    dotnet build Sementrack.Api
    # konfigurasi (environment variable): DB_SERVER, DB_NAME, DB_USER, DB_PASSWORD (lihat docs/PANDUAN_IT.md)

## Kontrak API (prefix /api)
POST rpc/login · POST auth/logout · POST rpc/{fn} · GET {table} (?eq./gte./lte./gt./lt./in., order, limit, offset, Prefer: count=exact)
GET data-freshness · GET toko-count · POST activity/log · GET excel[/<data>.csv] (Basic auth, Power Query)
Admin: users, role-pages, activity, distributor-list · sellin/* · outstanding/* · tabel/* · transaksi/* · data/* (Kelola Data, Nazam Auto Task)
Logika tulis ada di prosedur SQL Server `sementrack.*` (docs/mssql); pesan pengguna bernomor 52023 -> HTTP 400.
