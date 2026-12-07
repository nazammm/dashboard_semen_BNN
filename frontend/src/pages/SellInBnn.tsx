import { MultiSelect } from '../components/MultiSelect';
import { cocok, daftar, rapikan, teks, SEMEN_BAWAAN } from '../lib/saring';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { DataSource, sellInTargetsFor } from '../lib/data';
import { useAsync, useDocTitle, useBersama } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { COLORS, MONTHS_ID, chartSRSummary, fmt, fmtCompact } from '../lib/format';
import {
  addDays, addMonths, addYears, daysInMonth, endOfMonth, isISO, parseISO, startOfMonth, startOfQuarter, startOfYear,
  toISO, type DateRange,
} from '../lib/dates';
import type { Row } from '../lib/types';
import { DataBadge } from '../components/DataStatus';
import { DateRangePicker, type RangePreset } from '../components/DateRangePicker';
import { GrowthTable } from '../components/GrowthTable';
import { Capaian, Card, ChartBox, ErrorBox, FileIcon, FilterBar, Kpi, PageHeader, PageSkeleton, Select, cx } from '../components/ui';
import { exportRowsToExcel } from '../lib/xlsx';
import { sellinGeo } from '../lib/ringkasan';

/* ============================================================================
   Sell In BNN: detail harian dari upload raw sell in, dibandingkan dengan target
   dan realisasi tahun lalu dari tabel target per tahun (v_target_sell_in, diisi lewat Kelola Data → Target).

   - Tipe semen: STR, RJW, CWC (semen putih). Mortar/thinbed tidak dihitung (disaring di database).
   - Target & realisasi tahun lalu hanya ada per bulan (STR & RJW). Karena itu:
     * KPI Target = target bulan penuh untuk bulan yang tersentuh periode; prorata hanya sebagai catatan.
     * Grafik harian/mingguan hanya menampilkan realisasi (membagi angka bulanan per hari
       menghasilkan batang yang sama rata dan menyesatkan). Pembanding tampil di tampilan bulanan.
     * Pertumbuhan dibanding tanggal yang sama tahun lalu; bulan yang tidak penuh diperkirakan
       dari total bulan itu dibagi jumlah hari.
============================================================================ */

type Semen = 'STR' | 'RJW' | 'CWC';
type Unit = 'hari' | 'minggu' | 'bulan';
interface Rec { tanggal: string; sub: string; produk: string; semen: Semen; ton: number; kirim: number; langsung: boolean; kat: string }   // langsung = pesanan Toko/Project (tidak lewat gudang); kat = tipe pesanan · asal kirim

/* ---------- tipe pesanan x asal kirim (mis. Sumsel: Gudang dari CCY & Terminal Palembang, Toko / Project langsung dari Terminal Palembang) ---------- */
const asalLabel = (a: string) => {
  const u = a.toUpperCase();
  if (!a || u === 'TIDAK DIISI') return 'asal tidak diisi';
  if (/CCY|CONTAINER YARD/.test(u)) return 'CCY Citeureup';
  if (/SUNDA KELAPA/.test(u)) return 'Sunda Kelapa';
  if (/MARUNDA/.test(u)) return 'Marunda';
  if (/PRIOK/.test(u)) return 'Tanjung Priok';
  const t = u.match(/ITP[-\s]*(.+?)\s+TERMINAL/);
  if (t) return `Terminal ${t[1].charAt(0) + t[1].slice(1).toLowerCase()}`;
  if (/CITEUREUP/.test(u)) return 'Pabrik Citeureup';
  return a.replace(/^ITP[-\s]*/i, '').toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
};
const TIPE_URUT: Record<string, number> = { Gudang: 0, Toko: 1, Project: 2 };
const tipeLabel = (t: string) => (t === 'Gudang' ? 'Pesanan gudang' : t === 'Toko' ? 'Langsung ke toko' : t === 'Project' ? 'Project' : t || 'Tanpa tipe');
const katOf = (tipe: string, asal: string) => `${tipe}|${asalLabel(asal)}`;
const katLabel = (k: string) => { const [t, a] = k.split('|'); return `${tipeLabel(t)} · ${a}`; };
const katUrut = (a: string, b: string) => (TIPE_URUT[a.split('|')[0]] ?? 9) - (TIPE_URUT[b.split('|')[0]] ?? 9);
// gudang = biru, langsung ke toko = magenta, project = hijau; asal kedua dst. lebih muda
const KAT_WARNA: Record<string, string[]> = { Gudang: ['#0181D5', '#7CB8E4', '#1E3A5C', '#B9D9F0'], Toko: ['#C8035F', '#E58AB4'], Project: ['#2E7D4F', '#8CC3A2'] };

