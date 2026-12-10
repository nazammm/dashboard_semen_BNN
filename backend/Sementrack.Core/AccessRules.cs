namespace Sementrack.Core;

/// <summary>
/// Aturan akses (halaman, tabel, fungsi) -- port 1:1 dari server.js (v9/v10).
/// Murni data + fungsi tanpa ketergantungan paket luar, supaya bisa diuji tanpa database.
/// </summary>
public static class AccessRules
{
    public static readonly string[] DashboardPages =
    {
        "overview", "tanya-data", "beranda", "sell-in-bnn", "outstanding-do", "sell-out-bnn", "os-do-toko", "stock", "lacak", "ongkos-kirim", "harga-produk", "efektivitas", "rekap-harian", "tim-sales",
        "peta-toko", "daftar-toko", "transaksi-detail", "toko-detail",
    };

    public static readonly string[] AdminOnlyPages = { "interaksi-web", "kelola-akses", "kelola-data" };

    public static readonly HashSet<string> KnownPageIds = new(DashboardPages.Concat(AdminOnlyPages));

    public static readonly string[] AllRoles = { "admin", "mo", "sales", "spv" };

    /// <summary>Role yang datanya dibatasi server ke SATU distributor (dist_code di sesi).</summary>
    public static readonly string[] DistScopedRoles = { "spv", "sales" };

    public static readonly IReadOnlyDictionary<string, string[]> DefaultRolePages = new Dictionary<string, string[]>
    {
        ["mo"] = DashboardPages.ToArray(),
        ["sales"] = new[] { "tim-sales", "rekap-harian", "peta-toko", "daftar-toko", "toko-detail", "transaksi-detail" },
        ["spv"] = new[] { "rekap-harian", "tim-sales", "peta-toko", "daftar-toko", "toko-detail", "transaksi-detail" },
    };

    public sealed record PagePermission(bool CanViewDetail, bool CanDownload);

    private static readonly Dictionary<string, Dictionary<string, PagePermission>> DefaultPagePermissions = new()
    {
        ["spv"] = new()
        {
            ["rekap-harian"] = new(false, false),
        },
        ["sales"] = new()
        {
            ["rekap-harian"] = new(false, false),
            ["daftar-toko"] = new(true, false),
            ["peta-toko"] = new(false, true),
            ["transaksi-detail"] = new(true, false),
        },
    };

    public static PagePermission DefaultPermFor(string role, string pageId)
    {
        if (DefaultPagePermissions.TryGetValue(role, out var perPage) && perPage.TryGetValue(pageId, out var p))
            return p;
        return new PagePermission(true, true);
    }

    // ---- Tabel / view yang boleh dibaca lewat GET /{table} -------------------------------------
    public static readonly HashSet<string> AllowedTables = new()
    {
        "v_transaksi_monthly", "v_distributor_summary",
        "v_salesman_performance", "v_toko_agg", "v_yearly_totals", "v_monthly_totals",
        "v_dist_monthly_totals", "produk", "v_target_dist",
        "v_transaksi_detail", "v_toko_pegangan_sales", "status_sync", "toko",
        "distributor_target_salesman", "v_sellin_bnn_daily", "v_sellin_bnn_info", "v_data_status",
        "v_sellout_bnn_monthly", "v_sellout_bnn_peta", "v_sellout_bnn_ta", "v_target_sell_in", "v_target_sell_out",
        "v_outstanding_do", "v_outstanding_do_ringkas", "v_outstanding_do_info", "v_sellin_po_bulanan",
        "v_stock_semen", "v_stock_harian", "v_stock_info", "stock_daerah", "v_toko_aktif_bulanan", "v_penjualan_toko_bulanan", "v_penjualan_toko_dist_bulanan", "v_toko_baru", "v_salesman_baru",
        "v_ongkos_info", "v_ongkos_trip", "v_ongkos_do", "v_ongkos_kemasan", "v_hari_libur", "v_outstanding_do_harga", "v_harga_loco_info", "v_os_do_toko", "v_harga_produk", "v_promo_bulanan", "v_promo_efek", "v_ongkos_zona", "v_isi_truk", "v_kapal", "v_kapal_waktu", "v_kapal_riwayat", "v_stock_peta", "v_alur_ringkas", "v_titik_peta", "v_arus_kirim", "v_gudang_titik", "v_kirim_toko", "v_logistik_hari", "v_vendor_rapor", "v_stock_gudang", "v_angkut_lokasi", "v_excel_sellout", "v_rekap_do", "v_muatan_trip", "v_muatan_bulanan", "v_os_do_toko_non", "v_kapal_isi", "v_darat_jalan", "v_os_do_pemesan", "v_promo_j073_bulanan", "v_promo_produk", "v_wilayah_titik", "v_ongkos_perjalanan", "v_ongkos_zak", "v_ongkosan_test", "v_ongkir_selisih_do", "v_promo_toko",
    };

