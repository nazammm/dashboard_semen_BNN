import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { BAGIAN_TAB, keLogistik } from '../lib/pages';
import { DataSource } from '../lib/data';
import { useAsync, useDocTitle } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { fmt } from '../lib/format';
import { fmtDate } from '../lib/dates';
import type { Row } from '../lib/types';
import { DataBadge } from '../components/DataStatus';
import { EmptyBox, ErrorBox, PageHeader, Tertanam, cx } from '../components/ui';
import PetaAlur from '../components/PetaAlur';
import { KartuPos, PerDaerah, WARNA_POS, type DaerahPos, type Pos } from '../components/PosisiSemen';
import Stock, { KapalBagian } from './Stock';
import OutstandingDo from './OutstandingDo';
import OsDoToko from './OsDoToko';
import RencanaKirim from './RencanaKirim';
import RekapDo from './RekapDo';
import OngkosKirim from './OngkosKirim';
import Efektivitas from './Efektivitas';
import HargaProduk from './HargaProduk';

/* ============================================================================
   Lacak Pesanan (30_lacak.sql)
   1. Alur barang sekarang: berapa ton ada di tiap tahap, dari pesanan ke pabrik sampai terjual ke toko.
      Titik yang bergerak di garis = arah barang; angka "bulan ini" adalah aliran, angka lain posisi saat ini.
   2. Cari satu dokumen (order TIRO, SDO, plat truk, PO distributor, jadwal / kapal / voyage, DO toko, SJ, kode toko):
      semua kejadian yang tersambung dikelompokkan per rantai dan ditampilkan sebagai urutan tahap.
   Order TIRO dan PO distributor (kapal) tidak punya nomor bersama di data, jadi tampil sebagai rantai terpisah.
============================================================================ */

const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);
const fmtTon = (t: number) => fmt(t, Math.abs(t) < 10 && t % 1 ? 1 : 0);
const tgl = (v: unknown) => (v ? String(v).slice(0, 10) : '');
const dasarOrder = (s: unknown) => String(s ?? '').split(' - ')[0].trim();

/* ---------- 2. rantai dokumen ---------- */
interface Langkah { label: string; tanggal?: string; selesai: boolean; ket?: string }
interface Rantai { kunci: string; jenis: string; judul: string; sub: string; langkah: Langkah[]; persen: number | null; baris: Row[]; kolom: [string, string][] }

function susunRantai(rows: Row[]): Rantai[] {
  const out: Rantai[] = [];
  // a. pesanan ke pabrik: per nomor order dasar
  const order = new Map<string, Row[]>();
  rows.filter(r => r.tahap === 'pesan' || r.tahap === 'kirim_pabrik').forEach(r => {
    const k = dasarOrder(r.tahap === 'pesan' ? r.dokumen : r.induk);
    order.set(k, [...(order.get(k) || []), r]);
  });
  order.forEach((rs, k) => {
    const buka = rs.filter(r => r.tahap === 'pesan'), kirim = rs.filter(r => r.tahap === 'kirim_pabrik').sort((a, b) => tgl(a.tanggal).localeCompare(tgl(b.tanggal)));
    const tonKirim = kirim.reduce((a, r) => a + n(r.ton), 0), tonSisa = buka.reduce((a, r) => a + n(r.ton2), 0);
    const tglOrder = buka.map(r => tgl(r.tanggal)).concat(kirim.map(r => (/order (\d{4}-\d{2}-\d{2})/.exec(String(r.ket)) || [])[1] || '')).filter(Boolean).sort()[0];
    const estimasi = buka.map(r => tgl(r.tgl2)).filter(Boolean).sort().pop();
    const tujuan = String((kirim[0] || buka[0])?.ke || '');
    const selesai = tonSisa < 0.05 && kirim.length > 0;
    out.push({
      kunci: `o${k}`, jenis: 'Pesanan ke pabrik (TIRO)', judul: `Order ${k}`,
      sub: `${String((kirim[0] || buka[0])?.dist_code || '')} · ke ${tujuan}${/pelabuhan/i.test(tujuan) ? ' (lanjut kapal)' : ''}`,
      persen: tonKirim + tonSisa > 0 ? (tonKirim / (tonKirim + tonSisa)) * 100 : null,
      langkah: [
        { label: 'Dipesan ke pabrik', tanggal: tglOrder, selesai: true, ket: `${fmtTon(tonKirim + tonSisa)} ton` },
        { label: 'Mulai dikirim', tanggal: tgl(kirim[0]?.tanggal), selesai: kirim.length > 0, ket: estimasi && !kirim.length ? `estimasi ${fmtDate(estimasi)}` : undefined },
        { label: selesai ? 'Semua terkirim' : 'Terkirim sebagian', tanggal: selesai ? tgl(kirim[kirim.length - 1]?.tanggal) : undefined, selesai,
          ket: `${fmtTon(tonKirim)} ton terkirim${tonSisa > 0.05 ? ` · sisa ${fmtTon(tonSisa)} ton` : ''}` },
      ],
      baris: [...kirim, ...buka],
      kolom: [['tanggal', 'Tanggal'], ['dokumen', 'SDO / baris order'], ['pihak', 'Plat truk'], ['dari', 'Asal'], ['ton', 'Ton'], ['status', 'Status']],
    });
  });
  // b. kapal: per kode jadwal
  const jadwal = new Map<string, Row[]>();
  rows.filter(r => ['po', 'jadwal', 'muat', 'berlayar', 'tiba', 'bongkar', 'selesai'].includes(String(r.tahap))).forEach(r => {
    const k = String(r.tahap === 'jadwal' ? r.dokumen : r.induk || r.dokumen);
    jadwal.set(k, [...(jadwal.get(k) || []), r]);
  });
  jadwal.forEach((rs, k) => {
    const cari = (t: string) => rs.find(r => r.tahap === t);
    const po = rs.filter(r => r.tahap === 'po'), j = cari('jadwal');
    const ton = po.reduce((a, r) => a + n(r.ton), 0), grr = po.reduce((a, r) => a + n(r.ton2), 0);
    const kapal = String(j?.pihak || cari('muat')?.pihak || po[0]?.pihak || '');
    const L = (label: string, t: string, ket?: string): Langkah => ({ label, tanggal: tgl(cari(t)?.tanggal), selesai: !!cari(t), ket });
    out.push({
      kunci: `k${k}`, jenis: 'Kapal', judul: `${kapal || 'Kapal'} · ${k}`,
      sub: `${String(rs[0]?.dist_code || '')} · ${String(j?.dari || cari('muat')?.dari || '')} → ${String(j?.ke || cari('muat')?.ke || '')}`,
      persen: ton > 0 ? (grr / ton) * 100 : null,
      langkah: [
        { label: 'PO distributor', tanggal: po.map(r => tgl(r.tanggal)).sort()[0], selesai: po.length > 0, ket: po.length ? `${po.length} PO · ${fmtTon(ton)} ton` : undefined },
        { label: 'Terjadwal', tanggal: tgl(j?.tanggal), selesai: !!j, ket: j?.tgl2 ? `perkiraan tiba ${fmtDate(tgl(j.tgl2))}` : undefined },
        L('Muat', 'muat'), L('Berlayar', 'berlayar'), L('Tiba', 'tiba'), L('Selesai bongkar', 'bongkar'),
        { label: 'Diterima gudang', selesai: ton > 0 && grr >= ton - 0.05, ket: ton > 0 ? `${fmtTon(grr)} dari ${fmtTon(ton)} ton` : undefined },
      ],
      baris: po,
      kolom: [['tanggal', 'Tanggal PO'], ['dokumen', 'No. PO'], ['dist_code', 'Distributor'], ['ton', 'Ton'], ['ton2', 'Diterima (ton)'], ['ket', 'Keterangan']],
    });
  });
  // c. ke toko: per DO
  const dos = new Map<string, Row[]>();
  rows.filter(r => ['do_toko', 'kirim_toko', 'ongkos'].includes(String(r.tahap))).forEach(r => {
    const k = `${r.dist_code}|${r.tahap === 'kirim_toko' ? r.induk : r.dokumen}`;
    dos.set(k, [...(dos.get(k) || []), r]);
  });
  dos.forEach((rs, k) => {
    const d = rs.filter(r => r.tahap === 'do_toko'), sj = rs.filter(r => r.tahap === 'kirim_toko'), ong = rs.filter(r => r.tahap === 'ongkos');
    const ton = d.reduce((a, r) => a + n(r.ton), 0), sisa = d.reduce((a, r) => a + n(r.ton2), 0);
    const terima = sj.map(r => tgl(r.tgl2)).filter(Boolean).sort().pop();
    const biaya = ong.reduce((a, r) => a + n(r.ton2), 0);
    out.push({
      kunci: `d${k}`, jenis: 'Ke toko', judul: `DO ${k.split('|')[1]}`,
      sub: `${k.split('|')[0]} · ${String(d[0]?.pihak || sj[0]?.ke || '')}`,
      persen: ton > 0 ? ((ton - sisa) / ton) * 100 : sj.length ? 100 : null,
      langkah: [
        { label: 'DO dibuat', tanggal: tgl(d[0]?.tanggal), selesai: d.length > 0 || sj.length > 0, ket: ton ? `${fmtTon(ton)} ton` : undefined },
        { label: 'Dikirim', tanggal: sj.map(r => tgl(r.tanggal)).sort()[0], selesai: sj.length > 0 || (ton > 0 && sisa < 0.05),
          ket: sj.length ? `${String(sj[0].pihak || '')}` : sisa > 0.05 ? `sisa ${fmtTon(sisa)} ton` : undefined },
        { label: 'Diterima toko', tanggal: terima, selesai: !!terima, ket: biaya ? `ongkos Rp${fmt(biaya)}` : undefined },
      ],
      baris: [...d, ...sj],
      kolom: [['tanggal', 'Tanggal'], ['dokumen', 'DO / SJ'], ['pihak', 'Toko / truk'], ['ke', 'Tujuan'], ['ton', 'Ton'], ['ket', 'Keterangan']],
    });
  });
  return out;
}