const UNMAPPED = 'Belum dipetakan';
const key = (s: unknown) => String(s ?? '').trim().toUpperCase();
const shortProduk = (p: string) => p.replace(/^NEW\s*-\s*/i, '');
const semenOf = (produk: string): Semen => (/RAJAWALI/i.test(produk) ? 'RJW' : /WHITE/i.test(produk) ? 'CWC' : 'STR');
const SEMEN_OPTS = [
  { value: 'all', label: 'Semua Tipe' },
  { value: 'STR', label: 'STR' },
  { value: 'RJW', label: 'RJW' },
  { value: 'CWC', label: 'CWC (putih)' },
];
const semenMatch = (f: string, s: Semen) => cocok(f, s);
const fmtTon = (t: number) => fmt(t, Math.abs(t) < 10 ? 1 : 0);
const growthPct = (cur: number, prev: number) => (prev > 0 ? (cur - prev) / prev * 100 : null);
const fmtPct = (p: number | null, d = 1) => (p == null ? '–' : (p > 0 ? '+' : '') + p.toFixed(d) + '%');
const UNIT_LABEL: Record<Unit, string> = { hari: 'Harian', minggu: 'Mingguan', bulan: 'Bulanan' };
const MONTH_EN = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SEMEN_ORDER: Record<string, number> = { STR: 0, RJW: 1, CWC: 2 };

function presetsFor(last: string): RangePreset[] {
  const prevMonth = addMonths(startOfMonth(last), -1);
  return [
    { label: 'Tahun berjalan (YTD)', range: { from: startOfYear(last), to: last } },
    { label: 'Kuartal berjalan (QTD)', range: { from: startOfQuarter(last), to: last } },
    { label: 'Bulan berjalan (MTD)', range: { from: startOfMonth(last), to: last } },
    { label: 'Bulan lalu', range: { from: prevMonth, to: endOfMonth(prevMonth) } },
    { label: '30 hari terakhir', range: { from: addDays(last, -29), to: last } },
    { label: '7 hari terakhir', range: { from: addDays(last, -6), to: last } },
  ];
}

/** Nilai bulanan (indeks 1..12) dijumlah untuk sebagian/seluruh hari dalam rentang, dibagi rata per hari. */
function prorate(arr: number[], r: DateRange, year: number) {
  let total = 0;
  for (let m = 1; m <= 12; m++) {
    if (!arr[m]) continue;
    const from = toISO(year, m, 1), to = toISO(year, m, daysInMonth(year, m));
    const a = r.from > from ? r.from : from, b = r.to < to ? r.to : to;
    if (a > b) continue;
    total += arr[m] * (Number(b.slice(8)) - Number(a.slice(8)) + 1) / daysInMonth(year, m);
  }
  return total;
}

export default function SellInBnn() {
  useDocTitle('Sell In BNN');
  const load = useAsync(async () => {
    const [rows, info, targets] = await Promise.all([
      DataSource.sellinDaily(), DataSource.sellinInfo(),
      DataSource.targetSellIn().catch(() => null),        // tanpa akses / gagal -> pembanding target & tahun lalu disembunyikan
    ]);
    // Tahun halaman = tahun data sell in terakhir; target tahun itu + realisasi pembanding tahun sebelumnya
    const last = String(info?.data_sampai ?? '').slice(0, 10);
    const Y = Number(last.slice(0, 4)) || new Date().getFullYear();
    const delivery = targets ? sellInTargetsFor(targets, Y) : null;
    return { rows, info, delivery: delivery && delivery.length ? delivery : null, Y };
  }, []);
  if (load.error) return <ErrorBox error={load.error} />;
  if (!load.data) return <PageSkeleton />;
  const { rows, info, delivery, Y } = load.data;
  const last = String(info?.data_sampai ?? '').slice(0, 10);
  if (!rows.length || !isISO(last)) return <EmptyState />;
  return <Body rows={rows} info={info!} last={last} delivery={delivery} Y={Y} />;
}