    /// <summary>Tabel di atas yang punya kolom dist_code -> filter distributor DIPAKSA server untuk spv/sales.</summary>
    public static readonly HashSet<string> TablesWithDistCode = new()
    {
        "v_salesman_performance", "v_toko_agg", "toko", "v_transaksi_detail",
        "v_toko_pegangan_sales", "v_dist_monthly_totals", "v_transaksi_monthly",
        "distributor_target_salesman",
    };

    /// <summary>Nama tabel -> objek sebenarnya di database (toko boleh punya >1 distributor, schema sementrack).</summary>
    public static readonly IReadOnlyDictionary<string, string> ReadAlias = new Dictionary<string, string>
    {
        ["toko"] = "sementrack.v_toko_multi",
        ["v_toko_agg"] = "sementrack.v_toko_agg",
        ["distributor_target_salesman"] = "sementrack.distributor_target_salesman",
        ["v_sellin_bnn_daily"] = "sementrack.v_sellin_bnn_daily",
        ["v_sellin_bnn_info"] = "sementrack.v_sellin_bnn_info",
        ["v_data_status"] = "sementrack.v_data_status",
        ["v_sellout_bnn_monthly"] = "sementrack.v_sellout_bnn_monthly",
        ["v_sellout_bnn_peta"] = "sementrack.v_sellout_bnn_peta",
        ["v_sellout_bnn_ta"] = "sementrack.v_sellout_bnn_ta",
        // Toko aktif tanpa subdist (toko_aktif_subdist.sql)
        ["v_salesman_performance"] = "sementrack.v_salesman_performance",
        ["v_toko_pegangan_sales"] = "sementrack.v_toko_pegangan_sales",
        ["v_transaksi_detail"] = "sementrack.v_transaksi_detail",
        // Target per tahun (target_tahunan.sql)
        ["v_target_dist"] = "sementrack.v_target_dist",
        ["v_target_sell_in"] = "sementrack.v_target_sell_in",
        ["v_target_sell_out"] = "sementrack.v_target_sell_out",
        // Outstanding DO (outstanding_do.sql)
        ["v_outstanding_do"] = "sementrack.v_outstanding_do",
        ["v_outstanding_do_ringkas"] = "sementrack.v_outstanding_do_ringkas",
        ["v_outstanding_do_info"] = "sementrack.v_outstanding_do_info",
        ["v_sellin_po_bulanan"] = "sementrack.v_sellin_po_bulanan",
        // Stock semen (stock_semen.sql)
        ["v_stock_semen"] = "sementrack.v_stock_semen",
        ["v_stock_harian"] = "sementrack.v_stock_harian",
        ["v_stock_info"] = "sementrack.v_stock_info",
        ["stock_daerah"] = "sementrack.stock_daerah",
        ["v_toko_aktif_bulanan"] = "sementrack.v_toko_aktif_bulanan",   // tanya_data.sql
        ["v_penjualan_toko_bulanan"] = "sementrack.v_penjualan_toko_bulanan",           // penjualan_toko_tanpa_subdist.sql
        ["v_penjualan_toko_dist_bulanan"] = "sementrack.v_penjualan_toko_dist_bulanan",
        ["v_toko_baru"] = "sementrack.v_toko_baru",           // toko_sales_baru.sql (Kelola Data, admin)
        ["v_salesman_baru"] = "sementrack.v_salesman_baru",
        ["v_ongkos_info"] = "sementrack.v_ongkos_info",       // ongkos_kirim.sql
        ["v_ongkos_trip"] = "sementrack.v_ongkos_trip",
        ["v_ongkos_do"] = "sementrack.v_ongkos_do",
        ["v_ongkos_kemasan"] = "sementrack.v_ongkos_kemasan",
        ["v_hari_libur"] = "sementrack.v_hari_libur",
        ["v_outstanding_do_harga"] = "sementrack.v_outstanding_do_harga",   // harga_loco.sql
        ["v_harga_loco_info"] = "sementrack.v_harga_loco_info",
        ["v_os_do_toko"] = "sementrack.v_os_do_toko",                 // 21_os_do_toko.sql
        ["v_harga_produk"] = "sementrack.v_harga_produk",   // 24_harga_produk.sql
        ["v_kapal"] = "sementrack.v_kapal",                   // 27_stok_erp_kapal.sql
        ["v_kapal_waktu"] = "sementrack.v_kapal_waktu",
        ["v_kapal_riwayat"] = "sementrack.v_kapal_riwayat",
        ["v_stock_peta"] = "sementrack.v_stock_peta",
        ["v_alur_ringkas"] = "sementrack.v_alur_ringkas",
        ["v_titik_peta"] = "sementrack.v_titik_peta",
        ["v_arus_kirim"] = "sementrack.v_arus_kirim",
        ["v_gudang_titik"] = "sementrack.v_gudang_titik",
        ["v_kirim_toko"] = "sementrack.v_kirim_toko",
        ["v_logistik_hari"] = "sementrack.v_logistik_hari",
        ["v_vendor_rapor"] = "sementrack.v_vendor_rapor",
        ["v_stock_gudang"] = "sementrack.v_stock_gudang",
        ["v_angkut_lokasi"] = "sementrack.v_angkut_lokasi",
        ["v_excel_sellout"] = "sementrack.v_excel_sellout",
        ["v_rekap_do"] = "sementrack.v_rekap_do",
        ["v_muatan_trip"] = "sementrack.v_muatan_trip",
        ["v_muatan_bulanan"] = "sementrack.v_muatan_bulanan",
        ["v_os_do_toko_non"] = "sementrack.v_os_do_toko_non",
        ["v_kapal_isi"] = "sementrack.v_kapal_isi",
        ["v_darat_jalan"] = "sementrack.v_darat_jalan",
        ["v_os_do_pemesan"] = "sementrack.v_os_do_pemesan",
        ["v_promo_j073_bulanan"] = "sementrack.v_promo_j073_bulanan",
        ["v_promo_produk"] = "sementrack.v_promo_produk",
        ["v_wilayah_titik"] = "sementrack.v_wilayah_titik",
        ["v_ongkos_perjalanan"] = "sementrack.v_ongkos_perjalanan",
        ["v_ongkos_zak"] = "sementrack.v_ongkos_zak",
        ["v_ongkosan_test"] = "sementrack.v_ongkosan_test",
        ["v_ongkir_selisih_do"] = "sementrack.v_ongkir_selisih_do",
        ["v_promo_bulanan"] = "sementrack.v_promo_bulanan",   // 25_efektivitas.sql
        ["v_promo_efek"] = "sementrack.v_promo_efek",
        ["v_ongkos_zona"] = "sementrack.v_ongkos_zona",
        ["v_isi_truk"] = "sementrack.v_isi_truk",
        ["v_promo_toko"] = "sementrack.v_promo_toko",           // 66_promo_toko.sql
    };