function Tahapan({ langkah }: { langkah: Langkah[] }) {
  const sekarang = langkah.reduce((a, l, i) => (l.selesai ? i : a), -1);
  return (
    <ol className="tahapan" aria-label="Urutan tahap">
      {langkah.map((l, i) => (
        <li key={l.label} className={cx(l.selesai && 'selesai', i === sekarang && 'sekarang')} aria-current={i === sekarang ? 'step' : undefined}>
          <span className="tahapan-titik" aria-hidden="true" />
          <span className="tahapan-label">{l.label}</span>
          {l.tanggal && <span className="tahapan-tgl">{fmtDate(l.tanggal)}</span>}
          {l.ket && <span className="tahapan-ket">{l.ket}</span>}
        </li>
      ))}
    </ol>
  );
}

function KartuRantai({ r }: { r: Rantai }) {
  const [buka, setBuka] = useState(false);
  const tampil = buka ? r.baris : r.baris.slice(0, 5);
  return (
    <div className="card">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <div className="text-[11.5px] uppercase tracking-wide text-faint">{r.jenis}</div>
          <h2 className="text-[15.5px] font-semibold">{r.judul}</h2>
          <div className="text-[12.5px] text-soft">{r.sub}</div>
        </div>
        {r.persen != null && (
          <div className="text-right">
            <div className="text-[20px] font-semibold">{fmt(Math.min(100, r.persen), 0)}%</div>
            <div className="text-[11.5px] text-faint">{r.jenis === 'Kapal' ? 'diterima gudang' : 'terkirim'}</div>
          </div>
        )}
      </div>
      <Tahapan langkah={r.langkah} />
      {r.baris.length > 0 && (
        <div className="overflow-x-auto mt-2">
          <table className="tbl-dense !min-w-0 text-[12.5px]">
            <thead><tr>{r.kolom.map(([k, l]) => <th key={k} className={k === 'ton' || k === 'ton2' ? 'num' : ''}>{l}</th>)}</tr></thead>
            <tbody>
              {tampil.map((b, i) => (
                <tr key={i}>{r.kolom.map(([k]) => (
                  <td key={k} className={k === 'ton' || k === 'ton2' ? 'num font-mono' : ''}>
                    {k === 'tanggal' ? (b[k] ? fmtDate(tgl(b[k])) : '–') : k === 'ton' || k === 'ton2' ? (b[k] == null ? '–' : fmtTon(n(b[k]))) : String(b[k] ?? '–')}
                  </td>
                ))}</tr>
              ))}
            </tbody>
          </table>
          {r.baris.length > 5 && <button type="button" className="btn btn-sm mt-2" onClick={() => setBuka(x => !x)}>{buka ? 'Ringkas' : `Tampilkan semua ${fmt(r.baris.length)} baris`}</button>}
        </div>
      )}
    </div>
  );
}

