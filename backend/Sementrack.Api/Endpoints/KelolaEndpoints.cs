using System.Text.Json;
using Sementrack.Api.Data;
using Sementrack.Api.Security;

namespace Sementrack.Api.Endpoints;

/// <summary>
/// Kelola Data (admin): Sell In, Outstanding DO, tabel master, transaksi J028, dan semua data dari Nazam Auto Task.
/// Logikanya ada di prosedur SQL Server (docs/mssql): EXEC sementrack.x @p1, ...; pesan pengguna bernomor 52023 -> HTTP 400.
/// Port 1:1 dari handleSellin / handleOutstanding / handleTabel / handleKelola di tools/web_mssql/server.js.
/// </summary>
internal static class KelolaEndpoints
{
    public static void Map(RouteGroupBuilder api)
    {
        var admin = api.MapGroup("/admin");

        // ================= Sell In BNN =================
        admin.MapGet("/sellin/uploads", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Run(c, a, log, "sellin uploads", "Gagal memproses data sell in.", async _ =>
            Helpers.Json(await db.QueryAsync("SELECT TOP (30) id, created_at, created_by, source, file_name, date_from, date_to, rows_read, rows_saved, rows_replaced, ton_saved, status FROM sementrack.sellin_bnn_upload ORDER BY id DESC"))));
        admin.MapGet("/sellin/unmapped", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Run(c, a, log, "sellin unmapped", "Gagal memproses data sell in.", async _ =>
            Helpers.Json(await db.QueryAsync("SELECT * FROM sementrack.v_sellin_unmapped ORDER BY CASE WHEN ton IS NULL THEN 1 ELSE 0 END, ton DESC"))));
        admin.MapGet("/sellin/region-map", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Run(c, a, log, "sellin region-map", "Gagal memproses data sell in.", async _ =>
            Helpers.Json(await db.QueryAsync("SELECT kode_customer, region, nama_customer, updated_at, updated_by FROM sementrack.sellin_region_map ORDER BY region, kode_customer"))));
        admin.MapGet("/sellin/impact", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Run(c, a, log, "sellin impact", "Gagal memproses data sell in.", async _ =>
            Helpers.Json(await db.One("EXEC sementrack.sellin_bnn_impact @p1, @p2", c.Request.Query["from"].ToString(), c.Request.Query["to"].ToString()) ?? new Dictionary<string, object?>())));
        admin.MapPost("/sellin/region-map", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, "sellin region-map", "Gagal memproses data sell in.", Helpers.SmallBody, async (s, b) =>
        {
            await db.ExecuteAsync("EXEC sementrack.sellin_region_set @p1, @p2, @p3, @p4", new object?[] { b.GetString("kode_customer"), b.GetString("region"), b.GetString("nama_customer"), s.Username });
            db.ClearCache(); return Helpers.Json(new { ok = true });
        }));
        MapUpload(admin, "sellin", "sellin_bnn", "Gagal memproses data sell in.");

        // ================= Outstanding DO (raw sell in PO) =================
        admin.MapGet("/outstanding/impact", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Run(c, a, log, "outstanding impact", "Gagal memproses data outstanding DO.", async _ =>
            Helpers.Json(await db.One("EXEC sementrack.sellin_po_impact @p1, @p2", c.Request.Query["from"].ToString(), c.Request.Query["to"].ToString()) ?? new Dictionary<string, object?>())));
        MapUpload(admin, "outstanding", "sellin_po", "Gagal memproses data outstanding DO.");

        // ================= Kelola Data -> Tabel =================
        admin.MapGet("/tabel", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Run(c, a, log, "tabel", "Gagal memproses tabel.", async _ =>
            Helpers.Json(await db.QueryAsync("SELECT id, grup, label, keterangan, pk, kolom, [filter] FROM sementrack.tabel_edit WHERE aktif = 1 ORDER BY urutan, label"))));
        admin.MapGet("/tabel/{id}/opsi", (string id, HttpContext c, AuthService a, Db db, ILogger<Db> log) => Run(c, a, log, "tabel opsi", "Gagal memproses tabel.", async _ =>
            !IdOk(id) ? Helpers.Error(404, "not found") : JsonText((await db.One("EXEC sementrack.tabel_opsi @p1", id))?["j"])));
        admin.MapGet("/tabel/{id}", (string id, HttpContext c, AuthService a, Db db, ILogger<Db> log) => Run(c, a, log, "tabel baca", "Gagal memproses tabel.", async _ =>
        {
            if (!IdOk(id)) return Helpers.Error(404, "not found");
            var filter = c.Request.Query.ToDictionary(kv => kv.Key, kv => kv.Value.ToString());
            return JsonText((await db.One("EXEC sementrack.tabel_baca @p1, @p2", id, Helpers.ToJson(filter)))?["j"]);
        }));
        admin.MapPost("/tabel/{id}", (string id, HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, "tabel simpan", "Gagal memproses tabel.", Helpers.MediumBody, async (s, b) =>
        {
            if (!IdOk(id)) return Helpers.Error(404, "not found");
            if (!b.IsArray("upsert") || !b.IsArray("delete")) return Helpers.Error(400, "perubahan tidak valid");
            var r = await db.One("EXEC sementrack.tabel_simpan @p1, @p2, @p3, @p4", id, s.Username, b.GetArrayJson("upsert"), b.GetArrayJson("delete"));
            db.ClearCache(); return Helpers.Json(r);
        }));