    /// <summary>
    /// SQL Server: ORDER BY tidak boleh di dalam fungsi tabel, jadi urutan hasil RPC ditambahkan saat memanggil.
    /// </summary>
    public static readonly IReadOnlyDictionary<string, string> RpcOrder = new Dictionary<string, string>
    {
        ["dashboard_top_customers_v2"] = "total_qty DESC", ["dashboard_top_customers_range"] = "total_qty DESC",
        ["dashboard_delivery_type_breakdown"] = "total_qty DESC", ["dashboard_delivery_type_breakdown_range"] = "total_qty DESC",
        ["dashboard_product_breakdown_range"] = "total_qty DESC", ["dashboard_toko_channel_range"] = "total_qty DESC",
        ["dashboard_channel_breakdown"] = "num_do DESC", ["dashboard_channel_breakdown_range"] = "num_do DESC",
        ["dashboard_payment_breakdown"] = "net_amount DESC", ["dashboard_payment_breakdown_range"] = "net_amount DESC",
        ["dashboard_store_year"] = "[month]",
        ["lacak_cari"] = "urut, tanggal",
    };

    /// <summary>View yang lama dihitung: dibaca utuh sekali (cache 30 menit) lalu dipotong per halaman di memori.</summary>
    public static readonly HashSet<string> HeavyViews = new()
    {
        "v_ongkosan_test", "v_ongkir_selisih_do", "v_ongkos_perjalanan", "v_ongkos_kemasan", "v_ongkos_zak", "v_promo_efek",
        "v_alur_ringkas", "v_promo_j073_bulanan", "v_promo_produk", "v_ongkos_zona", "v_angkut_lokasi", "v_os_do_pemesan", "v_ongkos_info", "v_promo_toko",
    };

