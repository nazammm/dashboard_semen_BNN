using Microsoft.Data.SqlClient;
using Sementrack.Api.Data;
using Sementrack.Api.Endpoints;
using Sementrack.Api.Security;
using Sementrack.Core;

var builder = WebApplication.CreateBuilder(args);

// SQL Server (database MARKETING_ANALIS). DB_SERVER seperti di kotak "Server name" SSMS: "nama", "nama\\instance", atau "host,port".
// DB_USER kosong = Windows authentication (identitas Application Pool IIS).
var dbUser = builder.Configuration["DB_USER"];
var csb = new SqlConnectionStringBuilder
{
    DataSource = builder.Configuration["DB_SERVER"] ?? "localhost",
    InitialCatalog = builder.Configuration["DB_NAME"] ?? "MARKETING_ANALIS",
    MaxPoolSize = builder.Configuration.GetValue("DB_POOL_MAX", 10),
    Encrypt = builder.Configuration.GetValue("DB_ENCRYPT", true),
    TrustServerCertificate = builder.Configuration.GetValue("DB_TRUST_CERT", true),
    ConnectTimeout = 30,
    ApplicationName = "SEMENTRACK",
};
if (string.IsNullOrWhiteSpace(dbUser)) csb.IntegratedSecurity = true;
else { csb.UserID = dbUser; csb.Password = builder.Configuration["DB_PASSWORD"]; }

builder.Services.AddSingleton(new Db(csb.ConnectionString, builder.Configuration.GetValue("DB_TIMEOUT_SECONDS", 300)));
builder.Services.AddSingleton<AuthService>();
builder.Services.AddSingleton<LoginThrottle>();
builder.Services.AddSingleton<IpLoginThrottle>();
builder.Services.AddHsts(o => o.MaxAge = TimeSpan.FromDays(365));

// Batas body server 25 MB (upload Nazam Auto Task / Kelola Data); tiap endpoint membatasi lagi sendiri
// (login dan endpoint non-admin 256 KB, lihat Helpers.ReadBodyAsync).
const long MaxBody = 25L * 1024 * 1024;
builder.Services.Configure<Microsoft.AspNetCore.Server.Kestrel.Core.KestrelServerOptions>(o => o.Limits.MaxRequestBodySize = MaxBody);
builder.Services.Configure<Microsoft.AspNetCore.Builder.IISServerOptions>(o => o.MaxRequestBodySize = MaxBody);
// Kompresi JSON/JS: respons data bisa beberapa MB (daftar toko, peta).
builder.Services.AddResponseCompression(o => o.EnableForHttps = true);

var origin = builder.Configuration["ALLOWED_ORIGIN"];
if (!string.IsNullOrWhiteSpace(origin))
    builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.WithOrigins(origin).AllowAnyHeader().AllowAnyMethod().WithExposedHeaders("Content-Range")));

var app = builder.Build();

// Sub-folder (mis. https://bangunsukses.com/Dashboard_semen/) tanpa IIS virtual-app: set PATH_BASE=/Dashboard_semen
// (di IIS virtual application, IIS sudah mengatur path base sendiri -- jangan set).
if (!string.IsNullOrWhiteSpace(app.Configuration["PATH_BASE"])) app.UsePathBase(app.Configuration["PATH_BASE"]);

if (!app.Environment.IsDevelopment()) { app.UseHsts(); app.UseHttpsRedirection(); }
app.UseResponseCompression();

// Header keamanan (setara CSP di versi lama). Tile peta: Esri/CARTO.
app.Use(async (ctx, next) =>
{
    var h = ctx.Response.Headers;
    h["X-Content-Type-Options"] = "nosniff";
    h["Referrer-Policy"] = "same-origin";
    h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=(), usb=()";
    h["X-Frame-Options"] = "DENY";
    if (!ctx.Request.Path.StartsWithSegments("/api"))
        h["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.basemaps.cartocdn.com https://server.arcgisonline.com; font-src 'self' data:; connect-src 'self' https://router.project-osrm.org; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
    else h["Cache-Control"] = "no-store";
    await next();
});
if (!string.IsNullOrWhiteSpace(origin)) app.UseCors();

var db0 = app.Services.GetRequiredService<Db>();
try { await SchemaBootstrap.RunAsync(db0, app.Configuration, app.Logger); }
catch (Exception e) { app.Logger.LogError(e, "Gagal memeriksa database saat start (cek DB_SERVER / DB_USER / DB_PASSWORD)."); }
db0.Warm();   // Margin ongkir dihitung di belakang sejak server nyala

var api = app.MapGroup("/api");
api.MapGet("/", () => Results.Json(new { ok = true, message = "SEMENTRACK API jalan.", version = "v12-aspnet-mssql" }));
LoginEndpoint.Map(api);
AdminEndpoints.Map(api);
KelolaEndpoints.Map(api);
DataEndpoints.Map(api); // berisi GET /{table}: harus didaftarkan setelah route statis

// Frontend (hasil build React) disajikan dari wwwroot; SPA fallback ke index.html.
// index.html tidak boleh di-cache (supaya setelah update, browser memuat daftar file terbaru);
// file ber-hash di /assets/ aman di-cache lama.
var staticOpts = new StaticFileOptions
{
    OnPrepareResponse = c =>
    {
        var path = c.Context.Request.Path.Value ?? "";
        c.Context.Response.Headers["Cache-Control"] = path.Contains("/assets/", StringComparison.OrdinalIgnoreCase)
            ? "public, max-age=31536000, immutable"
            : "no-cache";
    },
};
app.UseDefaultFiles();
app.UseStaticFiles(staticOpts);
app.MapFallbackToFile("index.html", staticOpts);

app.Run();
