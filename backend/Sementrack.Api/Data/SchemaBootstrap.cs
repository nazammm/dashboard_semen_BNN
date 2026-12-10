using Sementrack.Api.Security;

namespace Sementrack.Api.Data;

/// <summary>
/// Tabel akun (auth_local) dibuat oleh docs/mssql/01_tabel.sql. Di sini hanya dicek, dan HANYA jika belum ada satu pun akun,
/// admin pertama dibuat dari konfigurasi (BOOTSTRAP_ADMIN_USER / BOOTSTRAP_ADMIN_PASSWORD). Tidak ada password bawaan di kode.
/// </summary>
public static class SchemaBootstrap
{
    public static async Task RunAsync(Db db, IConfiguration cfg, ILogger log)
    {
        var ada = (await db.QueryAsync("SELECT CASE WHEN OBJECT_ID(N'auth_local.users', N'U') IS NOT NULL AND OBJECT_ID(N'auth_local.sessions', N'U') IS NOT NULL THEN 1 ELSE 0 END AS ok"))[0]["ok"];
        if (Convert.ToInt32(ada) != 1)
        {
            log.LogError("Tabel auth_local belum ada. Jalankan docs/mssql/01_tabel.sql di database ini.");
            return;
        }
        var n = Convert.ToInt32((await db.QueryAsync("SELECT COUNT(*) AS c FROM auth_local.users"))[0]["c"]);
        if (n > 0) return;
        var user = cfg["BOOTSTRAP_ADMIN_USER"]; var pass = cfg["BOOTSTRAP_ADMIN_PASSWORD"];
        if (string.IsNullOrWhiteSpace(user) || string.IsNullOrEmpty(pass) || pass.Length < 12)
        {
            log.LogWarning("Belum ada akun. Isi BOOTSTRAP_ADMIN_USER dan BOOTSTRAP_ADMIN_PASSWORD (min 12 karakter) lalu restart untuk membuat admin pertama.");
            return;
        }
        await db.ExecuteAsync("INSERT INTO auth_local.users (username, password_hash, role, name) VALUES (@p1, @p2, N'admin', N'Administrator')",
            new object?[] { user.Trim().ToLowerInvariant(), PasswordHasher.Hash(pass) });
        log.LogWarning("Admin pertama dibuat. Hapus BOOTSTRAP_ADMIN_PASSWORD dari konfigurasi sekarang.");
    }
}