    /// <summary>Fungsi yang versi barunya ada di schema sementrack.</summary>
    public static readonly IReadOnlyDictionary<string, string> RpcSchema = new Dictionary<string, string>
    {
        ["dashboard_toko_monthly_v2"] = "sementrack",
        ["dashboard_top_customers_v2"] = "sementrack",
        ["dashboard_store_year"] = "sementrack",   // toko aktif tanpa subdist
        ["lacak_cari"] = "sementrack",
        // Overview dengan filter rentang tanggal
        ["dashboard_period_summary_range"] = "sementrack",
        ["dashboard_top_customers_range"] = "sementrack",
        ["dashboard_channel_breakdown_range"] = "sementrack",
        ["dashboard_payment_breakdown_range"] = "sementrack",
        ["dashboard_delivery_type_breakdown_range"] = "sementrack",
        ["dashboard_product_breakdown_range"] = "sementrack",
        ["dashboard_toko_channel_range"] = "sementrack",   // toko per cara order (offline / online / keduanya)
    };

    private static readonly string[] RangeArgs = { "p_dist_code", "p_start_date", "p_end_date", "p_product_codes" };

    // ---- Fungsi (RPC) yang boleh dipanggil + urutan nama argumennya -----------------------------
    public static readonly IReadOnlyDictionary<string, string[]> AllowedFunctions = new Dictionary<string, string[]>
    {
        ["dashboard_period_summary_v2"] = new[] { "p_dist_code", "p_year", "p_start_month", "p_end_month", "p_product_codes" },
        ["dashboard_top_customers_v2"] = new[] { "p_dist_code", "p_year", "p_start_month", "p_end_month", "p_product_codes", "p_limit" },
        ["dashboard_daily_matrix"] = new[] { "p_year", "p_month", "p_product_codes", "p_dist_code" },
        ["dashboard_delivery_type_breakdown"] = new[] { "p_dist_code", "p_year", "p_start_month", "p_end_month", "p_product_codes" },
        ["dashboard_channel_breakdown"] = new[] { "p_dist_code", "p_year", "p_start_month", "p_end_month", "p_product_codes" },
        ["dashboard_payment_breakdown"] = new[] { "p_dist_code", "p_year", "p_start_month", "p_end_month", "p_product_codes" },
        ["dashboard_toko_monthly_v2"] = new[] { "p_year", "p_month", "p_dist_code" },
        ["dashboard_store_year"] = new[] { "p_customer_code", "p_year" },
        ["lacak_cari"] = new[] { "p_q", "p_dist_code" },
        ["dashboard_period_summary_range"] = RangeArgs,
        ["dashboard_top_customers_range"] = RangeArgs.Append("p_limit").ToArray(),
        ["dashboard_channel_breakdown_range"] = RangeArgs,
        ["dashboard_payment_breakdown_range"] = RangeArgs,
        ["dashboard_delivery_type_breakdown_range"] = RangeArgs,
        ["dashboard_product_breakdown_range"] = RangeArgs,
        ["dashboard_toko_channel_range"] = RangeArgs,
    };

    private sealed record PageDep(string[] Tables, string[] Functions);

