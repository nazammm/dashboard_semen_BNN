using System.Collections.Concurrent;
using System.Data;
using System.Text.Json;
using Microsoft.Data.SqlClient;
using Sementrack.Core;

namespace Sementrack.Api.Data;

/// <summary>
/// Satu-satunya tempat yang bicara langsung dengan SQL Server (Microsoft.Data.SqlClient). Port dari tools/web_mssql/server.js:
/// parameter bernama @p1, @p2, ... sesuai urutan; array dikirim sebagai teks JSON (dibaca OPENJSON di prosedur);
/// nilai hasil dibentuk sama dengan server Node (date "YYYY-MM-DD", time "HH:MM:SS", kolom array JSON jadi array).
/// </summary>
public sealed class Db
{
    private readonly string _cs;
    private readonly int _timeoutSeconds;
    public Db(string connectionString, int timeoutSeconds = 300) { _cs = connectionString; _timeoutSeconds = timeoutSeconds; }

    /// <summary>Kolom yang isinya array JSON (teks) -> dikirim ke halaman sebagai array.</summary>
    private static readonly HashSet<string> JsonArrayCols = new() { "dofas_kode", "tiro_kode", "j028_customers", "dist_codes", "pk", "filter", "tahun_list", "metrik_list", "bulan" };

    private static SqlParameter ToParam(int i, object? v)
    {
        var name = "@p" + i;
        switch (v)
        {
            case null: return new SqlParameter(name, SqlDbType.NVarChar, 4000) { Value = DBNull.Value };
            case string s: return new SqlParameter(name, SqlDbType.NVarChar, s.Length > 4000 ? -1 : 4000) { Value = s };
            case bool b: return new SqlParameter(name, SqlDbType.Bit) { Value = b };
            case int or long or short: return new SqlParameter(name, SqlDbType.BigInt) { Value = Convert.ToInt64(v) };
            case double or float or decimal: return new SqlParameter(name, SqlDbType.Float) { Value = Convert.ToDouble(v) };
            case DateTimeOffset d: return new SqlParameter(name, SqlDbType.DateTimeOffset) { Value = d };
            case DateTime dt: return new SqlParameter(name, SqlDbType.DateTimeOffset) { Value = new DateTimeOffset(DateTime.SpecifyKind(dt, DateTimeKind.Utc)) };
            default: return new SqlParameter(name, SqlDbType.NVarChar, -1) { Value = v.ToString() ?? "" };
        }
    }

    private SqlCommand Command(SqlConnection conn, string sql, IEnumerable<object?>? pars, int? timeoutSeconds)
    {
        var cmd = new SqlCommand(sql, conn) { CommandTimeout = timeoutSeconds ?? _timeoutSeconds };
        if (pars != null) { var i = 0; foreach (var p in pars) cmd.Parameters.Add(ToParam(++i, p)); }
        return cmd;
    }

    private static object? Shape(string col, object v, string? type)
    {
        if (v is TimeSpan ts) return ts.ToString(@"hh\:mm\:ss");
        if (v is string s && JsonArrayCols.Contains(col) && s.StartsWith('['))
        {
            try { return JsonDocument.Parse(s).RootElement.Clone(); } catch (JsonException) { return s; }
        }
        return ValueNormalizer.Normalize(v, type);
    }

    public async Task<List<Dictionary<string, object?>>> QueryAsync(string sql, IEnumerable<object?>? pars = null, CancellationToken ct = default, int? timeoutSeconds = null)
    {
        await using var conn = new SqlConnection(_cs);
        await conn.OpenAsync(ct);
        await using var cmd = Command(conn, sql, pars, timeoutSeconds);
        await using var rd = await cmd.ExecuteReaderAsync(ct);
        var rows = new List<Dictionary<string, object?>>();
        while (await rd.ReadAsync(ct))
        {
            var row = new Dictionary<string, object?>(rd.FieldCount);
            for (int i = 0; i < rd.FieldCount; i++)
            {
                var name = rd.GetName(i);
                row[name] = rd.IsDBNull(i) ? null : Shape(name, rd.GetValue(i), rd.GetDataTypeName(i));
            }
            rows.Add(row);
        }
        return rows;
    }

    public async Task<Dictionary<string, object?>?> OneAsync(string sql, IEnumerable<object?>? pars = null) => (await QueryAsync(sql, pars)).FirstOrDefault();

    public async Task<int> ExecuteAsync(string sql, IEnumerable<object?>? pars = null, CancellationToken ct = default)
    {
        await using var conn = new SqlConnection(_cs);
        await conn.OpenAsync(ct);
        await using var cmd = Command(conn, sql, pars, null);
        return await cmd.ExecuteNonQueryAsync(ct);
    }

    // ---- Cache bacaan dashboard -----------------------------------------------------------------
    // Data hanya berubah lewat Kelola Data / Nazam Auto Task (keduanya mengosongkan cache), jadi bacaan aman di-cache 10 menit.
    // Kunci = teks SQL + parameter (filter distributor spv/sales sudah di dalamnya). Permintaan identik berbarengan berbagi satu eksekusi.
    private sealed record CacheEntry(long At, Task<List<Dictionary<string, object?>>> Task);
    private readonly ConcurrentDictionary<string, CacheEntry> _cache = new();
    private const int MaxCachedRowsTotal = 1_500_000;

    public async Task<List<Dictionary<string, object?>>> QueryCachedAsync(string sql, IEnumerable<object?> pars, int ttlSeconds = 600)
    {
        var plist = pars.ToList();
        var key = sql + "\u0001" + string.Join("\u0002", plist.Select(p => p is null ? "\0null" : p.GetType().Name + ":" + p));
        var now = Environment.TickCount64;
        if (_cache.TryGetValue(key, out var hit) && now - hit.At < ttlSeconds * 1000L && !hit.Task.IsFaulted && !hit.Task.IsCanceled)
            return await hit.Task;

        var entry = new CacheEntry(now, QueryAsync(sql, plist));
        _cache[key] = entry;
        try
        {
            var rows = await entry.Task;
            TrimCache(now);
            return rows;
        }
        catch
        {
            _cache.TryRemove(new KeyValuePair<string, CacheEntry>(key, entry));   // kegagalan tidak di-cache
            throw;
        }
    }

    private void TrimCache(long now)
    {
        long total = 0;
        foreach (var kv in _cache.ToArray())
        {
            if (now - kv.Value.At >= 1800_000L) { _cache.TryRemove(kv); continue; }
            if (kv.Value.Task.IsCompletedSuccessfully) total += kv.Value.Task.Result.Count;
        }
        if (total > MaxCachedRowsTotal) _cache.Clear();   // batas memori: lebih baik hitung ulang daripada membengkak
    }

    private Timer? _warm;
    /// <summary>Kosongkan cache (setelah data berubah), lalu 15 detik kemudian hitung ulang view Margin ongkir di belakang.</summary>
    public void ClearCache()
    {
        _cache.Clear();
        _warm?.Dispose();
        _warm = new Timer(_ => Warm(), null, 15_000, Timeout.Infinite);
    }

    public void Warm()
    {
        foreach (var v in new[] { "v_ongkosan_test", "v_ongkir_selisih_do" })
            _ = QueryCachedAsync($"SELECT * FROM {AccessRules.ReadAlias[v]}", Array.Empty<object?>(), 1800).ContinueWith(t => _ = t.Exception, TaskScheduler.Default);
    }
}
