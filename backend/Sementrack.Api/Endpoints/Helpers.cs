using System.Text.Json;
using Microsoft.Data.SqlClient;
using Sementrack.Api.Data;
using Sementrack.Api.Security;

namespace Sementrack.Api.Endpoints;

internal static class Helpers
{
    public const long SmallBody = 256 * 1024;
    public const long MediumBody = 12 * 1024 * 1024;
    public const long LargeBody = 24 * 1024 * 1024;

    /// <summary>Baca body JSON sebagai objek (kosong kalau tidak ada / bukan objek). TooBig = melebihi batas endpoint ini.</summary>
    public static async Task<(JsonElement Body, bool TooBig)> ReadBodyAsync(HttpRequest req, long limit = SmallBody)
    {
        if (req.ContentLength is long n && n > limit) return (default, true);
        try
        {
            using var ms = new MemoryStream();
            var buf = new byte[81920];
            int read;
            while ((read = await req.Body.ReadAsync(buf)) > 0)
            {
                ms.Write(buf, 0, read);
                if (ms.Length > limit) return (default, true);
            }
            if (ms.Length == 0) return (default, false);
            using var doc = JsonDocument.Parse(ms.ToArray());
            var el = doc.RootElement.Clone();
            return (el.ValueKind == JsonValueKind.Object ? el : default, false);
        }
        catch (JsonException) { return (default, false); }
    }

    public static bool Has(this JsonElement body, string name) =>
        body.ValueKind == JsonValueKind.Object && body.TryGetProperty(name, out _);

    public static JsonElement? Get(this JsonElement body, string name) =>
        body.ValueKind == JsonValueKind.Object && body.TryGetProperty(name, out var v) ? v : null;

    /// <summary>String dari properti JSON (angka/boolean diubah ke teks, objek/array ke teks JSON). null kalau tidak ada / null.</summary>
    public static string? GetString(this JsonElement body, string name)
    {
        var v = body.Get(name);
        return v is null ? null : ScalarToString(v.Value);
    }

    public static string? ScalarToString(JsonElement v) => v.ValueKind switch
    {
        JsonValueKind.String => v.GetString(),
        JsonValueKind.Number => v.GetRawText(),
        JsonValueKind.True => "true",
        JsonValueKind.False => "false",
        JsonValueKind.Null or JsonValueKind.Undefined => null,
        _ => v.GetRawText(),
    };

    /// <summary>Array di body -> teks JSON apa adanya (untuk parameter OPENJSON). Bukan array -> null.</summary>
    public static string? GetArrayJson(this JsonElement body, string name) =>
        body.Get(name) is { ValueKind: JsonValueKind.Array } a ? a.GetRawText() : null;

    public static bool IsArray(this JsonElement body, string name) => body.Get(name) is { ValueKind: JsonValueKind.Array };

    /// <summary>Daftar teks unik dari array (dist_codes).</summary>
    public static List<string> StrArr(this JsonElement body, string name) =>
        body.Get(name) is { ValueKind: JsonValueKind.Array } a
            ? a.EnumerateArray().Where(e => e.ValueKind == JsonValueKind.String).Select(e => e.GetString()!.Trim()).Where(x => x.Length > 0).Distinct().ToList()
            : new List<string>();

    public static string ToJson(object value) => JsonSerializer.Serialize(value);

    public static IResult Json(object? value, int status = 200) => Results.Json(value, statusCode: status);
    public static IResult Error(int status, string message) => Results.Json(new { error = message }, statusCode: status);

    /// <summary>Sesi admin. Fail berisi respons 401/403 kalau bukan admin.</summary>
    public static async Task<(SessionInfo? S, IResult? Fail)> AdminAsync(HttpContext ctx, AuthService auth)
    {
        var (s, st, err) = await auth.GetSessionAsync(ctx);
        if (s is null) return (null, Error(st, err!));
        if (s.Role != "admin") return (null, Error(403, "khusus akun admin"));
        return (s, null);
    }

    // ---- Galat SQL Server -> HTTP (sama dengan server.js) ----
    public static int SqlNumber(Exception e) => e is SqlException se ? se.Number : 0;
    public static readonly HashSet<int> GalatNilai = new() { 245, 241, 242, 8114, 8115, 8152, 2628, 9803, 13609, 517 };   // konversi / angka / teks terlalu panjang / JSON
    private static readonly HashSet<int> GalatData = new() { 547, 2627, 2601, 515 };                                  // relasi / kunci ganda / wajib isi

    public static IResult Galat(Exception e, ILogger log, string where, string pesanUmum)
    {
        var n = SqlNumber(e);
        if (n == 52023) return Error(400, e.Message);
        if (GalatData.Contains(n)) return Error(400, "Data ditolak database: " + e.Message);
        if (GalatNilai.Contains(n)) return Error(400, "parameter tidak valid");
        log.LogError(e, "[{Where}]", where);
        return Error(500, pesanUmum);
    }

    /// <summary>Jalankan perintah tambahan yang boleh gagal (prosedur belum dibuat): galat hanya dicatat.</summary>
    public static async Task TryAsync(ILogger log, string where, Func<Task> f)
    {
        try { await f(); } catch (Exception e) { log.LogWarning("[{Where}] {Msg}", where, e.Message); }
    }

    public static Task<Dictionary<string, object?>?> One(this Db db, string sql, params object?[] pars) => db.OneAsync(sql, pars);
}