        // ================= Kelola Data: riwayat, status, target, distributor =================
        admin.MapGet("/data/riwayat", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Run(c, a, log, "riwayat", "Gagal memproses data.", async _ =>
            Helpers.Json(await db.QueryAsync("SELECT TOP (50) * FROM sementrack.v_kelola_riwayat ORDER BY created_at DESC"))));
        admin.MapGet("/data/status-sync", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Run(c, a, log, "status-sync", "Gagal memproses data.", async _ =>
            Helpers.Json(await db.One("SELECT tanggal_update, jam_update, keterangan FROM dbo.status_sync WHERE id = 1") ?? new Dictionary<string, object?>())));
        admin.MapGet("/data/target-ringkas", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Run(c, a, log, "target-ringkas", "Gagal memproses data.", async _ =>
            Helpers.Json(await db.QueryAsync("SELECT * FROM sementrack.v_target_ringkas ORDER BY jenis, tahun DESC, metrik"))));
        admin.MapGet("/data/target", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Run(c, a, log, "target", "Gagal memproses data.", async _ =>
        {
            if (!int.TryParse(c.Request.Query["tahun"], out var tahun)) return Helpers.Error(400, "tahun tidak valid");
            return Helpers.Json(await db.QueryAsync("SELECT metrik, tahun, bulan, region, area, tipe, kode, nama, status, nilai FROM sementrack.target WHERE jenis = @p1 AND tahun = @p2 ORDER BY region, area, tipe, kode, metrik, bulan",
                new object?[] { c.Request.Query["jenis"].ToString(), tahun }));
        }));
        admin.MapGet("/data/distributor", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Run(c, a, log, "distributor", "Gagal memproses data.", async _ =>
            Helpers.Json(await db.QueryAsync("SELECT dist_code, dist_name, kode_erp FROM dbo.distributor ORDER BY dist_code"))));

