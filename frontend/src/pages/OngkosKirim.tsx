import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ChartConfiguration } from 'chart.js';
import { DataSource } from '../lib/data';
import { useAsync, useBersama, useDocTitle, useSort } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { COLORS, fmt, fmtIDR, fmtIDRCompact } from '../lib/format';
import { MONTHS_FULL, fmtDate } from '../lib/dates';
import type { Row } from '../lib/types';
import { kapasitasTruk } from '../lib/ordbImport';
import { JALUR_LABEL } from '../lib/logistikImport';
import { DataBadge } from '../components/DataStatus';
import { Card, ChartBox, ErrorBox, FileIcon, FilterBar, Kpi, PageHeader, PageSkeleton, Select, TableWrap, Th, cx } from '../components/ui';
import { exportRowsToExcel } from '../lib/xlsx';

/* ============================================================================
   Ongkos Kirim: ongkos kirim dari gudang distributor ke toko.
   - Ongkos real  : yang dibayar ke transporter, dari laporan ORDB019 (per perjalanan / No Foad, per DO).
   - Ongkir dibayar toko (ditagih): bagian harga DO di atas harga ambil sendiri. J073: Product Price = harga Loco + Delivery Price
     − Delivery Discount + Delivery Add + Handling Cost. Urutan: kolom Delivery diisi -> (DP − DDP + DAP + Handling) × qty;
     kosong pada DO kirim -> tarif resmi ERP per tipe kirim x zona (Net Price − (Price − Discount)) × qty; belum ada tarifnya ->
     (Product Price − harga Loco kolom Price, gudang sama) × qty. Diskon / promo / cash back = potongan
     harga semen per toko, tidak dihitung sebagai potongan ongkir.
   - Margin       : ongkir dibayar toko − bayar truk, dari DO yang sama. Plus = untung (hijau), minus = rugi / ditanggung distributor.
   Angkutan ke gudang (baris ORDB019 tanpa No DO) dipisah dan tidak masuk hitungan ke toko.
   Status transporter (20_ongkos_insight.sql): armada sendiri = biaya di luar ERP, truk toko = memang tanpa biaya.
   Angka per ton dan per omzet hanya memakai DO yang semua perjalanannya sudah ada biayanya (tagihan
   transporter sering masuk belakangan); bagian yang belum lengkap ditunjukkan di peringatan atas.
============================================================================ */

const TIPE: Record<string, string> = { FF: 'Kirim dibongkar', FT: 'Kirim tanpa bongkar', FTK1: 'Tanpa bongkar · 1 kontainer', LG: 'Ambil di gudang' };
const tipeLabel = (t: string) => (t === '?' ? 'Belum ada di J073' : `${t} · ${TIPE[t] || t}`);
const n = (v: unknown) => Number(v || 0);
const fmtTon = (t: number) => fmt(t, t > 0 && t < 10 ? 1 : 0);
const perTon = (rp: number, ton: number) => (ton > 0 ? rp / ton : null);
const fmtRpTon = (v: number | null) => (v == null ? '–' : fmt(v));
/* Satuan tampilan: per zak 40 kg, per zak 50 kg, atau per ton.
   - Bayar truk: truk dibayar per perjalanan, dan 36_ongkos_kemasan.sql membagi biaya itu ke tiap zak menurut beratnya,
     jadi bayar truk per zak = (bayar truk per kg) x berat zak sebenarnya (40 / 50 kg dari produk J073).
   - Ongkir dibayar toko: tarif ERP per zak, tidak selalu sebanding berat. Di mode zak angkanya diambil sungguhan dari
     harga kirim per baris DO per kemasan (v_ongkos_kemasan), bukan per ton dikali berat. Tidak ada datanya = '–'. */
type Satuan = { f: number; lbl: string; kata: string; kg: number | null };
const SATUAN_OPTS = [{ value: 'zak40', label: 'Per zak 40 kg' }, { value: 'zak50', label: 'Per zak 50 kg' }, { value: 'ton', label: 'Per ton' }];
const satuanOf = (s: string): Satuan => (s === 'zak40' ? { f: 0.04, lbl: '/zak', kata: 'per zak 40 kg', kg: 40 }
  : s === 'zak50' ? { f: 0.05, lbl: '/zak', kata: 'per zak 50 kg', kg: 50 } : { f: 1, lbl: '/ton', kata: 'per ton', kg: null });
