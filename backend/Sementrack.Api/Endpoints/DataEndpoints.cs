using System.Text;
using System.Text.Json;
using Sementrack.Api.Data;
using Sementrack.Api.Security;
using Sementrack.Core;

namespace Sementrack.Api.Endpoints;

/// <summary>Baca data dashboard: RPC fungsi tabel, GET /{table} bergaya PostgREST, jumlah toko, kesegaran data, log aktivitas, Excel (CSV).</summary>
internal static class DataEndpoints
{
    private const int DefaultRows = 1000;   // bila klien tidak menulis limit
    private const int MaxRows = 10000;      // batas keras per request (klien halaman-per-halaman bila lebih banyak)

    public static void Map(RouteGroupBuilder api)
    {
        // ---- POST /api/activity/log: catat halaman dibuka / unduhan ----
        api.MapPost("/activity/log", async (HttpContext ctx, AuthService auth, ILogger<Db> log) =>
        {
            var (s, st, err) = await auth.GetSessionAsync(ctx);
            if (s is null) return Helpers.Error(st, err!);
            var (b, _) = await Helpers.ReadBodyAsync(ctx.Request);
            var ev = b.GetString("event_type");
            if (ev is "page_view" or "download")
            {
                var page = b.GetString("page_id"); var detail = b.GetString("detail");
                auth.LogActivity(log, s.Username, s.Role, s.Name, ev, page is { Length: <= 100 } ? page : null, detail is null ? null : detail[..Math.Min(detail.Length, 200)]);
            }
            return Helpers.Json(new { ok = true });
        });

        // ---- GET /api/data-freshness ----
        api.MapGet("/data-freshness", async (HttpContext ctx, AuthService auth, Db db, ILogger<Db> log) =>
        {
            var (s, st, err) = await auth.GetSessionAsync(ctx);
            if (s is null) return Helpers.Error(st, err!);
            try { var r = await db.OneAsync("SELECT MAX(do_date) AS max_do_date FROM dbo.transaksi"); return Helpers.Json(new { max_do_date = r?["max_do_date"] }); }
            catch (Exception e) { log.LogError(e, "[data-freshness]"); return Helpers.Error(500, "Gagal mengambil kesegaran data."); }
        });

        // ---- GET /api/toko-count: jumlah toko terdaftar (subdist bukan toko) ----
        api.MapGet("/toko-count", async (HttpContext ctx, AuthService auth, Db db, ILogger<Db> log) =>
        {
            var (s, st, err) = await auth.GetSessionAsync(ctx);
            if (s is null) return Helpers.Error(st, err!);
            try
            {
                var access = AccessRules.ComputeAccess(s.Role, await auth.GetPagesForRoleAsync(s.Role));
                if (!access.Tables.Contains("v_toko_agg")) return Helpers.Error(403, "role ini tidak boleh mengakses data ini");
                var where = " WHERE NOT EXISTS (SELECT 1 FROM sementrack.subdist_customer sc WHERE sc.dist_code = a.dist_code AND sc.customer_code = a.cust_code)";
                var pars = new List<object?>();
                if (AccessRules.DistScopedRoles.Contains(s.Role))
                {
                    if (string.IsNullOrEmpty(s.DistCode)) return Helpers.Json(new { count = 0 });
                    pars.Add(s.DistCode); where += " AND a.[dist_code] IN (@p1)";
                }
                var r = await db.QueryCachedAsync($"SELECT COUNT(DISTINCT a.[cust_code]) AS c FROM {AccessRules.ReadAlias["v_toko_agg"]} a{where}", pars);
                return Helpers.Json(new { count = r.Count > 0 ? r[0]["c"] : 0 });
            }
            catch (Exception e) { log.LogError(e, "[toko-count]"); return Helpers.Error(500, "Gagal menghitung toko."); }
        });

        // ---- POST /api/rpc/{fn}: SELECT * FROM skema.fn(@p1, ...) ORDER BY ...; array dikirim sebagai teks JSON ----
        api.MapPost("/rpc/{fn}", async (string fn, HttpContext ctx, AuthService auth, Db db, ILogger<Db> log) =>
        {
            if (fn == "login") return Helpers.Error(404, "unknown function"); // ditangani endpoint login
            var (s, st, err) = await auth.GetSessionAsync(ctx);
            if (s is null) return Helpers.Error(st, err!);
            if (!AccessRules.AllowedFunctions.TryGetValue(fn, out var argNames)) return Helpers.Error(404, "unknown function");
            try
            {
                var access = AccessRules.ComputeAccess(s.Role, await auth.GetPagesForRoleAsync(s.Role));
                if (!access.Functions.Contains(fn)) return Helpers.Error(403, "role ini tidak boleh memanggil fungsi ini");
                var (body, _) = await Helpers.ReadBodyAsync(ctx.Request);
                var distCodes = s.DistCode is { Length: > 0 } ? new[] { s.DistCode } : Array.Empty<string>();
                var force = argNames.Contains("p_dist_code") && AccessRules.MustForceDistScope(s.Role, fn);

                if (fn == "dashboard_store_year" && AccessRules.DistScopedRoles.Contains(s.Role))
                {
                    var ada = distCodes.Length == 0 ? new() : await db.QueryAsync(
                        "SELECT 1 AS ada FROM sementrack.toko_distributor WHERE cust_code = @p1 AND dist_code IN (SELECT value FROM OPENJSON(@p2))",
                        new object?[] { body.GetString("p_customer_code"), Helpers.ToJson(distCodes) });
                    if (ada.Count == 0) return Helpers.Json(Array.Empty<object>());
                }

                var pars = new List<object?>();
                foreach (var name in argNames)
                {
                    if (name == "p_dist_code" && force) { pars.Add(Helpers.ToJson(distCodes)); continue; }
                    var v = body.Get(name);
                    if (v is null || v.Value.ValueKind == JsonValueKind.Null) pars.Add(null);
                    else if (v.Value.ValueKind == JsonValueKind.Array) pars.Add(Helpers.ToJson(v.Value.EnumerateArray().Select(Helpers.ScalarToString).ToList()));
                    else if (name == "p_dist_code") pars.Add(Helpers.ToJson(new[] { Helpers.ScalarToString(v.Value) }));
                    else pars.Add(Helpers.ScalarToString(v.Value));
                }
                var schema = AccessRules.RpcSchema.TryGetValue(fn, out var sc) ? sc : "dbo";
                var order = AccessRules.RpcOrder.TryGetValue(fn, out var o) ? " ORDER BY " + o : "";
                var sql = $"SELECT * FROM {schema}.{fn}({string.Join(", ", pars.Select((_, i) => "@p" + (i + 1)))}){order}";
                return Helpers.Json(await db.QueryCachedAsync(sql, pars));
            }
            catch (Exception e)
            {
                if (Helpers.GalatNilai.Contains(Helpers.SqlNumber(e))) return Helpers.Error(400, "parameter tidak valid");
                log.LogError(e, "[RPC {Fn}]", fn);
                return Helpers.Error(500, "query failed");
            }
        });

        // ---- GET /api/excel[/<data>.csv]: Power Query di Excel, Basic auth akun web ----
        api.MapGet("/excel", (HttpContext ctx, AuthService auth, Db db, LoginThrottle th, ILogger<Db> log) => ExcelEndpoint.HandleAsync(ctx, auth, db, th, log, ""));
        api.MapGet("/excel/{nama}", (string nama, HttpContext ctx, AuthService auth, Db db, LoginThrottle th, ILogger<Db> log) => ExcelEndpoint.HandleAsync(ctx, auth, db, th, log, nama));

        // ---- GET /api/{table}: baca view / tabel yang diizinkan, filter bergaya PostgREST ----
        api.MapGet("/{table}", async (string table, HttpContext ctx, AuthService auth, Db db, ILogger<Db> log) =>
        {
            var (s, st, err) = await auth.GetSessionAsync(ctx);
            if (s is null) return Helpers.Error(st, err!);
            if (!AccessRules.AllowedTables.Contains(table)) return Helpers.Error(404, "unknown table");
            var sqlTable = AccessRules.ReadAlias.TryGetValue(table, out var alias) ? alias : "dbo." + table;
            try
            {
                var access = AccessRules.ComputeAccess(s.Role, await auth.GetPagesForRoleAsync(s.Role));
                if (!access.Tables.Contains(table)) return Helpers.Error(403, "role ini tidak boleh mengakses data ini");
                ParsedQuery pq;
                try { pq = QueryParser.Parse(ctx.Request.Query.SelectMany(kv => kv.Value.Select(v => new KeyValuePair<string, string>(kv.Key, v ?? "")))); }
                catch (ArgumentException e) { return Helpers.Error(400, e.Message); }
                if (AccessRules.DistScopedRoles.Contains(s.Role) && AccessRules.TablesWithDistCode.Contains(table))
                {
                    if (string.IsNullOrEmpty(s.DistCode)) return Helpers.Json(Array.Empty<object>());
                    pq.Where.Add($"[dist_code] IN ({pq.AddParam(s.DistCode)})");
                }
                var whereSql = pq.Where.Count > 0 ? " WHERE " + string.Join(" AND ", pq.Where) : "";
                if (ctx.Request.Headers["Prefer"].ToString() == "count=exact")
                {
                    var c = await db.QueryCachedAsync($"SELECT COUNT(*) AS c FROM {sqlTable}{whereSql}", pq.Params.Cast<object?>());
                    ctx.Response.Headers["Content-Range"] = $"0-0/{c[0]["c"]}";
                }
                var lim = pq.Limit is int l ? Math.Clamp(l, 0, MaxRows) : DefaultRows;
                var off = pq.Offset is int of ? Math.Max(of, 0) : 0;
                // view berat: dihitung SEKALI utuh (cache 30 menit), halaman berikutnya cukup dipotong di memori
                if (AccessRules.HeavyViews.Contains(table))
                {
                    var semua = await db.QueryCachedAsync($"SELECT * FROM {sqlTable}{whereSql}{(pq.Order.Length > 0 ? " ORDER BY " + pq.Order : "")}", pq.Params.Cast<object?>(), 1800);
                    return Helpers.Json(semua.Skip(off).Take(lim).ToList());
                }
                var pars = pq.Params.Cast<object?>().ToList();
                pars.Add(off); var pOff = "@p" + pars.Count;
                pars.Add(lim); var pLim = "@p" + pars.Count;
                // OFFSET/FETCH butuh ORDER BY; tanpa urutan dari halaman urutannya bebas
                var sql = $"SELECT * FROM {sqlTable}{whereSql} ORDER BY {(pq.Order.Length > 0 ? pq.Order : "(SELECT NULL)")} OFFSET {pOff} ROWS FETCH NEXT {pLim} ROWS ONLY";
                return Helpers.Json(await db.QueryCachedAsync(sql, pars));
            }
            catch (Exception e)
            {
                var n = Helpers.SqlNumber(e);
                if (Helpers.GalatNilai.Contains(n) || n == 207) return Helpers.Error(400, "nilai filter / nama kolom tidak valid");
                log.LogError(e, "[GET {Table}]", table);
                return Helpers.Error(500, "query failed");
            }
        });
    }
}