function EmptyState() {
  const { pageAllowed } = useAuth();
  return (
    <>
      <PageHeader title="Sell In BNN" />
      <div className="card max-w-[620px]">
        <h2 className="!text-[20px]">Belum ada data</h2>
        <p className="text-soft text-[13.5px] mt-2 leading-relaxed">
          Data Sell In BNN berasal dari file export raw sell in yang diunggah admin.
        </p>
        {pageAllowed('kelola-data') && <Link to="/kelola-data?data=sellin" className="btn btn-primary no-underline mt-4">Upload data sekarang</Link>}
      </div>
    </>
  );
}

function Body({ rows, info, last, delivery, Y }: { rows: Row[]; info: Row; last: string; delivery: Row[] | null; Y: number }) {
  const first = String(info.data_mulai ?? last).slice(0, 10);
  const P = Y - 1;
  const kTgt = `target_${Y}`, kPrev = `realisasi_${P}`;

  /* ---------- peta sub region -> region & nama tampilan ---------- */
  const geo = useMemo(() => sellinGeo(delivery, rows, Y), [delivery, rows, Y]);

  const recs = useMemo<Rec[]>(() => rows.map(r => {
    const produk = String(r.produk || '–');
    const tipe = String(r.tipe_pesanan || '').trim();
    return { tanggal: String(r.tanggal).slice(0, 10), sub: key(r.region || UNMAPPED), produk, semen: semenOf(produk), ton: Number(r.ton || 0), kirim: Number(r.pengiriman || 0),
      langsung: !!tipe && tipe.toLowerCase() !== 'gudang', kat: katOf(tipe, String(r.asal ?? '')) };
  }), [rows]);

  /* ---------- filter ---------- */
  const presets = useMemo(() => presetsFor(last), [last]);
  const [range, setRange] = useState<DateRange>(() => presets[0].range);   // default: tahun berjalan
  const [region, setRegion] = useState('all');
  const [sub, setSub] = useState('all');
  const [semen, setSemen] = useBersama('semen2', SEMEN_BAWAAN);
  const [produk, setProduk] = useState('all');
  const span = Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86400000) + 1;
  const autoUnit: Unit = span <= 62 ? 'hari' : 'bulan';
  const [unitPick, setUnitPick] = useState<Unit | null>(null);   // null = ikut panjang periode
  const unit = unitPick ?? autoUnit;
  const changeRange = (r: DateRange) => { setRange(r); setUnitPick(null); };

  const opts = useMemo(() => {
    const regions = new Map<string, number>(), subs = new Map<string, number>(), produks = new Map<string, number>();
    recs.forEach(r => {
      const reg = geo.parentOf(r.sub);
      if (cocok(sub, r.sub)) regions.set(reg, (regions.get(reg) || 0) + r.ton);   // region hanya induk sub region terpilih
      if (cocok(region, reg)) subs.set(r.sub, (subs.get(r.sub) || 0) + r.ton);
      if (semenMatch(semen, r.semen)) produks.set(r.produk, (produks.get(r.produk) || 0) + r.ton);
    });
    const byTon = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
    return { regions: byTon(regions), subs: byTon(subs), produks: byTon(produks) };
  }, [recs, geo, region, sub, semen]);

  // berjenjang: sub region / produk yang tidak ada di pilihan region / tipe semen dibuang
  const changeRegion = (v: string) => { setRegion(v); setSub(x => rapikan(x, daftar(x).filter(s => cocok(v, geo.parentOf(s))))); };
  const changeSub = (v: string) => { setSub(v); setRegion(x => rapikan(x, daftar(v).length ? daftar(v).map(s => geo.parentOf(s)) : daftar(x))); };
  const changeSemen = (v: string) => { setSemen(v); setProduk(x => rapikan(x, daftar(x).filter(p => semenMatch(v, semenOf(p))))); };
  const filterActive = region !== 'all' || sub !== 'all' || semen !== SEMEN_BAWAAN || produk !== 'all';
  const resetFilter = () => { setRegion('all'); setSub('all'); setSemen(SEMEN_BAWAAN); setProduk('all'); };

  // Pembanding target & tahun lalu hanya sah pada cakupan yang sama dengan data Sell In bulanan
  const why = !delivery ? 'Data target tidak tersedia.'
    : semen === 'CWC' ? 'CWC (semen putih) tidak punya target.'
      : produk !== 'all' ? 'Target hanya per tipe semen, bukan per produk.'
        : range.from.slice(0, 4) !== String(Y) || range.to.slice(0, 4) !== String(Y) ? `Target hanya untuk tahun ${Y}.` : null;
  const comparable = why == null;
  const groupBy: 'region' | 'sub' = daftar(region).length === 1 ? 'sub' : 'region';
  const groupOf = (s: string) => (groupBy === 'region' ? geo.parentOf(s) : s);
  const groupName = (g: string) => (groupBy === 'region' ? g : geo.nameOf(g));

  const v = useMemo(() => {
    const inRange = (d: string) => d >= range.from && d <= range.to;
    const geoMatch = (s: string) => cocok(region, geo.parentOf(s)) && cocok(sub, s);
    const cur = recs.filter(r => geoMatch(r.sub) && semenMatch(semen, r.semen) && cocok(produk, r.produk) && inRange(r.tanggal));
    const ton = cur.reduce((a, r) => a + r.ton, 0), kirim = cur.reduce((a, r) => a + r.kirim, 0);
    const langsung = cur.reduce((a, r) => a + (r.langsung ? r.ton : 0), 0);

    // target & tahun lalu per bulan (indeks 1..12)
    const tArr = new Array(13).fill(0), pArr = new Array(13).fill(0);
    (delivery || []).forEach(r => {
      const m = Number(r.month_num);
      if (!(m >= 1 && m <= 12) || !geoMatch(key(r.sub_region))) return;
      const ty = String(r.type_cement).toUpperCase();
      if (!cocok(semen, ty)) return;
      tArr[m] += Number(r[kTgt] || 0); pArr[m] += Number(r[kPrev] || 0);
    });

    // bulan yang tersentuh periode, dan apakah penuh
    const months: { m: number; from: string; to: string; full: boolean }[] = [];
    for (let d = startOfMonth(range.from); d <= range.to; d = addMonths(d, 1)) {
      const mf = d < range.from ? range.from : d, mt = endOfMonth(d) > range.to ? range.to : endOfMonth(d);
      months.push({ m: +d.slice(5, 7), from: mf, to: mt, full: mf === d && mt === endOfMonth(d) });
    }
    const partial = months.filter(x => !x.full);
    const prevRange = { from: addYears(range.from, -1), to: addYears(range.to, -1) };
    const targetFull = comparable ? months.reduce((a, x) => a + tArr[x.m], 0) : 0;
    const prev = comparable ? prorate(pArr, prevRange, P) : 0;
    const monthLabel = (m: number) => {
      const x = months.find(z => z.m === m);
      return MONTHS_ID[m] + (x && !x.full ? ` (${+x.from.slice(8)}–${+x.to.slice(8)})` : '');
    };

    // tren
    const bucketOf = (iso: string) => {
      if (unit === 'hari') return iso;
      if (unit === 'bulan') return iso.slice(0, 7);
      const { y, m, d } = parseISO(iso);
      const start = addDays(iso, -((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7));   // Senin
      return start < range.from ? range.from : start;
    };
    const buckets: { k: string; from: string; to: string }[] = [];
    for (let d = range.from; d <= range.to; d = addDays(d, 1)) {
      const k = bucketOf(d), lastB = buckets[buckets.length - 1];
      if (lastB && lastB.k === k) lastB.to = d; else buckets.push({ k, from: d, to: d });
    }
    const bCur = new Map<string, number>(buckets.map(b => [b.k, 0]));
    cur.forEach(r => { const k = bucketOf(r.tanggal); bCur.set(k, (bCur.get(k) || 0) + r.ton); });
    const showCompare = comparable && unit === 'bulan';
    const trend = {
      labels: buckets.map(b => (unit === 'bulan' ? monthLabel(+b.k.slice(5, 7)) : `${+b.k.slice(8)} ${MONTHS_ID[+b.k.slice(5, 7)]}`)),
      cur: buckets.map(b => bCur.get(b.k) || 0),
      // target & tahun lalu: angka bulan penuh, sama seperti halaman Sell In
      target: buckets.map(b => (showCompare ? tArr[+b.k.slice(5, 7)] : null)),
      prev: buckets.map(b => (showCompare ? pArr[+b.k.slice(5, 7)] : null)),
    };

    // rincian per bulan: target bulan penuh; tahun lalu pada tanggal yang sama (bulan tidak penuh diperkirakan)
    const monthRows: { month_num: number; target: number; prev: number; cur: number }[] = [];
    if (comparable) {
      const mCur = new Array(13).fill(0);
      cur.forEach(r => { mCur[+r.tanggal.slice(5, 7)] += r.ton; });
      months.forEach(x => monthRows.push({
        month_num: x.m, cur: mCur[x.m], target: tArr[x.m],
        prev: x.full ? pArr[x.m] : prorate(pArr, { from: addYears(x.from, -1), to: addYears(x.to, -1) }, P),
      }));
    }
    // komposisi bulan: per region / sub region; kalau hanya satu daerah, per tipe pesanan & asal kirim
    const drillPerKat = (month: number) => new Set(cur.filter(r => +r.tanggal.slice(5, 7) === month && r.ton > 0).map(r => groupOf(r.sub))).size <= 1;
    const drillGroups = (month: number) => {
      const s = new Map<string, number>(), perKat = drillPerKat(month);
      cur.forEach(r => { if (+r.tanggal.slice(5, 7) === month) { const g = perKat ? r.kat : groupOf(r.sub); s.set(g, (s.get(g) || 0) + r.ton); } });
      return [...s.entries()].map(([g, val]) => ({ label: perKat ? katLabel(g) : groupName(g), value: val })).filter(x => x.value > 0).sort((a, b) => b.value - a.value);
    };

    // tipe pesanan x asal kirim: total periode dan per batang grafik
    const katTot = new Map<string, number>();
    cur.forEach(r => katTot.set(r.kat, (katTot.get(r.kat) || 0) + r.ton));
    const kats = [...katTot.entries()].filter(([, t]) => t > 0.0005).sort((a, b) => katUrut(a[0], b[0]) || b[1] - a[1]).map(([k]) => k);
    const katSeri = kats.map(k => {
      const m = new Map<string, number>();
      cur.forEach(r => { if (r.kat === k) { const b = bucketOf(r.tanggal); m.set(b, (m.get(b) || 0) + r.ton); } });
      return { k, total: katTot.get(k) || 0, data: buckets.map(b => m.get(b.k) || 0) };
    });

    return { ton, kirim, langsung, targetFull, prev, prevRange, months, partial, monthLabel, trend, showCompare, monthRows, drillGroups, drillPerKat, katSeri };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recs, delivery, range.from, range.to, region, sub, semen, produk, comparable, groupBy, unit, Y, P, kTgt, kPrev]);

  /* ---------- Download Excel: format sheet Sell In bulanan (Region | Sub Region | Month | Type | Target | P | Y) ---------- */
  const { canDownload } = useAuth();
  const exportWhy = !delivery ? 'Data target tidak tersedia.'
    : produk !== 'all' ? 'Kosongkan filter Produk dulu: unduhan per tipe semen.'
      : range.from.slice(0, 4) !== String(Y) || range.to.slice(0, 4) !== String(Y) ? `Unduhan hanya untuk periode di tahun ${Y}.` : null;
  const downloadExcel = () => {
    const geoMatch = (s: string) => cocok(region, geo.parentOf(s)) && cocok(sub, s);
    const months = new Set(v.months.map(x => x.m));
    // realisasi Sell In BNN per sub region x tipe x bulan, dalam periode & filter yang aktif
    const cur = new Map<string, number>();
    recs.forEach(r => {
      if (r.tanggal < range.from || r.tanggal > range.to || !geoMatch(r.sub) || !semenMatch(semen, r.semen)) return;
      const k = `${r.sub}|${r.semen}|${+r.tanggal.slice(5, 7)}`;
      cur.set(k, (cur.get(k) || 0) + r.ton);
    });
    const rank = new Map<string, number>();
    const out: { m: number; t: string; rk: number; row: (string | number | null)[] }[] = [];
    (delivery || []).forEach(r => {
      const m = Number(r.month_num), s = key(r.sub_region), t = String(r.type_cement).toUpperCase();
      const rk = `${r.region}|${s}`; if (!rank.has(rk)) rank.set(rk, rank.size);
      if (!months.has(m) || !geoMatch(s) || !semenMatch(semen, t as Semen)) return;
      // sub region di 2 region (mis. DUMAI): realisasi masuk ke baris region induknya saja
      const k = `${s}|${t}|${m}`, own = geo.parentOf(s) === String(r.region);
      const val = own ? cur.get(k) || 0 : 0; if (own) cur.delete(k);
      out.push({ m, t, rk: rank.get(rk)!, row: [String(r.region), String(r.sub_region), MONTH_EN[m], t, Number(r[kTgt] || 0), Number(r[kPrev] || 0), val] });
    });
    // realisasi yang tidak punya baris target (CWC, sub region baru / belum dipetakan)
    cur.forEach((val, k) => {
      const [s, t, m] = k.split('|');
      if (val) out.push({ m: +m, t, rk: rank.get(`${geo.parentOf(s)}|${s}`) ?? 1e6, row: [geo.parentOf(s), geo.nameOf(s), MONTH_EN[+m], t, null, null, val] });
    });
    out.sort((a, b) => a.m - b.m || SEMEN_ORDER[a.t] - SEMEN_ORDER[b.t] || a.rk - b.rk || String(a.row[1]).localeCompare(String(b.row[1])));
    const m0x = v.months[0].m, m1x = v.months[v.months.length - 1].m;
    const per = m0x === m1x ? `${MONTH_EN[m0x]}` : `${MONTH_EN[m0x]}-${MONTH_EN[m1x]}`;
    exportRowsToExcel([{
      name: `Sell In ${Y}`, header: ['Region', 'Sub Region', 'Month', 'Type Cement', `Target ${Y}`, String(P), String(Y)],
      rows: out.map(x => x.row), widths: [13, 15, 8, 12, 13, 11, 11],
    }], `Sell_In_BNN_${per}_${Y}_sd_${last}.xlsx`, 'sell-in-bnn');
  };

  const growth = comparable ? growthPct(v.ton, v.prev) : null;
  const m0 = v.months[0].m, m1 = v.months[v.months.length - 1].m;
  const monthsLabel = m0 === m1 ? `${MONTHS_ID[m0]} ${Y}` : `${MONTHS_ID[m0]}–${MONTHS_ID[m1]} ${Y}`;
  const scope = [sub !== 'all' ? teks(sub, geo.nameOf) : region !== 'all' && teks(region), semen !== 'all' && teks(semen), produk !== 'all' && teks(produk, shortProduk)].filter(Boolean).join(' · ') || 'Semua';

  return (
    <>
      <PageHeader title="Sell In BNN" status={<DataBadge source="sellin" />} />

      <FilterBar label="Filter Sell In BNN" stickyMobile={false} className="max-[880px]:grid max-[880px]:grid-cols-2 max-[880px]:gap-2 max-[880px]:[&_select]:w-full max-[880px]:[&_select]:min-w-0 max-[880px]:[&_select]:text-[12px]"
        lainAktif={produk !== 'all' ? 1 : 0}
        lain={<MultiSelect label="Produk" value={produk} onChange={setProduk} semuaLabel="Semua produk" minWidth={170}
          options={opts.produks.map(p => ({ value: p, label: shortProduk(p) }))} />}
        kanan={canDownload('sell-in-bnn') && (
          <button type="button" className="btn max-[880px]:w-full max-[880px]:justify-center" onClick={downloadExcel} disabled={!!exportWhy}
            title={exportWhy || 'Unduh Excel per sub region, bulan, dan tipe semen (mengikuti filter)'}>
            <FileIcon />Download Excel
          </button>
        )}>
        <div className="max-[880px]:col-span-2 [&_.drp-trigger]:max-[880px]:w-full">
          <DateRangePicker label="Periode" value={range} onChange={changeRange} min={first} max={last} presets={presets} />
        </div>
        <MultiSelect label="Region" tunggal value={region} onChange={changeRegion} semuaLabel="Semua region" minWidth={140}
          options={opts.regions.map(r => ({ value: r, label: r }))} />
        <MultiSelect label="Sub region" tunggal value={sub} onChange={changeSub} semuaLabel="Semua sub region" minWidth={150}
          options={opts.subs.map(s => ({ value: s, label: geo.nameOf(s) }))} />
        <MultiSelect label="Tipe semen" value={semen} onChange={changeSemen} semuaLabel="Semua tipe" minWidth={130}
          options={SEMEN_OPTS.filter(o => o.value !== 'all')} />
        {filterActive && (
          <button type="button" className="btn btn-sm self-end max-[880px]:col-span-2 max-[880px]:justify-center" onClick={resetFilter}>Reset filter</button>
        )}
      </FilterBar>

      <div className="grid-kpi">
        <Kpi title={`Target ${monthsLabel}`} value={comparable ? fmtTon(v.targetFull) : '–'} unit={comparable ? 'ton' : undefined} />
        <Kpi title={`Realisasi ${Y}`} value={fmtTon(v.ton)} unit="ton"
          delta={comparable || v.langsung > 0.05 ? <>
            {comparable && <Capaian actual={v.ton} target={v.targetFull} />}
            {v.langsung > 0.05 && <span className="block text-faint text-[11.5px] mt-0.5" title="Pesanan Toko / Project PT Permata Multi Niaga dari ITP-Palembang Terminal: dikirim langsung ke toko, tidak lewat gudang">
              termasuk {fmtTon(v.langsung)} ton langsung ke toko (PMN, Terminal Palembang)</span>}
          </> : undefined} />
        <Kpi title={`Pertumbuhan vs ${P}`}
          value={<span className={growth == null ? '' : growth >= 0 ? 'text-green' : 'text-red'}>{fmtPct(growth)}</span>} />
        <Kpi title={`Realisasi ${P} Tanggal Sama`} value={comparable ? fmtTon(v.prev) : '–'} unit={comparable ? 'ton' : undefined} />
      </div>

      <Card className="mt-3.5">
        <div className="flex items-start justify-between gap-3 flex-wrap mb-1">
          <div className="card-title !mb-0">Sell In {UNIT_LABEL[unit]} (Ton) · {scope}</div>
          <div className="sib-unit" role="group" aria-label="Tampilan grafik">
            {(['hari', 'minggu', 'bulan'] as Unit[]).map(u => (
              <button key={u} type="button" aria-pressed={unit === u} className={cx(unit === u && 'is-on')} onClick={() => setUnitPick(u)}>{UNIT_LABEL[u]}</button>
            ))}
          </div>
        </div>
        <div className="legend">
          {v.showCompare && <span><i style={{ background: COLORS.target, height: 2 }} aria-hidden="true" />Target {Y} (sebulan)</span>}
          <span><i style={{ background: COLORS.accent }} aria-hidden="true" />Realisasi {Y}</span>
          {v.showCompare && <span><i style={{ background: COLORS.prev }} aria-hidden="true" />Realisasi {P} (sebulan)</span>}
        </div>
        <ChartBox className="tall" label={chartSRSummary(v.trend.labels, v.trend.cur, `ton realisasi ${Y}`)}
          deps={[v.trend.labels.join('|'), v.trend.cur.join('|'), v.trend.target.join('|'), v.trend.prev.join('|')]}
          build={() => ({
            type: 'bar',
            data: { labels: v.trend.labels, datasets: [
              { label: `Target ${Y}`, data: v.trend.target, type: 'line', borderColor: COLORS.target, backgroundColor: COLORS.target, borderDash: [4, 3], borderWidth: 1.5, pointRadius: 2, fill: false, tension: .3, order: 1, hidden: !v.showCompare },
              { label: `Realisasi ${Y}`, data: v.trend.cur, backgroundColor: COLORS.accent, maxBarThickness: 26, order: 2 },
              { label: `Realisasi ${P}`, data: v.trend.prev, backgroundColor: COLORS.prev, maxBarThickness: 26, order: 3, hidden: !v.showCompare },
            ] } as any,
            options: { responsive: true, maintainAspectRatio: false,
              scales: { y: { beginAtZero: true, grid: { color: COLORS.line }, ticks: { callback: (x: any) => fmtCompact(x) } }, x: { grid: { display: false }, ticks: { autoSkip: true, maxRotation: 0 } } },
              plugins: { tooltip: { callbacks: { label: (c: any) => ` ${c.dataset.label}: ${c.parsed.y == null ? '–' : fmt(c.parsed.y)} ton` } } } },
          })} />
        {comparable && unit !== 'bulan' && (
          <p className="text-faint text-[12px] mt-2">Target dan realisasi {P} hanya tersedia per bulan. <button type="button" className="link-btn" onClick={() => setUnitPick('bulan')}>Tampilkan bulanan</button> untuk membandingkan.</p>
        )}
      </Card>

      {v.katSeri.length > 1 && <KomposisiPesanan v={v} unit={unit} scope={scope} />}

      {comparable && v.monthRows.length > 0 && (
        <>
          <h2 className="section-title">Rincian per Bulan · Sell In (Ton)</h2>
          <GrowthTable caption={`Rincian sell in per bulan: target, realisasi ${P} dan ${Y}, pertumbuhan, capaian`}
            rows={v.monthRows} Y={Y} P={P} labels={{ target: 'Target', value: 'Sell In', capaian: 'Capaian' }} monthLabel={v.monthLabel}
            drill={{ enabled: true, groupsFor: v.drillGroups,
              heading: m => `Komposisi Sell In ${v.monthLabel(m)} ${Y} · per ${v.drillPerKat(m) ? 'tipe pesanan & asal kirim' : groupBy === 'region' ? 'Region' : 'Sub Region'}`,
              title: m => `Lihat komposisi sell in ${MONTHS_ID[m]}` }} />
        </>
      )}

    </>
  );
}

