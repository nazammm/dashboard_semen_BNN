"""Buat Template_Excel_SEMENTRACK.xlsx: petunjuk + kode Power Query untuk menarik data web (/api/excel/...).
Jalankan: python buat_template.py  (butuh openpyxl)."""
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill, Border, Side
from openpyxl.worksheet.table import Table, TableStyleInfo

DATA = [
    ("sell_out_bulanan", "Sell out per bulan x daerah x distributor/subdist x tipe semen, dengan TA", "Sell Out"),
    ("sell_in_harian", "Sell in harian (TIRO)", "Sell In"),
    ("pesanan_pabrik", "OS DO ke pabrik (order TIRO belum terkirim)", "Logistik → Pesanan ke pabrik"),
    ("rekap_do", "Rekap DO Harian admin BNN + status TIRO / ERP per order", "Logistik → Rekap DO"),
    ("pesanan_toko", "OS DO toko (DO J073 belum terkirim)", "Logistik → Pesanan toko"),
    ("stok_harian", "Stok semen harian per daerah", "Logistik → Stok gudang"),
    ("transaksi_bulanan", "Penjualan per distributor x produk per bulan (ton, DO, toko aktif, omzet)", "Ringkasan / Toko"),
    ("toko_aktif", "Toko aktif per bulan", "Toko"),
    ("kapal", "Kapal aktif (muat, berlayar, bongkar)", "Logistik → Kapal"),
    ("ongkos_zona", "Ongkos kirim per zona per bulan", "Logistik → Efektivitas"),
    ("angkut_kecamatan", "Angkutan per kecamatan x transporter per bulan", "Logistik → Efektivitas"),
    ("harga_produk", "Harga produk", "Logistik → Harga produk"),
]

M_ALAMAT = '"http://localhost:5173" meta [IsParameterQuery=true, Type="Text", IsParameterQueryRequired=true]'
M_FUNGSI = '''(nama as text) as table =>
let
    Sumber = Csv.Document(Web.Contents(AlamatWeb, [RelativePath = "api/excel/" & nama & ".csv"]), [Delimiter = ",", Encoding = 65001, QuoteStyle = QuoteStyle.Csv]),
    Kepala = Table.PromoteHeaders(Sumber, [PromoteAllScalars = true]),
    Kolom = Table.ColumnNames(Kepala),
    Isi = (k) => List.FirstN(List.Select(Table.Column(Kepala, k), each _ <> null and _ <> ""), 300),
    BukanKode = (k) => not (List.ContainsAny(Text.Split(Text.Lower(k), "_"), {"id", "no", "nomor", "voyage", "schedule", "kode"}) or Text.Contains(Text.Lower(k), "code")),
    Angka = List.Select(Kolom, (k) => BukanKode(k) and List.Count(Isi(k)) > 0 and List.MatchesAll(Isi(k), (v) => (try Number.FromText(v, "en-US") otherwise null) <> null)),
    Tanggal = List.Select(List.Difference(Kolom, Angka), (k) => List.Count(Isi(k)) > 0 and List.MatchesAll(Isi(k), (v) => Text.Length(v) = 10 and Text.Middle(v, 4, 1) = "-" and Text.Middle(v, 7, 1) = "-")),
    JadiAngka = Table.TransformColumns(Kepala, List.Transform(Angka, (k) => {k, (v) => if v = null or v = "" then null else Number.FromText(v, "en-US"), type number})),
    JadiTanggal = Table.TransformColumns(JadiAngka, List.Transform(Tanggal, (k) => {k, (v) => if v = null or v = "" then null else #date(Number.FromText(Text.Start(v, 4)), Number.FromText(Text.Middle(v, 5, 2)), Number.FromText(Text.End(v, 2))), type date}))
in
    JadiTanggal'''