    private static readonly Dictionary<string, PageDep> PageDependencies = new()
    {
        // Tanya Data: ringkasan bulanan transaksi; sell in / stok hanya kalau role juga punya halaman itu
        ["tanya-data"] = new(new[] { "v_transaksi_monthly", "v_dist_monthly_totals", "v_monthly_totals", "v_distributor_summary", "v_toko_aktif_bulanan", "v_penjualan_toko_bulanan", "v_penjualan_toko_dist_bulanan" },
                             new[] { "dashboard_top_customers_range", "dashboard_toko_monthly_v2" }),
        ["beranda"] = new(
            new[] { "v_distributor_summary", "produk", "v_target_dist", "v_toko_agg", "v_transaksi_monthly", "v_dist_monthly_totals", "v_penjualan_toko_bulanan", "v_penjualan_toko_dist_bulanan" },
            new[] { "dashboard_period_summary_v2", "dashboard_top_customers_v2", "dashboard_delivery_type_breakdown", "dashboard_channel_breakdown", "dashboard_payment_breakdown",
                    "dashboard_period_summary_range", "dashboard_top_customers_range", "dashboard_channel_breakdown_range",
                    "dashboard_payment_breakdown_range", "dashboard_delivery_type_breakdown_range", "dashboard_product_breakdown_range", "dashboard_toko_channel_range" }),
        // Overview: rangkuman Sell In, Sell Out, Outstanding DO, dan kelompok capaian salesman
        ["overview"] = new(new[] { "v_sellin_bnn_daily", "v_sellin_bnn_info", "v_target_sell_in", "v_sellout_bnn_monthly", "v_sellout_bnn_peta",
                                   "v_sellout_bnn_ta", "v_target_sell_out", "v_outstanding_do_ringkas", "v_outstanding_do_info", "v_salesman_performance",
                                   "v_stock_harian", "v_stock_info", "v_kapal" }, Array.Empty<string>()),
        ["sell-in-bnn"] = new(new[] { "v_sellin_bnn_daily", "v_sellin_bnn_info", "v_target_sell_in" }, Array.Empty<string>()),
        ["outstanding-do"] = new(new[] { "v_outstanding_do", "v_outstanding_do_harga", "v_harga_loco_info", "v_outstanding_do_ringkas", "v_outstanding_do_info", "v_sellin_po_bulanan", "v_target_sell_in" , "v_rekap_do", "v_os_do_pemesan" }, Array.Empty<string>()),
        ["sell-out-bnn"] = new(new[] { "v_sellout_bnn_monthly", "v_sellout_bnn_peta", "v_sellout_bnn_ta", "v_target_sell_out", "v_excel_sellout" }, Array.Empty<string>()),
        ["stock"] = new(new[] { "v_alur_ringkas", "v_kapal", "v_kapal_isi", "v_darat_jalan", "v_kapal_waktu", "v_kapal_riwayat", "v_stock_semen", "v_stock_harian", "v_stock_info", "v_stock_peta", "v_titik_peta", "v_arus_kirim", "v_gudang_titik", "v_kirim_toko", "v_monthly_totals", "v_logistik_hari", "v_vendor_rapor", "v_outstanding_do_ringkas", "v_os_do_toko", "v_angkut_lokasi", "v_isi_truk", "v_stock_gudang", "toko", "v_rekap_do", "v_muatan_bulanan", "v_os_do_toko_non" }, new[] { "lacak_cari", "dashboard_toko_monthly_v2" }),
        ["ongkos-kirim"] = new(new[] { "v_ongkos_info", "v_ongkos_trip", "v_ongkos_do", "v_ongkos_kemasan", "v_ongkos_perjalanan", "v_ongkos_zak", "v_ongkosan_test", "v_ongkir_selisih_do" }, Array.Empty<string>()),
        ["os-do-toko"] = new(new[] { "v_os_do_toko" }, Array.Empty<string>()),
        ["lacak"] = new(new[] { "v_alur_ringkas", "v_kapal", "v_kapal_isi", "v_darat_jalan", "v_kapal_waktu", "v_kapal_riwayat", "v_stock_semen", "v_stock_harian", "v_stock_info", "v_stock_peta", "v_titik_peta", "v_arus_kirim", "v_gudang_titik", "v_kirim_toko", "v_monthly_totals", "v_logistik_hari", "v_vendor_rapor", "v_outstanding_do_ringkas", "v_os_do_toko", "v_angkut_lokasi", "toko", "v_os_do_toko_non", "v_isi_truk", "v_wilayah_titik", "v_ongkos_zak" }, new[] { "lacak_cari", "dashboard_toko_monthly_v2" }),
        ["harga-produk"] = new(new[] { "v_harga_produk", "v_promo_j073_bulanan", "v_promo_produk", "v_promo_toko", "v_promo_efek", "v_promo_bulanan", "v_ongkos_kemasan" }, Array.Empty<string>()),
        ["efektivitas"] = new(new[] { "v_promo_bulanan", "v_promo_efek", "v_promo_produk", "v_promo_toko", "v_ongkos_zona", "v_isi_truk", "v_ongkos_info", "v_angkut_lokasi", "v_muatan_bulanan", "v_muatan_trip" }, Array.Empty<string>()),
        ["rekap-harian"] = new(new[] { "v_distributor_summary", "v_monthly_totals", "produk", "v_target_dist", "v_hari_libur" }, new[] { "dashboard_daily_matrix" }),
        ["tim-sales"] = new(new[] { "v_salesman_performance", "distributor_target_salesman" }, Array.Empty<string>()),
        ["peta-toko"] = new(new[] { "v_monthly_totals" }, new[] { "dashboard_toko_monthly_v2" }),
        ["daftar-toko"] = new(new[] { "v_monthly_totals", "toko" }, new[] { "dashboard_toko_monthly_v2" }),
        ["transaksi-detail"] = new(new[] { "produk", "v_salesman_performance", "v_toko_pegangan_sales", "v_transaksi_detail" }, Array.Empty<string>()),
        ["toko-detail"] = new(new[] { "toko", "v_transaksi_detail" }, new[] { "dashboard_store_year" }),
    };