const CONTOH: [string, string][] = [
  ['Order TIRO', '2026xxxxxx (awal nomor cukup)'], ['SDO', '1001Axxxxx'], ['Plat truk', 'B1234ABC'], ['PO distributor', '26xxxxx'],
  ['Jadwal kapal', 'S26xxxxx'], ['Voyage', 'VY26xxxx'], ['Nama kapal', 'awal nama'], ['DO toko', '26xxxxx'], ['Surat jalan', '26Ixxxxx'], ['Kode toko', 'dari ERP'],
];

/* ============================================================================
   Halaman Logistik: satu tempat untuk alur barang, dikelompokkan: Pabrik & gudang (OS DO, stok), Laut (kapal),
   Darat (OS DO toko, rencana kirim, vendor), Biaya & harga (ongkos kirim, efektivitas, harga produk).
   Tiap tab tampil kalau akun punya izin halaman asalnya.
   Kolom lacak dokumen di kepala halaman; hasilnya menggantikan isi tab sampai ditutup.
============================================================================ */
const TAB = [
  { id: 'ringkasan', label: 'Semua stok', izin: 'lacak', bagian: 'ringkasan' },
  { id: 'darat', label: 'Darat', izin: 'lacak', bagian: 'darat' },
  { id: 'rekapdo', label: 'Rekap DO (admin)', izin: 'outstanding-do', bagian: 'pabrik' },
  { id: 'pabrik', label: 'Order di TIRO (OS DO)', izin: 'outstanding-do', bagian: 'pabrik' },
  { id: 'kapal', label: 'Kapal', izin: 'lacak', bagian: 'kapal' },
  { id: 'stok', label: 'Stok gudang', izin: 'lacak', bagian: 'stok' },
  { id: 'toko', label: 'Pesanan toko', izin: 'os-do-toko', bagian: 'toko' },
  { id: 'rencana', label: 'Rencana kirim', izin: 'lacak', bagian: 'toko' },
  { id: 'vendor', label: 'Vendor angkutan', izin: 'lacak', bagian: 'toko' },
  { id: 'ongkos', label: 'Ongkos kirim', izin: 'ongkos-kirim', bagian: 'biaya' },
  { id: 'efektivitas', label: 'Efektivitas', izin: 'efektivitas', bagian: 'biaya' },
  { id: 'harga', label: 'Harga produk', izin: 'harga-produk', bagian: 'biaya' },
] as const;
type Bagian = 'ringkasan' | 'pabrik' | 'kapal' | 'darat' | 'stok' | 'toko' | 'biaya';
const JUDUL: Record<Bagian, [string, string]> = {
  ringkasan: ['Semua Stok', 'Semen milik distributor sekarang ada di mana: di gudang, di kapal, dan di truk menuju gudang, ditambah order yang siap dikirim pabrik.'],
  darat: ['Darat', 'Truk dari pabrik / terminal yang sedang menuju gudang distributor.'],
  pabrik: ['Order ke Pabrik', 'Rekap DO admin BNN dicocokkan ke TIRO (verifikasi, ditolak, terkirim) dan ERP.'],
  kapal: ['Kapal', 'Kapal yang sedang muat, berlayar, dan bongkar, serta riwayat pelayaran.'],
  stok: ['Stok Gudang', 'Stok per gudang dan cukup untuk berapa hari.'],
  toko: ['Kirim ke Toko', 'DO toko yang belum dikirim, rencana truk dan rute, kinerja vendor angkutan.'],
  biaya: ['Biaya & Harga', 'Ongkos kirim, efektivitas angkutan per zona dan kecamatan, harga produk.'],
};
type TabId = typeof TAB[number]['id'];
const kode = (s: unknown) => String(s ?? '').split(' - ')[0].trim();
const hariIniWIB = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

function KartuAngka({ judul, nilai, unit, sub, nada, ke }: { judul: string; nilai: ReactNode; unit?: string; sub?: ReactNode; nada?: 'red' | 'amber'; ke?: string }) {
  const isi = (
    <>
      <div className="text-[12px] text-soft">{judul}</div>
      <div className={cx('text-[22px] font-semibold leading-tight mt-0.5', nada === 'red' && 'text-red')}>{nilai}{unit && <span className="text-[12px] font-normal text-soft"> {unit}</span>}</div>
      {sub && <div className="text-[11.5px] text-faint leading-snug mt-0.5">{sub}</div>}
    </>
  );
  return ke ? <Link to={ke} className="kartu-angka no-underline text-ink">{isi}</Link> : <div className="kartu-angka">{isi}</div>;
}

/** Nama daerah dari region stok (bahasa Inggris), region OS DO TIRO, dan region kapal → satu nama. */
const DAERAH: Record<string, string> = {
  'north sum': 'Sumut', sumut: 'Sumut', 'south sum': 'Sumsel', sumsel: 'Sumsel', 'west sum': 'Sumbar', padang: 'Sumbar', sumbar: 'Sumbar',
  'west kal': 'Kalbar', 'kalbar-ptk': 'Kalbar', 'kalbar-ktp': 'Kalbar', kalbar: 'Kalbar', riau: 'Riau', pekanbaru: 'Riau', dumai: 'Riau',
  'riau island': 'Kepri', kepri: 'Kepri', batam: 'Kepri', babel: 'Babel', bangka: 'Babel', belitung: 'Babel',
  jambi: 'Jambi', lampung: 'Lampung', bengkulu: 'Bengkulu',
  'south sumatera': 'Sumsel', 'north sumatera': 'Sumut', 'west sumatera': 'Sumbar', 'west kalimantan': 'Kalbar', 'bangka belitung': 'Babel',
};
const daerahDari = (v: unknown) => { const t = String(v ?? '').trim(); return DAERAH[t.toLowerCase()] || t || 'Lainnya'; };
const LABEL_SEMEN: Record<string, [string, string]> = { STR: ['Tiga Roda', '#2E7D4F'], RJW: ['Rajawali', '#7FB894'], CWC: ['Semen putih', '#B9C1CC'] };