wb = Workbook()
ws = wb.active; ws.title = "Mulai"
judul = Font(name="Arial", size=16, bold=True, color="1E3A5C")
tebal = Font(name="Arial", size=11, bold=True)
biasa = Font(name="Arial", size=10.5)
kode = Font(name="Consolas", size=10)
isian = PatternFill("solid", fgColor="FFF59D")
abu = PatternFill("solid", fgColor="F2F4F7")
garis = Border(left=Side(style="thin", color="D0D5DD"), right=Side(style="thin", color="D0D5DD"), top=Side(style="thin", color="D0D5DD"), bottom=Side(style="thin", color="D0D5DD"))
ws.column_dimensions["A"].width = 4; ws.column_dimensions["B"].width = 118
r = 1
ws.cell(r, 2, "Excel SEMENTRACK: data langsung dari web (Refresh = angka web terbaru)").font = judul; r += 2
langkah = [
    ("Sekali saja (± 5 menit), di Excel Windows (Microsoft 365 / 2016 ke atas):", None),
    ("1. Data → Get Data → From Other Sources → Blank Query. Di Power Query Editor: Home → Advanced Editor, hapus isinya, tempel kode AlamatWeb (sheet 'Kode Power Query', sel B4). Done. Di panel kiri ganti nama query jadi:  AlamatWeb", None),
    ("   Kalau web dibuka dari komputer lain / lewat IIS, ganti alamatnya (mis. http://nama-server:8080) — sama dengan alamat yang dibuka di browser.", None),
    ("2. Home → New Source → Other Sources → Blank Query → Advanced Editor, tempel kode fungsi (sel B8). Ganti nama query jadi:  SementrackData", None),
    ("3. Untuk tiap data yang mau ditarik: Blank Query lagi, tempel satu baris dari tabel di sheet 'Kode Power Query' (mis. = SementrackData(\"sell_out_bulanan\")), beri nama sesuai kolom Data.", None),
    ("4. Pertama kali Excel minta login: pilih Basic, isi username & password akun web SEMENTRACK, tingkat 'http://localhost:5173/' (atau alamat server). Privacy level: Organizational.", None),
    ("5. Home → Close & Load To… → Table → New worksheet. Selesai.", None),
    ("", None),
    ("Sesudahnya: Data → Refresh All (Ctrl+Alt+F5) kapan saja. Buat PivotTable / grafik dari tabel hasil query; ikut berubah saat di-refresh.", None),
    ("Opsional: klik kanan query → Properties → 'Refresh data when opening the file' / 'Refresh every 60 minutes'.", None),
    ("", None),
    ("Catatan:", None),
    ("• Web harus sedang jalan (jendela 'SEMENTRACK (SQL Server)' terbuka atau layanan IIS aktif).", None),
    ("• Hanya data yang boleh dibuka DAN diunduh akun itu (Pengaturan → Akses akun → Download). Akun sales/SPV hanya distributornya.", None),
    ("• Angka dibaca dengan titik desimal (en-US), jadi aman di Excel berbahasa Indonesia. Kolom kode (kode toko, no. DO) tetap teks agar nol di depan tidak hilang.", None),
    ("• Daftar data yang boleh untuk akun Anda: buka di browser  <alamat web>/api/excel", None),
    ("• Password tersimpan di Windows (Data Source Settings), tidak di file ini. File ini aman dikirim ke orang lain; mereka login dengan akun sendiri.", None),
]
for t, _ in langkah:
    c = ws.cell(r, 2, t); c.font = tebal if t.endswith(":") else biasa; c.alignment = Alignment(wrap_text=True, vertical="top"); r += 1

k = wb.create_sheet("Kode Power Query")
k.column_dimensions["A"].width = 24; k.column_dimensions["B"].width = 120; k.column_dimensions["C"].width = 30
k.cell(1, 1, "Kode Power Query").font = judul
k.cell(3, 1, "AlamatWeb").font = tebal; c = k.cell(4, 2, M_ALAMAT); c.font = kode; c.fill = isian; c.border = garis
k.cell(4, 3, "← ganti alamat kalau perlu").font = Font(name="Arial", size=9, italic=True, color="7A8594")
k.cell(7, 1, "SementrackData").font = tebal; c = k.cell(8, 2, M_FUNGSI); c.font = kode; c.fill = abu; c.border = garis
c.alignment = Alignment(wrap_text=True, vertical="top"); k.row_dimensions[8].height = 15 * (M_FUNGSI.count("\n") + 2)
k.cell(11, 1, "Data").font = tebal; k.cell(11, 2, "Kode query (tempel di Blank Query → Advanced Editor)").font = tebal; k.cell(11, 3, "Halaman web").font = tebal
for i, (nama, ket, hal) in enumerate(DATA):
    row = 12 + i
    k.cell(row, 1, nama).font = biasa
    c = k.cell(row, 2, f'let Hasil = SementrackData("{nama}") in Hasil'); c.font = kode; c.border = garis
    k.cell(row, 3, hal).font = biasa
    k.cell(row, 4, ket).font = Font(name="Arial", size=9.5, color="5D6B7C")
k.column_dimensions["D"].width = 70

d = wb.create_sheet("Daftar data")
d.append(["Data", "Isi", "Halaman web", "Alamat (setelah alamat web)"])
for nama, ket, hal in DATA:
    d.append([nama, ket, hal, f"/api/excel/{nama}.csv"])
for col, w in zip("ABCD", (22, 70, 28, 36)):
    d.column_dimensions[col].width = w
for row in d.iter_rows():
    for c in row:
        c.font = biasa
tab = Table(displayName="DaftarData", ref=f"A1:D{len(DATA) + 1}")
tab.tableStyleInfo = TableStyleInfo(name="TableStyleMedium2", showRowStripes=True)
d.add_table(tab)
wb.save("Template_Excel_SEMENTRACK.xlsx")
print("ok")