/// <summary>
/// Excel (Power Query): GET /api/excel/&lt;data&gt;.csv dengan Basic auth (akun web biasa). Hanya data halaman yang boleh dibuka
/// akun itu DAN boleh diunduh. Isi = view yang sama dengan web, jadi Refresh di Excel = angka web.
/// </summary>
internal static class ExcelEndpoint
{
    private static readonly Dictionary<string, (string Table, string Ket)> Data = new()
    {
        ["sell_out_bulanan"] = ("v_excel_sellout", "Sell out per bulan x daerah x distributor/subdist x tipe semen, dengan TA"),
        ["sell_in_harian"] = ("v_sellin_bnn_daily", "Sell in harian (TIRO)"),
        ["pesanan_pabrik"] = ("v_outstanding_do", "OS DO ke pabrik"),
        ["rekap_do"] = ("v_rekap_do", "Rekap DO Harian + status TIRO / ERP per order"),
        ["pesanan_toko"] = ("v_os_do_toko", "OS DO toko (J073 belum terkirim)"),
        ["stok_harian"] = ("v_stock_harian", "Stok semen harian per daerah"),
        ["transaksi_bulanan"] = ("v_transaksi_monthly", "Penjualan per toko per bulan"),
        ["toko_aktif"] = ("v_toko_aktif_bulanan", "Toko aktif per bulan"),
        ["kapal"] = ("v_kapal", "Kapal aktif"),
        ["muatan_truk"] = ("v_muatan_trip", "Muatan per perjalanan: semen + non-semen, biaya bagian semen"),
        ["ongkos_zona"] = ("v_ongkos_zona", "Ongkos kirim per zona per bulan"),
        ["angkut_kecamatan"] = ("v_angkut_lokasi", "Angkutan per kecamatan x transporter per bulan"),
        ["harga_produk"] = ("v_harga_produk", "Harga produk"),
    };