/** Halaman Semua stok: semen milik distributor (gudang + kapal + jalan darat) di peta, order yang siap di pabrik, dan per daerah. */
function TabRingkasan() {
  const load = useAsync(async () => {
    const [alur, os, kapal, stok, darat] = await Promise.all([
      DataSource.alurRingkas(), DataSource.outstandingRingkas().catch(() => [] as Row[]),
      DataSource.kapal().catch(() => [] as Row[]), DataSource.stockHarian().catch(() => [] as Row[]),
      DataSource.daratJalan().catch(() => [] as Row[]),
    ]);
    return { alur, os, kapal, stok, darat };
  }, []);
  const d = useMemo(() => {
    if (!load.data) return null;
    const { alur, os, kapal, stok, darat } = load.data;
    const per = (t: string) => alur.filter(r => r.tahap === t);
    const sum = (rs: Row[], k = 'ton') => rs.reduce((a, r) => a + n(r[k]), 0);
    const belumVer = os.filter(r => r.status === 'Belum diverifikasi'), siap = os.filter(r => r.status !== 'Belum diverifikasi');
    const pesan = per('pesan'), kapalA = per('kapal'), stokA = per('stok'), jual = per('jual_toko');
    const kapalJalan = kapalA.filter(r => r.rincian !== 'b_terjadwal'), kapalJadwal = kapalA.filter(r => r.rincian === 'b_terjadwal');
    // stok cukup berapa hari: semen milik distributor / rata-rata terjual per hari bulan data terakhir
    const tJual = jual.map(r => tgl(r.tanggal)).sort().pop();
    let hariJual = 30;
    if (tJual) { const t = new Date(tJual + 'T00:00:00'), now = new Date(); hariJual = t.getFullYear() === now.getFullYear() && t.getMonth() === now.getMonth() ? Math.max(1, now.getDate() - 1) : new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate(); }
    const perHari = sum(jual) / hariJual;
    const tonGudang = sum(stokA), tonKapal = sum(kapalJalan), tonDarat = sum(darat);
    const total = tonGudang + tonKapal + tonDarat;
    const hariGudang = perHari > 0 ? tonGudang / perHari : null, hariTotal = perHari > 0 ? total / perHari : null;
    const trukDarat = new Set(darat.map(r => String(r.nomor_truk || r.sdo))).size;
    const pos: Record<'gudang' | 'kapal' | 'darat' | 'pabrik', Pos> = {
      gudang: { judul: 'Di gudang', ton: tonGudang, ke: 'logistik-stok',
        sub: `${hariGudang != null ? `cukup ±${fmt(hariGudang, 0)} hari jual · ` : ''}posisi ${stokA[0] ? fmtDate(tgl(stokA[0].tanggal)) : '–'}`,
        peringatan: hariGudang != null && hariGudang < 7 ? 'stok tipis' : undefined,
        rincian: stokA.map(r => { const [l, w] = LABEL_SEMEN[String(r.rincian)] || [String(r.rincian), '#B9C1CC']; return { label: l, ton: n(r.ton), warna: w }; }) },
      kapal: { judul: 'Di kapal', ton: tonKapal, ke: 'logistik-kapal', sub: `${fmt(sum(kapalJalan, 'jumlah'))} kapal muat, berlayar, bongkar`,
        catatan: sum(kapalJadwal) > 0 ? `+ ${fmtTon(sum(kapalJadwal))} t di kapal terjadwal` : undefined,
        peringatan: sum(kapalA, 'ton_lewat') > 0.5 ? `${fmtTon(sum(kapalA, 'ton_lewat'))} t lewat perkiraan tiba` : undefined },
      darat: { judul: 'Di jalan darat', ton: tonDarat, ke: 'logistik-darat', sub: `${fmt(trukDarat)} truk menuju gudang · perkiraan` },
      pabrik: { judul: 'Siap dikirim pabrik', ton: sum(siap), ke: 'logistik-pabrik?tab=pabrik', sub: `${fmt(sum(siap, 'orders'))} order TIRO sudah diverifikasi`,
        catatan: sum(belumVer) > 0 ? `+ ${fmtTon(sum(belumVer))} t menunggu verifikasi ITP` : undefined,
        peringatan: sum(pesan, 'ton_lewat') > 0.5 ? `${fmtTon(sum(pesan, 'ton_lewat'))} t lewat estimasi kirim` : undefined },
    };
    // per daerah
    const m = new Map<string, DaerahPos>();
    const ambil = (k: string) => { let x = m.get(k); if (!x) { x = { daerah: k, gudang: 0, kapal: 0, darat: 0, siap: 0, menunggu: 0 }; m.set(k, x); } return x; };
    const tStok = stok.map(r => tgl(r.tanggal)).sort().pop();
    stok.filter(r => tgl(r.tanggal) === tStok).forEach(r => { ambil(daerahDari(r.region)).gudang += n(r.ton); });
    kapal.filter(r => ['c_muat', 'd_berlayar', 'e_bongkar'].includes(String(r.tahap))).forEach(r => { ambil(daerahDari(r.region)).kapal += n(r.ton_os ?? r.ton); });
    darat.forEach(r => { ambil(daerahDari(r.zona_group)).darat += n(r.ton); });
    siap.forEach(r => { ambil(daerahDari(r.region)).siap += n(r.ton); });
    belumVer.forEach(r => { ambil(daerahDari(r.region)).menunggu += n(r.ton); });
    const daerah = [...m.values()].filter(r => r.gudang + r.kapal + r.darat + r.siap + r.menunggu > 0.5 && r.daerah !== 'Belum dipetakan')
      .sort((a, b) => (b.gudang + b.kapal + b.darat) - (a.gudang + a.kapal + a.darat) || b.siap - a.siap);
    return { pos, total, hariTotal, daerah, tStok };
  }, [load.data]);
  return (
    <>
      <div className="card mb-4">
        {load.error && <ErrorBox error={load.error} />}
        {!d && !load.error && <div className="h-[140px] skel rounded-md" />}
        {d && (
          <>
            <div className="flex flex-wrap items-end gap-x-6 gap-y-1 mb-3">
              <div>
                <div className="text-[13px] text-soft">Semen milik distributor sekarang <span className="text-faint">· gudang + kapal + jalan darat</span></div>
                <div className="text-[34px] font-semibold leading-tight">{fmtTon(d.total)} <span className="text-[14px] font-normal text-soft">ton</span></div>
              </div>
              {d.hariTotal != null && <div className="text-[14px] text-soft pb-1.5">cukup untuk <b className="text-ink">±{fmt(d.hariTotal, 0)} hari</b> penjualan</div>}
            </div>
            <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 mb-4">
              <KartuPos p={d.pos.gudang} warna={WARNA_POS.gudang} />
              <KartuPos p={d.pos.kapal} warna={WARNA_POS.kapal} />
              <KartuPos p={d.pos.darat} warna={WARNA_POS.darat} />
              <KartuPos p={d.pos.pabrik} warna={WARNA_POS.pabrik} />
            </div>
          </>
        )}
        <PetaAlur tinggi={500} />
      </div>
      {d && d.daerah.length > 0 && (
        <div className="card mb-4">
          <h2 className="text-[15px] font-semibold mb-3">Per daerah <span className="text-[12px] font-normal text-faint">· ton · stok gudang {d.tStok ? fmtDate(d.tStok) : ''}, kapal, jalan darat, dan order TIRO saat ini</span></h2>
          <PerDaerah rows={d.daerah} />
        </div>
      )}
    </>
  );
}