    /// <summary>Tabel yang hanya boleh dibaca role tertentu, walau halaman asalnya (tim-sales) terbuka untuk role lain.</summary>
    public static readonly IReadOnlyDictionary<string, string[]> RoleOnlyTables = new Dictionary<string, string[]>
    {
        ["distributor_target_salesman"] = new[] { "admin", "mo" },
    };

    private static readonly string[] AlwaysTables = { "status_sync", "v_data_status" };

    public sealed record Access(HashSet<string> Tables, HashSet<string> Functions);

    /// <summary>Akses data sebuah role, dihitung dari daftar halaman yang diizinkan untuk role itu.</summary>
    public static Access ComputeAccess(string role, IReadOnlyCollection<string> pages)
    {
        if (role == "admin")
            return new Access(new HashSet<string>(AllowedTables), new HashSet<string>(AllowedFunctions.Keys));

        var tables = new HashSet<string>(AlwaysTables);
        var functions = new HashSet<string>();
        foreach (var p in pages)
        {
            if (!PageDependencies.TryGetValue(p, out var dep)) continue;
            foreach (var t in dep.Tables) tables.Add(t);
            foreach (var f in dep.Functions) functions.Add(f);
        }
        tables.RemoveWhere(t => RoleOnlyTables.TryGetValue(t, out var roles) && !roles.Contains(role));
        return new Access(tables, functions);
    }

    /// <summary>Tabel / view yang dipakai sebuah halaman (untuk hak unduh Excel).</summary>
    public static IReadOnlyCollection<string> PageTables(string pageId) =>
        PageDependencies.TryGetValue(pageId, out var dep) ? dep.Tables : Array.Empty<string>();

    /// <summary>Halaman default sebuah role (dipakai kalau tabel role_pages kosong untuk role itu).</summary>
    public static string[] DefaultPagesFor(string role)
    {
        if (role == "admin") return DashboardPages.Concat(AdminOnlyPages).ToArray();
        return DefaultRolePages.TryGetValue(role, out var p) ? p.ToArray() : Array.Empty<string>();
    }

    /// <summary>Apakah p_dist_code harus DITIMPA dari sesi untuk fungsi ini (spv/sales). daily_matrix dikecualikan.</summary>
    public static bool MustForceDistScope(string role, string fn)
    {
        if (fn == "dashboard_daily_matrix") return false;
        if (!DistScopedRoles.Contains(role)) return false;
        return AllowedFunctions.TryGetValue(fn, out var args) && args.Contains("p_dist_code");
    }
}
