"""Nazam Auto Task: aplikasi desktop untuk otomasi ERP -> SEMENTRACK (J028 + J028B, J073, Sub ERP).

Tanpa argumen: membuka aplikasi. Dengan argumen: mode baris perintah (sama dengan j028_harian.py),
dipakai oleh aplikasi sendiri dan oleh jadwal Windows (Task Scheduler).
"""
import json
import os
import queue
import re
import subprocess
import sys
import threading
import webbrowser
from datetime import date, datetime, timedelta
from pathlib import Path

import j028_harian as mesin

APP = "Nazam Auto Task"
VERSI = mesin.VERSI
DASAR = mesin.DASAR
FOLDER = mesin.FOLDER
LOG = FOLDER / "log.txt"
SETELAN = DASAR / "pengaturan.json"
NAMA_TUGAS = "Nazam Auto Task"
BAGIAN = [("J073", "J073", "Transaksi semua distributor: toko, sell out, bonus & promo (pengganti J028)"),
          ("SUBDIST", "Sub ERP", "Penjualan subdist (Sell Out BNN)"),
          ("SELLIN", "Sell In", "TIRO, per tanggal pengiriman"),
          ("OSDO", "OS DO", "Outstanding DO dari TIRO, per tanggal order"),
          ("DOFAS", "DO FAS", "Sell out subdist dari rekap DO harian (folder korin)"),
          ("REKAPDO", "Rekap DO", "Sheet detail rekap DO harian: status TIRO / kirim per order (folder korin)"),
          ("STOCK", "Stock", "Stok gudang langsung dari ERP (kemarin + hari ini)"),
          ("KAPAL", "Kapal", "Jadwal & progres kapal + PO semen ke Indocement (ERP)"),
          ("ORDB", "ORDB019", "Bayar truk per perjalanan semua distributor, bulan lalu + bulan ini, seminggu sekali"),
          ("J082", "J082", "Truk, jalur & waktu kirim per DO semua distributor, seminggu sekali"),
          ("J078", "J078", "Promo per DO semua distributor, seminggu sekali"),
          ("HARGA", "Harga ERP", "Harga Loco & tarif kirim per zona (OS DO, ongkos kirim), seminggu sekali")]
KELOMPOK = [("Penjualan", ["J073", "SUBDIST", "DOFAS"]),
            ("Pesanan, stok & kapal", ["SELLIN", "OSDO", "REKAPDO", "STOCK", "KAPAL"]),
            ("Biaya, promo & harga (cukup seminggu sekali)", ["ORDB", "J082", "J078", "HARGA"])]
HALAMAN_WEB = {"J073": "Toko, Sell Out, Tim Sales, Logistik", "SUBDIST": "Sell Out (subdist ERP)",
               "DOFAS": "Sell Out (subdist korin)", "REKAPDO": "Order ke pabrik → Rekap DO", "SELLIN": "Sell In, Logistik", "OSDO": "Logistik → Pesanan ke pabrik",
               "STOCK": "Logistik → Stok gudang, Ringkasan", "KAPAL": "Logistik → Kapal", "ORDB": "Subsidi Ongkosan, Vendor", "J082": "Vendor, Kapal / darat", "J078": "Promo",
               "HARGA": "Logistik → Harga produk, nilai OS DO"}
BATAS_HARI = {"ORDB": 8, "J082": 8, "J078": 8, "HARGA": 8}      # selain ini: dianggap tertinggal kalau berhasil terakhir lebih dari 1 hari lalu
NAMA_RIWAYAT = {"J073": "J073", "SUBDIST": "Sub ERP", "SELLIN": "Sell In", "OSDO": "OS DO", "DOFAS": "DO FAS", "REKAPDO": "Rekap DO", "STOCK": "Stock", "KAPAL": "Kapal",
                "ORDB": "ORDB019", "J082": "J082", "J078": "J078", "HARGA": "Harga Loco"}
# riwayat sebelum menu dipecah: ORDB019 / J082 / J078 tercatat bersama "Ongkos kirim", Rekap DO bersama "DO FAS"
NAMA_LAMA = {"ORDB": "Ongkos kirim", "J082": "Ongkos kirim", "J078": "Ongkos kirim", "REKAPDO": "DO FAS"}   # nama bagian di riwayat.json (mesin)
BAWAAN = {"jadwal_aktif": False, "tiap_jam": 4, "jam_mulai": "07:00", "bagian": ["J073", "SUBDIST", "DOFAS", "REKAPDO"],
          "tampilkan_browser": False, "paksa_subdist": False}

# warna
C = {"bg": "#f3f5f4", "side": "#123a2f", "side_hi": "#1d5444", "side_txt": "#cfe3db", "gold": "#d4a72c",
     "card": "#ffffff", "line": "#dfe5e2", "txt": "#16231f", "muted": "#61716b", "pri": "#1e7a5c", "pri_hi": "#176249",
     "ok": "#15935f", "bad": "#cf3a2c", "warn": "#c98a12", "log_bg": "#0f1d19", "log_txt": "#d6e6df"}


def tanggal_id(d: date) -> str:
    return f"{d.day} {['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'][d.month - 1]} {d.year}"


def rentang_teks(teks: str) -> str:
    """"2026-11-01 s.d. 2026-11-13" -> "1–13 Nov 2026"."""
    try:
        a, b = (date.fromisoformat(x.strip()) for x in teks.split("s.d."))
    except ValueError:
        return teks
    if (a.year, a.month) == (b.year, b.month):
        return f"{a.day}–{tanggal_id(b)}"
    return f"{tanggal_id(a)} – {tanggal_id(b)}"


def rentang_bawaan() -> tuple[date, date]:
    h = date.today()
    return ((h - timedelta(days=1)).replace(day=1) if h.day == 1 else h.replace(day=1)), h


def perintah_dasar() -> list[str]:
    """Cara memanggil mesin: exe ini sendiri (mode baris perintah) atau python + skrip."""
    if getattr(sys, "frozen", False):
        return [sys.executable]
    return [sys.executable, str(Path(__file__).resolve())]


def baca_setelan() -> dict:
    try:
        s = {**BAWAAN, **json.loads(SETELAN.read_text(encoding="utf-8"))}
    except (OSError, ValueError):
        return dict(BAWAAN)
    b = s.get("bagian", [])
    if "ONGKOS" in b:                          # menu lama: Ongkos kirim = ORDB019 + J082 + J078
        s["bagian"] = [x for x in b if x != "ONGKOS"] + [x for x in ("ORDB", "J082", "J078") if x not in b]
    if "DOFAS" in s.get("bagian", []) and "REKAPDO" not in s["bagian"] and not s.get("rekapdo_dipisah"):
        s["bagian"].append("REKAPDO")          # dulu Rekap DO ikut DO FAS
    s["rekapdo_dipisah"] = True
    if "J028" in s.get("bagian", []):          # J028 tidak dipakai lagi: diganti J073
        s["bagian"] = [b for b in s["bagian"] if b != "J028"]
        if "J073" not in s["bagian"]:
            s["bagian"].insert(0, "J073")
    return s


def simpan_setelan(s: dict) -> None:
    SETELAN.write_text(json.dumps(s, ensure_ascii=False, indent=1), encoding="utf-8")


def simpan_akun(nilai: dict[str, str]) -> None:
    """akun_lokal.txt: password terenkripsi Windows (hanya bisa dibuka akun Windows ini)."""
    baris = ["# Ditulis oleh Nazam Auto Task. Password terenkripsi; ubah lewat Pengaturan di aplikasi."]
    for k in ("ERP_USER", "SEMENTRACK_URL", "SEMENTRACK_USER", "TIRO_USER", "TIRO_FOLDER", "J073_DIST", "ONGKOS_DIST", "ONGKOS_FOLDER", "HARGA_DIST", "DOFAS_FILE"):
        baris.append(f"{k}={nilai.get(k, '').strip()}")
    for k in ("ERP_PASS", "SEMENTRACK_PASS", "TIRO_PASS"):
        v = nilai.get(k, "")
        baris.append(f"{k}_ENC={mesin.sandi_kunci(v)}" if v else f"{k}=")
    mesin.AKUN_LOKAL.write_text("\n".join(baris) + "\n", encoding="utf-8")