    private static string Csv(object? v)
    {
        if (v is null) return "";
        var s = v switch { JsonElement je => je.GetRawText(), bool b => b ? "true" : "false", IFormattable f => f.ToString(null, System.Globalization.CultureInfo.InvariantCulture), _ => v.ToString() ?? "" };
        // teks yang diawali = + - @ dibaca Excel sebagai rumus (CSV injection): diberi tanda kutip satu
        if (v is string && s.Length > 0 && "=+-@\t\r".Contains(s[0])) s = "'" + s;
        return s.IndexOfAny(new[] { '"', ',', '\r', '\n' }) >= 0 ? "\"" + s.Replace("\"", "\"\"") + "\"" : s;
    }

    public static async Task<IResult> HandleAsync(HttpContext ctx, AuthService auth, Db db, LoginThrottle throttle, ILogger log, string nama)
    {
        IResult Tolak()
        {
            ctx.Response.Headers["WWW-Authenticate"] = "Basic realm=\"SEMENTRACK\", charset=\"UTF-8\"";
            return Results.Text("Login dengan akun web SEMENTRACK", "text/plain; charset=utf-8", statusCode: 401);
        }
        var h = ctx.Request.Headers.Authorization.ToString();
        if (!h.StartsWith("Basic ", StringComparison.Ordinal)) return Tolak();
        string raw;
        try { raw = Encoding.UTF8.GetString(Convert.FromBase64String(h[6..])); } catch (FormatException) { return Tolak(); }
        var i = raw.IndexOf(':');
        if (i < 1) return Tolak();
        var uname = raw[..i].Trim().ToLowerInvariant(); var password = raw[(i + 1)..];
        if (uname.Length > 64 || password.Length > 256) return Tolak();
        var key = "excel|" + uname;
        if (throttle.RemainingMs(key) > 0) return Tolak();
        Dictionary<string, object?>? u;
        try { u = await db.OneAsync("SELECT username, password_hash, role, name, dist_code FROM auth_local.users WHERE username = @p1", new object?[] { uname }); }
        catch (Exception e) { log.LogError(e, "[excel login]"); return Helpers.Error(500, "server error"); }
        if (!PasswordHasher.Verify(password, u?["password_hash"] as string) || u is null)
        {
            await Task.Delay(300); throttle.RecordFailure(key); return Tolak();
        }
        throttle.RecordSuccess(key);
        var role = (string)u["role"]!; var dist = u["dist_code"] as string;
        var pages = await auth.GetPagesForRoleAsync(role);
        var access = AccessRules.ComputeAccess(role, pages);
        var perm = await auth.GetPagePermissionsForRoleAsync(role, pages);
        bool BolehUnduh(string t) => role == "admin" || pages.Any(pg => AccessRules.PageTables(pg).Contains(t) && perm.TryGetValue(pg, out var pp) && pp.CanDownload);

        nama = nama.EndsWith(".csv", StringComparison.OrdinalIgnoreCase) ? nama[..^4] : nama;
        if (nama.Length == 0)
            return Helpers.Json(Data.Where(d => access.Tables.Contains(d.Value.Table) && BolehUnduh(d.Value.Table))
                .Select(d => new { data = d.Key, keterangan = d.Value.Ket, alamat = $"/api/excel/{d.Key}.csv" }).ToList());
        if (!Data.TryGetValue(nama, out var dd)) return Helpers.Error(404, "data tidak dikenal; buka /api/excel untuk daftar");
        if (!access.Tables.Contains(dd.Table) || !BolehUnduh(dd.Table)) return Helpers.Error(403, "akun ini tidak boleh mengunduh data ini");
        var where = ""; var pars = new List<object?>();
        if (AccessRules.DistScopedRoles.Contains(role) && AccessRules.TablesWithDistCode.Contains(dd.Table))
        {
            if (string.IsNullOrEmpty(dist)) return Helpers.Error(403, "akun belum punya distributor");
            pars.Add(dist); where = " WHERE [dist_code] = @p1";
        }
        try
        {
            var src = AccessRules.ReadAlias.TryGetValue(dd.Table, out var a) ? a : "dbo." + dd.Table;
            var rows = await db.QueryAsync($"SELECT TOP (300000) * FROM {src}{where}", pars);
            var kol = rows.Count > 0 ? rows[0].Keys.ToList() : new List<string>();
            var sb = new StringBuilder("﻿");
            sb.Append(string.Join(",", kol)).Append("\r\n");
            foreach (var r in rows) sb.Append(string.Join(",", kol.Select(k => Csv(r[k])))).Append("\r\n");
            ctx.Response.Headers["Content-Disposition"] = $"inline; filename=\"{nama}.csv\"";
            log.LogInformation("[excel] {User}: {Nama} ({N} baris)", uname, nama, rows.Count);
            return Results.Text(sb.ToString(), "text/csv; charset=utf-8");
        }
        catch (Exception e) { log.LogError(e, "[excel {Nama}]", nama); return Helpers.Error(500, "query failed"); }
    }
}