/** Halaman Darat: truk dari pabrik / terminal yang menurut lama perjalanan belum sampai gudang. */
function TabDarat() {
  const { pageAllowed } = useAuth();
  const load = useAsync(() => DataSource.daratJalan(), []);
  const d = useMemo(() => {
    const rows = load.data || [];
    const sum = (rs: Row[]) => rs.reduce((a, r) => a + n(r.ton), 0);
    const truk = (rs: Row[]) => new Set(rs.map(r => String(r.nomor_truk || r.sdo))).size;
    const today = hariIniWIB();
    const g = new Map<string, Row[]>();
    rows.forEach(r => { const k = `${r.dist_code}|${r.asal}|${r.tujuan}`; g.set(k, [...(g.get(k) || []), r]); });
    const rute = [...g.values()].map(rs => ({
      dist: String(rs[0].dist_code), asal: String(rs[0].asal), tujuan: String(rs[0].tujuan), kota: String(rs[0].kota ?? ''), daerah: daerahDari(rs[0].zona_group),
      ton: sum(rs), truk: truk(rs), berangkat: rs.map(r => tgl(r.tanggal)).sort()[0], tiba: rs.map(r => tgl(r.perkiraan_tiba)).sort().pop() || '',
      hari: n(rs[0].hari), tibaHariIni: sum(rs.filter(r => tgl(r.perkiraan_tiba) === today)),
    })).sort((a, b) => b.ton - a.ton);
    return {
      ton: sum(rows), truk: truk(rows), rute,
      terminal: sum(rows.filter(r => r.dari === 'Terminal')), pabrik: sum(rows.filter(r => r.dari !== 'Terminal')),
      tibaHariIni: sum(rows.filter(r => tgl(r.perkiraan_tiba) === today)),
      dataSampai: rows[0] ? tgl(rows[0].data_sampai) : null,
    };
  }, [load.data]);
  return (
    <>
      {load.error && <ErrorBox error={load.error} />}
      <div className="grid gap-3 mb-4 grid-cols-2 lg:grid-cols-4">
        <KartuPos p={{ judul: 'Di jalan darat', ton: d.ton, ke: 'logistik-darat', sub: `${fmt(d.truk)} truk menuju gudang` }} warna={WARNA_POS.darat} />
        <KartuPos p={{ judul: 'Dari terminal', ton: d.terminal, ke: 'logistik-darat', sub: 'satu pulau, ±1 hari' }} warna="#C07A12" />
        <KartuPos p={{ judul: 'Dari pabrik Citeureup', ton: d.pabrik, ke: 'logistik-darat', sub: 'lewat Merak - Bakauheni' }} warna="#6B4FA0" />
        <KartuPos p={{ judul: 'Perkiraan sampai hari ini', ton: d.tibaHariIni, ke: 'logistik-darat', sub: 'masuk stok gudang setelah diterima' }} warna={WARNA_POS.gudang} />
      </div>
      <div className="card mb-4">
        <h2 className="text-[15px] font-semibold mb-2">Peta truk di jalan</h2>
        <PetaAlur awal={['pabrik', 'darat', 'gudang']} tinggi={440} />
      </div>
      <div className="card mb-4">
        <h2 className="text-[15px] font-semibold mb-1">Rute yang sedang berjalan</h2>
        <p className="text-[12.5px] text-faint mb-3">
          Kiriman Sell In TIRO tipe Gudang lewat darat yang menurut lama perjalanannya belum sampai{d.dataSampai ? ` (Sell In s.d. ${fmtDate(d.dataSampai)})` : ''}.
          Ini perkiraan, karena data penerimaan gudang per truk belum ada.
          {pageAllowed('kelola-data') && <> Lama perjalanan bisa diubah di <Link to="/kelola-data?data=tabel">Kelola Data → Tabel → Lama perjalanan darat ke gudang</Link>.</>}
        </p>
        {load.loading && <div className="h-[120px] skel rounded-md" />}
        {!load.loading && !d.rute.length && <EmptyBox>Tidak ada truk di jalan menuju gudang menurut data Sell In terakhir.</EmptyBox>}
        {d.rute.length > 0 && (
          <div className="overflow-x-auto">
            <table className="tbl-dense !min-w-0 text-[13px]">
              <thead><tr><th>Distributor</th><th>Dari</th><th>Ke gudang</th><th>Daerah</th><th className="num">Truk</th><th className="num">Ton</th><th>Berangkat</th><th>Perkiraan sampai</th></tr></thead>
              <tbody>
                {d.rute.map(r => (
                  <tr key={`${r.dist}|${r.asal}|${r.tujuan}`}>
                    <td>{r.dist}</td><td>{r.asal.replace(/^ITP-/, '')}</td><td>{r.tujuan}{r.kota ? <span className="text-faint"> · {r.kota}</span> : ''}</td><td>{r.daerah}</td>
                    <td className="num font-mono">{fmt(r.truk)}</td><td className="num font-mono">{fmtTon(r.ton)}</td>
                    <td>{fmtDate(r.berangkat)}</td><td>{r.tiba ? fmtDate(r.tiba) : '–'} <span className="text-faint">({fmt(r.hari)} hari)</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

function TabKapal() {
  const alur = useAsync(() => DataSource.alurRingkas(), []);
  const totalStok = (alur.data || []).filter(r => r.tahap === 'stok').reduce((a, r) => a + n(r.ton), 0);
  return (
    <>
      <KapalBagian region="all" totalStok={totalStok} scope="Semua region" />
      <div className="card mt-4"><h2 className="text-[15px] font-semibold mb-2">Peta kapal</h2><PetaAlur awal={['pelabuhan', 'kapal', 'gudang']} tinggi={460} /></div>
      <RiwayatKapal />
    </>
  );
}

const pelabuhan = (v: unknown) => String(v ?? '').replace(/^PEL\.\s*/i, '').trim() || '?';
const rataDari = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const hariTeks = (v: number | null, d = 1) => (v == null ? '–' : `${fmt(v, d)} hari`);

/** Riwayat pelayaran (33_kapal_riwayat.sql): lama berlayar, bongkar, dan ketepatan tiba per rute; daftar pelayaran. */
function RiwayatKapal() {
  const load = useAsync(() => DataSource.kapalRiwayat(), []);
  const [bulan, setBulan] = useState(6);
  const [dist, setDist] = useState('all');
  const [semua, setSemua] = useState(false);
  const v = useMemo(() => {
    if (!load.data) return null;
    const batas = bulan ? new Date(Date.now() - bulan * 30.44 * 864e5).toLocaleDateString('en-CA') : '';
    const rows = load.data.filter(r => tgl(r.berangkat) >= batas && (dist === 'all' || String(r.kode) === dist));
    const dists = [...new Set(load.data.map(r => String(r.kode)))].sort();
    const nums = (rs: Row[], k: string) => rs.filter(r => r[k] != null).map(r => n(r[k]));
    const per = new Map<string, Row[]>();
    rows.forEach(r => { const k = `${pelabuhan(r.port_asal)} → ${pelabuhan(r.port_tujuan)}`; per.set(k, [...(per.get(k) || []), r]); });
    const rute = [...per.entries()].map(([k, rs]) => {
      const layar = nums(rs, 'hari_layar'), telat = nums(rs, 'telat_hari');
      return {
        k, rs, dist: [...new Set(rs.map(r => String(r.kode)))].join(', '),
        layar: rataDari(layar), min: layar.length ? Math.min(...layar) : null, maks: layar.length ? Math.max(...layar) : null,
        bongkar: rataDari(nums(rs, 'hari_bongkar')), muat: rataDari(nums(rs, 'hari_muat')),
        telat: telat.filter(t => t > 0).length, dicek: telat.length, telatHari: rataDari(telat.filter(t => t > 0)),
        ton: rs.reduce((a, r) => a + n(r.ton), 0),
      };
    }).sort((a, b) => b.rs.length - a.rs.length);
    const telat = nums(rows, 'telat_hari');
    return {
      rows, rute, dists,
      layar: rataDari(nums(rows, 'hari_layar')), bongkar: rataDari(nums(rows, 'hari_bongkar')),
      telat: telat.filter(t => t > 0).length, dicek: telat.length,
      mulai: load.data.length ? tgl(load.data[load.data.length - 1].berangkat) : '',
    };
  }, [load.data, bulan, dist]);
  if (load.error) return null;   // 33_kapal_riwayat.sql belum dijalankan
  if (!v) return <div className="h-[160px] skel rounded-md mt-4" />;
  if (!load.data!.length) return null;
  const tampil = semua ? v.rows : v.rows.slice(0, 12);
  return (
    <div className="card mt-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3">
        <h2 className="text-[15px] font-semibold">Riwayat pelayaran <span className="text-[12px] font-normal text-faint">· tercatat sejak {fmtDate(v.mulai)}</span></h2>
        <div className="pa-seg ml-auto" role="group" aria-label="Rentang riwayat">
          {[[3, '3 bln'], [6, '6 bln'], [12, '12 bln'], [0, 'Semua']].map(([b, l]) => (
            <button key={b} type="button" aria-pressed={bulan === b} className={cx(bulan === b && 'on')} onClick={() => setBulan(b as number)}>{l}</button>
          ))}
        </div>
        {v.dists.length > 1 && (
          <select aria-label="Distributor" value={dist} onChange={e => setDist(e.target.value)} className="!min-w-0">
            <option value="all">Semua distributor</option>
            {v.dists.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        )}
      </div>
      {!v.rows.length ? <EmptyBox>Belum ada pelayaran pada rentang ini.</EmptyBox> : (
        <>
          <div className="grid gap-3 mb-4 grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">
            <KartuAngka judul="Pelayaran" nilai={fmt(v.rows.length)} unit="voyage" sub={`${fmt(v.rute.length)} rute`} />
            <KartuAngka judul="Rata-rata berlayar" nilai={v.layar == null ? '–' : fmt(v.layar, 1)} unit="hari" sub="berangkat s.d. tiba" />
            <KartuAngka judul="Rata-rata bongkar" nilai={v.bongkar == null ? '–' : fmt(v.bongkar, 1)} unit="hari" nada={v.bongkar != null && v.bongkar > 7 ? 'red' : undefined} sub="tiba s.d. selesai bongkar" />
            <KartuAngka judul="Tiba terlambat" nilai={v.dicek ? `${fmt((v.telat / v.dicek) * 100, 0)}%` : '–'} nada={v.dicek > 0 && v.telat / v.dicek > 0.3 ? 'red' : undefined}
              sub={v.dicek ? `${fmt(v.telat)} dari ${fmt(v.dicek)} pelayaran yang punya jadwal` : 'belum ada jadwal pembanding'} />
          </div>
          <div className="overflow-x-auto mb-4">
            <table className="tbl-dense !min-w-[760px]">
              <caption className="sr-only">Per rute</caption>
              <thead><tr>
                <th>Rute</th><th>Distributor</th><th className="num">Pelayaran</th><th className="num">Muat</th><th className="num">Berlayar (rata · tercepat–terlama)</th>
                <th className="num">Bongkar</th><th className="num">Tiba terlambat</th><th className="num">Ton muatan</th>
              </tr></thead>
              <tbody>
                {v.rute.map(r => (
                  <tr key={r.k}>
                    <td>{r.k}</td><td className="text-[12.5px] text-soft">{r.dist}</td>
                    <td className="num font-mono">{fmt(r.rs.length)}</td>
                    <td className="num font-mono">{hariTeks(r.muat)}</td>
                    <td className="num font-mono">{hariTeks(r.layar)}{r.min != null && r.maks !== r.min ? <span className="text-faint"> · {fmt(r.min)}–{fmt(r.maks!)}</span> : null}</td>
                    <td className={cx('num font-mono', r.bongkar != null && r.bongkar > 7 && 'text-red font-semibold')}>{hariTeks(r.bongkar)}</td>
                    <td className={cx('num font-mono', r.dicek > 0 && r.telat / r.dicek > 0.3 && 'text-red')}>
                      {r.dicek ? `${fmt(r.telat)}/${fmt(r.dicek)}` : '–'}{r.telatHari != null ? <span className="text-faint"> · rata {fmt(r.telatHari, 1)} hari</span> : null}
                    </td>
                    <td className="num font-mono">{r.ton ? fmtTon(r.ton) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details>
            <summary className="cursor-pointer text-[13px] font-medium text-accent-ink">Daftar pelayaran ({fmt(v.rows.length)})</summary>
            <div className="overflow-x-auto mt-2">
              <table className="tbl-dense !min-w-[820px]">
                <thead><tr>
                  <th>Kapal</th><th>Distributor</th><th>Rute</th><th className="num">Berangkat</th><th className="num">Tiba</th><th className="num">Jadwal tiba</th>
                  <th className="num">Berlayar</th><th className="num">Bongkar</th><th>Status</th>
                </tr></thead>
                <tbody>
                  {tampil.map(r => (
                    <tr key={String(r.voyage_code)}>
                      <td>{String(r.kapal || '–')}<span className="text-faint text-[11.5px]"> · {String(r.voyage_code)}</span></td>
                      <td>{String(r.kode)}</td>
                      <td className="text-[12px] text-soft">{pelabuhan(r.port_asal)} → {pelabuhan(r.port_tujuan)}</td>
                      <td className="num font-mono">{r.berangkat ? fmtDate(tgl(r.berangkat)) : '–'}</td>
                      <td className="num font-mono">{r.tiba ? fmtDate(tgl(r.tiba)) : '–'}</td>
                      <td className={cx('num font-mono', n(r.telat_hari) > 0 && 'text-red')}>
                        {r.est_tiba ? fmtDate(tgl(r.est_tiba)) : '–'}{n(r.telat_hari) > 0 ? ` (+${fmt(n(r.telat_hari))})` : ''}
                      </td>
                      <td className="num font-mono">{r.hari_layar == null ? '–' : fmt(n(r.hari_layar))}</td>
                      <td className="num font-mono">{r.hari_bongkar == null ? '–' : fmt(n(r.hari_bongkar))}</td>
                      <td className="text-[12.5px]">{Number(r.selesai) ? 'Selesai' : r.tiba ? 'Bongkar' : 'Berlayar'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {v.rows.length > 12 && <button type="button" className="btn btn-sm mt-2" onClick={() => setSemua(x => !x)}>{semua ? 'Tampilkan 12 saja' : `Tampilkan semua ${fmt(v.rows.length)}`}</button>}
          </details>
          <p className="text-[12px] text-faint mt-2">Dari ERP Inquiry Voyage Current dan Shipping Schedule. Tiba terlambat = tanggal tiba melewati perkiraan tiba di jadwal. Bongkar lebih dari 7 hari ditandai merah (risiko biaya tunggu kapal).</p>
        </>
      )}
    </div>
  );
}

function TabVendor() {
  const load = useAsync(() => DataSource.vendorRapor(), []);
  const periode = useMemo(() => [...new Set((load.data || []).map(r => tgl(r.periode).slice(0, 7)))].sort().reverse(), [load.data]);
  const [bulan, setBulan] = useState('3');
  const [dist, setDist] = useState('all');
  const v = useMemo(() => {
    if (!load.data) return null;
    const pilih = bulan === '1' || bulan === '3' ? new Set(periode.slice(0, Number(bulan))) : new Set([bulan]);
    type V = { nama: string; dist: Set<string>; status: string; trip: number; truk: number; ton: number; biaya: number; tonB: number; tonIsi: number; kap: number; kurang: number; tonEst: number; telat: number; hxt: number; tonW: number };
    const per = new Map<string, V>();
    load.data.filter(r => pilih.has(tgl(r.periode).slice(0, 7)) && (dist === 'all' || r.dist_code === dist)).forEach(r => {
      const k = String(r.transporter);
      const x = per.get(k) || { nama: k, dist: new Set<string>(), status: String(r.status_transporter ?? ''), trip: 0, truk: 0, ton: 0, biaya: 0, tonB: 0, tonIsi: 0, kap: 0, kurang: 0, tonEst: 0, telat: 0, hxt: 0, tonW: 0 };
      x.dist.add(String(r.dist_code)); x.trip += n(r.trip); x.truk = Math.max(x.truk, n(r.truk)); x.ton += n(r.ton); x.biaya += n(r.biaya); x.tonB += n(r.ton_berbiaya);
      x.tonIsi += n(r.ton_isi); x.kap += n(r.kapasitas); x.kurang += n(r.trip_kurang_isi); x.tonEst += n(r.ton_est); x.telat += n(r.ton_telat); x.hxt += n(r.hari_x_ton); x.tonW += n(r.ton_waktu);
      per.set(k, x);
    });
    return [...per.values()].sort((a, b) => b.ton - a.ton);
  }, [load.data, bulan, dist, periode]);
  const dists = useMemo(() => [...new Set((load.data || []).map(r => String(r.dist_code)))].sort(), [load.data]);
  if (load.error) return <ErrorBox error={load.error} />;
  if (!v) return <div className="h-[300px] skel rounded-md" />;
  const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);
  return (
    <div className="card overflow-x-auto">
      <div className="flex flex-wrap items-end gap-3 mb-3">
        <h2 className="text-[15px] font-semibold mr-auto">Rapor vendor angkutan</h2>
        <select aria-label="Periode" value={bulan} onChange={e => setBulan(e.target.value)} className="!min-w-0">
          <option value="1">Bulan terakhir</option><option value="3">3 bulan terakhir</option>
          {periode.map(p => <option key={p} value={p}>{fmtDate(`${p}-01`).replace(/^\d+\s/, '')}</option>)}
        </select>
        <select aria-label="Distributor" value={dist} onChange={e => setDist(e.target.value)} className="!min-w-0">
          <option value="all">Semua distributor</option>{dists.map(d => <option key={d} value={d}>{d}</option>)}
        </select>
      </div>
      {!v.length ? <EmptyBox>Belum ada data perjalanan (ORDB019 / J082) untuk pilihan ini.</EmptyBox> : (
        <table className="tbl-dense !min-w-[860px]">
          <thead><tr>
            <th>Transporter</th><th>Distributor</th><th className="num">Perjalanan</th><th className="num">Ton</th>
            <th className="num" title="Ton dibawa ÷ kapasitas truk, perjalanan yang tipe truknya diketahui">Isi truk</th>
            <th className="num" title="Perjalanan dengan isi di bawah 80% kapasitas">&lt; 80% isi</th>
            <th className="num">Ongkos / ton</th>
            <th className="num" title="Ton yang dikirim pada / sebelum Est. Delv. Date DO">Tepat jadwal</th>
            <th className="num" title="Rata-rata hari dari tanggal DO sampai dikirim">DO → kirim</th>
          </tr></thead>
          <tbody>
            {v.map(x => {
              const isi = pct(x.tonIsi, x.kap), tepat = x.tonEst > 0 ? 100 - (x.telat / x.tonEst) * 100 : null, hari = x.tonW > 0 ? x.hxt / x.tonW : null;
              return (
                <tr key={x.nama}>
                  <td>{x.nama}{x.status && !['null', 'normal', ''].includes(x.status) ? <span className="text-faint text-[11.5px]"> · {x.status.replace(/_/g, ' ')}</span> : null}</td>
                  <td className="font-mono text-[12px]">{[...x.dist].join(', ')}</td>
                  <td className="num font-mono">{fmt(x.trip)}</td><td className="num font-mono">{fmtTon(x.ton)}</td>
                  <td className={cx('num font-mono', isi != null && isi < 80 && 'text-red', isi != null && isi > 110 && 'text-faint')} title={isi != null && isi > 110 ? 'Lebih dari kapasitas: satu perjalanan ERP kemungkinan beberapa rit' : undefined}>{isi == null ? '–' : isi > 110 ? '>100%' : `${fmt(isi, 0)}%`}</td>
                  <td className={cx('num font-mono', x.kurang > 0 && 'text-red')}>{x.kurang ? fmt(x.kurang) : '–'}</td>
                  <td className="num font-mono">{x.tonB > 0 ? `Rp${fmt(x.biaya / x.tonB)}` : '–'}</td>
                  <td className={cx('num font-mono', tepat != null && tepat < 90 && 'text-red')}>{tepat == null ? '–' : `${fmt(tepat, 0)}%`}</td>
                  <td className="num font-mono">{hari == null ? '–' : `${fmt(hari, 1)} hari`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="text-[12px] text-faint mt-2">Dari ORDB019 (perjalanan, truk, ongkos) dan J082 (tipe truk, Est. Delv. Date, tanggal kirim). Isi truk di atas 100% biasanya karena satu perjalanan ERP memuat beberapa rit.</p>
    </div>
  );
}

export default function Lacak({ bagian = 'ringkasan' }: { bagian?: Bagian }) {
  useDocTitle(JUDUL[bagian][0]);
  const { pageAllowed } = useAuth();
  const [params, setParams] = useSearchParams();
  const tabs = TAB.filter(t => t.bagian === bagian && pageAllowed(t.izin));
  // tautan lama /lacak?tab=... -> halaman bagiannya
  const tabLama = params.get('tab');
  const alih = bagian === 'ringkasan' && !!tabLama && !!BAGIAN_TAB[tabLama];
  const q = (params.get('q') || '').trim();
  const tabParam = params.get('tab');
  const tab: TabId = (tabs.find(t => t.id === tabParam) || tabs[0])?.id ?? 'ringkasan';
  const bolehCari = bagian === 'ringkasan';
  const [isian, setIsian] = useState(q);
  useEffect(() => setIsian(q), [q]);
  const hasil = useAsync(() => (q.length >= 4 ? DataSource.lacak(q) : Promise.resolve(null)), [q]);
  const rantai = useMemo(() => (hasil.data ? susunRantai(hasil.data) : []), [hasil.data]);
  const pindah = (t: TabId) => setParams(t === tabs[0]?.id ? {} : { tab: t });
  const bolehLacak = pageAllowed('lacak');

  const cari = (e: FormEvent) => {
    e.preventDefault();
    const v = isian.trim();
    setParams(v ? { q: v, ...(tab !== 'ringkasan' ? { tab } : {}) } : tab !== 'ringkasan' ? { tab } : {});
  };

  let isiHasil: ReactNode = null;
  if (alih && tabLama) return <Navigate to={keLogistik(tabLama)} replace />;
  if (q && q.length < 4) isiHasil = <EmptyBox>Ketik minimal 4 karakter.</EmptyBox>;
  else if (hasil.error) isiHasil = <ErrorBox error={hasil.error} />;
  else if (q && hasil.loading && !hasil.data) isiHasil = <div className="text-faint text-[13px]">Mencari…</div>;
  else if (q && hasil.data && !rantai.length) isiHasil = (
    <EmptyBox>
      Tidak ada yang cocok dengan “{q}”. Coba nomor lengkap, atau awal nomor order TIRO.
      <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-[11.5px] text-faint mt-2">
        {CONTOH.map(([l, c]) => <span key={l}>{l} <span className="font-mono">{c}</span></span>)}
      </div>
    </EmptyBox>
  );
  else if (rantai.length) isiHasil = (
    <div className="grid gap-3">
      <div className="text-[13px] text-soft">{fmt(rantai.length)} rantai ditemukan untuk “{q}”{rantai.length >= 30 ? ' (dibatasi)' : ''}</div>
      {rantai.slice(0, 30).map(r => <KartuRantai key={r.kunci} r={r} />)}
    </div>
  );

  return (
    <>
      <PageHeader title={JUDUL[bagian][0]} desc={JUDUL[bagian][1]} status={
        <div className="flex flex-wrap items-center gap-2 max-md:w-full">
          {bolehLacak && bolehCari && (
            <form onSubmit={cari} className="flex gap-1.5 max-md:w-full" role="search">
              <input type="search" className="!w-[300px] max-md:!w-auto max-md:!flex-1 !text-[13.5px]" value={isian} onChange={e => setIsian(e.target.value)}
                aria-label="Lacak nomor dokumen" autoComplete="off" placeholder="Lacak no. order, SDO, plat, kapal, DO, SJ…"
                title={'Contoh: ' + CONTOH.map(([l, c]) => `${l} ${c}`).join(' · ')} />
              <button type="submit" className="btn btn-primary">Lacak</button>
            </form>
          )}
          <DataBadge source={['outstanding', 'kapal', 'stock', 'logistik']} />
        </div>
      } />

      {q ? (
        <>
          <div className="flex items-center gap-2 mb-3">
            <button type="button" className="btn btn-sm" onClick={() => setParams(tab !== 'ringkasan' ? { tab } : {})}>← Kembali ke {tabs.find(t => t.id === tab)?.label}</button>
          </div>
          {isiHasil}
        </>
      ) : (
        <>
          {tabs.length > 1 && (
            <div className="tab-bar mb-4" role="tablist" aria-label={JUDUL[bagian][0]}>
              {tabs.map(t => (
                <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={cx(tab === t.id && 'on')} onClick={() => pindah(t.id)}>{t.label}</button>
              ))}
            </div>
          )}
          <Tertanam.Provider value>
            {tab === 'ringkasan' && <TabRingkasan />}
            {tab === 'pabrik' && <OutstandingDo />}
            {tab === 'kapal' && <TabKapal />}
            {tab === 'darat' && <TabDarat />}
            {tab === 'stok' && <Stock tertanam />}
            {tab === 'toko' && <OsDoToko />}
            {tab === 'vendor' && <TabVendor />}
            {tab === 'rencana' && <RencanaKirim />}
            {tab === 'rekapdo' && <RekapDo />}
            {tab === 'ongkos' && <OngkosKirim />}
            {tab === 'efektivitas' && <Efektivitas />}
            {tab === 'harga' && <HargaProduk />}
          </Tertanam.Provider>
        </>
      )}
    </>
  );
}