/** Sell in per tipe pesanan (gudang / langsung ke toko / project) dan asal kirim (terminal, CCY, pabrik). */
function KomposisiPesanan({ v, unit, scope }: {
  v: { ton: number; trend: { labels: string[] }; katSeri: { k: string; total: number; data: number[] }[] }; unit: Unit; scope: string;
}) {
  const pakai: Record<string, number> = {};
  const warna = v.katSeri.map(s => { const t = s.k.split('|')[0]; const p = KAT_WARNA[t] || ['#5D6B7C', '#B9C1CC']; const i = pakai[t] = (pakai[t] ?? -1) + 1; return p[i % p.length]; });
  const tipeTot = new Map<string, number>();
  v.katSeri.forEach(s => { const t = s.k.split('|')[0]; tipeTot.set(t, (tipeTot.get(t) || 0) + s.total); });
  return (
    <Card className="mt-3.5">
      <div className="card-title">Sell In per Tipe Pesanan & Asal Kirim · {UNIT_LABEL[unit]} (Ton) · {scope}</div>
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-[12.5px] text-soft mb-2">
        {[...tipeTot.entries()].sort((a, b) => (TIPE_URUT[a[0]] ?? 9) - (TIPE_URUT[b[0]] ?? 9)).map(([t, ton]) => (
          <span key={t}><b className="text-ink">{tipeLabel(t)}</b> {fmtTon(ton)} ton ({v.ton > 0 ? (ton / v.ton * 100).toFixed(1) : '0'}%)</span>
        ))}
      </div>
      <div className="grid gap-5 grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] max-[960px]:grid-cols-1">
        <ChartBox className="tall" label={`Sell in per tipe pesanan dan asal kirim: ${v.katSeri.map(s => `${katLabel(s.k)} ${fmtTon(s.total)} ton`).join('; ')}`}
          deps={[v.trend.labels.join('|'), v.katSeri.map(s => s.k + s.data.join(',')).join('|')]}
          build={() => ({
            type: 'bar',
            data: { labels: v.trend.labels, datasets: v.katSeri.map((s, i) => ({ label: katLabel(s.k), data: s.data, backgroundColor: warna[i], maxBarThickness: 26, stack: 'a' })) } as any,
            options: { responsive: true, maintainAspectRatio: false,
              scales: { y: { stacked: true, beginAtZero: true, grid: { color: COLORS.line }, ticks: { callback: (x: any) => fmtCompact(x) } }, x: { stacked: true, grid: { display: false }, ticks: { autoSkip: true, maxRotation: 0 } } },
              plugins: { legend: { display: false }, tooltip: { mode: 'index', filter: (c: any) => c.parsed.y > 0, callbacks: { label: (c: any) => ` ${c.dataset.label}: ${fmt(c.parsed.y)} ton` } } } },
          })} />
        <table className="!min-w-0 tbl-dense self-start" aria-label="Sell in per tipe pesanan dan asal kirim">
          <thead><tr><th>Tipe pesanan · asal kirim</th><th className="num">Ton</th><th className="num">Porsi</th></tr></thead>
          <tbody>
            {v.katSeri.map((s, i) => (
              <tr key={s.k}>
                <td className="text-[12.5px]"><i className="inline-block w-2.5 h-2.5 rounded-sm mr-2 align-middle" style={{ background: warna[i] }} aria-hidden="true" />{katLabel(s.k)}</td>
                <td className="num font-mono">{fmtTon(s.total)}</td>
                <td className="num font-mono">{v.ton > 0 ? (s.total / v.ton * 100).toFixed(1) + '%' : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-faint text-[12px] mt-2">Pesanan gudang = stok distributor (diambil dari terminal / CCY / pabrik ke gudang). Langsung ke toko dan Project = pesanan toko / proyek (mis. PMN dari Terminal Palembang) yang dikirim tanpa lewat gudang.</p>
    </Card>
  );
}