        // ================= Upload transaksi J028 =================
        admin.MapPost("/transaksi/impact", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, "transaksi impact", "Gagal memproses data.", Helpers.SmallBody, async (s, b) =>
            Helpers.Json(await db.QueryAsync("EXEC sementrack.transaksi_impact @p1, @p2, @p3", new object?[] { b.GetString("date_from"), b.GetString("date_to"), Helpers.ToJson(b.StrArr("dist_codes")) }))));
        admin.MapPost("/transaksi/begin", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, "transaksi begin", "Gagal memproses data.", Helpers.SmallBody, async (s, b) =>
        {
            var r = await db.One("EXEC sementrack.transaksi_begin @p1, @p2, @p3, @p4, @p5, @p6, @p7", s.Username, b.GetString("source"), b.GetString("file_name"),
                b.GetString("date_from"), b.GetString("date_to"), Helpers.ToJson(b.StrArr("dist_codes")), b.GetString("rows_read") ?? "0");
            return Helpers.Json(new { id = Convert.ToInt64(r!["id"]) });
        }));
        admin.MapPost("/transaksi/stage", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, "transaksi stage", "Gagal memproses data.", Helpers.MediumBody, async (s, b) =>
        {
            if (!b.IsArray("rows")) return Helpers.Error(400, "paket baris tidak valid");
            var r = await db.One("EXEC sementrack.transaksi_stage @p1, @p2", b.GetString("upload_id"), b.GetArrayJson("rows"));
            return Helpers.Json(new { staged = r?["n"] });
        }));
        admin.MapPost("/transaksi/commit", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, "transaksi commit", "Gagal memproses data.", Helpers.SmallBody, async (s, b) =>
        {
            var r = await db.One("EXEC sementrack.transaksi_commit @p1", b.GetString("upload_id"));
            db.ClearCache(); return Helpers.Json(r);
        }));
        admin.MapPost("/transaksi/abort", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, "transaksi abort", "Gagal memproses data.", Helpers.SmallBody, async (s, b) =>
        {
            await db.ExecuteAsync("EXEC sementrack.transaksi_abort @p1", new object?[] { b.GetString("upload_id") });
            return Helpers.Json(new { ok = true });
        }));

        // ================= Hapus data =================
        admin.MapPost("/data/hapus-pratinjau", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, "hapus-pratinjau", "Gagal memproses data.", Helpers.SmallBody, async (s, b) =>
        {
            var d = b.StrArr("dist_codes");
            return Helpers.Json(await db.One("EXEC sementrack.kelola_hapus_pratinjau @p1, @p2, @p3, @p4", b.GetString("dataset"), b.GetString("date_from"), b.GetString("date_to"), d.Count > 0 ? Helpers.ToJson(d) : null));
        }));
        admin.MapPost("/data/hapus", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, "hapus", "Gagal memproses data.", Helpers.SmallBody, async (s, b) =>
        {
            if (b.GetString("konfirmasi") != "HAPUS") return Helpers.Error(400, "konfirmasi hapus tidak valid");
            var d = b.StrArr("dist_codes");
            var r = await db.One("EXEC sementrack.kelola_hapus @p1, @p2, @p3, @p4, @p5", b.GetString("dataset"), b.GetString("date_from"), b.GetString("date_to"), d.Count > 0 ? Helpers.ToJson(d) : null, s.Username);
            db.ClearCache(); return Helpers.Json(new { deleted = r?["n"] });
        }));

        // ================= Sell out (DO FAS / Sub ERP / J073) dan target =================
        admin.MapPost("/data/sellout", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, "sellout", "Gagal memproses data.", Helpers.MediumBody, async (s, b) =>
        {
            if (!b.IsArray("rows")) return Helpers.Error(400, "baris tidak valid");
            var dataset = b.GetString("dataset");
            if (dataset == "j073")
            {
                var r = await db.One("EXEC sementrack.sellout_j073_simpan @p1, @p2, @p3", b.GetArrayJson("rows"), s.Username, b.GetString("file_name"));
                // barang non-semen di J073 (44_muatan.sql); belum ada prosedurnya -> dilewati
                if (b.Get("non") is { ValueKind: JsonValueKind.Array } non && non.GetArrayLength() > 0 && r != null)
                {
                    try { r["non_semen"] = (await db.One("EXEC sementrack.j073_non_simpan @p1, @p2", non.GetRawText(), s.Username))?["rows_saved"]; }
                    catch (Exception e) { log.LogWarning("[j073 non-semen] {Msg}", e.Message); r["non_semen_gagal"] = true; }
                }
                db.ClearCache(); return Helpers.Json(r);
            }
            var fn = dataset switch { "dofas" => "sellout_dofas_simpan", "erp" => "sellout_erp_simpan", _ => null };
            if (fn is null) return Helpers.Error(400, "dataset harus dofas, erp, atau j073");
            var r2 = await db.One($"EXEC sementrack.{fn} @p1, @p2, @p3", b.GetString("tahun"), b.GetArrayJson("rows"), s.Username);
            db.ClearCache(); return Helpers.Json(r2);
        }));
        admin.MapPost("/data/target", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, "target", "Gagal memproses data.", Helpers.MediumBody, async (s, b) =>
        {
            if (!b.IsArray("rows")) return Helpers.Error(400, "baris tidak valid");
            var r = await db.One("EXEC sementrack.target_simpan @p1, @p2, @p3, @p4", b.GetString("jenis"), b.GetArrayJson("rows"), s.Username, b.GetString("file_name"));
            db.ClearCache(); return Helpers.Json(r);
        }));

        // ================= Data dari Nazam Auto Task / upload file =================
        // [path, prosedur, batas body, argumen]: rows (+ user, file) -> EXEC sementrack.<proc>
        SimpanRows(admin, "ongkos", "ongkos_simpan", Helpers.MediumBody);         // 17_ongkos_kirim.sql: ORDB019
        SimpanRows(admin, "promo", "promo_simpan", Helpers.LargeBody);            // 25_efektivitas.sql: J078
        SimpanRows(admin, "stock_erp", "stock_erp_simpan", Helpers.LargeBody);    // 27_stok_erp_kapal.sql
        SimpanRows(admin, "harga", "harga_loco_simpan", Helpers.MediumBody);      // 18_harga_loco.sql
        SimpanRows(admin, "stock", "stock_simpan", Helpers.MediumBody);           // 11_stock.sql
        admin.MapPost("/data/rekapdo", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, "rekapdo", "Gagal memproses data.", Helpers.LargeBody, async (s, b) =>
        {
            if (!b.IsArray("rows")) return Helpers.Error(400, "baris tidak valid");
            var r = await db.One("EXEC sementrack.rekapdo_simpan @p1, @p2, @p3, @p4", b.GetString("tahun"), b.GetArrayJson("rows"), s.Username, b.GetString("file_name"));
            db.ClearCache(); return Helpers.Json(r);
        }));
        admin.MapPost("/data/logistik", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, "logistik", "Gagal memproses data.", Helpers.LargeBody, async (s, b) =>
        {
            if (!b.IsArray("rows")) return Helpers.Error(400, "baris tidak valid");
            var r = await db.One("EXEC sementrack.logistik_simpan @p1, @p2, @p3, @p4", b.GetArrayJson("rows"), s.Username, b.GetString("file_name"), b.GetString("mode") == "j082" ? "j082" : "rekap");
            db.ClearCache(); return Helpers.Json(r);
        }));
        admin.MapPost("/data/kapal", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, "kapal", "Gagal memproses data.", Helpers.LargeBody, async (s, b) =>
        {
            // 27_stok_erp_kapal.sql: voyage + jadwal kapal + PO ke prinsipal
            if (!b.IsArray("voyage") && !b.IsArray("jadwal") && !b.IsArray("po")) return Helpers.Error(400, "baris tidak valid");
            // teks dipotong sesuai panjang kolom (daftar produk voyage campuran bisa > 1000 huruf -> galat 2628)
            var voyage = Potong(b.Get("voyage"), (2, 30), (3, 200), (4, 50), (5, 200), (6, 200), (15, 1000));
            var jadwal = Potong(b.Get("jadwal"), (2, 200), (3, 30), (4, 200), (5, 200), (9, 50));
            var poCut = new[] { (1, 30), (3, 30), (4, 200), (5, 30), (6, 200), (7, 30), (8, 200) };
            var po = Potong(b.Get("po"), poCut);
            var r = await db.One("EXEC sementrack.kapal_simpan @p1, @p2, @p3, @p4, @p5, @p6, @p7", voyage, jadwal, po, b.GetString("po_dari"), b.GetString("po_sampai"), s.Username, b.GetString("file_name"));
            // 65_kapal_bongkar.sql: bongkaran ke gudang per voyage; 45_kapal_isi.sql: PO barang lain; 42_rekap_do.sql: status kapal di Rekap DO
            if (b.IsArray("voyage")) await Helpers.TryAsync(log, "kapal_bongkar_simpan", () => db.ExecuteAsync("EXEC sementrack.kapal_bongkar_simpan @p1", new object?[] { voyage }));
            if (b.IsArray("po_lain")) await Helpers.TryAsync(log, "kapal_po_lain_simpan", () => db.ExecuteAsync("EXEC sementrack.kapal_po_lain_simpan @p1, @p2, @p3, @p4",
                new object?[] { Potong(b.Get("po_lain"), poCut), b.GetArrayJson("po_dist") ?? "[]", b.GetString("po_dari"), b.GetString("po_sampai") }));
            await Helpers.TryAsync(log, "rekapdo_hitung", () => db.ExecuteAsync("EXEC sementrack.rekapdo_hitung"));
            db.ClearCache(); return Helpers.Json(r);
        }));
        admin.MapPost("/data/status-sync", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, "status-sync", "Gagal memproses data.", Helpers.SmallBody, async (s, b) =>
        {
            await db.ExecuteAsync("EXEC sementrack.status_sync_set @p1, @p2, @p3", new object?[] { b.GetString("tanggal_update"), b.GetString("jam_update"), b.GetString("keterangan") });
            db.ClearCache(); return Helpers.Json(new { ok = true });
        }));
    }

    /// <summary>Upload bertahap: begin / stage / commit / abort -> sementrack.&lt;proc&gt;_begin/_stage/_commit/_abort (Sell In dan Outstanding DO).</summary>
    private static void MapUpload(RouteGroupBuilder admin, string path, string proc, string pesan)
    {
        admin.MapPost($"/{path}/begin", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, path + " begin", pesan, Helpers.SmallBody, async (s, b) =>
        {
            var r = await db.One($"EXEC sementrack.{proc}_begin @p1, @p2, @p3, @p4, @p5, @p6", s.Username, b.GetString("source"), b.GetString("file_name"), b.GetString("date_from"), b.GetString("date_to"), b.GetString("rows_read") ?? "0");
            return Helpers.Json(new { id = Convert.ToInt64(r!["id"]) });
        }));
        admin.MapPost($"/{path}/stage", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, path + " stage", pesan, Helpers.MediumBody, async (s, b) =>
        {
            if (!b.IsArray("rows")) return Helpers.Error(400, "paket baris tidak valid");
            var r = await db.One($"EXEC sementrack.{proc}_stage @p1, @p2", b.GetString("upload_id"), b.GetArrayJson("rows"));
            return Helpers.Json(new { staged = r?["n"] });
        }));
        admin.MapPost($"/{path}/commit", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, path + " commit", pesan, Helpers.SmallBody, async (s, b) =>
        {
            var r = await db.One($"EXEC sementrack.{proc}_commit @p1", b.GetString("upload_id"));
            // Rekap DO (42_rekap_do.sql): SDO / status TIRO ikut diperbarui; belum ada prosedurnya -> dilewati
            await Helpers.TryAsync(log, "rekapdo_hitung", () => db.ExecuteAsync("EXEC sementrack.rekapdo_hitung"));
            db.ClearCache(); return Helpers.Json(r);
        }));
        admin.MapPost($"/{path}/abort", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, path + " abort", pesan, Helpers.SmallBody, async (s, b) =>
        {
            await db.ExecuteAsync($"EXEC sementrack.{proc}_abort @p1", new object?[] { b.GetString("upload_id") });
            return Helpers.Json(new { ok = true });
        }));
    }

    /// <summary>POST /admin/data/&lt;path&gt;: { rows, file_name } -> EXEC sementrack.&lt;proc&gt; @rows, @user, @file.</summary>
    private static void SimpanRows(RouteGroupBuilder admin, string path, string proc, long limit) =>
        admin.MapPost($"/data/{path}", (HttpContext c, AuthService a, Db db, ILogger<Db> log) => Post(c, a, log, path, "Gagal memproses data.", limit, async (s, b) =>
        {
            if (!b.IsArray("rows")) return Helpers.Error(400, "baris tidak valid");
            var r = await db.One($"EXEC sementrack.{proc} @p1, @p2, @p3", b.GetArrayJson("rows"), s.Username, b.GetString("file_name"));
            db.ClearCache(); return Helpers.Json(r);
        }));

    /// <summary>Potong teks kolom tertentu di tiap baris array-of-array, kembalikan teks JSON.</summary>
    private static string Potong(JsonElement? el, params (int I, int N)[] cut)
    {
        if (el is not { ValueKind: JsonValueKind.Array } arr) return "[]";
        var rows = new List<object?>();
        foreach (var row in arr.EnumerateArray())
        {
            if (row.ValueKind != JsonValueKind.Array) { rows.Add(row); continue; }
            var cells = row.EnumerateArray().Select(x => (object?)x).ToList();
            foreach (var (i, n) in cut)
                if (i < cells.Count && cells[i] is JsonElement { ValueKind: JsonValueKind.String } t && t.GetString()!.Length > n)
                    cells[i] = t.GetString()![..n];
            rows.Add(cells);
        }
        return Helpers.ToJson(rows);
    }

    private static bool IdOk(string id) => System.Text.RegularExpressions.Regex.IsMatch(id, "^[a-z0-9_]{1,64}$");

    private static IResult JsonText(object? j) => Results.Text(j as string ?? "null", "application/json; charset=utf-8");

    private static async Task<IResult> Run(HttpContext c, AuthService a, ILogger log, string where, string pesan, Func<SessionInfo, Task<IResult>> f)
    {
        var (s, fail) = await Helpers.AdminAsync(c, a);
        if (fail != null) return fail;
        try { return await f(s!); }
        catch (Exception e) { return Helpers.Galat(e, log, where, pesan); }
    }

    private static async Task<IResult> Post(HttpContext c, AuthService a, ILogger log, string where, string pesan, long limit, Func<SessionInfo, JsonElement, Task<IResult>> f)
    {
        var (s, fail) = await Helpers.AdminAsync(c, a);
        if (fail != null) return fail;
        var (b, tooBig) = await Helpers.ReadBodyAsync(c.Request, limit);
        if (tooBig) return Helpers.Error(413, "paket terlalu besar");
        try { return await f(s!, b); }
        catch (Exception e) { return Helpers.Galat(e, log, where, pesan); }
    }
}