def baca_riwayat() -> list[dict]:
    try:
        return json.loads(mesin.RIWAYAT.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []


def jalankan_aplikasi() -> None:
    import tkinter as tk
    from tkinter import messagebox, ttk
    from tkinter import font as tkfont

    class Toast:
        """Pemberitahuan kecil di pojok kanan bawah layar, hilang sendiri."""
        def __init__(self, root, judul: str, isi: str, warna: str):
            w = tk.Toplevel(root)
            w.overrideredirect(True)
            w.attributes("-topmost", True)
            f = tk.Frame(w, bg=C["card"], highlightthickness=1, highlightbackground=C["line"])
            f.pack()
            tk.Frame(f, bg=warna, width=6).pack(side="left", fill="y")
            isi_f = tk.Frame(f, bg=C["card"], padx=14, pady=10)
            isi_f.pack(side="left")
            tk.Label(isi_f, text=judul, bg=C["card"], fg=C["txt"], font=root.f_bold).pack(anchor="w")
            tk.Label(isi_f, text=isi, bg=C["card"], fg=C["muted"], font=root.f_kecil, justify="left", wraplength=320).pack(anchor="w")
            w.update_idletasks()
            x = w.winfo_screenwidth() - w.winfo_width() - 24
            y = w.winfo_screenheight() - w.winfo_height() - 72
            w.geometry(f"+{x}+{y}")
            w.after(7000, w.destroy)
            w.bind("<Button-1>", lambda e: (w.destroy(), root.deiconify(), root.lift()))

    class PilihDist(tk.Frame):
        """Centang distributor (kode ERP · nama), dengan tombol Semua / Kosongkan."""
        def __init__(self, induk, app, terpilih: list[str], kolom: int = 4):
            super().__init__(induk, bg=C["card"])
            self.saat_berubah = None
            terpilih = {x.strip().upper() for x in terpilih if x.strip()}
            self.v = {}
            grid = tk.Frame(self, bg=C["card"])
            grid.pack(anchor="w")
            for i, (kode, nama) in enumerate(mesin.DAFTAR_DIST):
                v = tk.BooleanVar(value=kode in terpilih)
                ttk.Checkbutton(grid, text=f"{nama} · {kode}", variable=v, command=self._ubah).grid(row=i // kolom, column=i % kolom, sticky="w", padx=(0, 12), pady=1)
                self.v[kode] = v
            b = tk.Frame(self, bg=C["card"])
            b.pack(anchor="w", pady=(4, 0))
            for teks, nilai in (("Semua", True), ("Kosongkan", False)):
                t = tk.Label(b, text=teks, bg=C["card"], fg=C["pri"], cursor="hand2", font=app.f_kecil)
                t.pack(side="left", padx=(0, 12))
                t.bind("<Button-1>", lambda _e, n=nilai: self.semua(n))

        def semua(self, nilai: bool):
            for v in self.v.values():
                v.set(nilai)
            self._ubah()

        def pilihan(self) -> list[str]:
            return [k for k, _ in mesin.DAFTAR_DIST if self.v[k].get()]

        def _ubah(self):
            if self.saat_berubah:
                self.saat_berubah(self.pilihan())

    class Kalender(tk.Toplevel):
        """Kalender kecil di bawah kolom tanggal: ‹ › ganti bulan, klik tanggal untuk memilih."""
        HARI = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"]
        BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"]

        def __init__(self, induk, nilai: date, saat_pilih, batas: date | None = None, awal: date | None = None):
            super().__init__(induk)
            self.overrideredirect(True)
            self.attributes("-topmost", True)
            self.saat_pilih, self.batas, self.awal, self.nilai = saat_pilih, batas, awal, nilai
            self.tampil = nilai.replace(day=1)
            self.kotak = tk.Frame(self, bg=C["card"], highlightthickness=1, highlightbackground=C["line"], padx=8, pady=8)
            self.kotak.pack()
            x, y = induk.winfo_rootx(), induk.winfo_rooty() + induk.winfo_height() + 2
            self.geometry(f"+{x}+{y}")
            self.gambar()
            self.bind("<Escape>", lambda _e: self.destroy())
            self.bind("<FocusOut>", lambda _e: self.after(150, self._tutup_kalau_lepas))
            self.focus_force()

        def _tutup_kalau_lepas(self):
            try:
                if self.focus_get() is None:
                    self.destroy()
            except (KeyError, tk.TclError):
                self.destroy()

        def geser(self, n: int):
            k = self.tampil.year * 12 + self.tampil.month - 1 + n
            self.tampil = date(k // 12, k % 12 + 1, 1)
            self.gambar()

        def gambar(self):
            import calendar
            for w in self.kotak.winfo_children():
                w.destroy()
            atas = tk.Frame(self.kotak, bg=C["card"])
            atas.grid(row=0, column=0, columnspan=7, sticky="ew", pady=(0, 6))
            for teks, n, sisi in (("«", -12, "left"), ("‹", -1, "left"), ("»", 12, "right"), ("›", 1, "right")):
                t = tk.Label(atas, text=teks, bg=C["card"], fg=C["pri"], cursor="hand2", font=("Segoe UI", 12, "bold"), padx=4)
                t.pack(side=sisi)
                t.bind("<Button-1>", lambda _e, n=n: self.geser(n))
            tk.Label(atas, text=f"{self.BULAN[self.tampil.month - 1]} {self.tampil.year}", bg=C["card"], fg=C["txt"],
                     font=("Segoe UI", 10, "bold")).pack(side="left", expand=True)
            for i, h in enumerate(self.HARI):
                tk.Label(self.kotak, text=h, bg=C["card"], fg=C["muted"], width=4, font=("Segoe UI", 8)).grid(row=1, column=i)
            for r, minggu in enumerate(calendar.Calendar(firstweekday=0).monthdatescalendar(self.tampil.year, self.tampil.month)):
                for c, d in enumerate(minggu):
                    lain = d.month != self.tampil.month
                    mati = (self.batas is not None and d > self.batas) or (self.awal is not None and d < self.awal)
                    pilih = d == self.nilai
                    t = tk.Label(self.kotak, text=str(d.day), width=4, pady=3, cursor="" if mati else "hand2",
                                 bg=C["pri"] if pilih else C["card"], fg="#ffffff" if pilih else (C["line"] if mati else (C["muted"] if lain else C["txt"])))
                    t.grid(row=r + 2, column=c, padx=1, pady=1)
                    if not mati:
                        t.bind("<Button-1>", lambda _e, d=d: (self.saat_pilih(d), self.destroy()))

    class KolomTanggal(tk.Frame):
        """Kolom tanggal yang dipilih lewat kalender (tidak diketik)."""
        def __init__(self, induk, nilai: date, saat_ubah=None, bulan_saja: bool = False, batas: date | None = None, awal: date | None = None):
            super().__init__(induk, bg=C["card"], highlightthickness=1, highlightbackground=C["line"], cursor="hand2")
            self.nilai, self.saat_ubah, self.bulan_saja, self.batas, self.awal = nilai, saat_ubah, bulan_saja, batas, awal
            if awal and self.nilai < awal:
                self.nilai = awal
            self.lbl = tk.Label(self, bg=C["card"], fg=C["txt"], padx=8, pady=4, width=13 if not bulan_saja else 15, anchor="w")
            self.lbl.pack(side="left")
            tombol = tk.Label(self, text="📅", bg=C["card"], fg=C["pri"], padx=6)
            tombol.pack(side="left")
            for w in (self, self.lbl, tombol):
                w.bind("<Button-1>", lambda _e: Kalender(self, self.nilai, self.set, self.batas, self.awal))
            self.tulis()

        def tulis(self):
            self.lbl.config(text=f"{Kalender.BULAN[self.nilai.month - 1]} {self.nilai.year}" if self.bulan_saja else tanggal_id(self.nilai))

        def set(self, d: date):
            self.nilai = d.replace(day=1) if self.bulan_saja else d
            self.tulis()
            if self.saat_ubah:
                self.saat_ubah()

    class DialogOngkos(tk.Toplevel):
        """Ambil ongkos kirim: pilih distributor (centang), lalu rentang tanggal (J073 dipecah per 3 bulan) atau isi data lama sejak bulan tertentu."""
        def __init__(self, app):
            super().__init__(app)
            self.app = app
            self.title("Ambil ongkos kirim")
            self.configure(bg=C["bg"])
            self.resizable(False, False)
            self.transient(app)
            hari = date.today()
            st = app.setelan
            f = tk.Frame(self, bg=C["card"], padx=20, pady=16, highlightthickness=1, highlightbackground=C["line"])
            f.pack(padx=14, pady=14, fill="both")
            tk.Label(f, text="Ambil data per distributor (J073, ORDB019, J082, J078)", bg=C["card"], fg=C["txt"], font=app.f_bold).grid(row=0, column=0, columnspan=4, sticky="w")
            tk.Label(f, text="Laporan", bg=C["card"], fg=C["muted"]).grid(row=2, column=0, sticky="nw", pady=(12, 0))
            jl = tk.Frame(f, bg=C["card"])
            jl.grid(row=2, column=1, columnspan=3, sticky="w", pady=(12, 0))
            simpan_jenis = st.get("dialog_jenis") or ["J073", "ORDB", "J082", "J078"]
            self.jenis = {}
            for i, (k, t) in enumerate((("J073", "J073 transaksi"), ("ORDB", "ORDB019 bayar truk"), ("J082", "J082 truk & jalur"), ("J078", "J078 promo"))):
                self.jenis[k] = tk.BooleanVar(value=k in simpan_jenis)
                ttk.Checkbutton(jl, text=t, variable=self.jenis[k], command=self.hitung).grid(row=0, column=i, sticky="w", padx=(0, 14))

            tk.Label(f, text="Distributor", bg=C["card"], fg=C["muted"]).grid(row=1, column=0, sticky="nw", pady=(12, 0))
            awal = st.get("dialog_dist") or app.v_akun["ONGKOS_DIST"].get().split(",")
            self.dist = PilihDist(f, app, awal, kolom=4)
            self.dist.grid(row=1, column=1, columnspan=3, sticky="w", pady=(12, 0))
            self.dist.saat_berubah = lambda _p: self.hitung()

            self.mode = tk.StringVar(value=st.get("dialog_mode", "rentang"))
            tk.Label(f, text="Waktu", bg=C["card"], fg=C["muted"]).grid(row=3, column=0, sticky="nw", pady=(14, 0))
            w = tk.Frame(f, bg=C["card"])
            w.grid(row=3, column=1, columnspan=3, sticky="w", pady=(14, 0))
            ttk.Radiobutton(w, text="Rentang tanggal (J073 diambil per 3 bulan bergantian)", value="rentang", variable=self.mode, command=self.hitung).grid(row=0, column=0, columnspan=4, sticky="w")
            r = tk.Frame(w, bg=C["card"])
            r.grid(row=1, column=0, columnspan=4, sticky="w", padx=(24, 0), pady=(4, 8))
            def tgl(kunci, bawaan):
                try:
                    return date.fromisoformat(st.get(kunci, ""))
                except ValueError:
                    return bawaan
            self.dari = KolomTanggal(r, tgl("rentang_dari", hari.replace(day=1)), self.hitung, batas=hari, awal=mesin.ONGKOS_MULAI)
            self.dari.pack(side="left")
            tk.Label(r, text="s.d.", bg=C["card"], fg=C["muted"], padx=8).pack(side="left")
            self.sampai = KolomTanggal(r, tgl("rentang_sampai", hari), self.hitung, batas=hari, awal=mesin.ONGKOS_MULAI)
            self.sampai.pack(side="left")
            ttk.Radiobutton(w, text="Isi data lama sejak bulan ini sampai hari ini (per 3 bulan, bisa dilanjutkan)", value="isi_ulang",
                            variable=self.mode, command=self.hitung).grid(row=2, column=0, columnspan=4, sticky="w")
            r2 = tk.Frame(w, bg=C["card"])
            r2.grid(row=3, column=0, columnspan=4, sticky="w", padx=(24, 0), pady=(4, 0))
            self.mulai = KolomTanggal(r2, tgl("isi_ulang_dari", mesin.ONGKOS_MULAI), self.hitung, bulan_saja=True, batas=hari, awal=mesin.ONGKOS_MULAI)
            self.mulai.pack(side="left")
            ttk.Radiobutton(w, text="Upload ulang salinan J073 di folder (2026 ke atas), tanpa membuka ERP", value="unggah_j073",
                            variable=self.mode, command=self.hitung).grid(row=4, column=0, columnspan=4, sticky="w", pady=(8, 0))

            self.info = tk.Label(f, text="", bg=C["card"], fg=C["muted"], font=app.f_kecil, justify="left", wraplength=560)
            self.info.grid(row=4, column=0, columnspan=4, sticky="w", pady=(14, 0))
            b = tk.Frame(f, bg=C["card"])
            b.grid(row=5, column=0, columnspan=4, sticky="e", pady=(14, 0))
            app.tombol(b, "Batal", self.destroy).pack(side="right")
            self.b_jalan = app.tombol(b, "▶  Jalankan", self.jalan, utama=True)
            self.b_jalan.pack(side="right", padx=(0, 8))
            self.hitung()
            self.grab_set()

        def jenis_pilih(self) -> list[str]:
            return [k for k, v in self.jenis.items() if v.get()]

        def hitung(self):
            dists = self.dist.pilihan()
            self.galat = None
            jenis = self.jenis_pilih() if hasattr(self, "jenis") else ["J073", "ORDB", "J082", "J078"]
            mesin.ONGKOS_JENIS.clear()
            mesin.ONGKOS_JENIS.update(jenis or ["J073", "ORDB", "J082", "J078"])
            if not dists:
                self.galat = "Centang minimal satu distributor."
            elif not jenis and self.mode.get() != "unggah_j073":
                self.galat = "Centang minimal satu laporan."
            elif self.mode.get() == "rentang":
                try:
                    sampai, _ = mesin.cek_rentang_ongkos(self.dari.nilai, self.sampai.nilai, ",".join(dists))
                    k = mesin.kiriman_rentang(self.dari.nilai, sampai, dists)
                    bln = len({x["bulan"] for x in k if x["jenis"] == "ORDB"})
                    n073 = len(mesin.jendela_3bulan(self.dari.nilai, sampai))
                    bln = len({x.get("bulan") for x in k if x["jenis"] != "J073"})
                    teks = (f"{len(dists)} distributor: " + ", ".join(f"{sum(1 for x in k if x['jenis'] == j)} {dict(ORDB='ORDB019').get(j, j)}" for j in jenis) + f" = {len(k)} job/laporan, "
                            f"{tanggal_id(self.dari.nilai)} – {tanggal_id(sampai)}.")
                except ValueError as e:
                    self.galat = str(e).replace("Ongkos kirim: ", "")
            elif self.mode.get() == "unggah_j073":
                k = mesin.j073_lokal_semua(dists)
                if not k:
                    self.galat = f"Tidak ada salinan J073 2026 untuk distributor ini di {mesin.folder_file() / 'J073'}."
                else:
                    teks = (f"{len(k)} file J073 ({len({x['dist'] for _, x in k})} distributor) diupload ulang ke SEMENTRACK, "
                            "supaya kolom Product Price ikut tersimpan (ongkir dibayar toko yang kolom Delivery-nya kosong dihitung dari harga).")
            else:
                k = mesin.kiriman_ongkos(date.today(), dists, self.mulai.nilai)
                sisa = [x for x in k if x["kunci"] not in mesin.baca_isi_ulang()]
                teks = (f"{len(dists)} distributor, sejak {Kalender.BULAN[self.mulai.nilai.month - 1]} {self.mulai.nilai.year}: "
                        f"{len(k)} job/laporan (J073 per 3 bulan; ORDB019, J082, J078 per bulan), {len(k) - len(sisa)} sudah masuk, {len(sisa)} dikerjakan.")
            if self.galat:
                self.info.config(text=self.galat, fg=C["bad"])
            else:
                self.info.config(fg=C["muted"], text=teks if self.mode.get() == "unggah_j073" else teks + "\nYang sudah ada di folder salinan atau di View Report tidak diunduh lagi. "
                                 "Antrian ERP paling banyak 2 sekaligus; tiap submit ditunggu sampai tercatat (maks 3 menit), dicek ulang dulu sebelum submit ulang.")
            self.app.aktif(self.b_jalan, not self.galat)

        def jalan(self):
            self.hitung()
            if self.galat:
                return
            dists = self.dist.pilihan()
            self.app.setelan.update(dialog_dist=dists, dialog_mode=self.mode.get(), dialog_jenis=self.jenis_pilih(), rentang_dari=f"{self.dari.nilai}",
                                    rentang_sampai=f"{self.sampai.nilai}", isi_ulang_dari=f"{self.mulai.nilai}")
            simpan_setelan(self.app.setelan)
            if self.mode.get() == "rentang":
                sampai, _ = mesin.cek_rentang_ongkos(self.dari.nilai, self.sampai.nilai, ",".join(dists))
                argumen = ["--ongkos-dari", f"{self.dari.nilai}", "--ongkos-sampai", f"{sampai}", "--ongkos-dist", ",".join(dists),
                           "--ongkos-jenis", ",".join(self.jenis_pilih())]
            elif self.mode.get() == "unggah_j073":
                argumen = ["--unggah-ulang-j073", "--ongkos-dist", ",".join(dists)]
            else:
                argumen = ["--isi-ulang", f"{self.mulai.nilai:%Y-%m}", "--ongkos-dist", ",".join(dists), "--ongkos-jenis", ",".join(self.jenis_pilih())]
            self.destroy()
            self.app.jalankan_ongkos(argumen)

    def lalu(t: datetime) -> str:
        d = datetime.now() - t
        if d < timedelta(minutes=1):
            return "baru saja"
        if d < timedelta(hours=1):
            return f"{int(d.total_seconds() // 60)} menit lalu"
        if d < timedelta(hours=24) and t.date() == date.today():
            return f"hari ini {t:%H:%M}"
        if t.date() == date.today() - timedelta(days=1):
            return f"kemarin {t:%H:%M}"
        return f"{tanggal_id(t.date())} {t:%H:%M}"

    class BarisStatus(tk.Frame):
        """Satu baris per bagian: centang ikut diperbarui, status, kapan terakhir berhasil, pesan terakhir."""
        def __init__(self, induk, app, kode: str, judul: str, sub: str, v: "tk.BooleanVar"):
            super().__init__(induk, bg=C["card"])
            self.app = app
            ttk.Checkbutton(self, variable=v, command=app.simpan_pilihan).grid(row=0, column=0, sticky="w", padx=(0, 6))
            self.titik = tk.Label(self, text="●", bg=C["card"], fg=C["line"])
            self.titik.grid(row=0, column=1, sticky="w")
            nama = tk.Frame(self, bg=C["card"])
            nama.grid(row=0, column=2, sticky="w", padx=(4, 0))
            tk.Label(nama, text=judul, bg=C["card"], fg=C["txt"], font=app.f_bold).pack(side="left")
            tk.Label(nama, text=f"  untuk {HALAMAN_WEB.get(kode, '')}", bg=C["card"], fg=C["muted"], font=app.f_kecil).pack(side="left")
            self.status = tk.Label(self, text="Belum pernah", bg=C["card"], fg=C["muted"], font=app.f_bold, anchor="e")
            self.status.grid(row=0, column=3, sticky="e")
            self.pesan = tk.Label(self, text="", bg=C["card"], fg=C["muted"], font=app.f_kecil, anchor="w", justify="left")
            self.pesan.grid(row=1, column=2, columnspan=2, sticky="w", padx=(4, 0))
            self.ket = sub
            self.columnconfigure(2, weight=1)
            self.bind("<Configure>", lambda e: self.pesan.config(wraplength=max(e.width - 80, 200)))
            self.perlu = False

        def isi(self, kode: str, catatan: dict | None, bagian: dict | None, sukses: dict | None):
            """catatan/bagian = jalan terakhir; sukses = jalan terakhir yang berhasil (bukan pratinjau)."""
            batas = timedelta(days=BATAS_HARI.get(kode, 1))
            t_ok = datetime.fromisoformat(sukses["selesai"]) if sukses else None
            basi = t_ok is None or datetime.now() - t_ok > batas
            gagal = bool(bagian) and not bagian.get("ok")
            self.perlu = basi or gagal
            if gagal:
                self.titik.config(fg=C["bad"])
                self.status.config(text="Gagal terakhir", fg=C["bad"])
                self.pesan.config(text=f"{lalu(datetime.fromisoformat(catatan['selesai']))}: {(bagian.get('pesan') or '')[:240]}"
                                       + (f"  ·  berhasil terakhir {lalu(t_ok)}" if t_ok else ""), fg=C["bad"])
            elif t_ok:
                self.titik.config(fg=C["warn"] if basi else C["ok"])
                self.status.config(text=("Perlu diperbarui · " if basi else "Terkini · ") + lalu(t_ok), fg=C["warn"] if basi else C["ok"])
                self.pesan.config(text=f"{self.ket} · terakhir: {(bagian or {}).get('pesan', '')[:200]}" if bagian else self.ket, fg=C["muted"])
            else:
                self.titik.config(fg=C["line"])
                self.status.config(text="Belum pernah", fg=C["muted"])
                self.pesan.config(text=self.ket, fg=C["muted"])

    class App(tk.Tk):
        def __init__(self):
            super().__init__()
            self.title(APP)
            self.geometry("1180x800")
            self.minsize(1040, 720)
            self.configure(bg=C["bg"])
            ikon = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent)) / "ikon.ico"
            if ikon.exists() and os.name == "nt":
                self.iconbitmap(str(ikon))
            dasar = "Segoe UI" if os.name == "nt" else "DejaVu Sans"
            mono = "Consolas" if os.name == "nt" else "DejaVu Sans Mono"
            self.f_teks = tkfont.Font(family=dasar, size=10)
            self.f_kecil = tkfont.Font(family=dasar, size=9)
            self.f_bold = tkfont.Font(family=dasar, size=10, weight="bold")
            self.f_besar = tkfont.Font(family=dasar, size=15, weight="bold")
            self.f_judul = tkfont.Font(family=dasar, size=20, weight="bold")
            self.f_logo = tkfont.Font(family=dasar, size=14, weight="bold")
            self.f_mono = tkfont.Font(family=mono, size=9)
            self.option_add("*Font", self.f_teks)
            self.gaya()

            self.setelan = baca_setelan()
            self.proses: subprocess.Popen | None = None
            self.antrian: queue.Queue = queue.Queue()
            self.berikut: datetime | None = None
            self.mulai_proses: datetime | None = None
            self.halaman: dict[str, tk.Frame] = {}
            self.tombol_nav: dict[str, tk.Label] = {}

            self.bangun_sisi()
            self.isi = tk.Frame(self, bg=C["bg"])
            self.isi.pack(side="left", fill="both", expand=True)
            self.bangun_beranda()
            self.bangun_khusus()
            self.bangun_riwayat()
            self.bangun_pengaturan()
            self.tampil("beranda")
            self.hitung_jadwal()
            self.segarkan()
            self.protocol("WM_DELETE_WINDOW", self.tutup)
            self.after(300, self.tik)
            if not mesin.AKUN_LOKAL.exists():
                self.after(600, lambda: (self.tampil("pengaturan"),
                                         Toast(self, "Selamat datang", "Isi akun ERP dan SEMENTRACK dulu, lalu klik Simpan.", C["gold"])))

        # ---------- gaya ttk ----------
        def gaya(self):
            st = ttk.Style(self)
            st.theme_use("clam")
            st.configure(".", font=self.f_teks, background=C["bg"])
            st.configure("TCheckbutton", background=C["card"], foreground=C["txt"], indicatorbackground="#fff",
                         indicatorforeground=C["pri"], indicatormargin=(0, 0, 6, 0), focuscolor=C["card"])
            st.map("TCheckbutton", background=[("active", C["card"])], indicatorbackground=[("selected", C["pri"]), ("active", "#eef4f1")],
                   indicatorforeground=[("selected", "#fff")])
            st.map("Treeview", background=[("selected", "#d9ece4")], foreground=[("selected", C["txt"])])
            st.configure("TEntry", fieldbackground="#fff", bordercolor=C["line"], lightcolor=C["line"], darkcolor=C["line"], padding=6)
            st.configure("TSpinbox", fieldbackground="#fff", bordercolor=C["line"], padding=5, arrowsize=12)
            st.configure("Treeview", rowheight=28, fieldbackground="#fff", bordercolor=C["line"], font=self.f_teks)
            st.configure("Treeview.Heading", font=self.f_bold, background="#eef2f0", foreground=C["txt"], relief="flat", padding=6)
            st.configure("Horizontal.TProgressbar", troughcolor="#e6ece9", background=C["pri"], bordercolor="#e6ece9",
                         lightcolor=C["pri"], darkcolor=C["pri"], thickness=6)

        def tombol(self, induk, teks, perintah, utama=False, kecil=False, bg=None):
            warna = C["pri"] if utama else "#ffffff"
            b = tk.Label(induk, text=teks, bg=bg or warna, fg="#fff" if utama else C["txt"], cursor="hand2",
                         font=self.f_bold if utama else self.f_teks, padx=12 if kecil else 18, pady=5 if kecil else 9,
                         highlightthickness=0 if utama else 1, highlightbackground=C["line"])
            b.bind("<Button-1>", lambda e: b.cget("state") != "disabled" and perintah())
            b.bind("<Enter>", lambda e: b.cget("state") != "disabled" and b.config(bg=C["pri_hi"] if utama else "#f1f5f3"))
            b.bind("<Leave>", lambda e: b.config(bg=bg or warna))
            return b

        def aktif(self, b, nyala: bool):
            b.config(state="normal" if nyala else "disabled", cursor="hand2" if nyala else "arrow")

        # ---------- sisi ----------
        def bangun_sisi(self):
            s = tk.Frame(self, bg=C["side"], width=220)
            s.pack(side="left", fill="y")
            s.pack_propagate(False)
            logo = tk.Frame(s, bg=C["side"], padx=20, pady=22)
            logo.pack(fill="x")
            kotak = tk.Canvas(logo, width=34, height=34, bg=C["side"], highlightthickness=0)
            kotak.create_rectangle(0, 0, 34, 34, fill=C["gold"], outline="")
            kotak.create_text(17, 17, text="N", fill=C["side"], font=self.f_logo)
            kotak.pack(side="left")
            t = tk.Frame(logo, bg=C["side"])
            t.pack(side="left", padx=10)
            tk.Label(t, text="Nazam", bg=C["side"], fg="#fff", font=self.f_logo).pack(anchor="w")
            tk.Label(t, text="AUTO TASK", bg=C["side"], fg=C["gold"], font=self.f_kecil).pack(anchor="w")
            for kunci, teks in (("beranda", "Hari ini"), ("khusus", "Ambil data khusus"), ("riwayat", "Riwayat"), ("pengaturan", "Pengaturan")):
                b = tk.Label(s, text="   " + teks, bg=C["side"], fg=C["side_txt"], anchor="w", font=self.f_teks, padx=14, pady=11, cursor="hand2")
                b.pack(fill="x", padx=10, pady=1)
                b.bind("<Button-1>", lambda e, k=kunci: self.tampil(k))
                self.tombol_nav[kunci] = b
            bawah = tk.Frame(s, bg=C["side"], padx=20, pady=16)
            bawah.pack(side="bottom", fill="x")
            tiro = tk.Frame(s, bg=C["side_hi"], padx=14, pady=12)
            tiro.pack(side="bottom", fill="x", padx=10)
            tk.Label(tiro, text="File TIRO", bg=C["side_hi"], fg="#fff", font=self.f_bold).pack(anchor="w")
            self.lbl_sesi = tk.Label(tiro, text="", bg=C["side_hi"], fg=C["side_txt"], font=self.f_kecil, justify="left", wraplength=170)
            self.lbl_sesi.pack(anchor="w", pady=(2, 8))
            self.b_tiro = self.tombol(tiro, "Buka TIRO", self.login_tiro, kecil=True)
            self.b_tiro.pack(anchor="w")
            self.lbl_jadwal_sisi = tk.Label(bawah, text="", bg=C["side"], fg=C["side_txt"], font=self.f_kecil, justify="left", wraplength=180)
            self.lbl_jadwal_sisi.pack(anchor="w")
            tk.Label(bawah, text=f"Versi {VERSI}", bg=C["side"], fg="#7fa597", font=self.f_kecil).pack(anchor="w", pady=(8, 0))

        def tampil(self, kunci: str):
            for k, f in self.halaman.items():
                f.pack_forget()
            self.halaman[kunci].pack(fill="both", expand=True)
            for k, b in self.tombol_nav.items():
                b.config(bg=C["side_hi"] if k == kunci else C["side"], fg="#fff" if k == kunci else C["side_txt"])
            if kunci == "riwayat":
                self.isi_riwayat()

        def kepala(self, induk, judul: str, sub: str):
            k = tk.Frame(induk, bg=C["bg"])
            k.pack(fill="x", pady=(0, 14))
            tk.Label(k, text=judul, bg=C["bg"], fg=C["txt"], font=self.f_judul).pack(anchor="w")
            lbl = tk.Label(k, text=sub, bg=C["bg"], fg=C["muted"], font=self.f_teks)
            lbl.pack(anchor="w")
            return k, lbl

        # ---------- beranda: satu tombol untuk pembaruan rutin + status tiap data ----------
        def bangun_beranda(self):
            h = tk.Frame(self.isi, bg=C["bg"], padx=28, pady=22)
            self.halaman["beranda"] = h
            k, self.lbl_rentang = self.kepala(h, "Hari ini", "")
            kanan = tk.Frame(k, bg=C["bg"])
            kanan.place(relx=1, rely=0, anchor="ne")
            self.tombol(kanan, "Buka SEMENTRACK", self.buka_sementrack, kecil=True).pack(side="right", padx=(6, 0))
            self.tombol(kanan, "Folder unduhan", lambda: self.buka_path(FOLDER), kecil=True).pack(side="right")

            # kartu aksi utama
            aksi = tk.Frame(h, bg=C["card"], highlightthickness=1, highlightbackground=C["line"], padx=20, pady=16)
            aksi.pack(fill="x")
            kiri = tk.Frame(aksi, bg=C["card"])
            kiri.pack(side="left", fill="x", expand=True)
            self.lbl_ringkas = tk.Label(kiri, text="", bg=C["card"], fg=C["txt"], font=self.f_besar, anchor="w")
            self.lbl_ringkas.pack(anchor="w")
            self.lbl_ringkas2 = tk.Label(kiri, text="", bg=C["card"], fg=C["muted"], anchor="w", justify="left")
            self.lbl_ringkas2.pack(anchor="w", pady=(2, 0))
            opsi = tk.Frame(kiri, bg=C["card"])
            opsi.pack(anchor="w", pady=(10, 0))
            self.v_pratinjau = tk.BooleanVar(value=False)
            ttk.Checkbutton(opsi, text="Coba dulu (tidak disimpan)", variable=self.v_pratinjau).pack(side="left", padx=(0, 16))
            self.v_browser = tk.BooleanVar(value=self.setelan["tampilkan_browser"])
            ttk.Checkbutton(opsi, text="Tampilkan browser", variable=self.v_browser, command=self.simpan_pilihan).pack(side="left")
            tombol = tk.Frame(aksi, bg=C["card"])
            tombol.pack(side="right", before=kiri)
            self.b_jalan = self.tombol(tombol, "▶  Perbarui yang dicentang", lambda: self.jalankan(), utama=True)
            self.b_jalan.pack(anchor="e")
            self.b_perlu = self.tombol(tombol, "Perbarui yang perlu saja", self.jalankan_perlu, kecil=True)
            self.b_perlu.pack(anchor="e", pady=(8, 0))
            self.b_henti = self.tombol(tombol, "Hentikan", self.hentikan, kecil=True)
            self.b_henti.pack(anchor="e", pady=(8, 0))
            self.aktif(self.b_henti, False)

            status = tk.Frame(h, bg=C["bg"])
            status.pack(fill="x", pady=(10, 0))
            self.lbl_langkah = tk.Label(status, text="Siap.", bg=C["bg"], fg=C["muted"], font=self.f_teks, anchor="w")
            self.lbl_langkah.pack(side="left")
            self.lbl_jadwal = tk.Label(status, text="", bg=C["bg"], fg=C["pri"], font=self.f_teks, cursor="hand2")
            self.lbl_jadwal.pack(side="right")
            self.lbl_jadwal.bind("<Button-1>", lambda e: self.tampil("pengaturan"))
            self.progres = ttk.Progressbar(h, mode="determinate", value=0, style="Horizontal.TProgressbar")
            self.progres.pack(fill="x", pady=(6, 10))

            # daftar data: dikelompokkan, satu baris per bagian
            self.tengah = tk.Frame(h, bg=C["bg"])
            self.tengah.pack(fill="both", expand=True)
            self.daftar = tk.Frame(self.tengah, bg=C["card"], highlightthickness=1, highlightbackground=C["line"])
            self.daftar.pack(fill="both", expand=True)
            kanvas = tk.Canvas(self.daftar, bg=C["card"], highlightthickness=0, bd=0)
            gulir = ttk.Scrollbar(self.daftar, orient="vertical", command=kanvas.yview)
            kanvas.configure(yscrollcommand=gulir.set)
            gulir.pack(side="right", fill="y")
            kanvas.pack(side="left", fill="both", expand=True)
            daftar = tk.Frame(kanvas, bg=C["card"], padx=18, pady=10)
            jendela = kanvas.create_window(0, 0, window=daftar, anchor="nw")
            daftar.bind("<Configure>", lambda _e: kanvas.configure(scrollregion=kanvas.bbox("all")))
            kanvas.bind("<Configure>", lambda e: kanvas.itemconfigure(jendela, width=e.width))
            roda = lambda e: kanvas.yview_scroll(-1 if (e.delta > 0 or getattr(e, "num", 0) == 4) else 1, "units")
            kanvas.bind("<Enter>", lambda _e: (kanvas.bind_all("<MouseWheel>", roda), kanvas.bind_all("<Button-4>", roda), kanvas.bind_all("<Button-5>", roda)))
            kanvas.bind("<Leave>", lambda _e: (kanvas.unbind_all("<MouseWheel>"), kanvas.unbind_all("<Button-4>"), kanvas.unbind_all("<Button-5>")))
            judul = dict((k, (j, s)) for k, j, s in BAGIAN)
            self.v_bagian, self.baris = {}, {}
            for i, (nama, kode2) in enumerate(KELOMPOK):
                atas = tk.Frame(daftar, bg=C["card"])
                atas.pack(fill="x", pady=(10 if i else 2, 2))
                tk.Label(atas, text=nama.upper(), bg=C["card"], fg=C["muted"], font=self.f_kecil).pack(side="left")
                for kode in kode2:
                    v = tk.BooleanVar(value=kode in self.setelan["bagian"])
                    self.v_bagian[kode] = v
                    r = BarisStatus(daftar, self, kode, *judul[kode], v)
                    r.pack(fill="x", pady=3)
                    self.baris[kode] = r
            bawah = tk.Frame(daftar, bg=C["card"])
            bawah.pack(fill="x", pady=(8, 0))
            tk.Label(bawah, text="Yang dicentang ikut diperbarui oleh tombol di atas dan oleh jadwal otomatis.",
                     bg=C["card"], fg=C["muted"], font=self.f_kecil).pack(side="left")
            self.lbl_toggle_log = tk.Label(bawah, text="Tampilkan detail proses ▾", bg=C["card"], fg=C["pri"], cursor="hand2", font=self.f_kecil)
            self.lbl_toggle_log.pack(side="right")
            self.lbl_toggle_log.bind("<Button-1>", lambda _e: self.tampil_log(not self.log_tampil))

            self.bingkai_log = tk.Frame(self.tengah, bg=C["log_bg"], padx=2, pady=2)
            self.log = tk.Text(self.bingkai_log, bg=C["log_bg"], fg=C["log_txt"], insertbackground=C["log_txt"], relief="flat", highlightthickness=0, bd=0,
                               font=self.f_mono, wrap="word", padx=12, pady=10, state="disabled", height=10)
            gulir = ttk.Scrollbar(self.bingkai_log, command=self.log.yview)
            self.log.configure(yscrollcommand=gulir.set)
            gulir.pack(side="right", fill="y")
            self.log.pack(fill="both", expand=True)
            self.log.tag_config("bad", foreground="#ff8a80")
            self.log.tag_config("ok", foreground="#7ee2b0")
            self.log.tag_config("head", foreground=C["gold"])
            self.log_tampil = False
            kembali = tk.Label(self.bingkai_log, text="Kembali ke daftar data ▴", bg=C["log_bg"], fg=C["gold"], cursor="hand2", font=self.f_kecil)
            kembali.place(relx=1, rely=0, anchor="ne", x=-22, y=6)
            kembali.bind("<Button-1>", lambda _e: self.tampil_log(False))

        def tampil_log(self, nyala: bool):
            """Detail proses menggantikan daftar data selama dibuka (layar laptop pendek)."""
            self.log_tampil = nyala
            if nyala:
                self.daftar.pack_forget()
                self.bingkai_log.pack(fill="both", expand=True)
            else:
                self.bingkai_log.pack_forget()
                self.daftar.pack(fill="both", expand=True)

        def jalankan_perlu(self):
            perlu = [k for k, r in self.baris.items() if r.perlu]
            if not perlu:
                messagebox.showinfo(APP, "Semua data sudah terkini.")
                return
            self.jalankan(bagian=perlu)

        # ---------- ambil data khusus: tugas yang jarang, dengan pilihan tanggal ----------
        def bangun_khusus(self):
            h = tk.Frame(self.isi, bg=C["bg"], padx=28, pady=22)
            self.halaman["khusus"] = h
            self.kepala(h, "Ambil data khusus", "Untuk mengisi data lama, mengulang periode tertentu, atau memeriksa akun.")
            grid = tk.Frame(h, bg=C["bg"])
            grid.pack(fill="both", expand=True)
            grid.columnconfigure(0, weight=1, uniform="k")
            grid.columnconfigure(1, weight=1, uniform="k")

            def kartu(r, c, judul, isi):
                f = tk.Frame(grid, bg=C["card"], highlightthickness=1, highlightbackground=C["line"], padx=18, pady=14)
                f.grid(row=r, column=c, sticky="nsew", padx=(0 if c == 0 else 7, 7 if c == 0 else 0), pady=(0, 14))
                tk.Label(f, text=judul, bg=C["card"], fg=C["txt"], font=self.f_bold, anchor="w").pack(anchor="w")
                tk.Label(f, text=isi, bg=C["card"], fg=C["muted"], font=self.f_kecil, justify="left", wraplength=420, anchor="w").pack(anchor="w", pady=(4, 10))
                return f

            # 1. ulang rentang tanggal
            f = kartu(0, 0, "Ulang data penjualan untuk rentang tanggal",
                      "J073, Sub ERP, DO FAS, Sell In, OS DO dari tanggal pilihan. Data di rentang itu diganti dengan yang terbaru di ERP/TIRO.")
            pilih = tk.Frame(f, bg=C["card"])
            pilih.pack(anchor="w")
            self.v_ulang = {}
            for i, kode in enumerate(["J073", "SUBDIST", "DOFAS", "SELLIN", "OSDO"]):
                v = tk.BooleanVar(value=kode == "J073")
                ttk.Checkbutton(pilih, text=dict((k, j) for k, j, _ in BAGIAN)[kode], variable=v).grid(row=i // 3, column=i % 3, sticky="w", padx=(0, 14), pady=1)
                self.v_ulang[kode] = v
            t = tk.Frame(f, bg=C["card"])
            t.pack(anchor="w", pady=(10, 0))
            a, b = rentang_bawaan()
            hari = date.today()
            self.ulang_dari = KolomTanggal(t, a, batas=hari)
            self.ulang_dari.pack(side="left")
            tk.Label(t, text="s.d.", bg=C["card"], fg=C["muted"], padx=8).pack(side="left")
            self.ulang_sampai = KolomTanggal(t, b, batas=hari)
            self.ulang_sampai.pack(side="left")
            self.tombol(f, "▶  Ambil ulang", self.jalankan_ulang, utama=True, kecil=True).pack(anchor="w", pady=(12, 0))

            # 2. ongkos kirim
            f = kartu(0, 1, "Ongkos kirim (J073, ORDB019, J082, J078)",
                      "Pilih distributor dan rentang tanggal (J073 otomatis dipecah per 3 bulan), atau isi data lama sejak bulan tertentu (J073 ikut diunduh). Jadwal biasa: "
                      "ORDB019 / J082 / J078 bulan lalu + bulan ini seminggu sekali; J073 bulan berjalan dari J073 harian.")
            self.tombol(f, "Pilih distributor & tanggal…", self.dialog_ongkos, kecil=True).pack(anchor="w")

            # 3. harga
            f = kartu(1, 0, "Harga ERP sejak awal tahun lalu",
                      f"Baca ulang semua masa berlaku harga Loco dan tarif kirim per zona sejak 1 Januari {date.today().year - 1} "
                      "untuk distributor di Pengaturan. Perlu kalau harga lama di web kosong atau salah (DO tahun lalu ikut dicocokkan).")
            self.tombol(f, f"Baca ulang harga sejak 1 Januari {date.today().year - 1}", self.harga_ulang, kecil=True).pack(anchor="w")

            # 5. riwayat kapal
            f = kartu(2, 0, "Riwayat kapal 12 bulan",
                      "Ambil pelayaran (Voyage Current) dan jadwal kapal 12 bulan ke belakang untuk Riwayat pelayaran di Logistik → Kapal. "
                      "Cukup sekali; jalan biasa sudah menambah 2 bulan terakhir setiap hari.")
            self.tombol(f, "Ambil riwayat kapal 12 bulan", self.kapal_riwayat, kecil=True).pack(anchor="w")

            # 4. akun
            f = kartu(1, 1, "Periksa akun",
                      "Uji login ERP dan SEMENTRACK tanpa mengambil data. Buka TIRO membuka TIRO di browser biasa: login dan "
                      "Generate Excel sendiri (Pengiriman dan Tanggal Pemesanan); aplikasi mengambil filenya dari folder unduhan.")
            bt = tk.Frame(f, bg=C["card"])
            bt.pack(anchor="w")
            self.tombol(bt, "Uji login ERP & SEMENTRACK", self.uji_login, kecil=True).pack(side="left")
            self.tombol(bt, "Buka TIRO", self.login_tiro, kecil=True).pack(side="left", padx=(8, 0))

        def jalankan_ulang(self):
            bagian = [k for k, v in self.v_ulang.items() if v.get()]
            if not bagian:
                messagebox.showinfo(APP, "Centang minimal satu data.")
                return
            a, b = self.ulang_dari.nilai, self.ulang_sampai.nilai
            if a > b:
                messagebox.showerror(APP, "Tanggal awal lewat dari tanggal akhir.")
                return
            if not messagebox.askyesno(APP, f"Ambil ulang {', '.join(dict((k, j) for k, j, _ in BAGIAN)[x] for x in bagian)} "
                                            f"untuk {tanggal_id(a)} – {tanggal_id(b)}?"):
                return
            self.jalankan(bagian=bagian, tambahan=["--dari", f"{a}", "--sampai", f"{b}"])

        def tulis_log(self, teks: str):
            tag = "bad" if ("GAGAL" in teks or "Gagal" in teks or "kegagalan" in teks) else \
                  "ok" if ("berhasil" in teks or "terunduh" in teks or "Selesai." in teks) else \
                  "head" if teks.startswith(("ERP:", "SEMENTRACK:", "Mulai", "▶")) else None
            self.log.config(state="normal")
            self.log.insert("end", teks + "\n", tag)
            self.log.see("end")
            self.log.config(state="disabled")

        # ---------- riwayat ----------
        def bangun_riwayat(self):
            h = tk.Frame(self.isi, bg=C["bg"], padx=28, pady=22)
            self.halaman["riwayat"] = h
            k, _ = self.kepala(h, "Riwayat", "Setiap kali jalan, dari aplikasi maupun dari jadwal Windows.")
            kanan = tk.Frame(k, bg=C["bg"])
            kanan.place(relx=1, rely=0, anchor="ne")
            self.tombol(kanan, "Buka log lengkap", lambda: self.buka_path(LOG), kecil=True).pack(side="right", padx=(6, 0))
            self.tombol(kanan, "Muat ulang", self.isi_riwayat, kecil=True).pack(side="right")
            kolom = ("waktu", "cara", "durasi", "hasil", "gagal", "rentang")
            bingkai = tk.Frame(h, bg=C["line"], padx=1, pady=1)
            bingkai.pack(fill="both", expand=True)
            self.tabel = ttk.Treeview(bingkai, columns=kolom, show="headings", selectmode="browse")
            for c, judul, lebar in zip(kolom, ("Waktu", "Cara", "Durasi", "Hasil", "Yang gagal", "Rentang"), (140, 80, 70, 150, 260, 170)):
                self.tabel.heading(c, text=judul, anchor="w")
                self.tabel.column(c, width=lebar, anchor="w", stretch=c in ("gagal", "rentang"))
            gulir = ttk.Scrollbar(bingkai, command=self.tabel.yview)
            self.tabel.configure(yscrollcommand=gulir.set)
            gulir.pack(side="right", fill="y")
            self.tabel.pack(fill="both", expand=True)
            self.tabel.tag_configure("bad", foreground=C["bad"])
            self.tabel.tag_configure("pre", foreground=C["warn"])
            self.lbl_detail = tk.Label(h, text="Pilih baris untuk melihat keterangan.", bg=C["bg"], fg=C["muted"],
                                       justify="left", anchor="w", wraplength=820, font=self.f_teks)
            self.lbl_detail.pack(fill="x", pady=(10, 0))
            self.tabel.bind("<<TreeviewSelect>>", self.detail_riwayat)
            self._riwayat: list[dict] = []

        def isi_riwayat(self):
            self.tabel.delete(*self.tabel.get_children())
            self._riwayat = list(reversed(baca_riwayat()))
            for i, r in enumerate(self._riwayat):
                m, s = datetime.fromisoformat(r["mulai"]), datetime.fromisoformat(r["selesai"])
                detik = int((s - m).total_seconds())
                ok = [k for k, b in r["bagian"].items() if b["ok"]]
                gagal = [k for k, b in r["bagian"].items() if not b["ok"]]
                tag = "bad" if gagal else "pre" if r.get("pratinjau") else ""
                hasil = f"{len(ok)} berhasil" + (f" · {len(gagal)} gagal" if gagal else "") + (" (coba)" if r.get("pratinjau") else "")
                self.tabel.insert("", "end", iid=str(i), tags=(tag,),
                                  values=(f"{tanggal_id(m.date())} {m:%H:%M}", {True: "Jadwal", False: "Manual"}.get(r.get("jadwal"), "–"),
                                          f"{detik // 60}m {detik % 60:02d}s", hasil, ", ".join(gagal) or "—", rentang_teks(r.get("rentang", ""))))

        def detail_riwayat(self, _e=None):
            pilih = self.tabel.selection()
            if not pilih:
                return
            r = self._riwayat[int(pilih[0])]
            teks = [f"{k}: {'berhasil' if v['ok'] else 'GAGAL'} — {v.get('pesan') or ''}" for k, v in r["bagian"].items()]
            if r.get("pratinjau"):
                teks.append("(hanya pratinjau, tidak disimpan)")
            self.lbl_detail.config(text="\n".join(teks), fg=C["txt"])

        # ---------- pengaturan ----------
        def bangun_pengaturan(self):
            h = tk.Frame(self.isi, bg=C["bg"], padx=28, pady=22)
            self.halaman["pengaturan"] = h
            k, _ = self.kepala(h, "Pengaturan", "Akun, jadwal, dan pilihan lain. Password disimpan terenkripsi di PC ini.")
            atas = tk.Frame(k, bg=C["bg"])
            atas.place(relx=1, rely=0, anchor="ne")
            self.tombol(atas, "Simpan", self.simpan_pengaturan, utama=True).pack(side="right")
            self.tombol(atas, "Uji login", self.uji_login).pack(side="right", padx=(0, 8))
            self.lbl_simpan = tk.Label(k, text="", bg=C["bg"], fg=C["ok"])
            self.lbl_simpan.place(relx=1, rely=1, anchor="se")
            # isi pengaturan bisa digulir (layar laptop pendek)
            wadah = tk.Frame(h, bg=C["bg"])
            wadah.pack(fill="both", expand=True)
            kanvas = tk.Canvas(wadah, bg=C["bg"], highlightthickness=0, bd=0)
            gulir = ttk.Scrollbar(wadah, orient="vertical", command=kanvas.yview)
            kanvas.configure(yscrollcommand=gulir.set)
            gulir.pack(side="right", fill="y")
            kanvas.pack(side="left", fill="both", expand=True)
            kolom = tk.Frame(kanvas, bg=C["bg"])
            jendela = kanvas.create_window(0, 0, window=kolom, anchor="nw")
            kolom.bind("<Configure>", lambda _e: kanvas.configure(scrollregion=kanvas.bbox("all")))
            kanvas.bind("<Configure>", lambda e: kanvas.itemconfigure(jendela, width=e.width - 4))
            roda = lambda e: kanvas.yview_scroll(-1 if (e.delta > 0 or getattr(e, "num", 0) == 4) else 1, "units")
            kanvas.bind("<Enter>", lambda _e: (kanvas.bind_all("<MouseWheel>", roda), kanvas.bind_all("<Button-4>", roda), kanvas.bind_all("<Button-5>", roda)))
            kanvas.bind("<Leave>", lambda _e: (kanvas.unbind_all("<MouseWheel>"), kanvas.unbind_all("<Button-4>"), kanvas.unbind_all("<Button-5>")))
            kolom.columnconfigure(0, weight=1, uniform="p")
            kolom.columnconfigure(1, weight=1, uniform="p")
            kolom.rowconfigure(0, weight=1)
            kiri = tk.Frame(kolom, bg=C["bg"])
            kiri.grid(row=0, column=0, sticky="nsew")
            kanan = tk.Frame(kolom, bg=C["bg"])
            kanan.grid(row=0, column=1, sticky="nsew", padx=(14, 0))
            akun = mesin.baca_akun_file()
            self.v_akun: dict[str, tk.StringVar] = {}

            def bagian(induk, judul):
                f = tk.Frame(induk, bg=C["card"], highlightthickness=1, highlightbackground=C["line"], padx=18, pady=14)
                f.pack(fill="x", pady=(0, 12))
                tk.Label(f, text=judul, bg=C["card"], fg=C["txt"], font=self.f_bold).grid(row=0, column=0, columnspan=3, sticky="w", pady=(0, 8))
                f.columnconfigure(1, weight=1)
                return f

            def isian(f, baris, label, kunci, rahasia=False, nilai=None):
                tk.Label(f, text=label, bg=C["card"], fg=C["muted"]).grid(row=baris, column=0, sticky="w", padx=(0, 12), pady=4)
                v = tk.StringVar(value=akun.get(kunci, "") if nilai is None else nilai)
                e = ttk.Entry(f, textvariable=v, show="•" if rahasia else "")
                e.grid(row=baris, column=1, sticky="ew", pady=4)
                if rahasia:
                    lihat = tk.Label(f, text="Lihat", bg=C["card"], fg=C["pri"], cursor="hand2")
                    lihat.grid(row=baris, column=2, padx=(8, 0))
                    lihat.bind("<Button-1>", lambda _e: (e.config(show="" if e.cget("show") else "•"),
                                                          lihat.config(text="Sembunyikan" if not e.cget("show") else "Lihat")))
                self.v_akun[kunci] = v

            f = bagian(kiri, "Akun ERP (bangunsukses.com)")
            isian(f, 1, "Username", "ERP_USER")
            isian(f, 2, "Password", "ERP_PASS", rahasia=True)
            f = bagian(kiri, "Akun SEMENTRACK (admin)")
            isian(f, 1, "Alamat web", "SEMENTRACK_URL", nilai=akun.get("SEMENTRACK_URL", "http://localhost:5173"))
            isian(f, 2, "Username", "SEMENTRACK_USER")
            isian(f, 3, "Password", "SEMENTRACK_PASS", rahasia=True)
            f = bagian(kiri, "TIRO (Sell In, Outstanding DO)")
            isian(f, 1, "Folder unduhan", "TIRO_FOLDER", nilai=akun.get("TIRO_FOLDER", str(Path.home() / "Downloads")))
            tk.Label(f, text="TIRO menolak login dari browser otomatis. Login dan Generate Excel sendiri di browser biasa; "
                             "aplikasi mengambil file terbarunya dari folder ini.", bg=C["card"], fg=C["muted"], font=self.f_kecil,
                     wraplength=380, justify="left").grid(row=2, column=0, columnspan=3, sticky="w", pady=(4, 0))
            f = bagian(kanan, "Jadwal otomatis")
            self.v_jadwal = tk.BooleanVar(value=self.setelan["jadwal_aktif"])
            ttk.Checkbutton(f, text="Jalankan otomatis selama aplikasi terbuka", variable=self.v_jadwal).grid(row=1, column=0, columnspan=3, sticky="w")
            baris = tk.Frame(f, bg=C["card"])
            baris.grid(row=2, column=0, columnspan=3, sticky="w", pady=(8, 0))
            tk.Label(baris, text="Setiap", bg=C["card"], fg=C["muted"]).pack(side="left")
            self.v_tiap = tk.StringVar(value=str(self.setelan["tiap_jam"]))
            ttk.Spinbox(baris, from_=1, to=12, width=4, textvariable=self.v_tiap).pack(side="left", padx=6)
            tk.Label(baris, text="jam, mulai pukul", bg=C["card"], fg=C["muted"]).pack(side="left")
            self.v_mulai = tk.StringVar(value=self.setelan["jam_mulai"])
            ttk.Entry(baris, textvariable=self.v_mulai, width=7).pack(side="left", padx=6)
            tk.Label(f, text="Yang dijalankan: data yang dicentang di Hari ini. Sell In / OS DO memakai file TIRO terbaru di folder unduhan; "
                             "kalau belum ada, bagian itu ditandai gagal dan bagian lain tetap jalan.",
                     bg=C["card"], fg=C["muted"], font=self.f_kecil, justify="left", wraplength=370).grid(row=3, column=0, columnspan=3, sticky="w", pady=(6, 0))

            f = bagian(kanan, "Tetap jalan walau aplikasi ditutup")
            tk.Label(f, text="Didaftarkan ke Task Scheduler Windows dengan jadwal di atas. PC harus menyala "
                             "dan akun Windows ini login. Jangan aktifkan bersamaan dengan jadwal di aplikasi.",
                     bg=C["card"], fg=C["muted"], font=self.f_kecil, justify="left", wraplength=370).grid(row=1, column=0, columnspan=3, sticky="w")
            bt = tk.Frame(f, bg=C["card"])
            bt.grid(row=2, column=0, columnspan=3, sticky="w", pady=(10, 0))
            self.tombol(bt, "Daftarkan ke Windows", self.pasang_tugas, kecil=True).pack(side="left")
            self.tombol(bt, "Hapus dari Windows", self.hapus_tugas, kecil=True).pack(side="left", padx=(8, 0))
            self.lbl_tugas = tk.Label(f, text="", bg=C["card"], fg=C["muted"], font=self.f_kecil)
            self.lbl_tugas.grid(row=3, column=0, columnspan=3, sticky="w")

            f = bagian(kanan, "Data")
            tk.Label(f, text="Distributor J073", bg=C["card"], fg=C["muted"]).grid(row=1, column=0, sticky="nw", padx=(0, 12), pady=4)
            semua_j073 = ",".join(k for k, _ in mesin.DAFTAR_DIST)
            lama = (akun.get("J073_DIST") or "").strip()
            if not lama or sorted(x.strip().upper() for x in lama.split(",") if x.strip()) == ["4094", "9575"]:
                lama = semua_j073          # bawaan lama (INSA + PKB) naik ke semua distributor
            self.v_akun["J073_DIST"] = tk.StringVar(value=lama)
            kotak_j = PilihDist(f, self, self.v_akun["J073_DIST"].get().split(","), kolom=2)
            kotak_j.grid(row=1, column=1, columnspan=2, sticky="w", pady=4)
            kotak_j.saat_berubah = lambda pilihan: self.v_akun["J073_DIST"].set(",".join(pilihan))
            tk.Label(f, text="J073 harian = transaksi semua daerah (bawaan semua distributor; J028 tidak dipakai lagi).", bg=C["card"], fg=C["muted"],
                     font=self.f_kecil, wraplength=240, justify="left").grid(row=2, column=1, columnspan=2, sticky="w")
            isian(f, 4, "File DO FAS", "DOFAS_FILE", nilai=akun.get("DOFAS_FILE", mesin.DOFAS_FILE_BAWAAN))
            pilih = tk.Label(f, text="Pilih…", bg=C["card"], fg=C["pri"], cursor="hand2")
            pilih.grid(row=4, column=2, padx=(8, 0))
            pilih.bind("<Button-1>", lambda _e: self.pilih_dofas())
            self.lbl_dofas = tk.Label(f, text="", bg=C["card"], fg=C["muted"], font=self.f_kecil, justify="left", wraplength=240)
            self.lbl_dofas.grid(row=5, column=1, columnspan=2, sticky="w")
            self.v_akun["DOFAS_FILE"].trace_add("write", lambda *_: self.cek_dofas())
            self.cek_dofas()
            # distributor ongkos kirim (jadwal mingguan): dicentang, bukan diketik
            tk.Label(f, text="Distributor ongkos", bg=C["card"], fg=C["muted"]).grid(row=8, column=0, sticky="nw", padx=(0, 12), pady=(8, 0))
            self.v_akun["ONGKOS_DIST"] = tk.StringVar(value=akun.get("ONGKOS_DIST", mesin.ONGKOS_DIST_BAWAAN) or mesin.ONGKOS_DIST_BAWAAN)
            kotak = PilihDist(f, self, self.v_akun["ONGKOS_DIST"].get().split(","), kolom=2)
            kotak.grid(row=8, column=1, columnspan=2, sticky="w", pady=(8, 0))
            kotak.saat_berubah = lambda pilihan: self.v_akun["ONGKOS_DIST"].set(",".join(pilihan))
            tk.Label(f, text="Dipakai jadwal mingguan: ORDB019, J082, J078 bulan lalu + bulan ini (J073 dari J073 harian). "
                             "INSA-E tidak perlu (datanya ikut INSA 4094).",
                     bg=C["card"], fg=C["muted"], font=self.f_kecil, wraplength=240, justify="left").grid(row=9, column=1, columnspan=2, sticky="w")
            isian(f, 10, "Folder salinan", "ONGKOS_FOLDER", nilai=akun.get("ONGKOS_FOLDER", mesin.FOLDER_FILE_BAWAAN) or mesin.FOLDER_FILE_BAWAAN)
            pilih = tk.Label(f, text="Pilih…", bg=C["card"], fg=C["pri"], cursor="hand2")
            pilih.grid(row=10, column=2, padx=(8, 0))
            pilih.bind("<Button-1>", lambda _e: self.pilih_folder())
            tk.Label(f, text="J073, ORDB019, J082, J078 yang sudah diunduh disimpan di sini; yang sudah ada tidak diunduh lagi.",
                     bg=C["card"], fg=C["muted"], font=self.f_kecil, wraplength=240, justify="left").grid(row=11, column=1, columnspan=2, sticky="w")

            f = bagian(kiri, "Harga ERP (nilai OS DO, tarif ongkos kirim)")
            tk.Label(f, text="Distributor harga", bg=C["card"], fg=C["muted"]).grid(row=1, column=0, sticky="nw", padx=(0, 12))
            self.v_akun["HARGA_DIST"] = tk.StringVar(value=akun.get("HARGA_DIST", mesin.ONGKOS_DIST_BAWAAN) or mesin.ONGKOS_DIST_BAWAAN)
            kotak = PilihDist(f, self, self.v_akun["HARGA_DIST"].get().split(","), kolom=2)
            kotak.grid(row=1, column=1, columnspan=2, sticky="w")
            kotak.saat_berubah = lambda pilihan: self.v_akun["HARGA_DIST"].set(",".join(pilihan))
            tk.Label(f, text="ERP Price & Promo Simulation, produk CMT / RJW / CWC: baris LOCO GUDANG (harga ambil sendiri) dan "
                             "FRANCO per zona (Transport, Subsidi, Handling). Dibaca per masa berlaku (lompat ke Expired Date), bukan "
                             "per hari. Dari jadwal paling sering seminggu sekali.",
                     bg=C["card"], fg=C["muted"], font=self.f_kecil, wraplength=240, justify="left").grid(row=2, column=1, columnspan=2, sticky="w", pady=(4, 0))

            f = bagian(kiri, "Lainnya")
            self.v_startup = tk.BooleanVar(value=self.startup_path().exists())
            ttk.Checkbutton(f, text="Buka aplikasi saat Windows menyala", variable=self.v_startup).grid(row=1, column=0, columnspan=3, sticky="w")
            self.v_paksa = tk.BooleanVar(value=self.setelan["paksa_subdist"])
            ttk.Checkbutton(f, text="Simpan Sub ERP / DO FAS walau ada angka yang turun", variable=self.v_paksa).grid(row=2, column=0, columnspan=3, sticky="w", pady=(4, 0))
            a, b = rentang_bawaan()
            tk.Label(f, text=f"Rentang ERP: tanggal 1 bulan ini s.d. hari ini ({tanggal_id(a)} – {tanggal_id(b)}); tanggal 1 ikut bulan lalu. "
                             "TIRO: 1 Januari s.d. hari ini. Di alamat file, {tahun} dan {bulan} (mis. 2026, NOV) otomatis diganti yang berjalan.",
                     bg=C["card"], fg=C["muted"], font=self.f_kecil, justify="left", wraplength=400).grid(row=3, column=0, columnspan=3, sticky="w", pady=(8, 0))


        # ---------- aksi ----------
        def simpan_pilihan(self):
            self.setelan["bagian"] = [k for k, v in self.v_bagian.items() if v.get()]
            self.setelan["tampilkan_browser"] = self.v_browser.get()
            simpan_setelan(self.setelan)

        def simpan_pengaturan(self, diam=False) -> bool:
            try:
                tiap = int(self.v_tiap.get())
                assert 1 <= tiap <= 12
                jm = datetime.strptime(self.v_mulai.get().strip(), "%H:%M").strftime("%H:%M")
            except (ValueError, AssertionError):
                messagebox.showerror(APP, "Jadwal: jarak 1–12 jam, jam mulai ditulis HH:MM (mis. 07:00).")
                return False
            nilai = {k: v.get() for k, v in self.v_akun.items()}
            kurang = [n for k, n in (("ERP_USER", "username ERP"), ("ERP_PASS", "password ERP"), ("SEMENTRACK_URL", "alamat SEMENTRACK"),
                                     ("SEMENTRACK_USER", "username SEMENTRACK"), ("SEMENTRACK_PASS", "password SEMENTRACK")) if not nilai.get(k, "").strip()]
            simpan_akun(nilai)
            self.setelan.update(jadwal_aktif=self.v_jadwal.get(), tiap_jam=tiap, jam_mulai=jm, paksa_subdist=self.v_paksa.get())
            simpan_setelan(self.setelan)
            self.atur_startup(self.v_startup.get())
            self.hitung_jadwal()
            self.segarkan()
            if not diam:
                self.lbl_simpan.config(text="Tersimpan." + (f"  Belum diisi: {', '.join(kurang)}." if kurang else ""),
                                       fg=C["warn"] if kurang else C["ok"])
                self.after(6000, lambda: self.lbl_simpan.config(text=""))
            return True

        def env_anak(self) -> dict:
            env = dict(os.environ, NAT_TANPA_TANYA="1", NAT_DARI_APP="1", PYTHONUNBUFFERED="1", PYTHONIOENCODING="utf-8")
            env.update(mesin.baca_akun_file())                     # yang tersimpan
            env.update({k: v.get().strip() for k, v in self.v_akun.items() if v.get().strip()})   # isian layar
            return env

        def jalankan(self, terjadwal=False, argumen: list[str] | None = None, bagian: list[str] | None = None, tambahan: list[str] | None = None):
            if self.proses:
                messagebox.showinfo(APP, "Masih ada proses yang berjalan. Tunggu selesai atau Hentikan dulu.") if not terjadwal else None
                return
            if argumen is None:
                bagian = bagian or [k for k, v in self.v_bagian.items() if v.get()]
                if not bagian:
                    messagebox.showinfo(APP, "Centang minimal satu data di daftar.")
                    return
                argumen = ["--bagian", ",".join(bagian)] + (tambahan or [])
                if self.v_pratinjau.get() and not terjadwal:
                    argumen.append("--tanpa-simpan")
                if self.setelan.get("paksa_subdist"):
                    argumen.append("--paksa")
            if not self.v_browser.get() or terjadwal:
                argumen.append("--tanpa-layar")
            if terjadwal:
                argumen.append("--jadwal")             # Ongkos kirim: seminggu sekali
            FOLDER.mkdir(exist_ok=True)
            perintah = perintah_dasar() + argumen + ["--tanpa-jeda", "--log", str(LOG)]
            self.tampil("beranda")
            self.log.config(state="normal")
            self.log.delete("1.0", "end")
            self.log.config(state="disabled")
            self.tulis_log(f"▶ {'Jadwal' if terjadwal else 'Dijalankan'} {datetime.now():%H:%M}")
            awal = LOG.stat().st_size if LOG.exists() else 0
            try:
                self.proses = subprocess.Popen(
                    perintah, cwd=str(DASAR), env=self.env_anak(), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL, creationflags=0x08000000 if os.name == "nt" else 0)   # tanpa jendela konsol
            except OSError as e:
                self.proses = None
                self.tulis_log(f"Gagal memulai: {e}")
                return
            self.mulai_proses = datetime.now()
            self.persen, self.langkah_teks = 0.0, "Memulai…"
            self.lama_biasa = self.perkiraan_biasa(bagian) if "--bagian" in argumen else None
            self.mode_uji = "--uji-login" in argumen
            self.mode_tiro = "--login-tiro" in argumen
            self.baris_uji: list[str] = []
            threading.Thread(target=self.baca_keluaran, args=(self.proses, awal), daemon=True).start()
            self.aktif(self.b_jalan, False)
            self.aktif(self.b_perlu, False)
            self.aktif(self.b_henti, True)
            self.tampil_log(True)
            self.progres.config(mode="indeterminate")
            self.progres.start(12)
            self.perbarui_langkah()

        def baca_keluaran(self, p: subprocess.Popen, awal: int):
            """Ikuti log.txt (mesin menulis semua keluarannya ke sana) sampai proses selesai."""
            import time
            sisa, posisi, akhir = "", awal, False
            while True:
                selesai = p.poll() is not None
                try:
                    with open(LOG, "r", encoding="utf-8", errors="replace") as f:
                        f.seek(posisi)
                        data = f.read()
                        posisi = f.tell()
                except OSError:
                    data = ""
                sisa += data
                *lengkap, sisa = sisa.split("\n")
                for b in lengkap:
                    if not b.startswith("===================="):
                        self.antrian.put(b)
                if akhir:
                    break
                akhir = selesai          # satu putaran lagi setelah proses selesai, supaya baris terakhir terbaca
                time.sleep(0.4)
            if sisa:
                self.antrian.put(sisa)
            self.antrian.put(None)

        def perkiraan_biasa(self, bagian: list[str] | None) -> float | None:
            """Lama jalan biasanya (menit): median 5 jalan terakhir dengan bagian yang sama (bukan pratinjau)."""
            try:
                nama = {NAMA_RIWAYAT[k] for k in (bagian or []) if k in NAMA_RIWAYAT}
                lama = [(datetime.fromisoformat(r["selesai"]) - datetime.fromisoformat(r["mulai"])).total_seconds() / 60
                        for r in baca_riwayat() if not r.get("pratinjau") and set(r["bagian"]) == nama]
                lama = sorted(lama[-5:])
                return lama[len(lama) // 2] if lama else None
            except Exception:  # noqa: BLE001
                return None

        def tampil_progres(self, baris: str):
            bagian = baris.split(" ", 2)
            try:
                persen = float(bagian[1])
            except (IndexError, ValueError):
                return
            if len(bagian) > 2 and bagian[2].strip():
                self.langkah_teks = bagian[2].strip()[:90]
            if str(self.progres.cget("mode")) != "determinate":
                self.progres.stop()
                self.progres.config(mode="determinate")
            self.progres.config(value=persen)
            self.persen = persen
            self.perbarui_langkah()

        def perbarui_langkah(self):
            """Baris status saat jalan: persen · perkiraan sisa waktu · langkah sekarang."""
            if not self.proses:
                return
            menit = (datetime.now() - self.mulai_proses).total_seconds() / 60
            persen = getattr(self, "persen", 0.0)
            depan = ""
            if persen >= 8:
                sisa = menit * (100 - persen) / persen
                biasa = getattr(self, "lama_biasa", None)
                if biasa and persen < 40:          # di awal perkiraan dari persen belum stabil: campur dengan lama biasanya
                    sisa = (sisa * persen + max(biasa - menit, 1) * (40 - persen)) / 40
                depan = f"{persen:.0f}% · sisa ±{max(1, round(sisa))} menit · "
            elif persen > 0:
                depan = f"{persen:.0f}% · " + (f"biasanya ±{round(self.lama_biasa)} menit · " if getattr(self, "lama_biasa", None) else "")
            elif getattr(self, "lama_biasa", None):
                depan = f"biasanya ±{round(self.lama_biasa)} menit · "
            self.lbl_langkah.config(text=f"{depan}{getattr(self, 'langkah_teks', 'Memulai…')}", fg=C["txt"])

        def hentikan(self):
            if not self.proses:
                return
            if not messagebox.askyesno(APP, "Hentikan proses yang sedang berjalan? Data yang belum tersimpan tidak masuk."):
                return
            if os.name == "nt":
                subprocess.run(["taskkill", "/PID", str(self.proses.pid), "/T", "/F"], capture_output=True, creationflags=0x08000000)
            else:
                self.proses.terminate()
            try:
                mesin.KUNCI.unlink()
            except OSError:
                pass
            self.tulis_log("Dihentikan.")

        def selesai(self):
            kode = self.proses.returncode if self.proses else None
            self.proses = None
            self.progres.stop()
            self.progres.config(mode="determinate", value=0)
            self.aktif(self.b_jalan, True)
            self.aktif(self.b_perlu, True)
            self.aktif(self.b_henti, False)
            if getattr(self, "mode_tiro", False):
                self.mode_tiro = False
                ok = kode == 0
                self.lbl_langkah.config(text="Login TIRO berhasil, sesi tersimpan." if ok else "Login TIRO gagal / dibatalkan. Lihat log.",
                                        fg=C["ok"] if ok else C["bad"])
                self.status_sesi()
                return
            if getattr(self, "mode_uji", False):
                ok = self.baris_uji and all("berhasil" in x for x in self.baris_uji)
                teks = "\n".join(self.baris_uji) or "Tidak ada hasil (lihat log)."
                self.lbl_langkah.config(text=teks.replace("\n", " · "), fg=C["ok"] if ok else C["bad"])
                Toast(self, "Login berhasil" if ok else "Login gagal", teks, C["ok"] if ok else C["bad"])
                self.mode_uji = False
                return
            r = baca_riwayat()
            terakhir = r[-1] if r and self.mulai_proses and datetime.fromisoformat(r[-1]["mulai"]) >= self.mulai_proses.replace(microsecond=0) else None
            self.segarkan()
            if terakhir:
                gagal = [k for k, v in terakhir["bagian"].items() if not v["ok"]]
                if gagal:
                    self.lbl_langkah.config(text=f"Selesai dengan kegagalan: {', '.join(gagal)}. Sebabnya ada di detail proses.", fg=C["bad"])
                    Toast(self, "Ada yang gagal", f"{', '.join(gagal)} gagal. Buka aplikasi untuk melihat sebabnya.", C["bad"])
                else:
                    ket = " · ".join(f"{k} {v.get('pesan', '')}" for k, v in terakhir["bagian"].items())
                    self.lbl_langkah.config(text=f"Selesai {datetime.now():%H:%M}, semua berhasil.", fg=C["ok"])
                    self.tampil_log(False)
                    Toast(self, "Data diperbarui" if not terakhir.get("pratinjau") else "Pratinjau selesai", ket, C["ok"])
            else:
                self.lbl_langkah.config(text=f"Berhenti (kode {kode}). Lihat detail proses.", fg=C["bad" if kode else "muted"])

        def login_tiro(self):
            """TIRO dibuka di browser biasa pengguna (bukan browser otomatis): login, Laporan Transaksi, Generate Excel."""
            import webbrowser
            webbrowser.open(f"{mesin.TIRO}/{mesin.TIRO_LAPORAN}")
            messagebox.showinfo(APP, "TIRO dibuka di browser biasa.\n\n1. Login seperti biasa (ketik captcha).\n"
                                     "2. Laporan Transaksi: pilih 'Pengiriman', Generate Excel (untuk Sell In).\n"
                                     "3. Pilih 'Tanggal Pemesanan', Generate Excel (untuk OS DO).\n\n"
                                     f"Biarkan file tersimpan di {self.folder_tiro()}. Setelah itu klik Perbarui; "
                                     f"file yang umurnya kurang dari {mesin.TIRO_FILE_JAM} jam dipakai otomatis.")

        def folder_tiro(self) -> Path:
            v = self.v_akun.get("TIRO_FOLDER") if hasattr(self, "v_akun") else None
            return Path((v.get().strip() if v else "") or (Path.home() / "Downloads"))

        def status_sesi(self):
            """File TIRO yang siap dipakai di folder unduhan (dicek tiap menit)."""
            import time as _t
            try:
                folder = self.folder_tiro()
                batas = _t.time() - mesin.TIRO_FILE_JAM * 3600
                baru = sorted((f for f in folder.glob("*.xlsx") if f.stat().st_mtime >= batas and not f.name.startswith("~$")),
                              key=lambda f: f.stat().st_mtime, reverse=True)[:15] if folder.exists() else []
                ada = {}
                cache = self.__dict__.setdefault("_jenis_tiro", {})
                for f in baru:
                    kunci = (str(f), f.stat().st_mtime)
                    if kunci not in cache:
                        cache[kunci] = mesin.jenis_file_tiro(f)
                    j = cache[kunci]
                    if j and j not in ada:
                        ada[j] = datetime.fromtimestamp(f.stat().st_mtime)
            except Exception:  # noqa: BLE001
                ada = {}
            if len(ada) == 2:
                self.lbl_sesi.config(text=f"Siap: Sell In {ada['SELLIN']:%d/%m %H:%M}, OS DO {ada['OSDO']:%d/%m %H:%M}.", fg=C["side_txt"])
            elif ada:
                kurang = "OS DO (Tanggal Pemesanan)" if "SELLIN" in ada else "Sell In (Pengiriman)"
                self.lbl_sesi.config(text=f"Kurang file {kurang}. Klik Buka TIRO.", fg=C["gold"])
            else:
                self.lbl_sesi.config(text=f"Belum ada file TIRO < {mesin.TIRO_FILE_JAM} jam di folder unduhan. Klik Buka TIRO, "
                                          "login, Generate Excel 2 file.", fg=C["gold"])

        def path_dofas(self) -> Path:
            t = str(date.today().year)
            return Path((self.v_akun["DOFAS_FILE"].get().strip() or mesin.DOFAS_FILE_BAWAAN).replace("{tahun}", t))

        def cek_dofas(self):
            p = self.path_dofas()
            try:
                ada = p.is_file()
            except OSError:
                ada = False
            self.lbl_dofas.config(text="✓ Ditemukan" if ada else "✗ Tidak ditemukan, cek jaringan ke folder bersama",
                                  fg=C["ok"] if ada else C["bad"])

        def pilih_dofas(self):
            from tkinter import filedialog
            awal = self.path_dofas().parent
            f = filedialog.askopenfilename(title="Pilih file rekap DO harian", initialdir=str(awal) if awal.exists() else None,
                                           filetypes=[("Excel", "*.xlsx *.xlsm"), ("Semua file", "*.*")])
            if not f:
                return
            t = str(date.today().year)
            # tahun di alamat diganti {tahun} supaya tahun depan otomatis ikut berganti
            self.v_akun["DOFAS_FILE"].set(str(Path(f)).replace(t, "{tahun}"))
            self.lbl_simpan.config(text="Klik Simpan untuk menyimpan alamat file.", fg=C["warn"])

        def pilih_folder(self):
            awal = self.v_akun["ONGKOS_FOLDER"].get().strip()
            from tkinter import filedialog
            d = filedialog.askdirectory(title="Folder salinan J073 / ORDB019", initialdir=awal if awal and Path(awal).exists() else None)
            if d:
                self.v_akun["ONGKOS_FOLDER"].set(str(Path(d)))

        def dialog_ongkos(self):
            if self.proses:
                messagebox.showinfo(APP, "Masih ada proses yang berjalan. Tunggu selesai atau Hentikan dulu.")
                return
            DialogOngkos(self)

        def jalankan_ongkos(self, argumen: list[str]):
            if not self.simpan_pengaturan(diam=True):
                return
            if self.v_pratinjau.get():
                argumen = argumen + ["--tanpa-simpan"]
            self.jalankan(argumen=argumen)

        def harga_ulang(self):
            if self.proses:
                messagebox.showinfo(APP, "Masih ada proses yang berjalan. Tunggu selesai atau Hentikan dulu.")
                return
            # mundur sampai 1 Januari TAHUN LALU: data J073 / ORDB019 sudah ada sejak tahun lalu, dan tarif yang berlaku di tahun lalu
            # (mis. 6981 Muara Enim, berlaku 9 Jan 2024 - 31 Des 2025) harus ikut supaya DO tahun lalu dicocokkan dengan tarif yang benar.
            dari = date(date.today().year - 1, 1, 1)
            if not messagebox.askyesno(APP, f"Baca ulang semua harga ERP (Loco + tarif kirim per zona) sejak {dari:%d-%m-%Y} untuk distributor terpilih, "
                                            "lalu upload? Perlu dijalankan sekali supaya tarif tahun lalu ikut tersimpan. Bisa lama."):
                return
            self.jalankan_ongkos(["--bagian", "HARGA", "--harga-dari", dari.isoformat()])

        def kapal_riwayat(self):
            if self.proses:
                messagebox.showinfo(APP, "Masih ada proses yang berjalan. Tunggu selesai atau Hentikan dulu.")
                return
            if not messagebox.askyesno(APP, "Ambil riwayat kapal (voyage dan jadwal) 12 bulan ke belakang dari ERP lalu upload ke SEMENTRACK?"):
                return
            self.jalankan(bagian=["KAPAL"], tambahan=["--kapal-bulan", "12"])

        def uji_login(self):
            if self.proses:
                return
            if not self.simpan_pengaturan(diam=True):
                return
            self.jalankan(argumen=["--uji-login"])

        # ---------- jadwal ----------
        def hitung_jadwal(self):
            if not self.setelan["jadwal_aktif"]:
                self.berikut = None
                return
            jam, menit = map(int, self.setelan["jam_mulai"].split(":"))
            sekarang = datetime.now()
            t = sekarang.replace(hour=jam, minute=menit, second=0, microsecond=0) - timedelta(days=1)
            while t <= sekarang:
                t += timedelta(hours=int(self.setelan["tiap_jam"]))
            self.berikut = t

        def tik(self):
            try:
                while True:
                    baris = self.antrian.get_nowait()
                    if baris is None:
                        self.selesai()
                        break
                    if baris.startswith("@@STATUS"):
                        continue
                    if baris.startswith("@@PROGRES"):
                        self.tampil_progres(baris)
                        continue
                    if baris.startswith("@@TIRO_LOGIN"):
                        self.bell()
                        Toast(self, "Ketik captcha TIRO", "Jendela login TIRO sudah terbuka. Ketik kodenya lalu klik Masuk.", C["gold"])
                        baris = "TIRO: " + baris.split(" ", 1)[1]
                    self.tulis_log(baris)
                    if baris.startswith(("ERP:", "SEMENTRACK:")) and ("berhasil" in baris or "GAGAL" in baris):
                        self.baris_uji.append(baris)
                    b = baris.strip()
                    if b and not b.startswith(("Call log", "-", "=")):
                        self.langkah_teks = b[:90]
                        self.perbarui_langkah()
            except queue.Empty:
                pass
            if self.berikut and datetime.now() >= self.berikut:
                if not self.proses:
                    self.jalankan(terjadwal=True)
                self.hitung_jadwal()
                self.segarkan_jadwal()
            if self.proses and datetime.now().second % 10 == 0:
                self.perbarui_langkah()
            if datetime.now().second == 0:
                self.segarkan_jadwal()
            self.after(300, self.tik)

        def segarkan_jadwal(self):
            if self.berikut:
                teks = f"Jadwal: tiap {self.setelan['tiap_jam']} jam · berikutnya {self.berikut:%H:%M}"
            else:
                teks = "Jadwal di aplikasi: mati"
            self.lbl_jadwal.config(text=teks)
            self.lbl_jadwal_sisi.config(text=teks)

        def segarkan(self):
            a, b = rentang_bawaan()
            self.lbl_rentang.config(text=f"Data ERP & TIRO ke SEMENTRACK · penjualan {tanggal_id(a)} – {tanggal_id(b)}")
            r = baca_riwayat()
            for kode, nama in NAMA_RIWAYAT.items():
                if kode not in self.baris:
                    continue
                nm = lambda c: nama if nama in c["bagian"] else NAMA_LAMA.get(kode)   # noqa: E731 - riwayat lama
                terakhir = next((c for c in reversed(r) if nm(c) in c["bagian"] and not c.get("ongkos_pilihan")), None)
                sukses = next((c for c in reversed(r) if c["bagian"].get(nm(c), {}).get("ok") and not c.get("pratinjau")), None)
                self.baris[kode].isi(kode, terakhir, terakhir["bagian"][nm(terakhir)] if terakhir else None, sukses)
            perlu = [dict((k, j) for k, j, _ in BAGIAN)[k] for k, x in self.baris.items() if x.perlu]
            gagal = [dict((k, j) for k, j, _ in BAGIAN)[k] for k, x in self.baris.items() if x.status.cget("fg") == C["bad"]]
            if not perlu:
                self.lbl_ringkas.config(text="Semua data terkini", fg=C["ok"])
                self.lbl_ringkas2.config(text="Tidak ada yang perlu dikerjakan sekarang.")
            else:
                self.lbl_ringkas.config(text=f"{len(perlu)} data perlu diperbarui", fg=C["bad"] if gagal else C["warn"])
                self.lbl_ringkas2.config(text=(f"Gagal terakhir: {', '.join(gagal)}. " if gagal else "") + f"Perlu: {', '.join(perlu)}.")
            self.segarkan_jadwal()
            self.cek_tugas()
            self.status_sesi()

        # ---------- Windows ----------
        def perintah_tugas(self) -> str:
            bagian = ",".join(self.setelan["bagian"]) or "J073,SUBDIST,DOFAS,REKAPDO"
            argumen = f'--bagian {bagian} --jadwal --tanpa-layar --tanpa-jeda --log "{LOG}"' + (" --paksa" if self.setelan.get("paksa_subdist") else "")
            return " ".join(f'"{x}"' for x in perintah_dasar()) + " " + argumen

        def pasang_tugas(self):
            if os.name != "nt":
                messagebox.showinfo(APP, "Hanya bisa di Windows.")
                return
            if not self.simpan_pengaturan(diam=True):
                return
            if self.setelan["jadwal_aktif"] and messagebox.askyesno(APP, "Jadwal di aplikasi sedang aktif. Matikan supaya tidak jalan dua kali?"):
                self.v_jadwal.set(False)
                self.simpan_pengaturan(diam=True)
            r = subprocess.run(["schtasks", "/Create", "/F", "/TN", NAMA_TUGAS, "/SC", "HOURLY", "/MO", str(self.setelan["tiap_jam"]),
                                "/ST", self.setelan["jam_mulai"], "/TR", self.perintah_tugas()],
                               capture_output=True, text=True, creationflags=0x08000000)
            if r.returncode == 0:
                messagebox.showinfo(APP, f"Terdaftar di Windows: tiap {self.setelan['tiap_jam']} jam mulai {self.setelan['jam_mulai']}.\n"
                                         "Hasilnya tetap muncul di Riwayat.")
            else:
                messagebox.showerror(APP, "Gagal mendaftarkan jadwal:\n" + (r.stderr or r.stdout))
            self.cek_tugas()

        def hapus_tugas(self):
            if os.name != "nt":
                return
            r = subprocess.run(["schtasks", "/Delete", "/F", "/TN", NAMA_TUGAS], capture_output=True, text=True, creationflags=0x08000000)
            messagebox.showinfo(APP, "Jadwal Windows dihapus." if r.returncode == 0 else "Tidak ada jadwal Windows yang terdaftar.")
            self.cek_tugas()

        def cek_tugas(self):
            if os.name != "nt":
                self.lbl_tugas.config(text="")
                return
            r = subprocess.run(["schtasks", "/Query", "/TN", NAMA_TUGAS], capture_output=True, text=True, creationflags=0x08000000)
            self.lbl_tugas.config(text="Status: terdaftar di Windows." if r.returncode == 0 else "Status: belum terdaftar.",
                                  fg=C["ok"] if r.returncode == 0 else C["muted"])

        def startup_path(self) -> Path:
            return Path(os.environ.get("APPDATA", "")) / "Microsoft/Windows/Start Menu/Programs/Startup" / f"{APP}.cmd"

        def atur_startup(self, nyala: bool):
            if os.name != "nt":
                return
            p = self.startup_path()
            try:
                if nyala:
                    jalan = " ".join(f'"{x}"' for x in perintah_dasar())
                    p.write_text(f'@echo off\r\nstart "" {jalan}\r\n', encoding="utf-8")
                elif p.exists():
                    p.unlink()
            except OSError as e:
                messagebox.showerror(APP, f"Gagal mengatur buka otomatis: {e}")

        def buka_path(self, p: Path):
            p.parent.mkdir(parents=True, exist_ok=True)
            if not p.exists():
                p.mkdir() if p.suffix == "" else p.touch()
            if os.name == "nt":
                os.startfile(str(p))   # noqa: S606
            else:
                webbrowser.open(p.as_uri())

        def buka_sementrack(self):
            url = self.v_akun["SEMENTRACK_URL"].get().strip()
            if url:
                webbrowser.open(url)
            else:
                self.tampil("pengaturan")

        def tutup(self):
            if self.proses and not messagebox.askyesno(APP, "Masih ada proses berjalan. Tutup dan hentikan prosesnya?"):
                return
            if self.proses:
                self.hentikan_paksa()
            if self.setelan["jadwal_aktif"] and not self.proses:
                jawab = messagebox.askyesnocancel(APP, "Jadwal di aplikasi hanya jalan selama aplikasi terbuka.\n\n"
                                                       "Ya = kecilkan ke taskbar (jadwal tetap jalan)\nTidak = tutup aplikasi")
                if jawab is None:
                    return
                if jawab:
                    self.iconify()
                    return
            self.destroy()

        def hentikan_paksa(self):
            if os.name == "nt":
                subprocess.run(["taskkill", "/PID", str(self.proses.pid), "/T", "/F"], capture_output=True, creationflags=0x08000000)
            else:
                self.proses.terminate()
            try:
                mesin.KUNCI.unlink()
            except OSError:
                pass

    App().mainloop()


if __name__ == "__main__":
    if len(sys.argv) > 1:
        mesin.jalankan_cli()        # mode baris perintah: dari aplikasi ini sendiri atau Task Scheduler
    else:
        jalankan_aplikasi()