type Kem = { zak: number; biaya: number; tagih: number; zakTagih: number };
const kemBaru = (): Kem => ({ zak: 0, biaya: 0, tagih: 0, zakTagih: 0 });
const tambahKem = (x: Kem, r: Row) => { x.zak += n(r.zak); x.biaya += n(r.biaya); x.tagih += n(r.tagih); x.zakTagih += n(r.zak_tagih); };
const tagihZak = (x?: Kem) => (x && x.zakTagih >= 1 ? x.tagih / x.zakTagih : null);
/* v_ongkos_zak: zak = semua zak; zakB = zak yang ongkosnya sudah ada; zakBaris = yang ongkosnya tertulis per baris (bukan dibagi berat) */
type ZakX = { zak: number; zakB: number; zakBaris: number; biaya: number; trip: number };
const zakBaru = (): ZakX => ({ zak: 0, zakB: 0, zakBaris: 0, biaya: 0, trip: 0 });
const tambahZak = (x: ZakX, r: Row) => {
  const z = Number(r.zak) || 0; x.zak += z; x.trip += Number(r.trip) || 0;
  if (r.sumber) { x.zakB += z; x.biaya += Number(r.biaya) || 0; if (r.sumber === 'per_baris') x.zakBaris += z; }
};
const trukPerZak = (x?: ZakX) => (x && x.zakB >= 1 ? x.biaya / x.zakB : null);
const SEGMEN_OPTS = [{ value: 'all', label: 'Retail + proyek' }, { value: 'RETAIL', label: 'Retail' }, { value: 'PROJECT', label: 'Proyek' }];
/** Margin = ongkir dibayar toko − bayar truk. Plus = untung (hijau), minus = rugi / ditanggung distributor (merah). */
const judulMargin = (v: number) => (v > 0 ? 'Untung: ongkir dari toko lebih besar dari bayar truk' : v < 0 ? 'Rugi: bayar truk lebih besar dari ongkir dari toko, selisihnya ditanggung distributor' : undefined);
const warnaMargin = (v: number) => cx(v > 0 && 'text-green font-semibold', v < 0 && 'text-red');
const Margin = ({ v, compact }: { v: number; compact?: boolean }) => (
  <span className={warnaMargin(v)} title={judulMargin(v)}>{v > 0 ? '+' : ''}{compact ? fmtIDRCompact(v) : fmtIDR(v)}</span>
);
const MarginSatuan = ({ v }: { v: number }) => <span className={warnaMargin(v)} title={judulMargin(v)}>{v > 0 ? '+' : ''}{fmt(v)}</span>;
const fmtPct = (v: number | null, d = 1) => (v == null || !isFinite(v) ? '–' : fmt(v * 100, d) + '%');
const judul = (s: unknown) => String(s ?? '').toLowerCase().replace(/(^|[\s(/.-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
/** "ISA065 - PT GLOBAL TRANSPORTINDO PRIMA" → "Global Transportindo Prima" */
const namaTransporter = (s: unknown) => judul(String(s ?? '').replace(/^[A-Z0-9]+\s*-\s*/i, '').replace(/^(PT|CV|UD|PD)\.?\s+/i, '')) || 'Tanpa transporter';
const namaTruk = (s: unknown) => judul(String(s ?? '').replace(/\s*\(([^)]*)\)/, ' $1').replace(/ TON\b/i, ' t').replace('FIT', 'ft')) || 'Tanpa tipe';
const bulanLabel = (iso: string) => `${MONTHS_FULL[Number(iso.slice(5, 7))]} ${iso.slice(0, 4)}`;

const SUMBER: Record<string, string> = { rincian: 'kolom Delivery J073', tarif: 'tarif resmi per zona', harga: 'harga DO − Loco', lg: 'ambil sendiri', kosong: 'belum bisa dihitung' };
interface DoRow {
  dist: string; periode: string; doNo: string; biaya: number; ton: number; tanpaBiaya: number; luarErp: boolean;
  sumber: string | null; locoTon: number | null; hargaTon: number | null;
  truk: string; transporter: string; zona: string; segmen: string; cust: string; toko: string; tipe: string;
  omzet: number | null; tagih: number | null; lengkap: boolean; jalur: string | null; biayaRekap: number;
}
interface Trip {
  dist: string; periode: string; foad: string; transporter: string; truk: string; zona: string; tujuan: string; segmen: string; ritase: number; biaya: number; ton: number;
  keGudang: boolean; status: string; jalur: string | null; sumberBiaya: string | null; dariErp: boolean;
  tonWaktu: number; hariKirim: number | null; tonEst: number; tonTelat: number; hariSj: number | null;
}
// jalur dari rekap logistik (SOMType); filter halaman hanya untuk pengiriman ke toko
const JALUR_OPTS = [{ value: 'all', label: 'Semua jalur' }, { value: 'gudang_toko', label: 'Gudang → toko' }, { value: 'pelabuhan_toko', label: 'Pelabuhan → toko' },
  { value: 'lain', label: 'Jalur lain' }, { value: 'tanpa', label: 'Tidak ada di rekap' }];
const cocokJalur = (j: string | null, f: string) => f === 'all' || (f === 'tanpa' ? !j : f === 'lain' ? !!j && j !== 'gudang_toko' && j !== 'pelabuhan_toko' : j === f);
const bool = (v: unknown) => v === true || v === 1 || v === '1' || v === 't';
const angkaAtauNull = (v: unknown) => (v == null || v === '' ? null : Number(v));

export default function OngkosKirim() {
  useDocTitle('Ongkos Kirim');
  const info = useAsync(() => DataSource.ongkosInfo(), []);
  if (info.error) return <ErrorBox error={info.error} />;
  if (!info.data) return <PageSkeleton />;
  if (!info.data.length) return <EmptyState />;
  return <Body info={info.data} />;
}

function EmptyState() {
  const { pageAllowed } = useAuth();
  return (
    <>
      <PageHeader title="Ongkos Kirim" status={<DataBadge source="ongkos" />} />
      <div className="card max-w-[640px]">
        <h2 className="!text-[20px]">Belum ada data ongkos kirim</h2>
        <p className="text-soft text-[13.5px] mt-2 leading-relaxed">
          Halaman ini membandingkan ongkos kirim ke toko yang benar-benar dibayar ke transporter (laporan ORDB019) dengan ongkos yang ditagih ke toko di DO (J073).
          Upload ORDB019 per distributor per bulan di Kelola Data, atau biarkan Nazam Auto Task mengunduh dan mengunggahnya.
        </p>
        {pageAllowed('kelola-data') && <Link to="/kelola-data?data=ongkos" className="btn btn-primary no-underline mt-4">Upload ORDB019</Link>}
      </div>
    </>
  );
}

function Body({ info }: { info: Row[] }) {
  const { canDownload } = useAuth();
  const dists = useMemo(() => {
    const m = new Map<string, { code: string; kode: string; nama: string }>();
    info.forEach(r => m.set(String(r.dist_code), { code: String(r.dist_code), kode: String(r.kode), nama: String(r.nama) }));
    return [...m.values()].sort((a, b) => a.kode.localeCompare(b.kode));
  }, [info]);
  const [dist, setDist] = useState(() => (dists.length === 1 ? dists[0].code : 'all'));
  const periodes = useMemo(() => [...new Set(info.filter(r => dist === 'all' || r.dist_code === dist).map(r => String(r.periode).slice(0, 10)))].sort().reverse(), [info, dist]);
  const [bulan, setBulan] = useState(() => periodes[0]);
  const bulanOk = bulan === '3' || periodes.includes(bulan) ? bulan : periodes[0];
  const [dari, sampai] = bulanOk === '3' ? [periodes[Math.min(2, periodes.length - 1)], periodes[0]] : [bulanOk, bulanOk];
  const [tipe, setTipe] = useState('all');
  const [trans, setTrans] = useState('all');
  const [zonaBuka, setZonaBuka] = useState<Set<string>>(() => new Set());
  const [satuan, setSatuan] = useBersama('ongkos-satuan', 'zak40');
  const [segmen, setSegmen] = useState('all');
  const [jalur, setJalur] = useState('all');
  const S = satuanOf(satuan);
  const rp = (x: number | null) => (x == null ? '–' : fmt(x * S.f));

  const load = useAsync(async () => {
    const d = dist === 'all' ? null : [dist];
    const [trips, dos, kemasan, perjalanan, zak] = await Promise.all([DataSource.ongkosTrip(d, dari, sampai), DataSource.ongkosDo(d, dari, sampai),
      DataSource.ongkosKemasan(d, dari, sampai).catch(() => null),   // null = 36_ongkos_kemasan.sql belum dijalankan
      DataSource.ongkosPerjalanan(d, dari, sampai).catch(() => null),   // null = 49_ongkos_perjalanan.sql belum dijalankan
      DataSource.ongkosZak(d, dari, sampai).catch(() => null)]);   // null = 50_ongkos_zak.sql belum dijalankan
    return { trips, dos, kemasan, perjalanan, zak };
  }, [dist, dari, sampai]);

  const data = useMemo(() => {
    if (!load.data) return null;
    const trips: Trip[] = load.data.trips.filter(r => n(r.ton) > 0).map(r => ({
      dist: String(r.dist_code), periode: String(r.periode).slice(0, 10), foad: String(r.foad), transporter: namaTransporter(r.transporter),
      truk: String(r.truk || ''), zona: judul(r.zona) || 'Tanpa zona', tujuan: judul(r.tujuan) || judul(r.zona) || 'Tanpa tujuan',
      segmen: String(r.segmen || '').toUpperCase(), ritase: n(r.harga_ritase), biaya: n(r.biaya), ton: n(r.ton),
      keGudang: bool(r.ke_gudang), status: String(r.status_transporter || 'normal'),
      jalur: r.jalur ? String(r.jalur) : null, sumberBiaya: r.sumber_biaya ? String(r.sumber_biaya) : null, dariErp: r.dari_erp == null ? true : bool(r.dari_erp),
      tonWaktu: n(r.ton_waktu), hariKirim: angkaAtauNull(r.hari_kirim), tonEst: n(r.ton_est), tonTelat: n(r.ton_telat), hariSj: angkaAtauNull(r.hari_sj),
    }));
    const dos: DoRow[] = load.data.dos.map(r => {
      const tipeKirim = r.tipe_kirim ? String(r.tipe_kirim) : '?';
      return {
        dist: String(r.dist_code), periode: String(r.periode).slice(0, 10), doNo: String(r.do_no), biaya: n(r.biaya), ton: n(r.ton_kirim),
        tanpaBiaya: n(r.trip_tanpa_biaya), truk: String(r.truk || ''), transporter: namaTransporter(r.transporter), zona: judul(r.zona) || 'Tanpa zona',
        segmen: String(r.segmen || '').toUpperCase(),
        cust: String(r.customer_code ?? ''), toko: r.customer_name ? String(r.customer_name) : '', tipe: tipeKirim,
        omzet: r.omzet == null ? null : n(r.omzet), tagih: r.tagih == null || tipeKirim === '?' ? null : n(r.tagih),
        // lengkap: semua perjalanan sudah ada biaya (truk toko memang tanpa biaya)
        lengkap: n(r.trip_tanpa_biaya) === 0 && (n(r.biaya) > 0 || n(r.trip_truk_toko) > 0),
        luarErp: n(r.trip_luar_erp) > 0, sumber: r.tagih_sumber == null ? null : String(r.tagih_sumber),
        locoTon: r.loco_per_ton == null ? null : n(r.loco_per_ton), hargaTon: r.harga_per_ton == null ? null : n(r.harga_per_ton),
        jalur: r.jalur ? String(r.jalur) : null, biayaRekap: n(r.biaya_logistik),
      };
    });
    return { trips, dos };
  }, [load.data]);

  const transporters = useMemo(() => [...new Set((data?.trips || []).map(t => t.transporter))].sort(), [data]);
  const tipes = useMemo(() => [...new Set((data?.dos || []).map(d => d.tipe))].sort((a, b) => (a === '?' ? 1 : b === '?' ? -1 : a.localeCompare(b))), [data]);
  const transOk = trans === 'all' || transporters.includes(trans) ? trans : 'all';
  const tipeOk = tipe === 'all' || tipes.includes(tipe) ? tipe : 'all';
  /* per zak sungguhan per kemasan (v_ongkos_kemasan): total, per zona, per tipe kirim untuk berat zak terpilih */
  const kem = useMemo(() => {
    const rows = (load.data?.kemasan || []).filter(r => (tipeOk === 'all' || String(r.tipe_kirim) === tipeOk) && Number(r.kemasan_kg) === S.kg);
    const total = kemBaru(), zona = new Map<string, Kem>(), tipe = new Map<string, Kem>();
    rows.forEach(r => {
      tambahKem(total, r);
      const z = judul(r.zona) || 'Tanpa zona'; if (!zona.has(z)) zona.set(z, kemBaru()); tambahKem(zona.get(z)!, r);
      const t = String(r.tipe_kirim || '?'); if (!tipe.has(t)) tipe.set(t, kemBaru()); tambahKem(tipe.get(t)!, r);
    });
    return { total, zona, tipe, ada: !!load.data?.kemasan };
  }, [load.data, tipeOk, S.kg]); // eslint-disable-line react-hooks/exhaustive-deps

  const adaRekap = useMemo(() => !!data?.trips.some(t => t.jalur), [data]);
  const jalurOk = adaRekap ? jalur : 'all';
  const v = useMemo(() => (data ? hitung(
    data.trips.filter(t => (segmen === 'all' || t.segmen === segmen) && (t.keGudang || cocokJalur(t.jalur, jalurOk))),
    data.dos.filter(d => (segmen === 'all' || d.segmen === segmen) && cocokJalur(d.jalur, jalurOk)), tipeOk, transOk) : null),
    [data, tipeOk, transOk, segmen, jalurOk]);
  /* bayar truk per zak SUNGGUHAN (v_ongkos_zak): ongkos baris ORDB019 / rekap untuk zak itu sendiri, 40 kg dan 50 kg terpisah.
     Perjalanan yang ongkosnya hanya satu angka per perjalanan dibagi menurut berat (sumber bagi_berat). */
  const zk = useMemo(() => {
    const rows = load.data?.zak;
    if (!rows) return null;
    const tambah = (m: Map<string, ZakX>, k: string, r: Row) => { const x = m.get(k) || zakBaru(); tambahZak(x, r); m.set(k, x); };
    const perKg = new Map<number, ZakX>(), zona = new Map<string, ZakX>(), zonaTrans = new Map<string, ZakX>(), tipe = new Map<string, ZakX>(),
      truk = new Map<string, ZakX>(), trans = new Map<string, ZakX>(), bulan = new Map<string, ZakX>();
    rows.forEach(r => {
      if ((segmen !== 'all' && String(r.segmen || '').toUpperCase() !== segmen) || !cocokJalur(r.jalur ? String(r.jalur) : null, jalurOk)
        || (transOk !== 'all' && namaTransporter(r.transporter) !== transOk) || (tipeOk !== 'all' && String(r.tipe_kirim || '?') !== tipeOk)) return;
      const kg = n(r.kg); const x = perKg.get(kg) || zakBaru(); tambahZak(x, r); perKg.set(kg, x);
      if (kg !== S.kg) return;
      const z = judul(r.zona) || 'Tanpa zona';
      tambah(zona, z, r); tambah(zonaTrans, `${z}|${namaTransporter(r.transporter)}`, r); tambah(tipe, String(r.tipe_kirim || '?'), r);
      tambah(truk, String(r.truk || ''), r); tambah(trans, namaTransporter(r.transporter), r); tambah(bulan, String(r.periode).slice(0, 7), r);
    });
    return { perKg, total: perKg.get(S.kg ?? -1) || zakBaru(), zona, zonaTrans, tipe, truk, trans, bulan };
  }, [load.data, segmen, jalurOk, transOk, tipeOk, S.kg]);
  // dipakai di mode zak: bayar truk per zak sungguhan; null = belum ada (jatuh ke per kg x berat)
  const zakAda = !!(S.kg && zk && zk.total.zakB > 0);

  // tabel zona: klik judul kolom untuk mengurutkan (seperti halaman Tim Sales)
  const zonaSort = useSort(v?.zona ?? [], 'ton', 'desc', (z, k) => (
    k === 'nama' ? z.nama : k === 'ton' ? z.ton : k === 'real' ? (z.tonTagih ? perTon(z.biayaTagih, z.tonTagih) : perTon(z.biaya, z.ton)) : k === 'tagih' ? (z.tonTagih ? perTon(z.tagih, z.tonTagih) : null)
      : k === 'margin' ? (z.tonTagih ? z.tanggung : null) : k === 'marginTon' ? (z.tonTagih ? perTon(z.tanggung, z.tonTagih) : null) : z.omzet ? z.biayaOmzet / z.omzet : null));
  const zh = (k: string, text: ReactNode, num = true, title?: string) => (
    <Th sortable num={num} ariaSort={zonaSort.ariaSort(k)} onSort={() => zonaSort.toggle(k)} title={title}>{text}</Th>
  );
  const infoScope = info.filter(r => dist === 'all' || r.dist_code === dist);
  const j073Sampai = infoScope.map(r => String(r.j073_sampai || '').slice(0, 10)).filter(Boolean).sort()[0];
  const distLabel = dist === 'all' ? 'Semua distributor' : (() => { const d = dists.find(x => x.code === dist)!; return `${d.kode} · ${d.code}`; })();
  const periodeLabel = dari === sampai ? bulanLabel(dari) : `${bulanLabel(dari)} s.d. ${bulanLabel(sampai)}`;
  const trukZ = zakAda ? trukPerZak(zk!.total) : v?.satuZak.truk != null ? v.satuZak.truk * S.f : null;
  const filterAktif = tipeOk !== 'all' || transOk !== 'all' || segmen !== 'all' || jalurOk !== 'all';

  const [busy, setBusy] = useState(false);
  const download = async () => {
    if (!v) return;
    setBusy(true);
    try {
      await exportRowsToExcel([
        { name: 'Per zona', header: ['Zona', 'Ton', 'Bayar truk (Rp)', 'Bayar truk per ton', 'Ongkir dibayar toko (Rp)', 'Ongkir dibayar toko per ton', 'Margin (Rp; + untung, − rugi)', 'Ongkos % omzet'],
          rows: v.zona.map(z => [z.nama, z.ton, z.biaya, z.tonTagih ? perTon(z.biayaTagih, z.tonTagih) : perTon(z.biaya, z.ton), z.tagih, perTon(z.tagih, z.tonTagih), z.tanggung, z.omzet ? z.biayaOmzet / z.omzet : null]),
          widths: [24, 10, 16, 13, 14, 14, 20, 14] },
        { name: 'Per zona x transporter', header: ['Zona', 'Transporter', 'Ton', 'Bayar truk (Rp)', 'Bayar truk per ton', 'Ongkir dibayar toko (Rp)', 'Ongkir dibayar toko per ton', 'Margin (Rp; + untung, − rugi)', 'Ongkos % omzet'],
          rows: v.zona.flatMap(z => z.transporter.map(t => [z.nama, t.nama, t.ton, t.biaya, t.tonTagih ? perTon(t.biayaTagih, t.tonTagih) : perTon(t.biaya, t.ton), t.tagih, perTon(t.tagih, t.tonTagih), t.tanggung, t.omzet ? t.biayaOmzet / t.omzet : null])),
          widths: [24, 30, 10, 16, 13, 14, 14, 20, 14] },
        { name: 'Per transporter', header: ['Transporter', 'Perjalanan', 'Perjalanan ada biaya', 'Ton', 'Ton DO lengkap', 'Bayar truk (Rp)', 'Bayar truk per ton', 'Ongkir dibayar toko (Rp)', 'Ongkir dibayar toko per ton', 'Margin (Rp; + untung, − rugi)', 'Ongkos % omzet'],
          rows: v.perTransporter.map(t => [t.nama, t.trips, t.tripsBiaya, t.ton, t.tonL, t.biaya, perTon(t.biaya, t.tonL), t.tagih, perTon(t.tagih, t.tonTagih), t.tanggung, t.omzet ? t.biayaOmzet / t.omzet : null]),
          widths: [32, 10, 12, 10, 12, 16, 12, 14, 13, 20, 14] },
        { name: 'Per toko', header: ['Kode toko', 'Toko', 'Zona', 'DO', 'Ton', 'Bayar truk (Rp)', 'Bayar truk per ton', 'Ongkir dibayar toko (Rp)', 'Margin (Rp; + untung, − rugi)', 'Ongkos % omzet'],
          rows: v.toko.map(t => [t.cust, t.toko, t.zona, t.jumlahDo, t.ton, t.biaya, perTon(t.biaya, t.ton), t.tagih, t.tanggung, t.omzet ? t.biayaOmzet / t.omzet : null]),
          widths: [11, 34, 20, 6, 9, 16, 13, 14, 20, 14] },
        { name: 'Per DO', header: ['Distributor', 'Bulan kirim', 'No DO', 'Kode toko', 'Toko', 'Tipe kirim', 'Zona', 'Truk', 'Transporter', 'Ton', 'Bayar truk (Rp)', 'Ongkir dibayar toko (Rp)', 'Sumber ongkir', 'Harga Loco per ton', 'Harga DO (Product Price) per ton', 'Omzet (Rp)', 'Biaya lengkap', 'Jalur (rekap logistik)', 'Bayar truk dari rekap logistik (Rp)'],
          rows: v.dos.map(d => [d.dist, d.periode.slice(0, 7), d.doNo, d.cust, d.toko, d.tipe === '?' ? '' : d.tipe, d.zona, namaTruk(d.truk), d.transporter, d.ton, d.biaya, d.tagih,
            d.sumber ? SUMBER[d.sumber] || d.sumber : '', d.locoTon, d.hargaTon, d.omzet, d.lengkap ? 'ya' : d.luarErp ? 'armada sendiri' : 'belum',
            d.jalur ? JALUR_LABEL[d.jalur] || d.jalur : '', d.biayaRekap || null]),
          widths: [10, 10, 11, 10, 30, 8, 18, 22, 26, 8, 15, 15, 20, 13, 13, 15, 13, 16, 16] },
        ...(v.waktu.tonWaktu > 0 ? [{ name: 'Waktu kirim', header: ['Jalur', 'Ton', 'Rata-rata DO ke kirim (hari)', 'Ton lewat estimasi', '% lewat estimasi', 'Median SJ kembali ke DO planner (hari)'],
          rows: v.waktu.jalur.map(j => [JALUR_LABEL[j.jalur] || j.jalur, j.tonWaktu, j.hari, j.tonTelat, j.tonEst ? j.tonTelat / j.tonEst : null, j.sj]), widths: [20, 10, 18, 14, 12, 22] }] : []),
        { name: 'Angkutan ke gudang', header: ['Tujuan', 'Perjalanan', 'Ton', 'Biaya (Rp)', 'Per ton'],
          rows: v.gudang.tujuan.map(g => [g.nama, g.trips, g.ton, g.biaya, perTon(g.biaya, g.ton)]), widths: [34, 11, 11, 16, 12] },
      ], `Ongkos_Kirim_${dist === 'all' ? 'semua' : dists.find(x => x.code === dist)!.kode}_${dari.slice(0, 7)}${dari !== sampai ? '_' + sampai.slice(0, 7) : ''}.xlsx`, 'ongkos-kirim');
    } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader title="Ongkos Kirim" status={<DataBadge source="ongkos" />}>
        <p className="text-soft text-[13px] -mt-2 max-w-[760px] leading-relaxed">
          Yang dibayar ke transporter (ORDB019) dibandingkan ongkir yang ditagih ke toko (J073).
          {j073Sampai && <> J073 s.d. {fmtDate(j073Sampai)}.</>}
        </p>
        <CaraBaca />
      </PageHeader>

      <FilterBar label="Filter ongkos kirim" stickyMobile={false} className="max-[880px]:grid max-[880px]:grid-cols-2 max-[880px]:gap-2 max-[880px]:[&_select]:w-full max-[880px]:[&_select]:min-w-0"
        lainAktif={[tipeOk !== 'all', transOk !== 'all', segmen !== 'all', adaRekap && jalurOk !== 'all'].filter(Boolean).length}
        lain={<>
          <Select label="Tipe kirim" value={tipeOk} onChange={e => setTipe(e.target.value)} style={{ minWidth: 170 }}
            options={[{ value: 'all', label: 'Semua tipe kirim' }, ...tipes.map(t => ({ value: t, label: tipeLabel(t) }))]} />
          <Select label="Transporter" value={transOk} onChange={e => setTrans(e.target.value)} style={{ minWidth: 170 }}
            options={[{ value: 'all', label: 'Semua transporter' }, ...transporters.map(t => ({ value: t, label: t }))]} />
          <Select label="Segmen" value={segmen} onChange={e => setSegmen(e.target.value)} style={{ minWidth: 140 }} options={SEGMEN_OPTS} />
          {adaRekap && <Select label="Jalur" value={jalurOk} onChange={e => setJalur(e.target.value)} style={{ minWidth: 160 }} options={JALUR_OPTS} />}
        </>}>
        <Select label="Satuan" value={satuan} onChange={e => setSatuan(e.target.value)} style={{ minWidth: 140 }} options={SATUAN_OPTS} />
        <Select label="Periode kirim" value={bulanOk} onChange={e => setBulan(e.target.value)} style={{ minWidth: 160 }}
          options={[...periodes.map(p => ({ value: p, label: bulanLabel(p) })), ...(periodes.length >= 3 ? [{ value: '3', label: '3 bulan terakhir' }] : [])]} />
        <Select label="Distributor" value={dist} onChange={e => { setDist(e.target.value); setTrans('all'); }} style={{ minWidth: 170 }}
          options={[...(dists.length > 1 ? [{ value: 'all', label: 'Semua distributor' }] : []), ...dists.map(d => ({ value: d.code, label: d.nama && d.nama !== "null" ? `${d.nama} (${d.kode})` : d.kode }))]} />
        {filterAktif && <button type="button" className="btn btn-sm self-end max-[880px]:col-span-2 max-[880px]:justify-center" onClick={() => { setTipe('all'); setTrans('all'); setSegmen('all'); setJalur('all'); }}>Reset filter</button>}
      </FilterBar>

      {load.error && <ErrorBox error={load.error} />}
      {!v && !load.error && <PageSkeleton />}
      {v && (
        <div className={cx(load.loading && 'opacity-60 transition-opacity')}>
          <details className="catatan-data mb-4">
            <summary>Catatan kelengkapan data</summary>
            <Kelengkapan v={v} periodeLabel={periodeLabel} namaDist={c => dists.find(x => x.code === c)?.kode || c} />
            <BelumHitung v={v} />
            <SumberRekap v={v} />
          </details>

          <div className="grid-kpi">
            <Kpi title="Bayar truk" value={v.tonLengkap ? fmtIDRCompact(v.real) : '–'}
              delta={zakAda ? <span>{fmtIDR(trukPerZak(zk!.total)!)} per zak {S.kg} kg sungguhan · {fmtPct(zk!.total.zakBaris / zk!.total.zakB, 0)} dari tarif per baris ORDB019</span>
                : v.tonLengkap ? <>{fmtIDR((v.realTon ?? 0) * S.f)} {S.kata} · {fmt(v.tripBerbiaya)} perjalanan</> : 'belum ada biaya di ORDB019'} />
            <Kpi title="Ongkos terhadap omzet" value={fmtPct(v.pctOmzet)}
              delta={v.omzetDasar ? <>dari omzet muatan {fmtIDRCompact(v.omzetDasar)}</> : v.tonLengkap ? 'omzet DO belum ada di J073' : 'belum ada biaya di ORDB019'} />
            {S.kg ? (
              <Kpi title={`Ongkir dibayar toko, zak ${S.kg} kg`} value={tagihZak(kem.total) == null ? '–' : fmtIDR(tagihZak(kem.total)!)} unit={tagihZak(kem.total) == null ? undefined : '/zak'}
                delta={tagihZak(kem.total) != null && trukZ != null
                  ? <span>bayar truk {fmtIDR(trukZ!)}/zak · margin <MarginSatuan v={tagihZak(kem.total)! - trukZ!} />/zak · {fmt(kem.total.zakTagih)} zak</span>
                  : kem.ada ? `belum ada DO zak ${S.kg} kg dengan ongkir pada filter ini` : 'jalankan 36_ongkos_kemasan.sql'} />
            ) : (
            <Kpi title="Ongkir dibayar toko" value={v.tagihTon == null ? '–' : fmtIDR(v.tagihTon * S.f)} unit={v.tagihTon == null ? undefined : S.lbl}>
              <Tutup pct={v.tertutup} adaTagih={v.tagihTon != null} />
            </Kpi>
            )}
            <Kpi title="Margin ongkos" value={v.doTagih ? <Margin v={v.tanggung} compact /> : '–'}
              delta={v.doTagih ? <>{S.kg ? (tagihZak(kem.total) != null && trukZ != null ? fmtIDR(tagihZak(kem.total)! - trukZ!) : '–') : fmtIDR((v.tanggungTon ?? 0) * S.f)} {S.kata} · {v.tanggung > 0 ? 'untung' : v.tanggung < 0 ? 'rugi, ditanggung distributor' : 'impas'} · {fmt(v.doTagih)} DO</> : v.tonLengkap ? 'butuh J073 dengan kolom pengiriman' : 'belum ada biaya di ORDB019'} />
          </div>

          {!S.kg && <div className="mt-4"><SatuZak v={v} S={S} /></div>}
          <PerPerjalanan rows={load.data?.perjalanan ?? null} trans={transOk} segmen={segmen} />
          {load.data?.kemasan && <PerKemasan rows={load.data.kemasan} tipe={tipeOk} trukTon={v.satuZak.truk} zakReal={zk?.perKg ?? null} />}

          <Tren info={infoScope} S={S} />
          <WaktuKirim v={v} />
          {v.gudang.trips > 0 && <Gudang g={v.gudang} S={S} />}

          <div className={cx('grid gap-4 mt-4 max-[1100px]:grid-cols-1', dist !== 'all' ? 'grid-cols-3 max-[1400px]:grid-cols-2' : 'grid-cols-2')}>
            <Card title={`Bayar truk ${S.kata} menurut tipe truk${tipeOk !== 'all' ? ' · semua tipe kirim' : ''}`}>
              <p className="text-faint text-[12px] -mt-1 mb-3">Perjalanan yang sudah ada biayanya. Isi truk = muatan semen dibanding kapasitas di nama tipe truk.</p>
              <BarList rows={v.truk.map(t => ({ key: t.truk, label: namaTruk(t.truk), sub: `${fmt(t.trips)} perjalanan · ${fmtTon(t.ton)} ton`, value: zakAda ? (trukPerZak(zk!.truk.get(t.truk)) ?? 0) : t.rpTon * S.f, side: t.isi == null ? '–' : fmtPct(t.isi, 0), sideTone: t.isi != null && t.isi < 0.8 ? 'warn' : undefined }))}
                sideTitle="Isi truk" />
            </Card>
            <Card title={`Bayar truk vs ongkir dibayar toko per tipe kirim (Rp${S.lbl})`}>
              <div className="flex gap-4 text-[12px] text-soft -mt-1 mb-3">
                <span className="inline-flex items-center gap-1.5"><i className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: COLORS.blue }} />Bayar truk</span>
                <span className="inline-flex items-center gap-1.5"><i className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: COLORS.sub }} />Ongkir dibayar toko</span>
              </div>
              <TipeBars rows={S.kg ? v.tipe.filter(r => r.ton > 0 && tagihZak(kem.tipe.get(r.tipe)) != null).map(r => {
                // bayar truk per zak dari DO yang sama (per kg x berat zak), ongkir dibayar toko per zak sungguhan dari kemasan itu
                const z = kem.tipe.get(r.tipe)!; const tz = zakAda ? trukPerZak(zk!.tipe.get(r.tipe)) : null;
                return { tipe: r.tipe, ton: z.zakTagih, biaya: (tz ?? r.biaya / r.ton * S.f) * z.zakTagih, tagih: z.tagih };
              }) : v.tipe} f={S.kg ? 1 : S.f} unit={S.kg ? `zak ${S.kg} kg` : 'ton'} />
            </Card>
            {dist !== 'all' && <Card title={`Bayar truk ${S.kata} menurut transporter`}>
              <p className="text-faint text-[12px] -mt-1 mb-3">DO yang biayanya lengkap. Ada biaya = perjalanan yang sudah ada ongkosnya di ORDB019.</p>
              <BarList rows={v.perTransporter.filter(t => t.tonL > 0).map(t => {
                const pct = t.trips ? t.tripsBiaya / t.trips : 0;
                return { key: t.nama, label: t.nama, sub: `${fmt(t.trips)} perjalanan · ${fmtTon(t.ton)} ton`, value: zakAda ? (trukPerZak(zk!.trans.get(t.nama)) ?? 0) : (perTon(t.biaya, t.tonL) ?? 0) * S.f, side: fmtPct(pct, 0), sideTone: pct < 0.5 ? 'warn' as const : undefined };
              }).sort((a, b) => a.value - b.value)} sideTitle="Ada biaya" />
              {v.perTransporter.some(t => t.tonL === 0) && (
                <p className="text-faint text-[12px] mt-3">Belum ada biaya sama sekali: {v.perTransporter.filter(t => t.tonL === 0).map(t => `${t.nama} (${fmtTon(t.ton)} ton)`).join(', ')}.</p>
              )}
            </Card>}
          </div>

          <div className="flex items-baseline justify-between flex-wrap gap-2.5 mt-[38px] mb-3.5">
            <h2 className="section-title !m-0">Ongkos per zona tujuan <span className="n">{distLabel} · {periodeLabel} · klik judul kolom untuk mengurutkan, klik zona untuk rincian transporter</span></h2>
            {canDownload('ongkos-kirim') && (
              <button type="button" className="btn" onClick={download} disabled={busy || !v.dos.length}><FileIcon />{busy ? 'Menyiapkan…' : 'Download Excel'}</button>
            )}
          </div>
          <TableWrap>
            <table>
              <caption className="sr-only">Ongkos kirim per zona tujuan</caption>
              <thead><tr>
                {zh('nama', 'Zona', false)}{zh('ton', 'Ton')}{zh('real', <>Bayar truk {S.lbl}</>, true, 'Dari DO yang sama dengan kolom ongkir dibayar toko (DO yang ada di J073), supaya bisa langsung dikurangkan')}{zh('tagih', <>Ongkir dibayar toko {S.lbl}</>)}
                {zh('marginTon', <>Margin {S.lbl}</>, true, 'Ongkir dibayar toko − bayar truk, per satuan. Plus (hijau) = untung, minus (merah) = rugi / ditanggung distributor')}
                {zh('margin', 'Margin (Rp)', true, 'Total margin. Plus (hijau) = untung, minus (merah) = rugi / ditanggung distributor')}{zh('pct', 'Ongkos % omzet')}
              </tr></thead>
              <tbody>
                {!v.zona.length && <tr><td colSpan={7} className="!text-center !text-faint !p-5">Belum ada DO dengan biaya lengkap pada filter ini.</td></tr>}
                {/* klik zona: rincian per transporter di zona itu */}
                {zonaSort.sorted.map(z => {
                  const buka = zonaBuka.has(z.nama);
                  const sel = (x: typeof z | (typeof z.transporter)[number], anak?: boolean) => {
                    // mode zak: bayar truk per zak sungguhan (v_ongkos_zak) untuk zona / transporter ini; lainnya per ton x satuan
                    const zx = zakAda ? (anak ? zk!.zonaTrans.get(`${z.nama}|${(x as { nama: string }).nama}`) : zk!.zona.get(z.nama)) : undefined;
                    const rtTon = x.tonTagih ? perTon(x.biayaTagih, x.tonTagih) : perTon(x.biaya, x.ton), rzTon = z.tonTagih ? perTon(z.biayaTagih, z.tonTagih) : perTon(z.biaya, z.ton);
                    const rtS = zakAda ? trukPerZak(zx) : rtTon == null ? null : rtTon * S.f;
                    const rzS = zakAda ? trukPerZak(zk!.zona.get(z.nama)) : rzTon == null ? null : rzTon * S.f;
                    const rt = rtTon;
                    const mahal = anak && rtS != null && rzS != null && z.transporter.length > 1 && rtS > rzS * 1.1;
                    return <>
                      <td className="num font-mono">{fmtTon(x.ton)}</td>
                      <td className={cx('num font-mono', mahal && 'text-red font-semibold')} title={mahal ? 'Lebih dari 10% di atas rata-rata zona ini' : undefined}>{rtS == null ? '–' : fmt(rtS)}</td>
                      {S.kg ? (() => {
                        // ongkir dibayar toko per zak sungguhan untuk zona ini (sama untuk semua transporter di zona itu)
                        const tz = tagihZak(kem.zona.get(z.nama));
                        return <>
                          <td className="num font-mono">{tz == null ? '–' : fmt(tz)}</td>
                          <td className="num font-mono">{tz == null || rtS == null ? '–' : <MarginSatuan v={tz - rtS} />}</td>
                        </>;
                      })() : <>
                      <td className="num font-mono">{x.tonTagih ? rp(perTon(x.tagih, x.tonTagih)) : '–'}</td>
                      <td className="num font-mono">{x.tonTagih ? <MarginSatuan v={(perTon(x.tanggung, x.tonTagih) ?? 0) * S.f} /> : '–'}</td>
                      </>}
                      <td className="num font-mono">{x.tonTagih ? <Margin v={x.tanggung} /> : '–'}</td>
                      <td className="num font-mono">{x.omzet ? fmtPct(x.biayaOmzet / x.omzet) : '–'}</td>
                    </>;
                  };
                  return [
                    <tr key={z.nama} className={cx(buka && 'bg-[#f3f7f5]')}>
                      <td>
                        <button type="button" className="link-btn !no-underline text-left inline-flex items-center gap-1.5" aria-expanded={buka}
                          onClick={() => setZonaBuka(s => { const n = new Set(s); if (n.has(z.nama)) n.delete(z.nama); else n.add(z.nama); return n; })}>
                          <span aria-hidden="true" className={cx('inline-block text-[10px] text-faint transition-transform', buka && 'rotate-90')}>▶</span>
                          <span className="text-ink">{z.nama}</span>
                          <span className="text-faint text-[12px]">· {fmt(z.transporter.length)} transporter</span>
                        </button>
                      </td>
                      {sel(z)}
                    </tr>,
                    ...(buka ? z.transporter.map(t => (
                      <tr key={z.nama + '|' + t.nama} className="bg-[#f8faf9]">
                        <td className="!pl-9 text-[12.5px] text-soft">{t.nama}</td>
                        {sel(t, true)}
                      </tr>
                    )) : []),
                  ];
                })}
              </tbody>
            </table>
          </TableWrap>

          <div className="grid gap-4 mt-6 grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] max-[1100px]:grid-cols-1">
            <Card title="Tagihan transporter vs harga ritase">
              <p className="text-faint text-[12px] -mt-1 mb-3">
                {v.ritaseBeda.total ? <>{fmt(v.ritaseBeda.beda)} dari {fmt(v.ritaseBeda.total)} perjalanan ditagih beda lebih dari 1% dari ritase.</> : 'Belum ada perjalanan dengan harga ritase dan biaya.'}
              </p>
              <div className="border border-line rounded overflow-x-auto">
                <table className="!min-w-0 tbl-dense">
                  <thead><tr><th>Transporter</th><th className="num">Ton</th><th className="num">Rp{S.lbl}</th><th className="num">vs ritase</th></tr></thead>
                  <tbody>
                    {v.transporter.map(t => (
                      <tr key={t.nama}>
                        <td className="text-[12.5px]">{t.nama}<span className="text-faint"> · {fmt(t.trips)} perjalanan</span></td>
                        <td className="num font-mono">{fmtTon(t.ton)}</td>
                        <td className="num font-mono">{rp(perTon(t.biaya, t.ton))}</td>
                        <td className={cx('num font-mono', t.vsRitase != null && t.vsRitase > 0.05 && 'text-red font-semibold')}>
                          {t.vsRitase == null ? '–' : Math.abs(t.vsRitase) < 0.005 ? '0%' : (t.vsRitase > 0 ? '+' : '−') + fmt(Math.abs(t.vsRitase) * 100, 0) + '%'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
            <Card title="Perlu dicek">
              {!v.cek.length && <p className="text-soft text-[13px]">Tidak ada yang menonjol pada filter ini.</p>}
              <ul className="list-none p-0 m-0 flex flex-col gap-3">
                {v.cek.map(c => (
                  <li key={c.judul} className={cx('border-l-[3px] pl-3', c.tone === 'bad' ? 'border-red' : 'border-amber')}>
                    <div className="font-semibold text-[13.5px] text-ink">{c.judul}</div>
                    <div className="text-soft text-[12.5px] mt-0.5 leading-relaxed">{c.isi}</div>
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          <TokoTable v={v} S={S} />
          <TanpaOngkir v={v} />

          <p className="text-faint text-[12px] mt-4 leading-relaxed max-w-[900px]">
            Bayar truk dari ORDB019, dibagi ke DO sesuai baris laporan (bulan = bulan kirim); baris tanpa No DO (angkutan ke gudang) dipisah. Ongkir dibayar toko = (Delivery Price − Delivery Discount Price + Delivery Add Price + Handling Cost) × qty dari J073;
            kalau kolom Delivery kosong pada DO kirim, dipakai tarif resmi ERP untuk tipe kirim dan zona itu pada tanggal DO (Transport + Subsidi + Handling, halaman Price & Promo Simulation);
            kalau tarifnya belum ada, dihitung dari harga: (Product Price − harga Loco kolom Price, gudang yang sama, pada tanggal DO) × qty, minimal 0.
            Diskon / promo / cash back tidak dihitung, karena itu potongan harga semen per toko (toko yang ambil sendiri juga dapat), bukan potongan ongkir. Per ton / per zak, omzet, dan margin hanya memakai DO yang semua perjalanannya sudah ada biayanya.
            Truk toko (Eks. Toko) memang tanpa biaya; armada sendiri (mis. LAM) biayanya di luar ERP dan tidak dihitung.
            Kalau rekap logistik distributor sudah diunggah: perjalanan (FOAD) yang di ORDB019 biayanya 0 atau bulannya belum diunduh memakai Jml Harga rekap (baris semen; kalau 0, semua baris FOAD itu),
            dibagi ke DO menurut ton; biaya ORDB019 tetap didahulukan. Jalur dan waktu kirim juga dari rekap.
            Margin = ongkir dibayar toko − bayar truk, dari DO yang sama: plus (hijau) = untung, minus (merah) = rugi / ditanggung distributor. Per zak: bayar truk = per kg x berat zak; ongkir dibayar toko dan margin dari harga kirim per baris DO untuk kemasan itu.
          </p>
        </div>
      )}
    </>
  );
}

/* ---------------------------------------------------------------------------
   Perhitungan
--------------------------------------------------------------------------- */
type Hasil = ReturnType<typeof hitung>;
function hitung(tripsSemua: Trip[], dosAll: DoRow[], tipe: string, trans: string) {
  // angkutan ke gudang (tanpa No DO) dipisah: bukan pengiriman ke toko
  const gudangTrips = tripsSemua.filter(t => t.keGudang && (trans === 'all' || t.transporter === trans));
  const tripsAll = tripsSemua.filter(t => !t.keGudang);
  const trips = tripsAll.filter(t => trans === 'all' || t.transporter === trans);
  const dos = dosAll.filter(d => (tipe === 'all' || d.tipe === tipe) && (trans === 'all' || d.transporter === trans));
  const sum = <T,>(rs: T[], f: (r: T) => number) => rs.reduce((a, r) => a + f(r), 0);
  const lengkap = dos.filter(d => d.lengkap);
  const ditagih = lengkap.filter(d => d.tagih != null);
  const omzetDos = lengkap.filter(d => d.omzet != null && d.omzet > 0);

  const ton = sum(dos, d => d.ton), tonLengkap = sum(lengkap, d => d.ton);
  const real = sum(lengkap, d => d.biaya);
  const tagih = sum(ditagih, d => d.tagih!), realTagih = sum(ditagih, d => d.biaya), tonTagih = sum(ditagih, d => d.ton);
  const omzetDasar = sum(omzetDos, d => d.omzet!), biayaOmzet = sum(omzetDos, d => d.biaya);

  // distributor x bulan yang laporan ORDB019-nya sama sekali tanpa biaya (Harga Ritase dan Total semua 0 di ERP):
  // bukan tagihan yang telat, ERP memang belum mencatat ongkos untuk periode itu
  const grup = new Map<string, { dist: string; periode: string; ton: number; ada: boolean }>();
  tripsAll.forEach(t => {
    const k = `${t.dist}|${t.periode}`;
    const g = grup.get(k) || { dist: t.dist, periode: t.periode, ton: 0, ada: false };
    g.ton += t.ton; if (t.biaya > 0 || t.ritase > 0) g.ada = true; grup.set(k, g);
  });
  const kosong = [...grup.values()].filter(g => !g.ada).sort((a, b) => a.periode.localeCompare(b.periode) || a.dist.localeCompare(b.dist));
  const kunciKosong = new Set(kosong.map(g => `${g.dist}|${g.periode}`));
  const tonKosong = sum(dos.filter(d => kunciKosong.has(`${d.dist}|${d.periode}`)), d => d.ton);

  // perjalanan yang belum ada biayanya, per transporter (di luar laporan yang kosong sama sekali).
  // Hanya transporter normal; armada sendiri = biaya di luar ERP (dicatat terpisah), truk toko memang tanpa biaya.
  const belum = new Map<string, { ton: number; trips: number; ritase: number; bulan: Set<string>; dist: Set<string> }>();
  const luar = new Map<string, { ton: number; trips: number }>();
  trips.filter(t => t.biaya === 0 && !kunciKosong.has(`${t.dist}|${t.periode}`)).forEach(t => {
    if (t.status === 'armada_sendiri') { const y = luar.get(t.transporter) || { ton: 0, trips: 0 }; y.ton += t.ton; y.trips++; luar.set(t.transporter, y); return; }
    if (t.status !== 'normal') return;
    const x = belum.get(t.transporter) || { ton: 0, trips: 0, ritase: 0, bulan: new Set<string>(), dist: new Set<string>() };
    x.ton += t.ton; x.trips++; if (t.ritase > 0) x.ritase++; x.bulan.add(t.periode.slice(0, 7)); x.dist.add(t.dist); belum.set(t.transporter, x);
  });
  const tonLuar = sum(dos.filter(d => d.luarErp && !d.lengkap && !kunciKosong.has(`${d.dist}|${d.periode}`)), d => d.ton);

  // angkutan ke gudang
  const gm = new Map<string, { ton: number; biaya: number; trips: number }>();
  gudangTrips.forEach(t => { const x = gm.get(t.tujuan) || { ton: 0, biaya: 0, trips: 0 }; x.ton += t.ton; x.biaya += t.biaya; x.trips++; gm.set(t.tujuan, x); });
  const gudang = {
    trips: gudangTrips.length, ton: sum(gudangTrips, t => t.ton), biaya: sum(gudangTrips, t => t.biaya),
    tonBiaya: sum(gudangTrips.filter(t => t.biaya > 0), t => t.ton), biayaAda: sum(gudangTrips.filter(t => t.biaya > 0), t => t.biaya),
    tujuan: [...gm.entries()].map(([nama, x]) => ({ nama, ...x })).sort((a, b) => b.ton - a.ton),
  };

  // hitungan per zak: harga ambil sendiri (Loco), ongkir dibayar toko, bayar ke truk
  const sumberTon = new Map<string, number>();
  dos.filter(d => d.sumber).forEach(d => sumberTon.set(d.sumber!, (sumberTon.get(d.sumber!) || 0) + d.ton));
  const denganLoco = ditagih.filter(d => d.locoTon != null);

  // DO kirim yang tokonya tidak membayar ongkir (rincian 0, atau harga DO tidak di atas Loco); "kosong" = belum bisa dicek
  const tk = new Map<string, { cust: string; toko: string; zonaTon: Map<string, number>; jumlahDo: number; ton: number; biaya: number; dicek: number; belumDicek: number }>();
  dos.filter(d => d.tipe !== 'LG' && d.tipe !== '?' && d.tagih === 0 && (d.sumber === 'rincian' || d.sumber === 'tarif' || d.sumber === 'harga')).forEach(d => {
    const k = d.cust || `DO ${d.doNo}`;
    const x = tk.get(k) || { cust: d.cust, toko: d.toko, zonaTon: new Map(), jumlahDo: 0, ton: 0, biaya: 0, dicek: 0, belumDicek: 0 };
    x.jumlahDo++; x.ton += d.ton; x.biaya += d.biaya; x.zonaTon.set(d.zona, (x.zonaTon.get(d.zona) || 0) + d.ton);
    if (d.sumber === 'kosong') x.belumDicek += d.ton; else x.dicek += d.ton;
    tk.set(k, x);
  });
  // DO kirim yang ongkir tokonya belum bisa dihitung (Delivery kosong, Product Price / Loco belum ada): tidak ikut margin
  const bz = new Map<string, { ton: number; biaya: number }>();
  dos.filter(d => d.sumber === 'kosong' && d.tipe !== '?').forEach(d => { const x = bz.get(d.zona) || { ton: 0, biaya: 0 }; x.ton += d.ton; x.biaya += d.biaya; bz.set(d.zona, x); });
  const belumHitung = { ton: [...bz.values()].reduce((a, x) => a + x.ton, 0), zona: [...bz.entries()].map(([nama, x]) => ({ nama, ...x })).sort((a, b) => b.ton - a.ton) };
  const tanpaOngkir = [...tk.values()].map(x => ({ ...x, zona: [...x.zonaTon.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '' })).sort((a, b) => b.biaya - a.biaya || b.ton - a.ton);

  // per tipe truk
  const tm = new Map<string, { truk: string; trips: number; ton: number; biaya: number; isiSum: number; isiN: number; kurang: number }>();
  trips.forEach(t => {
    const x = tm.get(t.truk) || { truk: t.truk, trips: 0, ton: 0, biaya: 0, isiSum: 0, isiN: 0, kurang: 0 };
    const cap = kapasitasTruk(t.truk);
    if (cap) { x.isiSum += Math.min(t.ton / cap, 1.2); x.isiN++; if (t.ton / cap < 0.8) x.kurang++; }
    if (t.biaya > 0) { x.trips++; x.ton += t.ton; x.biaya += t.biaya; }
    tm.set(t.truk, x);
  });
  const truk = [...tm.values()].filter(x => x.trips > 0).map(x => ({ ...x, rpTon: x.biaya / x.ton, isi: x.isiN ? x.isiSum / x.isiN : null, semua: x.isiN }))
    .sort((a, b) => a.rpTon - b.rpTon);

  // per tipe kirim
  const tp = new Map<string, { tipe: string; ton: number; biaya: number; tagih: number }>();
  ditagih.forEach(d => { const x = tp.get(d.tipe) || { tipe: d.tipe, ton: 0, biaya: 0, tagih: 0 }; x.ton += d.ton; x.biaya += d.biaya; x.tagih += d.tagih!; tp.set(d.tipe, x); });
  const tipeRows = [...tp.values()].sort((a, b) => b.ton - a.ton);

  // per zona
  type Agg = { nama: string; ton: number; biaya: number; tagih: number; tonTagih: number; biayaTagih: number; tanggung: number; omzet: number; biayaOmzet: number };
  const baru = (nama: string): Agg => ({ nama, ton: 0, biaya: 0, tagih: 0, tonTagih: 0, biayaTagih: 0, tanggung: 0, omzet: 0, biayaOmzet: 0 });
  const tambah = (x: Agg, d: DoRow) => {
    x.ton += d.ton; x.biaya += d.biaya;
    if (d.tagih != null) { x.tagih += d.tagih; x.tonTagih += d.ton; x.tanggung += d.tagih - d.biaya; x.biayaTagih += d.biaya; }
    if (d.omzet) { x.omzet += d.omzet; x.biayaOmzet += d.biaya; }
  };
  // per zona, dengan rincian per transporter di zona itu (jarak sama, jadi Rp/ton antar transporter sebanding)
  const zm = new Map<string, Agg & { per: Map<string, Agg> }>();
  lengkap.forEach(d => {
    const x = zm.get(d.zona) || { ...baru(d.zona), per: new Map<string, Agg>() };
    tambah(x, d);
    const t = x.per.get(d.transporter) || baru(d.transporter); tambah(t, d); x.per.set(d.transporter, t);
    zm.set(d.zona, x);
  });
  const zona = [...zm.values()].map(z => ({ ...z, transporter: [...z.per.values()].sort((a, b) => b.ton - a.ton) })).sort((a, b) => b.ton - a.ton);

  // per transporter vs ritase
  const trm = new Map<string, { nama: string; trips: number; ton: number; biaya: number; biayaR: number; ritase: number }>();
  let beda = 0, totalR = 0;
  trips.filter(t => t.biaya > 0).forEach(t => {
    const x = trm.get(t.transporter) || { nama: t.transporter, trips: 0, ton: 0, biaya: 0, biayaR: 0, ritase: 0 };
    x.trips++; x.ton += t.ton; x.biaya += t.biaya;
    if (t.ritase > 0) { x.biayaR += t.biaya; x.ritase += t.ritase; totalR++; if (Math.abs(t.biaya / t.ritase - 1) > 0.01) beda++; }
    trm.set(t.transporter, x);
  });
  const transporter = [...trm.values()].map(x => ({ ...x, vsRitase: x.ritase > 0 ? x.biayaR / x.ritase - 1 : null })).sort((a, b) => b.ton - a.ton);

  // rangkuman per transporter (semua transporter pada filter tipe kirim; filter transporter hanya menandai barisnya)
  const dosTipe = dosAll.filter(d => tipe === 'all' || d.tipe === tipe);
  const rk = new Map<string, { nama: string; trips: number; tripsBiaya: number; ton: number; tonL: number; biaya: number; tagih: number; tonTagih: number; biayaTagih: number; tanggung: number; omzet: number; biayaOmzet: number }>();
  const ambil = (nama: string) => rk.get(nama) || rk.set(nama, { nama, trips: 0, tripsBiaya: 0, ton: 0, tonL: 0, biaya: 0, tagih: 0, tonTagih: 0, biayaTagih: 0, tanggung: 0, omzet: 0, biayaOmzet: 0 }).get(nama)!;
  tripsAll.forEach(t => { const x = ambil(t.transporter); x.trips++; x.ton += t.ton; if (t.biaya > 0) x.tripsBiaya++; });
  dosTipe.filter(d => d.lengkap).forEach(d => {
    const x = ambil(d.transporter);
    x.tonL += d.ton; x.biaya += d.biaya;
    if (d.tagih != null) { x.tagih += d.tagih; x.tonTagih += d.ton; x.tanggung += d.tagih - d.biaya; x.biayaTagih += d.biaya; }
    if (d.omzet) { x.omzet += d.omzet; x.biayaOmzet += d.biaya; }
  });
  const perTransporter = [...rk.values()].sort((a, b) => b.ton - a.ton);

  // per toko
  const km = new Map<string, { cust: string; toko: string; zonaTon: Map<string, number>; jumlahDo: number; ton: number; biaya: number; tagih: number; tanggung: number; adaTagih: boolean; omzet: number; biayaOmzet: number }>();
  lengkap.forEach(d => {
    const k = d.cust || `DO ${d.doNo}`;
    const x = km.get(k) || { cust: d.cust, toko: d.toko || (d.cust ? '' : 'DO belum ada di J073'), zonaTon: new Map(), jumlahDo: 0, ton: 0, biaya: 0, tagih: 0, tanggung: 0, adaTagih: false, omzet: 0, biayaOmzet: 0 };
    x.jumlahDo++; x.ton += d.ton; x.biaya += d.biaya; x.zonaTon.set(d.zona, (x.zonaTon.get(d.zona) || 0) + d.ton);
    if (d.tagih != null) { x.tagih += d.tagih; x.tanggung += d.tagih - d.biaya; x.adaTagih = true; }
    if (d.omzet) { x.omzet += d.omzet; x.biayaOmzet += d.biaya; }
    km.set(k, x);
  });
  const toko = [...km.values()].map(x => ({ ...x, zona: [...x.zonaTon.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '' }));

  // perlu dicek
  const cek: { judul: string; isi: ReactNode; tone: 'warn' | 'bad'; nilai: number }[] = [];
  const lg = dos.filter(d => d.tipe === 'LG' && d.biaya > 0);
  if (lg.length) cek.push({ judul: 'Ambil di gudang tapi ada ongkos kirim', tone: 'bad', nilai: sum(lg, d => d.biaya) + 1e12,
    isi: <>{fmt(lg.length)} DO tipe LG ({fmtTon(sum(lg, d => d.ton))} ton) tercatat di ORDB019 dengan ongkos {fmtIDR(sum(lg, d => d.biaya))}. Toko mengambil sendiri, jadi ongkos ini perlu dicek ke gudang atau transporter.</> });
  // tipe truk mahal di zona yang sama
  const zt = new Map<string, Map<string, { ton: number; biaya: number; trips: number }>>();
  trips.filter(t => t.biaya > 0).forEach(t => {
    const m = zt.get(t.zona) || new Map(); const x = m.get(t.truk) || { ton: 0, biaya: 0, trips: 0 };
    x.ton += t.ton; x.biaya += t.biaya; x.trips++; m.set(t.truk, x); zt.set(t.zona, m);
  });
  type Mahal = { zona: string; mahal: string; murah: string; rpMahal: number; rpMurah: number; ton: number; hemat: number };
  const kandidat: Mahal[] = [];
  zt.forEach((m, z) => {
    const xs = [...m.entries()].filter(([, x]) => x.trips >= 3).map(([k, x]) => ({ k, rp: x.biaya / x.ton, ton: x.ton }));
    if (xs.length < 2) return;
    const murah = xs.reduce((a, b) => (b.rp < a.rp ? b : a));
    xs.forEach(x => {
      if (x.rp > murah.rp * 1.2) kandidat.push({ zona: z, mahal: x.k, murah: murah.k, rpMahal: x.rp, rpMurah: murah.rp, ton: x.ton, hemat: (x.rp - murah.rp) * x.ton });
    });
  });
  const t = kandidat.sort((a, b) => b.hemat - a.hemat)[0];
  if (t) {
    cek.push({ judul: `${namaTruk(t.mahal)} ke ${t.zona}`, tone: 'warn', nilai: t.hemat,
      isi: <>{fmtIDR(t.rpMahal)}/ton, sedangkan {namaTruk(t.murah).toLowerCase()} ke zona yang sama {fmtIDR(t.rpMurah)}/ton. {fmtTon(t.ton)} ton pada periode ini, selisih sekitar {fmtIDRCompact(t.hemat)}.</> });
  }
  const kurang = [...tm.values()].filter(x => x.isiN >= 10 && x.kurang / x.isiN >= 0.15).sort((a, b) => b.kurang / b.isiN - a.kurang / a.isiN)[0];
  if (kurang) cek.push({ judul: `${namaTruk(kurang.truk)} kurang muatan`, tone: 'warn', nilai: kurang.kurang * 1e5,
    isi: <>{fmt(kurang.kurang)} dari {fmt(kurang.isiN)} perjalanan terisi di bawah 80% kapasitas.</> });
  transporter.filter(t => t.vsRitase != null && t.vsRitase > 0.05 && t.trips >= 3).forEach(t => cek.push({
    judul: `${t.nama} di atas harga ritase`, tone: 'warn', nilai: t.biayaR - t.ritase,
    isi: <>Ditagih {fmt(t.vsRitase! * 100, 0)}% di atas ritase kontrak pada {fmt(t.trips)} perjalanan, sekitar {fmtIDRCompact(t.biayaR - t.ritase)} lebih mahal.</>,
  }));
  const tanpaJ073 = dos.filter(d => d.tipe === '?');
  if (tanpaJ073.length && sum(tanpaJ073, d => d.ton) > 0.05 * ton) cek.push({ judul: 'DO belum ada data pengiriman J073', tone: 'warn', nilai: 0,
    isi: <>{fmt(tanpaJ073.length)} DO ({fmtTon(sum(tanpaJ073, d => d.ton))} ton) tidak ditemukan di J073 atau J073-nya tanpa kolom pengiriman, jadi tagihan ke toko belum bisa dihitung. Biasanya DO bulan sebelumnya yang baru dikirim; pastikan J073 bulan itu sudah diunggah.</> });
  cek.sort((a, b) => b.nilai - a.nilai);

  // rekap logistik: perjalanan yang biayanya dari rekap (ORDB019 0 / tidak ada) dan waktu kirim
  const rekapTrips = trips.filter(t => t.sumberBiaya === 'logistik');
  const rekap = {
    tonBiaya: sum(rekapTrips, t => t.ton), biaya: sum(rekapTrips, t => t.biaya), trips: rekapTrips.length,
    tonTanpaOrdb: sum(trips.filter(t => !t.dariErp), t => t.ton), tonDiRekap: sum(trips.filter(t => t.jalur), t => t.ton), tonSemua: sum(trips, t => t.ton),
  };
  const ringkasWaktu = (ts: Trip[]) => {
    const w = ts.filter(t => t.tonWaktu > 0 && t.hariKirim != null);
    const tonWaktu = sum(w, t => t.tonWaktu);
    const sj = ts.filter(t => t.hariSj != null && t.hariSj >= 0).map(t => t.hariSj!).sort((a, b) => a - b);
    return {
      tonWaktu, hari: tonWaktu ? sum(w, t => t.hariKirim! * t.tonWaktu) / tonWaktu : null, median: medianTon(w.map(t => [t.hariKirim!, t.tonWaktu])),
      tonEst: sum(ts, t => t.tonEst), tonTelat: sum(ts, t => t.tonTelat), sj: sj.length ? sj[Math.floor((sj.length - 1) / 2)] : null, sjTrips: sj.length,
      ember: EMBER.map(e => ({ ...e, ton: sum(w.filter(t => t.hariKirim! >= e.dari && t.hariKirim! < e.sampai), t => t.tonWaktu) })),
    };
  };
  const jw = new Map<string, Trip[]>();
  trips.filter(t => t.jalur).forEach(t => { const a = jw.get(t.jalur!) || []; a.push(t); jw.set(t.jalur!, a); });
  const waktu = { ...ringkasWaktu(trips), jalur: [...jw.entries()].map(([jalur, ts]) => ({ jalur, ...ringkasWaktu(ts) })).filter(j => j.tonWaktu > 0).sort((a, b) => b.tonWaktu - a.tonWaktu) };

  return {
    dos, ton, tonLengkap, real, kosong, tonKosong, realTon: perTon(real, tonLengkap), tripBerbiaya: trips.filter(t => t.biaya > 0).length, tripSemua: trips.length,
    pctOmzet: omzetDasar ? biayaOmzet / omzetDasar : null, omzetDasar,
    tagihTon: perTon(sum(dos.filter(d => d.tagih != null), d => d.tagih!), sum(dos.filter(d => d.tagih != null), d => d.ton)),
    tertutup: realTagih ? tagih / realTagih : null,
    tanggung: tagih - realTagih, tanggungTon: perTon(tagih - realTagih, tonTagih), doTagih: ditagih.length,
    belum: [...belum.entries()].map(([nama, x]) => ({ nama, ...x })).sort((a, b) => b.ton - a.ton),
    luar: [...luar.entries()].map(([nama, x]) => ({ nama, ...x })).sort((a, b) => b.ton - a.ton), tonLuar, gudang, tanpaOngkir, belumHitung,
    sumberTon, satuZak: {
      loco: perTon(sum(denganLoco, d => d.locoTon! * d.ton), sum(denganLoco, d => d.ton)),
      ongkir: perTon(tagih, tonTagih), truk: perTon(realTagih, tonTagih), ton: tonTagih,
    },
    truk, tipe: tipeRows, zona, transporter, perTransporter, ritaseBeda: { beda, total: totalR }, toko, cek: cek.slice(0, 5), rekap, waktu,
  };
}
/** Lama DO → kirim, dikelompokkan (hari; per ton muatan). */
const EMBER = [{ label: 'Hari yang sama', dari: -1e9, sampai: 0.5 }, { label: '1–2 hari', dari: 0.5, sampai: 2.5 }, { label: '3–7 hari', dari: 2.5, sampai: 7.5 },
  { label: '8–30 hari', dari: 7.5, sampai: 30.5 }, { label: 'Lebih dari 30 hari', dari: 30.5, sampai: 1e9 }];
/** Median berbobot ton: [nilai, ton][] */
function medianTon(xs: [number, number][]): number | null {
  const a = xs.filter(x => x[1] > 0).sort((p, q) => p[0] - q[0]);
  const total = a.reduce((s, x) => s + x[1], 0);
  if (!total) return null;
  let c = 0;
  for (const [v, w] of a) { c += w; if (c >= total / 2) return v; }
  return a[a.length - 1][0];
}

/* ---------------------------------------------------------------------------
   Komponen
--------------------------------------------------------------------------- */
function Kelengkapan({ v, periodeLabel, namaDist }: { v: Hasil; periodeLabel: string; namaDist: (kode: string) => string }) {
  if (!v.ton) return <div className="card text-soft text-[13px]">Tidak ada pengiriman semen pada filter ini.</div>;
  const daftarKosong = v.kosong.map(g => `${namaDist(g.dist)} ${bulanLabel(g.periode).replace(/^(\w{3})\w*/, '$1')}`);
  const ringkasKosong = daftarKosong.length > 6 ? `${daftarKosong.slice(0, 6).join(', ')}, dan ${fmt(daftarKosong.length - 6)} lainnya` : daftarKosong.join(', ');
  if (v.tonKosong >= v.ton * 0.999) {
    return (
      <div className="upl-note is-info" role="note">
        <svg viewBox="0 0 24 24" className="w-[18px] h-[18px] shrink-0 mt-px" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8v.1" /></svg>
        <div className="text-[13px] leading-relaxed">
          <b>ORDB019 {periodeLabel} belum berisi biaya sama sekali</b> ({ringkasKosong}): kolom Harga Ritase dan Total di laporan ERP bernilai 0 untuk semua perjalanan.
          Ini bukan tagihan transporter yang telat; ERP memang belum mencatat ongkos kirim untuk periode itu, jadi ongkos real, per ton, dan margin tidak bisa dihitung.
          Ongkos yang ditagih ke toko (dari J073) dan isi truk tetap dihitung.
        </div>
      </div>
    );
  }
  // muatan armada sendiri yang tanpa biaya tidak akan pernah lengkap di ERP: tidak ikut penyebut
  const p = v.tonLengkap / Math.max(v.ton - v.tonKosong - v.tonLuar, 1e-9);
  const luarTeks = v.luar.length > 0 && <> Armada sendiri, biaya di luar ERP (tidak dihitung): {v.luar.slice(0, 3).map((t, i) => <span key={t.nama}>{i ? ', ' : ''}{t.nama} {fmtTon(t.ton)} ton</span>)}.</>;
  if (p >= 0.97 && !v.kosong.length) return v.luar.length ? <div className="upl-note is-info text-[13px]" role="note"><div>{luarTeks}</div></div> : null;
  const top = v.belum.slice(0, 3);
  return (
    <div className={cx('upl-note', p < 0.8 ? 'is-warn' : 'is-info')} role="note">
      <svg viewBox="0 0 24 24" className="w-[18px] h-[18px] shrink-0 mt-px" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M12 3.5 21.5 20h-19L12 3.5Z" /><path d="M12 10v4.5M12 17.2v.1" /></svg>
      <div className="text-[13px] leading-relaxed">
        <b>Biaya baru lengkap untuk {fmtPct(p, 0)} muatan {periodeLabel}</b> ({fmtTon(v.tonLengkap)} dari {fmtTon(v.ton - v.tonKosong - v.tonLuar)} ton{v.tonKosong ? ' yang laporannya sudah berisi biaya' : ''}).
        {top.length > 0 && <> Perjalanan yang tagihannya belum masuk: {top.map((t, i) => <span key={t.nama}>{i ? ', ' : ''}{t.nama} {fmtTon(t.ton)} ton{t.ritase ? ` (${fmt(t.ritase)} sudah ada ritase)` : ''}</span>)}.</>}
        {luarTeks}
        {v.kosong.length > 0 && <> ORDB019 tanpa biaya sama sekali (Harga Ritase dan Total 0 di ERP): {ringkasKosong}, {fmtTon(v.tonKosong)} ton.</>}
        {' '}Angka per ton, omzet, dan margin di bawah hanya memakai DO yang biayanya sudah lengkap.
        {v.belum.length > 0 && (
          <details className="mt-2 group">
            <summary className="cursor-pointer text-[#0B6BCB] select-none">Tagihan belum masuk per transporter ({fmt(v.belum.length)})</summary>
            <div className="mt-2 border border-line rounded overflow-x-auto bg-surface text-ink">
              <table className="tbl-dense !min-w-0">
                <thead><tr><th>Transporter</th><th className="num">Perjalanan</th><th className="num">Ton</th><th className="num" title="Perjalanan yang Harga Ritase-nya sudah ada tapi Total masih 0">Sudah ada ritase</th><th>Bulan</th></tr></thead>
                <tbody>
                  {v.belum.map(t => (
                    <tr key={t.nama}>
                      <td className="text-[12.5px]">{t.nama}</td>
                      <td className="num font-mono">{fmt(t.trips)}</td>
                      <td className="num font-mono">{fmtTon(t.ton)}</td>
                      <td className="num font-mono">{t.ritase ? fmt(t.ritase) : '–'}</td>
                      <td className="text-[12px] whitespace-nowrap">{[...t.bulan].sort().map(b => `${MONTHS_FULL[Number(b.slice(5))].slice(0, 3)} ${b.slice(2, 4)}`).join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-faint text-[11.5px] mt-1.5">Transporter berstatus normal yang perjalanannya belum ada biaya di ORDB019: tagihannya perlu dikejar atau diinput. Armada sendiri dan truk toko tidak masuk daftar ini.</p>
          </details>
        )}
      </div>
    </div>
  );
}

/** Biaya dari rekap logistik: FOAD yang di ORDB019 biayanya 0 atau bulannya belum diunduh. */
function SumberRekap({ v }: { v: Hasil }) {
  const r = v.rekap;
  if (r.tonBiaya < 0.5 && r.tonTanpaOrdb < 0.5) return null;
  return (
    <div className="upl-note is-info mt-3" role="note">
      <svg viewBox="0 0 24 24" className="w-[18px] h-[18px] shrink-0 mt-px" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M4 5.5h16v13H4zM4 9.5h16M9 13.5h6" /></svg>
      <div className="text-[13px] leading-relaxed">
        <b>Biaya {fmtTon(r.tonBiaya)} ton ({fmtPct(r.tonBiaya / Math.max(r.tonSemua, 1e-9), 0)}) diambil dari rekap logistik</b>
        {' '}({fmt(r.trips)} perjalanan, {fmtIDRCompact(r.biaya)}), karena di ORDB019 biayanya masih 0 atau belum ada.
        {r.tonTanpaOrdb >= 0.5 && <> {fmtTon(r.tonTanpaOrdb)} ton tidak ada di ORDB019 sama sekali (bulannya belum diunduh), jadi muatannya juga dari rekap.</>}
        {' '}Biaya ORDB019 tetap didahulukan kalau ada.
      </div>
    </div>
  );
}

/** Waktu kirim dari rekap logistik: DO → kirim, lewat estimasi, SJ kembali. */
function WaktuKirim({ v }: { v: Hasil }) {
  const w = v.waktu;
  if (w.tonWaktu < 0.5) return null;
  const maks = Math.max(...w.ember.map(e => e.ton), 1e-9);
  return (
    <section className="card mt-4">
      <div className="flex items-baseline justify-between flex-wrap gap-2">
        <div className="card-title !mb-0">Waktu kirim <span className="text-faint font-normal">· dari rekap logistik, {fmtTon(w.tonWaktu)} ton</span></div>
      </div>
      <div className="grid gap-6 mt-3 grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] max-[880px]:grid-cols-1">
        <div className="grid grid-cols-3 gap-3 max-[520px]:grid-cols-1">
          <div>
            <div className="text-faint text-[12px]">DO sampai kirim</div>
            <div className="font-mono text-[22px] text-ink">{w.median == null ? '–' : fmt(w.median)} <span className="text-[13px] text-soft">hari</span></div>
            <div className="text-faint text-[11.5px]">median per ton · rata-rata {w.hari == null ? '–' : fmt(w.hari, 1)} hari</div>
          </div>
          <div>
            <div className="text-faint text-[12px]">Lewat estimasi kirim</div>
            <div className={cx('font-mono text-[22px]', w.tonEst && w.tonTelat / w.tonEst > 0.1 ? 'text-red' : 'text-ink')}>{w.tonEst ? fmtPct(w.tonTelat / w.tonEst, 1) : '–'}</div>
            <div className="text-faint text-[11.5px]">{fmtTon(w.tonTelat)} ton dikirim setelah Est. Delv. Date</div>
          </div>
          <div>
            <div className="text-faint text-[12px]">SJ kembali ke DO planner</div>
            <div className="font-mono text-[22px] text-ink">{w.sj == null ? '–' : fmt(w.sj)} <span className="text-[13px] text-soft">hari</span></div>
            <div className="text-faint text-[11.5px]">median, {fmt(w.sjTrips)} perjalanan</div>
          </div>
        </div>
        <div>
          <div className="text-faint text-[12px] mb-1.5">Ton menurut lama DO sampai kirim</div>
          <div className="flex flex-col gap-1.5">
            {w.ember.map(e => (
              <div key={e.label} className="grid grid-cols-[120px_minmax(0,1fr)_88px] items-center gap-2 text-[12.5px]">
                <span className="text-soft">{e.label}</span>
                <span className="h-2.5 rounded-sm bg-[#EEF1F4] overflow-hidden" aria-hidden="true"><span className="block h-full rounded-sm" style={{ width: `${e.ton / maks * 100}%`, background: COLORS.blue }} /></span>
                <span className="num font-mono text-right">{fmtTon(e.ton)} t · {fmtPct(e.ton / w.tonWaktu, 0)}</span>
              </div>
            ))}
          </div>
          {w.jalur.length > 1 && (
            <div className="border border-line rounded overflow-x-auto mt-3">
              <table className="!min-w-0 tbl-dense">
                <thead><tr><th>Jalur</th><th className="num">Ton</th><th className="num">DO → kirim (median)</th><th className="num">Lewat estimasi</th></tr></thead>
                <tbody>
                  {w.jalur.map(j => (
                    <tr key={j.jalur}>
                      <td className="text-[12.5px]">{JALUR_LABEL[j.jalur] || j.jalur}</td>
                      <td className="num font-mono">{fmtTon(j.tonWaktu)}</td>
                      <td className="num font-mono">{j.median == null ? '–' : `${fmt(j.median)} hari`}</td>
                      <td className="num font-mono">{j.tonEst ? fmtPct(j.tonTelat / j.tonEst, 1) : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      <p className="text-faint text-[11.5px] mt-3">DO sampai kirim = tanggal DO toko sampai tanggal kirim (SJ); DO yang lama biasanya pesanan toko yang diambil bertahap, bukan truk yang telat. Lewat estimasi = dikirim setelah Est. Delv. Date di rekap.</p>
    </section>
  );
}

/** DO kirim yang ongkir tokonya belum bisa dihitung: tidak ikut margin (bukan dianggap 0). */
function BelumHitung({ v }: { v: Hasil }) {
  const b = v.belumHitung;
  if (b.ton < 0.5) return null;
  const pct = b.ton / Math.max(v.ton, 1e-9);
  return (
    <div className={cx('upl-note mt-3', pct > 0.2 ? 'is-warn' : 'is-info')} role="note">
      <svg viewBox="0 0 24 24" className="w-[18px] h-[18px] shrink-0 mt-px" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8v.1" /></svg>
      <div className="text-[13px] leading-relaxed">
        <b>Ongkir dari toko belum bisa dihitung untuk {fmtTon(b.ton)} ton ({fmtPct(pct, 0)})</b>
        {b.zona.length > 0 && <>, terutama {b.zona.slice(0, 4).map(z => `${z.nama} ${fmtTon(z.ton)} t`).join(', ')}</>}.
        {' '}Kolom Delivery di J073 kosong, padahal ongkirnya biasanya sudah ada di harga DO, dan tarif resmi untuk tipe kirim dan zona itu belum tersimpan.
        DO ini <b>tidak ikut</b> margin (tidak dianggap ongkir 0). Supaya terhitung: di Nazam Auto Task jalankan "Baca ulang harga sejak 1 Januari" (tarif per zona),
        lalu "Upload ulang salinan J073". Kalau masih tersisa, kode tipe kirimnya belum dipasangkan di harga_tipe_map.
      </div>
    </div>
  );
}

/** Penjelasan singkat cara membaca halaman (bisa dibuka-tutup). */
function CaraBaca() {
  return (
    <details className="mt-3 max-w-[820px] text-[13px] text-soft group">
      <summary className="cursor-pointer text-[#0B6BCB] select-none list-none inline-flex items-center gap-1.5">
        <span aria-hidden="true" className="inline-block text-[10px] transition-transform group-open:rotate-90">▶</span> Cara baca halaman ini
      </summary>
      <div className="card mt-2 !py-3.5 leading-relaxed">
        <p>Contoh satu zak semen 50 kg di bulan yang sama:</p>
        <ul className="mt-1.5 ml-4 list-disc">
          <li>Toko yang <b>ambil sendiri</b> di gudang bayar <b>69.950</b>. Ini harga semen saja (Loco).</li>
          <li>Toko yang <b>dikirim</b> bayar <b>71.350</b> (Product Price J073). Selisih <b>1.400</b> itu <b>ongkir yang dibayar toko</b>, sudah termasuk di harga DO.
            Di J073 kadang ditulis rinciannya (Delivery Price 1.950 − Delivery Discount 550 + Handling Cost bongkar), kadang kosong; kalau kosong, halaman ini memakai tarif resmi ERP untuk zona itu (Transport + Subsidi + Handling).</li>
          <li>Diskon / promo / cash back toko <b>tidak</b> mengurangi ongkir: itu potongan harga semen, toko yang ambil sendiri juga dapat.</li>
          <li>Distributor membayar truk (ORDB019), misalnya <b>2.960</b> per zak.</li>
          <li><b>Margin</b> = ongkir dibayar toko − bayar truk = 1.400 − 2.960 = <b className="text-red">−1.560</b> per zak: rugi, selisihnya ditanggung distributor.
            Kalau toko membayar ongkir 3.400 dan truk 2.974, margin <b className="text-green">+426</b>: untung.</li>
        </ul>
        <p className="mt-1.5">Bayar truk per zak = bayar truk per kg x berat zak (40 / 50 kg), karena truk dibayar per muatan. Ongkir dibayar toko per zak diambil dari harga kirim per baris DO per kemasan. Angkutan dari pelabuhan / terminal ke gudang distributor
          (baris ORDB019 tanpa No DO) ditampilkan terpisah dan tidak ikut dihitung.</p>
      </div>
    </details>
  );
}

/** Kartu "satu zak": harga ambil sendiri + ongkir dibayar toko, dibanding bayar ke truk. */
/** Per kemasan sebenarnya: zak 40 kg dan 50 kg punya ongkir per zak sendiri (dari harga kirim per baris DO). */
function PerKemasan({ rows, tipe, trukTon, zakReal }: { rows: Row[]; tipe: string; trukTon: number | null; zakReal: Map<number, ZakX> | null }) {
  const per = new Map<number, { zak: number; ton: number; biaya: number; tagih: number; zakTagih: number; zakRinci: number; dos: number }>();
  rows.filter(r => tipe === 'all' || String(r.tipe_kirim) === tipe).forEach(r => {
    const kg = Number(r.kemasan_kg);
    const x = per.get(kg) || { zak: 0, ton: 0, biaya: 0, tagih: 0, zakTagih: 0, zakRinci: 0, dos: 0 };
    x.zak += n(r.zak); x.ton += n(r.ton); x.biaya += n(r.biaya); x.tagih += n(r.tagih); x.zakTagih += n(r.zak_tagih); x.zakRinci += n(r.zak_rincian); x.dos += n(r.jumlah_do);
    per.set(kg, x);
  });
  const baris = [...per.entries()].filter(([, x]) => x.zak >= 1).sort((a, b) => b[0] - a[0]);
  if (!baris.length) return null;
  return (
    <section className="card mt-4">
      <div className="card-title">Per kemasan <span className="text-faint font-normal">· rupiah per zak sebenarnya, bukan ton dikali 0,04 / 0,05</span></div>
      <div className="overflow-x-auto">
        <table className="tbl-dense !min-w-[640px]">
          <thead><tr>
            <th>Kemasan</th><th className="num">Zak</th><th className="num">Ton</th><th className="num">Ongkir dibayar toko /zak</th>
            <th className="num">Bayar truk /zak</th><th className="num">Margin /zak</th><th className="num">Ongkir dari harga per baris</th>
          </tr></thead>
          <tbody>
            {baris.map(([kg, x]) => {
              // bayar truk per zak: dari DO yang biayanya lengkap (sama dengan kartu di atas), per kg x berat zak
              // bayar truk per zak sungguhan (ongkos baris ORDB019 zak itu); kalau belum ada: per kg x berat zak
              const tagih = x.zakTagih > 0 ? x.tagih / x.zakTagih : null, truk = trukPerZak(zakReal?.get(kg)) ?? (trukTon != null ? trukTon * kg / 1000 : null);
              const m = tagih != null && truk != null ? tagih - truk : null;
              return (
                <tr key={kg}>
                  <td className="font-medium">Zak {kg} kg</td>
                  <td className="num font-mono">{fmt(x.zak)}</td>
                  <td className="num font-mono">{fmtTon(x.ton)}</td>
                  <td className="num font-mono">{tagih == null ? '–' : fmt(tagih)}</td>
                  <td className="num font-mono">{truk == null ? '–' : fmt(truk)}</td>
                  <td className={cx('num font-mono', m != null && warnaMargin(m))}>{m == null ? '–' : (m > 0 ? '+' : '') + fmt(m)}</td>
                  <td className="num font-mono text-soft">{x.zak > 0 ? fmtPct(x.zakRinci / x.zak, 0) : '–'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-faint text-[12px] mt-2">Ongkir dibayar toko: harga kirim per zak di baris DO (J073); DO tanpa rincian memakai ongkir DO dibagi menurut berat. Bayar truk per zak: Total baris ORDB019 untuk zak itu ÷ Qty-nya (zak 40 kg dan 50 kg sendiri-sendiri); perjalanan yang ongkosnya hanya satu angka dibagi menurut berat.</p>
    </section>
  );
}

function SatuZak({ v, S }: { v: Hasil; S: Satuan }) {
  const z = v.satuZak;
  if (z.ongkir == null || z.truk == null) return null;
  const m = z.ongkir - z.truk;   // margin: plus = untung
  const baris = (label: ReactNode, val: number | null, opts: { tanda?: string; tebal?: boolean; warna?: string; sub?: ReactNode } = {}) => (
    <div className={cx('flex items-baseline justify-between gap-4 py-1.5', opts.tebal && 'border-t border-line mt-1 pt-2.5')}>
      <div className="min-w-0"><div className={cx('text-[13.5px]', opts.tebal ? 'text-ink font-semibold' : 'text-soft')}>{label}</div>{opts.sub && <div className="text-faint text-[11.5px]">{opts.sub}</div>}</div>
      <div className={cx('font-mono text-[15px] whitespace-nowrap', opts.tebal && 'font-semibold', opts.warna)}>{opts.tanda}{val == null ? '–' : fmt(val * S.f)}</div>
    </div>
  );
  const total = [...v.sumberTon.values()].reduce((a, b) => a + b, 0) || 1;
  const pecah = ['rincian', 'tarif', 'harga', 'lg', 'kosong'].filter(k => v.sumberTon.get(k)).map(k => `${SUMBER[k]} ${fmtPct((v.sumberTon.get(k) || 0) / total, 0)}`);
  return (
    <section className="card mt-4 grid gap-6 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] max-[880px]:grid-cols-1">
      <div>
        <div className="card-title">Hitungan rata-rata {S.kata}</div>
        {z.loco != null && baris('Harga ambil sendiri (Loco, sebelum diskon)', z.loco)}
        {baris('Ongkir dibayar toko', z.ongkir, { tanda: z.loco != null ? '+ ' : '', sub: 'sudah termasuk di harga DO' })}
        {z.loco != null && baris('Harga sampai toko', z.loco + z.ongkir, { tebal: true })}
        <div className="h-3" />
        {baris('Ongkir dibayar toko (uang masuk)', z.ongkir)}
        {baris('Bayar ke truk (uang keluar, ORDB019)', z.truk, { tanda: '− ' })}
        {baris(m > 0 ? 'Margin: untung' : m < 0 ? 'Margin: rugi (ditanggung distributor)' : 'Margin: impas', m, { tebal: true, tanda: m > 0 ? '+' : '', warna: m > 0 ? 'text-green' : m < 0 ? 'text-red' : undefined })}
      </div>
      <div className="text-[13px] text-soft leading-relaxed self-center">
        <p>
          {m >= 0
            ? <>Untuk setiap {S.kata.replace('per ', '')}, toko membayar ongkir {fmt(z.ongkir * S.f)} dan distributor membayar truk {fmt(z.truk * S.f)}: untung <b className="text-green">{fmt(m * S.f)}</b>.</>
            : <>Untuk setiap {S.kata.replace('per ', '')}, distributor menombok <b className="text-red">{fmt(-m * S.f)}</b>: bayar ke truk {fmt(z.truk * S.f)}, sedangkan toko hanya membayar ongkir {fmt(z.ongkir * S.f)}.</>}
        </p>
        <p className="mt-2 text-faint text-[12px]">Dari DO yang biaya truknya lengkap ({fmtTon(z.ton)} ton). Ongkir dibayar toko diambil dari: {pecah.join(' · ') || '–'}.</p>
      </div>
    </section>
  );
}

/** Angkutan ke gudang (baris ORDB019 tanpa No DO): bukan pengiriman ke toko. */
function Gudang({ g, S }: { g: Hasil['gudang']; S: Satuan }) {
  return (
    <section className="card mt-4">
      <div className="flex items-baseline justify-between flex-wrap gap-2">
        <div className="card-title !mb-0">Angkutan ke gudang <span className="text-faint font-normal">· tidak ikut hitungan ongkos ke toko</span></div>
        <div className="text-[13px] text-soft">
          <b className="text-ink font-mono">{fmtTon(g.ton)}</b> ton · {fmt(g.trips)} perjalanan · biaya <b className="text-ink">{fmtIDRCompact(g.biaya)}</b>
          {g.tonBiaya > 0 && <> · {fmt(g.biayaAda / g.tonBiaya * S.f)} {S.kata}</>}
        </div>
      </div>
      <p className="text-faint text-[12px] mt-1">Baris ORDB019 tanpa No DO: angkutan dari pelabuhan / terminal ke gudang distributor atau antar gudang.</p>
      <div className="flex flex-wrap gap-2 mt-2.5">
        {g.tujuan.slice(0, 8).map(t => (
          <span key={t.nama} className="badge neutral !text-[12px]">{t.nama} · {fmtTon(t.ton)} t{t.biaya ? ` · ${fmtIDRCompact(t.biaya)}` : ' · tanpa biaya'}</span>
        ))}
      </div>
    </section>
  );
}

/** Toko yang dikirim tapi tidak membayar ongkir (subsidi tersembunyi). */
function TanpaOngkir({ v }: { v: Hasil }) {
  const [semua, setSemua] = useState(false);
  if (!v.tanpaOngkir.length) return null;
  const tampil = semua ? v.tanpaOngkir : v.tanpaOngkir.slice(0, 10);
  const ton = v.tanpaOngkir.reduce((a, t) => a + t.ton, 0), biaya = v.tanpaOngkir.reduce((a, t) => a + t.biaya, 0);
  return (
    <>
      <div className="flex items-end justify-between flex-wrap gap-2.5 mt-[38px] mb-3.5">
        <h2 className="section-title !m-0">Dikirim tanpa ongkir <span className="n">{fmt(v.tanpaOngkir.length)} toko · {fmtTon(ton)} ton · bayar truk {fmtIDRCompact(biaya)}</span></h2>
      </div>
      <p className="text-soft text-[12.5px] -mt-2 mb-3 max-w-[900px]">
        DO kirim yang tokonya tidak membayar ongkir: kolom Delivery di J073 bernilai 0 atau habis oleh potongan, tarif resmi zonanya 0, atau harga DO tidak di atas harga Loco.
        DO yang ongkirnya belum bisa dihitung tidak masuk daftar ini (lihat catatan di atas).
      </p>
      <TableWrap>
        <table>
          <caption className="sr-only">Toko yang dikirim tanpa ongkir</caption>
          <thead><tr><Th>Toko</Th><Th>Zona</Th><Th num>DO</Th><Th num>Ton</Th><Th num>Bayar truk</Th><Th>Keterangan</Th></tr></thead>
          <tbody>
            {tampil.map(t => (
              <tr key={t.cust || t.toko}>
                <td>{t.toko || t.cust}{t.cust && !t.toko.includes(t.cust) && <span className="block text-faint text-[11.5px] font-mono">{t.cust}</span>}</td>
                <td className="text-[12.5px]">{t.zona}</td>
                <td className="num font-mono">{fmt(t.jumlahDo)}</td>
                <td className="num font-mono">{fmtTon(t.ton)}</td>
                <td className="num font-mono">{t.biaya ? fmtIDR(t.biaya) : '–'}</td>
                <td className="text-[12.5px]">{t.belumDicek >= t.ton - 0.01 ? <span className="text-faint">belum bisa dicek</span> : t.belumDicek > 0 ? 'sebagian belum bisa dicek' : 'tanpa ongkir'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {v.tanpaOngkir.length > 10 && (
        <button type="button" className="btn btn-sm mt-3" onClick={() => setSemua(s => !s)}>{semua ? 'Tampilkan 10 teratas' : `Tampilkan semua ${fmt(v.tanpaOngkir.length)} toko`}</button>
      )}
    </>
  );
}

function Tutup({ pct, adaTagih }: { pct: number | null; adaTagih: boolean }) {
  if (pct == null) return <div className="kpi-delta">{adaTagih ? 'rata-rata DO yang terkirim; belum bisa dibanding ongkos real' : 'butuh J073 dengan kolom pengiriman'}</div>;
  const w = Math.max(0, Math.min(1, pct));
  return (
    <div className="mt-2">
      <div className="h-1.5 rounded-full bg-[#E9ECF0] overflow-hidden" aria-hidden="true"><div className="h-full rounded-full" style={{ width: `${w * 100}%`, background: COLORS.accent }} /></div>
      <div className="kpi-delta mt-1"><b className="text-ink">{fmtPct(pct, 0)}</b> ongkos real yang tertutup tagihan</div>
    </div>
  );
}

function BarList({ rows, sideTitle }: { rows: { key: string; label: string; sub: string; value: number; side: string; sideTone?: 'warn' }[]; sideTitle: string }) {
  if (!rows.length) return <p className="text-faint text-[13px]">Belum ada perjalanan dengan biaya.</p>;
  const max = Math.max(...rows.map(r => r.value));
  return (
    <div>
      <div className="flex justify-end text-[11.5px] text-faint mb-1.5 pr-0.5">{sideTitle}</div>
      <ul className="list-none p-0 m-0 flex flex-col gap-2.5">
        {rows.map(r => (
          <li key={r.key} className="grid grid-cols-[minmax(0,150px)_minmax(0,1fr)_48px] items-center gap-3 max-[560px]:grid-cols-[minmax(0,110px)_minmax(0,1fr)_42px]">
            <div className="min-w-0"><div className="text-[13px] text-ink truncate">{r.label}</div><div className="text-[11px] text-faint truncate">{r.sub}</div></div>
            <div className="flex items-center gap-2 min-w-0">
              <div className="h-3 rounded-sm" style={{ width: `${Math.max(4, (r.value / max) * 100)}%`, background: COLORS.blue }} aria-hidden="true" />
              <span className="font-mono text-[12.5px] text-ink whitespace-nowrap">{fmtIDR(r.value)}</span>
            </div>
            <div className={cx('text-right font-mono text-[12.5px]', r.sideTone === 'warn' ? 'text-amber font-semibold' : 'text-soft')}>{r.side}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TipeBars({ rows, f, unit = 'ton' }: { rows: Hasil['tipe']; f: number; unit?: string }) {
  if (!rows.length) return <p className="text-faint text-[13px]">Butuh J073 dengan kolom pengiriman untuk DO pada periode ini.</p>;
  const max = Math.max(...rows.map(r => Math.max(r.biaya, r.tagih) / r.ton * f));
  return (
    <ul className="list-none p-0 m-0 flex flex-col gap-3.5">
      {rows.map(r => {
        const real = r.biaya / r.ton * f, tg = r.tagih / r.ton * f;
        return (
          <li key={r.tipe}>
            <div className="text-[13px] text-ink mb-1">{tipeLabel(r.tipe)} <span className="text-faint text-[11.5px]">· {unit === 'ton' ? fmtTon(r.ton) : fmt(r.ton)} {unit}</span></div>
            {[[real, COLORS.blue, 'Bayar truk'], [tg, COLORS.sub, 'Dibayar toko']].map(([val, c, l]) => (
              <div key={String(l)} className="flex items-center gap-2 mb-0.5">
                <div className="h-2.5 rounded-sm" style={{ width: `${Math.max(Number(val) > 0 ? 2 : 0, (Number(val) / max) * 80)}%`, background: String(c) }} aria-hidden="true" />
                <span className="font-mono text-[12px] text-soft whitespace-nowrap">{l} {fmt(val)}{l === 'Dibayar toko' && r.tipe === 'LG' && Number(val) === 0 ? ' · seharusnya tanpa kirim' : ''}</span>
              </div>
            ))}
          </li>
        );
      })}
    </ul>
  );
}

function Tren({ info, S }: { info: Row[]; S: Satuan }) {
  const t = useMemo(() => {
    const m = new Map<string, { biaya: number; ton: number; tonAll: number; real: number; tonReal: number; tagih: number; tonTagih: number }>();
    let adaLengkap = false;
    info.forEach(r => {
      const k = String(r.periode).slice(0, 7);
      const x = m.get(k) || { biaya: 0, ton: 0, tonAll: 0, real: 0, tonReal: 0, tagih: 0, tonTagih: 0 };
      x.biaya += n(r.biaya); x.ton += n(r.ton_berbiaya); x.tonAll += n(r.ton);
      if (r.ton_lengkap != null) adaLengkap = true;
      x.real += n(r.real_lengkap); x.tonReal += n(r.ton_lengkap); x.tagih += n(r.tagih_lengkap); x.tonTagih += n(r.ton_tagih);
      m.set(k, x);
    });
    const keys = [...m.keys()].sort().slice(-24);
    const g = (k: string) => m.get(k)!;
    return {
      keys, adaLengkap,
      rp: keys.map(k => (adaLengkap ? (g(k).tonReal ? Math.round(g(k).real / g(k).tonReal * S.f) : null) : g(k).ton ? Math.round(g(k).biaya / g(k).ton * S.f) : null)),
      tagih: keys.map(k => (g(k).tonTagih ? Math.round(g(k).tagih / g(k).tonTagih * S.f) : null)),
      cov: keys.map(k => (g(k).tonAll ? g(k).ton / g(k).tonAll : 0)),
    };
  }, [info, S.f]);
  if (t.keys.length < 2) return null;
  const labels = t.keys.map(k => `${MONTHS_FULL[Number(k.slice(5))].slice(0, 3)} ${k.slice(2, 4)}`);
  // mode zak: ongkir dibayar toko per bulan tidak dari rincian per kemasan, jadi hanya garis bayar truk
  const duaGaris = !S.kg && t.adaLengkap && t.tagih.some(x => x != null);
  const ds: any[] = [{ label: 'Bayar truk', data: t.rp, borderColor: COLORS.accent, backgroundColor: t.cov.map(c => (c < 0.8 ? '#fff' : COLORS.accent)),
    pointBorderColor: COLORS.accent, pointRadius: 3.5, borderWidth: 2.2, tension: 0.25, spanGaps: true }];
  if (duaGaris) ds.push({ label: 'Ongkir dibayar toko', data: t.tagih, borderColor: COLORS.green, backgroundColor: COLORS.green, pointRadius: 3, borderWidth: 2, borderDash: [5, 4], tension: 0.25, spanGaps: true });
  return (
    <Card title={duaGaris ? `Bayar truk vs ongkir dibayar toko, ${S.kata} per bulan` : `Ongkos real ${S.kata} per bulan`} className="mt-4">
      <p className="text-faint text-[12px] -mt-1 mb-2">
        {duaGaris ? 'Dari DO yang biaya truknya lengkap. Garis hijau di atas garis biru = untung, di bawah = rugi (ditanggung distributor). ' : 'Perjalanan yang sudah ada biayanya. '}
        Bulan dengan biaya belum lengkap (di bawah 80% muatan) diberi titik kosong.
      </p>
      {duaGaris && (
        <div className="flex gap-4 text-[12px] text-soft mb-1.5">
          <span className="inline-flex items-center gap-1.5"><span className="inline-block w-4 h-[3px] rounded" style={{ background: COLORS.accent }} />Bayar truk</span>
          <span className="inline-flex items-center gap-1.5"><span className="inline-block w-4 border-t-2 border-dashed" style={{ borderColor: COLORS.green }} />Ongkir dibayar toko</span>
        </div>
      )}
      <ChartBox className="!h-[230px]" label={`Ongkos ${S.kata}, ${labels[0]} sampai ${labels[labels.length - 1]}`} deps={[t.keys.join('|'), t.rp.join('|'), t.tagih.join('|')]}
        build={() => ({
          type: 'line',
          data: { labels, datasets: ds },
          options: {
            responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
            scales: { y: { beginAtZero: true, grid: { color: COLORS.line }, border: { display: false }, ticks: { callback: (x: any) => fmt(x) } }, x: { grid: { display: false } } },
            plugins: {
              legend: { display: false },
              tooltip: { callbacks: {
                label: (c: any) => ` ${c.dataset.label}: Rp${fmt(c.parsed.y)}${S.lbl}`,
                footer: (items: any[]) => {
                  const i = items[0]?.dataIndex; if (i == null) return '';
                  const r = t.rp[i], g = t.tagih[i];
                  const out = [`Biaya lengkap ${fmtPct(t.cov[i], 0)} muatan`];
                  if (duaGaris && r != null && g != null) out.unshift(`Margin: ${g - r > 0 ? '+' : ''}${fmt(g - r)}${S.lbl} (${g - r > 0 ? 'untung' : g - r < 0 ? 'rugi' : 'impas'})`);
                  return out;
                },
              } },
            },
          },
        } as ChartConfiguration)} />
    </Card>
  );
}

const URUT_TOKO = [{ value: 'tanggung', label: 'Margin (paling rugi dulu)' }, { value: 'pct', label: 'Ongkos % omzet' }, { value: 'rpton', label: 'Ongkos per satuan' }, { value: 'ton', label: 'Ton' }];
function TokoTable({ v, S }: { v: Hasil; S: Satuan }) {
  const [urut, setUrut] = useState('tanggung');
  const [semua, setSemua] = useState(false);
  const rows = useMemo(() => {
    const val = (t: Hasil['toko'][number]) => (urut === 'tanggung' ? (t.adaTagih ? -t.tanggung : -Infinity) : urut === 'pct' ? (t.omzet ? t.biayaOmzet / t.omzet : -1) : urut === 'rpton' ? t.biaya / t.ton : t.ton);
    return [...v.toko].sort((a, b) => val(b) - val(a));
  }, [v.toko, urut]);
  const tampil = semua ? rows : rows.slice(0, 15);
  return (
    <>
      <div className="flex items-end justify-between flex-wrap gap-2.5 mt-[38px] mb-3.5">
        <h2 className="section-title !m-0">Ongkos per toko <span className="n">{fmt(v.toko.length)} toko</span></h2>
        <Select label="Urutkan" value={urut} onChange={e => setUrut(e.target.value)} options={URUT_TOKO} />
      </div>
      <TableWrap>
        <table>
          <caption className="sr-only">Ongkos kirim per toko</caption>
          <thead>
            <tr><Th>Toko</Th><Th>Zona</Th><Th num>DO</Th><Th num>Ton</Th><Th num>Bayar truk {S.lbl}</Th><Th num>Ongkir dibayar toko</Th><Th num>Margin</Th><Th num>% omzet</Th></tr>
          </thead>
          <tbody>
            {!rows.length && <tr><td colSpan={8} className="!text-center !text-faint !p-5">Belum ada DO dengan biaya lengkap pada filter ini.</td></tr>}
            {tampil.map(t => (
              <tr key={t.cust || t.toko}>
                <td>{t.toko || t.cust}{t.cust && !t.toko.includes(t.cust) && <span className="block text-faint text-[11.5px] font-mono">{t.cust}</span>}</td>
                <td className="text-[12.5px]">{t.zona}</td>
                <td className="num font-mono">{fmt(t.jumlahDo)}</td>
                <td className="num font-mono">{fmtTon(t.ton)}</td>
                <td className="num font-mono">{fmtRpTon(perTon(t.biaya * S.f, t.ton))}</td>
                <td className="num font-mono">{t.adaTagih ? (t.tagih ? fmtIDR(t.tagih) : '0') : '–'}</td>
                <td className="num font-mono">{t.adaTagih ? <Margin v={t.tanggung} /> : '–'}</td>
                <td className="num font-mono">{t.omzet ? fmtPct(t.biayaOmzet / t.omzet) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {rows.length > 15 && (
        <button type="button" className="btn btn-sm mt-3" onClick={() => setSemua(s => !s)}>{semua ? 'Tampilkan 15 teratas' : `Tampilkan semua ${fmt(rows.length)} toko`}</button>
      )}
    </>
  );
}

/* ============================================================================
   Per perjalanan (49_ongkos_perjalanan.sql): ongkir yang dibayar semua toko di satu truk vs yang dibayar ke transporter untuk truk itu.
   Tidak ada pembagian ongkos ke zak: dua-duanya rupiah per truk. Dibandingkan hanya perjalanan yang biaya truknya sudah ada dan
   ongkir semua DO-nya bisa dihitung.
============================================================================ */
function PerPerjalanan({ rows, trans, segmen }: { rows: Row[] | null; trans: string; segmen: string }) {
  const [lihat, setLihat] = useState<'zona' | 'transporter' | 'truk'>('zona');
  const v = useMemo(() => {
    if (!rows) return null;
    const semua = rows.map(r => ({
      foad: String(r.foad), tgl: r.kirim_date ? String(r.kirim_date).slice(0, 10) : '', transporter: namaTransporter(r.transporter), truk: namaTruk(r.truk),
      zona: judul(r.zona) || 'Tanpa zona', segmen: String(r.segmen || '').toUpperCase(), status: String(r.status_transporter || 'normal'),
      ton: n(r.ton), non: n(r.ton_non_semen), campur: bool(r.campur), kap: r.truk_max_ton == null ? kapasitasTruk(String(r.truk || '')) : n(r.truk_max_ton),
      biaya: n(r.biaya), tagih: r.tagih == null ? null : n(r.tagih), tanpa: n(r.ton_tanpa_tagih), doN: n(r.jumlah_do), toko: n(r.toko), zak: n(r.zak),
    })).filter(t => (trans === 'all' || t.transporter === trans) && (segmen === 'all' || t.segmen === segmen));
    const banding = semua.filter(t => t.biaya > 0 && t.tagih != null && t.tanpa < 0.05 && t.status !== 'truk_toko');
    const isi = (t: typeof semua[number]) => (t.kap && t.kap > 0 ? (t.ton + t.non) / t.kap : null);
    const kunci = (t: typeof semua[number]) => (lihat === 'zona' ? t.zona : lihat === 'transporter' ? t.transporter : t.truk || 'Tanpa tipe');
    const g = new Map<string, { nama: string; n: number; rugi: number; biaya: number; tagih: number; isiS: number; isiN: number; rugiIsiKurang: number }>();
    banding.forEach(t => {
      const x = g.get(kunci(t)) || { nama: kunci(t), n: 0, rugi: 0, biaya: 0, tagih: 0, isiS: 0, isiN: 0, rugiIsiKurang: 0 };
      const m = t.tagih! - t.biaya, i = isi(t);
      x.n++; x.biaya += t.biaya; x.tagih += t.tagih!; if (m < 0) { x.rugi++; if (i != null && i < 0.8) x.rugiIsiKurang++; }
      if (i != null) { x.isiS += i; x.isiN++; }
      g.set(x.nama, x);
    });
    const rugi = banding.filter(t => t.tagih! < t.biaya);
    return {
      total: semua.length, banding, rugi,
      margin: banding.reduce((a, t) => a + t.tagih! - t.biaya, 0),
      rugiIsiKurang: rugi.filter(t => { const i = isi(t); return i != null && i < 0.8; }).length,
      grup: [...g.values()].sort((a, b) => (a.tagih - a.biaya) - (b.tagih - b.biaya)),
      terburuk: [...rugi].sort((a, b) => (a.tagih! - a.biaya) - (b.tagih! - b.biaya)).slice(0, 25).map(t => ({ ...t, isi: isi(t) })),
    };
  }, [rows, trans, segmen, lihat]);
  if (rows == null) return (
    <section className="card mt-4"><div className="card-title">Per perjalanan</div>
      <p className="text-soft text-[13px]">Jalankan 49_ongkos_perjalanan.sql di SSMS untuk membandingkan ongkir dari toko dengan bayar truk per perjalanan.</p></section>
  );
  if (!v || !v.banding.length) return null;
  return (
    <section className="card mt-4">
      <div className="card-title">Per perjalanan: ongkir dari semua toko di truk vs bayar truk <span className="text-faint font-normal">· tanpa membagi ongkos ke zak</span></div>
      <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(170px,1fr))] mb-3">
        <div className="kartu-angka"><div className="text-[12px] text-soft">Perjalanan dibandingkan</div><div className="text-[22px] font-semibold">{fmt(v.banding.length)}</div>
          <div className="text-[11.5px] text-faint">dari {fmt(v.total)} perjalanan ke toko; sisanya biaya truk atau ongkir DO belum lengkap</div></div>
        <div className="kartu-angka"><div className="text-[12px] text-soft">Perjalanan rugi</div><div className={cx('text-[22px] font-semibold', v.rugi.length > 0 && 'text-red')}>{fmt(v.rugi.length)}</div>
          <div className="text-[11.5px] text-faint">{fmtPct(v.rugi.length / v.banding.length, 0)} perjalanan: bayar truk lebih besar dari ongkir semua tokonya</div></div>
        <div className="kartu-angka"><div className="text-[12px] text-soft">Margin semua perjalanan</div><div className="text-[22px] font-semibold"><Margin v={v.margin} compact /></div>
          <div className="text-[11.5px] text-faint">rata-rata <Margin v={v.margin / v.banding.length} /> per perjalanan</div></div>
        <div className="kartu-angka"><div className="text-[12px] text-soft">Rugi dengan isi truk &lt; 80%</div><div className="text-[22px] font-semibold">{fmt(v.rugiIsiKurang)}</div>
          <div className="text-[11.5px] text-faint">dari {fmt(v.rugi.length)} perjalanan rugi; isi = berat muatan (semen + non-semen) ÷ kapasitas truk</div></div>
      </div>
      <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
        <div className="text-[13px] font-semibold">Ringkasan per {lihat === 'zona' ? 'zona' : lihat === 'transporter' ? 'transporter' : 'tipe truk'}</div>
        <div className="flex gap-1" role="group" aria-label="Kelompokkan perjalanan">
          {(['zona', 'transporter', 'truk'] as const).map(k => (
            <button key={k} type="button" className={cx('btn btn-sm', lihat === k && 'btn-primary')} aria-pressed={lihat === k} onClick={() => setLihat(k)}>{k === 'zona' ? 'Zona' : k === 'transporter' ? 'Transporter' : 'Tipe truk'}</button>
          ))}
        </div>
      </div>
      <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
        <table className="tbl-dense !min-w-[820px]">
          <thead><tr>
            <th>{lihat === 'zona' ? 'Zona' : lihat === 'transporter' ? 'Transporter' : 'Tipe truk'}</th><th className="num">Perjalanan</th><th className="num">Rugi</th>
            <th className="num">Rata-rata isi</th><th className="num">Bayar truk / perjalanan</th><th className="num">Ongkir toko / perjalanan</th><th className="num">Margin / perjalanan</th><th className="num">Margin total</th>
          </tr></thead>
          <tbody>
            {v.grup.map(x => (
              <tr key={x.nama}>
                <td>{x.nama}</td><td className="num font-mono">{fmt(x.n)}</td>
                <td className={cx('num font-mono', x.rugi > 0 && 'text-red')}>{fmt(x.rugi)}{x.rugi > 0 && <span className="text-faint"> ({fmt(x.rugiIsiKurang)} isi &lt; 80%)</span>}</td>
                <td className={cx('num font-mono', x.isiN > 0 && x.isiS / x.isiN < 0.8 && 'text-amber')}>{x.isiN ? fmtPct(x.isiS / x.isiN, 0) : '–'}</td>
                <td className="num font-mono">{fmt(x.biaya / x.n)}</td><td className="num font-mono">{fmt(x.tagih / x.n)}</td>
                <td className="num font-mono"><MarginSatuan v={(x.tagih - x.biaya) / x.n} /></td>
                <td className="num font-mono"><Margin v={x.tagih - x.biaya} compact /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {v.terburuk.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-[13px] font-semibold">Perjalanan paling rugi ({fmt(v.terburuk.length)})</summary>
          <div className="overflow-x-auto mt-2">
            <table className="tbl-dense !min-w-[980px]">
              <thead><tr>
                <th>Tanggal</th><th>No FOAD</th><th>Transporter</th><th>Truk</th><th>Zona</th><th className="num">DO</th><th className="num">Zak</th><th className="num">Ton</th>
                <th className="num">Isi</th><th className="num">Bayar truk</th><th className="num">Ongkir toko</th><th className="num">Margin</th>
              </tr></thead>
              <tbody>
                {v.terburuk.map(t => (
                  <tr key={t.foad}>
                    <td className="whitespace-nowrap">{t.tgl ? fmtDate(t.tgl) : '–'}</td><td className="font-mono text-[12px]">{t.foad}</td><td className="text-[12px]">{t.transporter}</td>
                    <td className="text-[12px]">{t.truk || '–'}</td><td className="text-[12px]">{t.zona}</td><td className="num font-mono">{fmt(t.doN)}</td>
                    <td className="num font-mono">{fmt(t.zak)}</td><td className="num font-mono">{fmtTon(t.ton)}{t.campur && <span className="text-faint" title="Truk juga membawa barang non-semen"> +{fmtTon(t.non)} non</span>}</td>
                    <td className={cx('num font-mono', t.isi != null && t.isi < 0.8 && 'text-amber')}>{t.isi == null ? '–' : fmtPct(t.isi, 0)}</td>
                    <td className="num font-mono">{fmt(t.biaya)}</td><td className="num font-mono">{fmt(t.tagih!)}</td><td className="num font-mono"><MarginSatuan v={t.tagih! - t.biaya} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <p className="text-faint text-[12px] mt-2">
        Ongkir toko = jumlah ongkir semua DO di truk itu (tarif per zak x zak, dari J073; DO yang ikut beberapa truk dibagi menurut ton). Bayar truk = ORDB019 untuk No FOAD itu,
        termasuk kalau truk juga membawa barang non-semen. Truk milik toko tidak dihitung. Filter tipe kirim tidak berlaku di sini (satu truk bisa membawa beberapa tipe kirim).
      </p>
    </section>
  );
}
