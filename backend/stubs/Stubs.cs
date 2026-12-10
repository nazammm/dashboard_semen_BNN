// Stub permukaan API Microsoft.Data.SqlClient 5 dan BCrypt.Net-Next yang dipakai Sementrack.Api.
// Tujuannya hanya memeriksa bahwa kode kita konsisten dengan bentuk API itu saat kompilasi (dotnet build -p:UseStubs=true).
// TIDAK ada logika database/bcrypt di sini.
using System.Data;

namespace Microsoft.Data.SqlClient
{
    public sealed class SqlConnectionStringBuilder
    {
        public string DataSource { get; set; } = ""; public string InitialCatalog { get; set; } = ""; public string UserID { get; set; } = "";
        public string? Password { get; set; } public int MaxPoolSize { get; set; } public bool Encrypt { get; set; } public bool TrustServerCertificate { get; set; }
        public int ConnectTimeout { get; set; } public string ApplicationName { get; set; } = ""; public bool IntegratedSecurity { get; set; }
        public string ConnectionString => "";
    }
    public sealed class SqlException : Exception { public int Number => 0; }
    public sealed class SqlParameter
    {
        public SqlParameter(string name, SqlDbType type) { }
        public SqlParameter(string name, SqlDbType type, int size) { }
        public object? Value { get; set; }
    }
    public sealed class SqlParameterCollection { public SqlParameter Add(SqlParameter p) => p; }
    public sealed class SqlConnection : IAsyncDisposable
    {
        public SqlConnection(string cs) { }
        public Task OpenAsync(CancellationToken ct = default) => Task.CompletedTask;
        public ValueTask DisposeAsync() => default;
    }
    public sealed class SqlDataReader : IAsyncDisposable
    {
        public int FieldCount => 0;
        public string GetName(int i) => "";
        public string GetDataTypeName(int i) => "";
        public bool IsDBNull(int i) => true;
        public object GetValue(int i) => DBNull.Value;
        public Task<bool> ReadAsync(CancellationToken ct = default) => Task.FromResult(false);
        public ValueTask DisposeAsync() => default;
    }
    public sealed class SqlCommand : IAsyncDisposable
    {
        public SqlCommand(string sql, SqlConnection conn) { }
        public int CommandTimeout { get; set; }
        public SqlParameterCollection Parameters { get; } = new();
        public Task<SqlDataReader> ExecuteReaderAsync(CancellationToken ct = default) => Task.FromResult(new SqlDataReader());
        public Task<int> ExecuteNonQueryAsync(CancellationToken ct = default) => Task.FromResult(0);
        public ValueTask DisposeAsync() => default;
    }
}

namespace BCrypt.Net
{
    public static class BCrypt
    {
        public static string HashPassword(string text, int workFactor) => "";
        public static bool Verify(string text, string hash) => false;
    }
}
