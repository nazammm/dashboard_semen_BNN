import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { ChartConfiguration } from 'chart.js';
import { MultiSelect } from '../components/MultiSelect';
import { cocok, rapikan, teks } from '../lib/saring';
import { DataSource } from '../lib/data';
import { useAsync, useDocTitle } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { COLORS, MONTHS_ID, chartSRSummary, fmt, fmtCompact, fmtIDR, fmtIDRCompact } from '../lib/format';
import { addDays, addMonths, endOfMonth, fmtDate, fmtRange, isISO, startOfMonth, startOfYear, type DateRange } from '../lib/dates';
import { KODE_ERP, erpDasar } from '../lib/distErp';
import type { Row } from '../lib/types';
import { DataBadge } from '../components/DataStatus';
import { Badge, Card, ChartBox, ErrorBox, FileIcon, FilterBar, Kpi, PageHeader, PageSkeleton, Select, TableWrap, Th, cx } from '../components/ui';
import { DateRangePicker, type RangePreset } from '../components/DateRangePicker';
import { exportRowsToExcel } from '../lib/xlsx';

/* ============================================================================
   Pesanan Toko: DO distributor ke toko / proyek yang belum dikirim habis (J073 kolom Qty Remains), 21_os_do_toko.sql (v_os_do_toko).
   Bentuknya sama dengan Order ke Pabrik (OS DO TIRO): filter periode / region / distributor / semen, KPI per cara kirim,
   grafik per bulan tanggal DO, per distributor atau per toko, tabel per distributor x cara kirim x semen, lalu DO tertua.
   - Sisa = Qty Remains (Order Qty − Qty Delivery − retur), posisi saat file J073 diunduh (data_per). DO yang tanggalnya tidak ikut
     unduhan terbaru tidak diperbarui: posisi > 7 hari sebelum unduhan terbaru distributor itu ditandai "posisi lama".
   - Status: Terkirim sebagian = sudah ada yang dikirim (sisa < order); Belum dikirim = sisa = order.
   - Cara kirim dari kode tipe kirim DO: L.. = ambil sendiri (loco), F.. = diantar (franco), FOB / CIF / FAS = kapal / kontainer.
   - Selisih = (Product Price di DO − harga ERP hari ini) × sisa zak. Minus = DO lama lebih murah dari harga sekarang.
============================================================================ */

const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);
const nn = (v: unknown) => (v == null || v === '' ? null : Number(v));
const fmtTon = (t: number) => fmt(t, Math.abs(t) < 10 && t % 1 ? 1 : 0);
const share = (a: number, b: number) => (b > 0 ? `${fmt(a / b * 100, 1)}%` : '–');
const judul = (s: unknown) => String(s ?? '').toLowerCase().replace(/\b\w/g, c => c.toUpperCase()).trim();
const LAMA_HARI = 7;
const UMUR_LAMA = 30;
const LIST_LIMIT = 50;
const JALUR = ['Diantar (franco)', 'Ambil sendiri (loco)', 'Kapal / kontainer'] as const;
type Jalur = typeof JALUR[number];
const SEMEN_OPTS = [{ value: 'STR', label: 'STR' }, { value: 'RJW', label: 'RJW' }, { value: 'CWC', label: 'CWC (putih)' }];
const SEMEN_ORDER = ['STR', 'RJW', 'CWC'];
const STATUS_OPTS = [{ value: 'open', label: 'Belum terkirim habis' }, { value: 'Belum dikirim', label: 'Belum dikirim' }, { value: 'Terkirim sebagian', label: 'Terkirim sebagian' }];
const SEGMEN_OPTS = [{ value: 'all', label: 'Semua pelanggan' }, { value: 'RETAIL', label: 'Retail' }, { value: 'lain', label: 'Proyek / relasi / lainnya' }];
const EMPTY_RANGE: DateRange = { from: '', to: '' };

function jalurDari(kode: string, tipeHarga: string | null): Jalur {
  const k = kode.toUpperCase(), t = (tipeHarga || '').toUpperCase();
  if (/^(FOB|CIF|FAS)/.test(k) || /FREE ON BOARD|CIF|FAS /.test(t)) return 'Kapal / kontainer';
  if (/^L/.test(k) || t.startsWith('LOCO')) return 'Ambil sendiri (loco)';
  return 'Diantar (franco)';
}
const semenDari = (kode: string, nama: string) => (/^RJW/i.test(kode) || /RAJAWALI/i.test(nama) ? 'RJW' : /^CWC/i.test(kode) || /WHITE|PUTIH/i.test(nama) ? 'CWC' : 'STR');

interface Os {
  dist: string; distNama: string; region: string; tgl: string; doNo: string; cust: string; toko: string; grup: string;
  produk: string; produkNama: string; semen: string; tipe: string; jalur: Jalur; zona: string; gudang: string;
  order: number; zak: number; ton: number; status: 'Belum dikirim' | 'Terkirim sebagian';
  hargaDo: number | null; hargaBaru: number | null; hargaDari: string | null; selisih: number | null;
  dataPer: string | null; umur: number; lama: boolean;
}

function presetsFor(last: string): RangePreset[] {
  const prev = addMonths(startOfMonth(last), -1);
  return [
    { label: 'Bulan DO terakhir', range: { from: startOfMonth(last), to: last } },
    { label: 'Bulan sebelumnya', range: { from: prev, to: endOfMonth(prev) } },
    { label: '30 hari terakhir', range: { from: addDays(last, -29), to: last } },
    { label: '3 bulan terakhir', range: { from: addMonths(startOfMonth(last), -2), to: last } },
    { label: 'Tahun ini', range: { from: startOfYear(last), to: last } },
  ];
}

export default function OsDoToko() {
  useDocTitle('Pesanan Toko');
  const load = useAsync(async () => {
    const [rows, dists] = await Promise.all([DataSource.osDoToko(), DataSource.distributors().catch(() => [] as Row[])]);
    // region = wilayah distributor di master (kode ERP J073 -> singkatan master)
    const wil = new Map<string, string>();
    dists.forEach((d: Row) => { const s = String(d.dist_code ?? ''); if (KODE_ERP[s] && d.wilayah) wil.set(erpDasar(s), judul(d.wilayah)); });
    return { rows, wil };
  }, []);
  if (load.error) return <ErrorBox error={load.error} />;
  if (!load.data) return <PageSkeleton />;
  if (!load.data.rows.length) return <EmptyState />;
  return <Body rows={load.data.rows} wil={load.data.wil} />;
}

function EmptyState() {
  const { pageAllowed } = useAuth();
  return (
    <>
      <PageHeader title="Pesanan Toko" />
      <div className="card max-w-[680px]">
        <h2 className="!text-[20px]">Belum ada DO toko yang tercatat belum dikirim</h2>
        <p className="text-soft text-[13.5px] mt-2 leading-relaxed">
          Halaman ini membaca kolom Qty Remains di J073. Jalankan docs/mssql/20_ongkos_insight.sql dan 21_os_do_toko.sql di SSMS, lalu upload ulang J073
          (Nazam Auto Task: Ambil ongkos kirim → Upload ulang salinan J073).
        </p>
        {pageAllowed('kelola-data') && <Link to="/kelola-data?data=ongkos&menu=j073" className="btn btn-primary no-underline mt-4">Upload J073</Link>}
      </div>
    </>
  );
}

function Body({ rows, wil }: { rows: Row[]; wil: Map<string, string> }) {
  const { canDownload } = useAuth();
  const recs: Os[] = useMemo(() => {
    const per = new Map<string, string>();
    rows.forEach(r => { const d = String(r.data_per ?? '').slice(0, 10); if (d && d > (per.get(String(r.dist_code)) ?? '')) per.set(String(r.dist_code), d); });
    return rows.map(r => {
      const dist = String(r.dist_code), dataPer = r.data_per ? String(r.data_per).slice(0, 10) : null, terbaru = per.get(dist);
      const kode = String(r.tipe_kode || '?'), tipeHarga = r.tipe_harga ? String(r.tipe_harga) : null;
      const order = n(r.order_qty), zak = n(r.qty_sisa);
      return {
        dist, distNama: String(r.dist_nama || dist), region: wil.get(erpDasar(dist)) || 'Lainnya', tgl: String(r.do_date).slice(0, 10), doNo: String(r.do_no),
        cust: String(r.customer_code ?? ''), toko: judul(r.customer_name) || String(r.customer_code ?? ''), grup: String(r.cust_group || 'RETAIL').toUpperCase(),
        produk: String(r.product_code ?? ''), produkNama: String(r.product_name ?? ''), semen: semenDari(String(r.product_code ?? ''), String(r.product_name ?? '')),
        tipe: kode, jalur: jalurDari(kode, tipeHarga), zona: judul(r.zona_kirim) || '–', gudang: String(r.warehouse ?? ''),
        order, zak, ton: n(r.ton_sisa), status: order > zak + 0.001 ? 'Terkirim sebagian' : 'Belum dikirim',
        hargaDo: nn(r.harga_do), hargaBaru: nn(r.harga_baru), hargaDari: r.harga_dari ? String(r.harga_dari).slice(0, 10) : null, selisih: nn(r.selisih),
        dataPer, umur: n(r.umur_hari), lama: !!(dataPer && terbaru && dataPer < addDays(terbaru, -LAMA_HARI)),
      };
    });
  }, [rows, wil]);
  const posisi = useMemo(() => recs.reduce((a, o) => ((o.dataPer ?? '') > a ? o.dataPer! : a), ''), [recs]);

  /* ---------- filter ---------- */
  const [region, setRegion] = useState('all');
  const [dist, setDist] = useState('all');
  const [semen, setSemen] = useState('all');
  const [status, setStatus] = useState('open');
  const [segmen, setSegmen] = useState('all');
  const [lamaIkut, setLamaIkut] = useState('ya');
  const { first, last } = useMemo(() => {
    let a = '', b = '';
    recs.forEach(r => { if (!a || r.tgl < a) a = r.tgl; if (!b || r.tgl > b) b = r.tgl; });
    return { first: a, last: b };
  }, [recs]);
  const presets = useMemo(() => (last ? presetsFor(last) : []), [last]);
  const [range, setRange] = useState<DateRange>(EMPTY_RANGE);
  const rng = isISO(range.from) && isISO(range.to) ? range : null;
  const opts = useMemo(() => {
    const regions = new Map<string, number>(), dists = new Map<string, { nama: string; ton: number }>();
    recs.forEach(r => {
      if (cocok(dist, r.dist)) regions.set(r.region, (regions.get(r.region) || 0) + r.ton);
      if (cocok(region, r.region)) { const d = dists.get(r.dist) || { nama: r.distNama, ton: 0 }; d.ton += r.ton; dists.set(r.dist, d); }
    });
    return {
      regions: [...regions.entries()].sort((a, b) => (a[0] === 'Lainnya' ? 1 : b[0] === 'Lainnya' ? -1 : b[1] - a[1])).map(([k]) => k),
      dists: [...dists.entries()].sort((a, b) => b[1].ton - a[1].ton).map(([k, x]) => ({ value: k, label: x.nama })),
    };
  }, [recs, region, dist]);
  const changeRegion = (x: string) => { setRegion(x); setDist(d => rapikan(d, recs.filter(r => cocok(x, r.region)).map(r => r.dist))); };
  const changeDist = (x: string) => { setDist(x); setRegion(g => rapikan(g, recs.filter(r => cocok(x, r.dist)).map(r => r.region))); };
  const lainAktif = (status !== 'open' ? 1 : 0) + (segmen !== 'all' ? 1 : 0) + (lamaIkut !== 'ya' ? 1 : 0);
  const filterActive = region !== 'all' || dist !== 'all' || semen !== 'all' || !!rng || lainAktif > 0;
  const resetFilter = () => { setRegion('all'); setDist('all'); setSemen('all'); setStatus('open'); setSegmen('all'); setLamaIkut('ya'); setRange(EMPTY_RANGE); };

  // tanpa rentang tanggal (dipakai grafik per bulan supaya tetap terlihat bulan di sekitarnya)
  const dasar = useMemo(() => recs.filter(o => cocok(region, o.region) && cocok(dist, o.dist) && cocok(semen, o.semen)
    && (status === 'open' || o.status === status) && (segmen === 'all' || (segmen === 'RETAIL' ? o.grup === 'RETAIL' : o.grup !== 'RETAIL'))
    && (lamaIkut === 'ya' || !o.lama)), [recs, region, dist, semen, status, segmen, lamaIkut]);
  const cur = useMemo(() => (rng ? dasar.filter(o => o.tgl >= rng.from && o.tgl <= rng.to) : dasar), [dasar, rng?.from, rng?.to]); // eslint-disable-line react-hooks/exhaustive-deps

  const ring = (xs: Os[]) => ({
    ton: xs.reduce((a, o) => a + o.ton, 0), dos: new Set(xs.map(o => o.dist + o.doNo)).size, toko: new Set(xs.map(o => o.dist + o.cust)).size,
    tua: xs.filter(o => o.umur > UMUR_LAMA).reduce((a, o) => a + o.ton, 0),
  });
  const v = useMemo(() => {
    const per = (j: Jalur) => ring(cur.filter(o => o.jalur === j));
    const byDist = new Map<string, Os[]>(), byToko = new Map<string, Os[]>();
    cur.forEach(o => { (byDist.get(o.dist) || byDist.set(o.dist, []).get(o.dist)!).push(o); const k = o.dist + '|' + o.cust; (byToko.get(k) || byToko.set(k, []).get(k)!).push(o); });
    const umurMax = (xs: Os[]) => xs.reduce((a, o) => Math.max(a, o.umur), 0);
    const selisih = (xs: Os[]) => xs.reduce((a, o) => a + (o.selisih ?? 0), 0);
    return {
      sum: ring(cur), franco: per('Diantar (franco)'), loco: per('Ambil sendiri (loco)'), kapal: per('Kapal / kontainer'),
      lama: cur.filter(o => o.lama).reduce((a, o) => a + o.ton, 0),
      dists: [...byDist.entries()].map(([k, xs]) => ({ key: k, label: xs[0].distNama, ...ring(xs), umurMax: umurMax(xs), selisih: selisih(xs) })).sort((a, b) => b.ton - a.ton),
      tokos: [...byToko.values()].map(xs => ({ key: xs[0].dist + '|' + xs[0].cust, label: xs[0].toko, grup: xs[0].grup, dist: xs[0].distNama, ...ring(xs), umurMax: umurMax(xs) })).sort((a, b) => b.ton - a.ton),
    };
  }, [cur]);

  /* ---------- per bulan tanggal DO: sisa belum dikirim vs sisa dari DO yang terkirim sebagian ---------- */
  const monthly = useMemo(() => {
    const m = new Map<string, { belum: number; sebagian: number }>();
    dasar.forEach(o => { const k = o.tgl.slice(0, 7), x = m.get(k) || { belum: 0, sebagian: 0 }; if (o.status === 'Belum dikirim') x.belum += o.ton; else x.sebagian += o.ton; m.set(k, x); });
    const keys = rng ? [...m.keys()].filter(k => k >= rng.from.slice(0, 7) && k <= rng.to.slice(0, 7)).sort() : [...m.keys()].sort().slice(-12);
    const multiYear = new Set(keys.map(k => k.slice(0, 4))).size > 1;
    return { labels: keys.map(k => MONTHS_ID[+k.slice(5)] + (multiYear ? ` ${k.slice(2, 4)}` : '')), belum: keys.map(k => m.get(k)!.belum), sebagian: keys.map(k => m.get(k)!.sebagian) };
  }, [dasar, rng?.from, rng?.to]); // eslint-disable-line react-hooks/exhaustive-deps

  const [lihat, setLihat] = useState<'dist' | 'toko'>('dist');
  const tertua = useMemo(() => [...cur].sort((a, b) => a.tgl.localeCompare(b.tgl) || b.ton - a.ton), [cur]);
  const [semuaBaris, setSemuaBaris] = useState(false);
  const tampil = semuaBaris ? tertua : tertua.slice(0, LIST_LIMIT);

  const statusLabel = STATUS_OPTS.find(o => o.value === status)!.label;
  const scope = [dist !== 'all' ? teks(dist, d => opts.dists.find(o => o.value === d)?.label || d) : region !== 'all' && teks(region), semen !== 'all' && teks(semen), rng && `DO ${fmtRange(rng)}`].filter(Boolean).join(' · ') || 'Semua';
  const s = v.sum;

  const unduh = () => exportRowsToExcel([{
    name: 'Pesanan toko',
    header: ['Tanggal DO', 'Umur (hari)', 'Status', 'Region', 'Distributor', 'No DO', 'Kode toko', 'Toko', 'Cust group', 'Produk', 'Nama produk', 'Semen', 'Tipe kirim', 'Cara kirim', 'Zona', 'Gudang',
      'Order (zak)', 'Sisa (zak)', 'Sisa (ton)', 'Harga DO (Rp/zak)', 'Harga sekarang (Rp/zak)', 'Harga sekarang berlaku dari', 'Selisih (Rp)', 'Posisi per', 'Posisi lama'],
    rows: tertua.map(o => [o.tgl, o.umur, o.status, o.region, o.distNama, o.doNo, o.cust, o.toko, o.grup, o.produk, o.produkNama, o.semen, o.tipe, o.jalur, o.zona, o.gudang,
      o.order, o.zak, o.ton, o.hargaDo, o.hargaBaru, o.hargaDari, o.selisih, o.dataPer, o.lama ? 'ya' : '']),
  }], `Pesanan_toko_posisi_${posisi}${rng ? `_do_${rng.from}_${rng.to}` : ''}.xlsx`, 'os-do-toko');

  return (
    <>
      <PageHeader title="Pesanan Toko" status={<DataBadge source="j073" />}>
        <p className="text-soft text-[13px] -mt-2">
          DO distributor ke toko dan proyek yang belum terkirim habis (J073). Posisi {posisi ? fmtDate(posisi) : '–'} · DO {first ? fmtDate(first) : '–'} s.d. {last ? fmtDate(last) : '–'}
          {v.lama > 0.05 && <span className="text-amber"> · {fmtTon(v.lama)} ton posisinya lebih dari {LAMA_HARI} hari lebih lama, upload ulang J073 rentang itu supaya terbaru</span>}
        </p>
      </PageHeader>

      <FilterBar label="Filter pesanan toko" stickyMobile={false} className="max-[880px]:grid max-[880px]:grid-cols-2 max-[880px]:gap-2 max-[880px]:[&_select]:w-full max-[880px]:[&_select]:min-w-0"
        lainAktif={lainAktif}
        lain={<>
          <Select label="Status" value={status} onChange={e => setStatus(e.target.value)} style={{ minWidth: 170 }} options={STATUS_OPTS} />
          <Select label="Pelanggan" value={segmen} onChange={e => setSegmen(e.target.value)} style={{ minWidth: 170 }} options={SEGMEN_OPTS} />
          <Select label="Posisi lama" value={lamaIkut} onChange={e => setLamaIkut(e.target.value)} style={{ minWidth: 170 }}
            options={[{ value: 'ya', label: 'Ikut dihitung' }, { value: 'tidak', label: `Tanpa posisi > ${LAMA_HARI} hari` }]} />
        </>}>
        <div className="min-w-[230px] max-[880px]:col-span-2 max-[880px]:min-w-0">
          <DateRangePicker label="Periode DO" value={range} onChange={setRange} min={first} max={last} presets={presets} allowClear placeholder="Semua tanggal DO" />
        </div>
        <MultiSelect label="Region" value={region} onChange={changeRegion} semuaLabel="Semua region" minWidth={140} options={opts.regions.map(r => ({ value: r, label: r }))} />
        <MultiSelect label="Distributor" value={dist} onChange={changeDist} semuaLabel="Semua distributor" minWidth={200} options={opts.dists} />
        <MultiSelect label="Tipe semen" value={semen} onChange={setSemen} semuaLabel="Semua tipe" minWidth={130} options={SEMEN_OPTS} />
        {filterActive && <button type="button" className="btn btn-sm self-end max-[880px]:col-span-2 max-[880px]:justify-center" onClick={resetFilter}>Reset filter</button>}
      </FilterBar>

      <div className="grid-kpi min-[1180px]:grid-cols-4">
        <Kpi title={statusLabel} value={fmtTon(s.ton)} unit="ton" delta={`${fmt(s.dos)} DO · ${fmt(s.toko)} toko · ${fmtTon(s.tua)} ton lebih dari ${UMUR_LAMA} hari`} />
        <Kpi title="Diantar (franco)" value={fmtTon(v.franco.ton)} unit="ton" delta={`${share(v.franco.ton, s.ton)} · ${fmt(v.franco.dos)} DO`} />
        <Kpi title="Ambil sendiri (loco)" value={fmtTon(v.loco.ton)} unit="ton" delta={`${share(v.loco.ton, s.ton)} · ${fmt(v.loco.dos)} DO`} />
        <Kpi title="Kapal / kontainer" value={fmtTon(v.kapal.ton)} unit="ton" delta={`${share(v.kapal.ton, s.ton)} · ${fmt(v.kapal.dos)} DO (FOB / CIF / FAS)`} />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] max-[1100px]:grid-cols-1 gap-4 mt-5">
        <Card title={`Sisa per bulan tanggal DO · ${scope}`}>
          <div className="legend">
            <span><i style={{ background: COLORS.accent }} aria-hidden="true" />Belum dikirim</span>
            <span><i style={{ background: COLORS.sub }} aria-hidden="true" />Sisa dari DO terkirim sebagian</span>
          </div>
          <ChartBox label={chartSRSummary(monthly.labels, monthly.belum.map((x, i) => x + monthly.sebagian[i]), 'ton belum terkirim')} deps={[monthly.labels.join('|'), monthly.belum.join('|'), monthly.sebagian.join('|')]}
            build={() => ({
              type: 'bar',
              data: { labels: monthly.labels, datasets: [
                { label: 'Belum dikirim', data: monthly.belum, backgroundColor: COLORS.accent, maxBarThickness: 26, stack: 's' },
                { label: 'Sisa dari DO terkirim sebagian', data: monthly.sebagian, backgroundColor: COLORS.sub, maxBarThickness: 26, stack: 's' },
              ] },
              options: {
                responsive: true, maintainAspectRatio: false,
                scales: { y: { stacked: true, beginAtZero: true, grid: { color: COLORS.line }, border: { display: false }, title: { display: true, text: 'Ton' }, ticks: { callback: (x: any) => fmtCompact(x) } }, x: { stacked: true, grid: { display: false } } },
                plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c: any) => ` ${c.dataset.label}: ${fmt(c.parsed.y)} ton` } } },
              },
            } as ChartConfiguration)} />
          <p className="text-faint text-[12px] mt-2">Satu batang = sisa ton dari DO yang dibuat bulan itu dan belum terkirim habis. Batang di bulan lama = DO yang menggantung: bisa memang menunggu, bisa juga sudah batal tapi belum ditutup di ERP.</p>
        </Card>
        <Card className="!p-0 overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-4 pt-3.5 mb-2">
            <div className="card-title !m-0">{lihat === 'dist' ? 'Per distributor' : 'Per toko'} · {statusLabel.toLowerCase()}</div>
            <div className="flex gap-1" role="group" aria-label="Kelompokkan">
              <button type="button" className={cx('btn btn-sm', lihat === 'dist' && 'btn-primary')} aria-pressed={lihat === 'dist'} onClick={() => setLihat('dist')}>Distributor</button>
              <button type="button" className={cx('btn btn-sm', lihat === 'toko' && 'btn-primary')} aria-pressed={lihat === 'toko'} onClick={() => setLihat('toko')}>Toko</button>
            </div>
          </div>
          <div className="max-h-[360px] overflow-auto border-t border-line">
            {lihat === 'dist' ? (
              <table className="tbl-dense !min-w-0">
                <caption className="sr-only">Pesanan toko per distributor</caption>
                <thead><tr><th>Distributor</th><th className="num">DO</th><th className="num">Toko</th><th className="num">Ton</th><th className="num" title={`Ton dari DO yang umurnya lebih dari ${UMUR_LAMA} hari`}>&gt; {UMUR_LAMA} hari</th><th className="num">Tertua</th></tr></thead>
                <tbody>
                  {v.dists.length === 0 && <tr><td colSpan={6} className="!text-center !text-faint !p-5">Tidak ada DO pada filter ini.</td></tr>}
                  {v.dists.map(d => (
                    <tr key={d.key}>
                      <td><button type="button" className="link-btn !no-underline font-medium text-left" onClick={() => changeDist(d.key)}>{d.label}</button></td>
                      <td className="num font-mono">{fmt(d.dos)}</td>
                      <td className="num font-mono">{fmt(d.toko)}</td>
                      <td className="num font-mono font-semibold">{fmtTon(d.ton)}</td>
                      <td className={cx('num font-mono', d.tua > 0.05 && 'text-amber')}>{fmtTon(d.tua)}</td>
                      <td className="num font-mono">{fmt(d.umurMax)} hr</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="tbl-dense !min-w-0">
                <caption className="sr-only">Pesanan toko per toko</caption>
                <thead><tr><th>Toko</th><th>Distributor</th><th className="num">DO</th><th className="num">Ton</th><th className="num">Tertua</th></tr></thead>
                <tbody>
                  {v.tokos.length === 0 && <tr><td colSpan={5} className="!text-center !text-faint !p-5">Tidak ada DO pada filter ini.</td></tr>}
                  {v.tokos.slice(0, 100).map(t => (
                    <tr key={t.key}>
                      <td className="text-[12.5px]">{t.label}{t.grup !== 'RETAIL' && <span className="badge neutral ml-1.5 !text-[10.5px]">{judul(t.grup)}</span>}</td>
                      <td className="text-[12px] text-soft">{t.dist}</td>
                      <td className="num font-mono">{fmt(t.dos)}</td>
                      <td className="num font-mono font-semibold">{fmtTon(t.ton)}</td>
                      <td className="num font-mono">{fmt(t.umurMax)} hr</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {lihat === 'toko' && v.tokos.length > 100 && <p className="text-faint text-[12px] px-4 py-2 border-t border-line">100 toko dengan sisa terbesar dari {fmt(v.tokos.length)}; semua ada di Download Excel.</p>}
        </Card>
      </div>

      <h2 className="section-title">Sisa per distributor <span className="n">ton · cara kirim x tipe semen · {statusLabel.toLowerCase()} · {scope}</span></h2>
      <JalurTable recs={cur} />

      <div className="flex items-baseline justify-between flex-wrap gap-2.5 mt-[38px] mb-3.5">
        <h2 className="section-title !m-0">DO tertua <span className="n">{fmt(tampil.length)} dari {fmt(cur.length)} baris · {statusLabel.toLowerCase()} · {scope}</span></h2>
        {canDownload('os-do-toko') && (
          <button type="button" className="btn" onClick={unduh} disabled={!cur.length}><FileIcon />Download Excel ({fmt(cur.length)} baris)</button>
        )}
      </div>
      <TableWrap>
        <table className="tbl-dense">
          <caption className="sr-only">DO toko yang belum terkirim habis, paling lama dulu</caption>
          <thead><tr>
            <Th>Tanggal DO</Th><Th num>Umur</Th><Th>Distributor</Th><Th>Toko</Th><Th>Cara kirim · zona</Th><Th>Produk</Th>
            <Th num>Order (zak)</Th><Th num>Sisa (zak)</Th><Th num>Sisa (ton)</Th>
            <Th num title="(Product Price di DO − harga ERP hari ini) × sisa zak. Minus = DO lama lebih murah dari harga sekarang">Selisih harga</Th><Th>Status</Th>
          </tr></thead>
          <tbody>
            {tampil.length === 0 && <tr><td colSpan={11} className="!text-center !text-faint !p-5">Tidak ada DO pada filter ini.</td></tr>}
            {tampil.map(o => (
              <tr key={o.dist + o.doNo + o.produk + o.zak}>
                <td className="whitespace-nowrap">{fmtDate(o.tgl)} <span className="font-mono text-[11px] text-faint">{o.doNo}</span></td>
                <td className={cx('num font-mono whitespace-nowrap', o.umur > UMUR_LAMA && 'text-amber')}>{fmt(o.umur)} hari</td>
                <td className="whitespace-nowrap text-[12.5px]">{o.distNama}</td>
                <td className="text-[12.5px] whitespace-nowrap max-w-[240px] truncate" title={o.toko}>{o.toko}{o.grup !== 'RETAIL' && <span className="badge neutral ml-1.5 !text-[10.5px]">{judul(o.grup)}</span>}</td>
                <td className="text-[12px] whitespace-nowrap">{o.jalur.split(' (')[0]} <span className="text-faint">{o.tipe}</span> · {o.zona}</td>
                <td className="whitespace-nowrap text-[12px]">{o.produk}</td>
                <td className="num font-mono">{fmt(o.order)}</td>
                <td className="num font-mono">{fmt(o.zak)}</td>
                <td className="num font-mono font-semibold">{fmtTon(o.ton)}</td>
                <td className={cx('num font-mono whitespace-nowrap', (o.selisih ?? 0) < 0 && 'text-red')}
                  title={o.hargaDo != null ? `Harga DO ${fmtIDR(o.hargaDo)}/zak · sekarang ${o.hargaBaru == null ? 'belum ada' : fmtIDR(o.hargaBaru) + '/zak'}` : undefined}>
                  {o.selisih == null ? <span className="text-faint">–</span> : fmtIDRCompact(o.selisih)}
                </td>
                <td className="whitespace-nowrap">{o.status === 'Terkirim sebagian' ? <Badge variant="warn">Sebagian</Badge> : <Badge variant="neutral">Belum dikirim</Badge>}
                  {o.lama && <span className="text-amber text-[11px] ml-1.5" title="Posisi sisa dari unduhan J073 yang lama">posisi {fmtDate(o.dataPer!)}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {cur.length > LIST_LIMIT && (
        <button type="button" className="btn btn-sm mt-3" onClick={() => setSemuaBaris(x => !x)}>{semuaBaris ? `Tampilkan ${LIST_LIMIT} tertua` : `Tampilkan semua ${fmt(cur.length)} baris`}</button>
      )}

      <p className="text-faint text-[12px] mt-4 leading-relaxed max-w-[900px]">
        Sisa dari kolom Qty Remains J073 (Order Qty − Qty Delivery − retur), posisi saat file J073 diunduh. J073 diunduh per rentang tanggal DO, jadi DO lama hanya
        diperbarui kalau tanggalnya ikut unduhan. Cara kirim dari kode tipe kirim DO: L… = ambil sendiri di gudang, F… = diantar, FOB / CIF / FAS = kapal atau kontainer.
        Selisih harga = (Product Price di DO − harga ERP yang berlaku hari ini untuk produk, tipe kirim, zona, dan gudang yang sama) × sisa zak; minus berarti DO lama lebih
        murah dari harga sekarang. Pesanan distributor ke pabrik ada di <Link to="/logistik-pabrik">Order ke Pabrik</Link>.
      </p>
    </>
  );
}

/** Tabel seperti laporan outstanding pabrik: baris = distributor, kolom = cara kirim x tipe semen, total ton, selisih harga. */
function JalurTable({ recs }: { recs: Os[] }) {
  const t = useMemo(() => {
    const usedJalur = JALUR.filter(j => recs.some(r => r.jalur === j));
    const semenOf = (j: string) => SEMEN_ORDER.filter(sm => recs.some(r => r.jalur === j && r.semen === sm));
    const cols = usedJalur.flatMap(j => semenOf(j).map(sm => ({ j, sm })));
    const cell = new Map<string, number>();
    const add = (k: string, x: number) => cell.set(k, (cell.get(k) || 0) + x);
    const nama = new Map<string, string>();
    recs.forEach(r => {
      nama.set(r.dist, r.distNama);
      for (const d of [r.dist, '__total']) { add(`${d}|${r.jalur}|${r.semen}`, r.ton); add(`${d}|sum`, r.ton); add(`${d}|sel`, r.selisih ?? 0); }
    });
    const dists = [...nama.keys()].sort((a, b) => (cell.get(`${b}|sum`) || 0) - (cell.get(`${a}|sum`) || 0));
    return { usedJalur, semenOf, cols, dists, nama, get: (k: string) => cell.get(k) || 0 };
  }, [recs]);
  if (!t.cols.length) return <div className="card text-faint text-[13px]">Tidak ada DO pada filter ini.</div>;
  const num = (x: number) => (x ? fmtTon(x) : '–');
  const line = (d: string, strong?: boolean) => [
    ...t.cols.map(c => <td key={`${c.j}${c.sm}`} className="num font-mono">{num(t.get(`${d}|${c.j}|${c.sm}`))}</td>),
    <td key="sum" className="num font-mono font-semibold">{num(t.get(`${d}|sum`))}</td>,
    <td key="sel" className={cx('num font-mono whitespace-nowrap otb-sep', strong && 'font-semibold', t.get(`${d}|sel`) < 0 && 'text-red')}>{t.get(`${d}|sel`) ? fmtIDRCompact(t.get(`${d}|sel`)) : '–'}</td>,
  ];
  return (
    <TableWrap>
      <table className="tbl-dense otb">
        <caption className="sr-only">Sisa pesanan toko per distributor, cara kirim, dan tipe semen</caption>
        <thead>
          <tr>
            <th rowSpan={2} className="align-bottom">Distributor</th>
            {t.usedJalur.map(j => <th key={j} colSpan={t.semenOf(j).length} className="!text-center">{j}</th>)}
            <th rowSpan={2} className="num align-bottom">Total (ton)</th>
            <th rowSpan={2} className="num align-bottom otb-sep" title="(Harga DO − harga sekarang) × sisa zak. Minus = DO lama lebih murah">Selisih harga</th>
          </tr>
          <tr>{t.cols.map(c => <th key={`${c.j}${c.sm}`} className="num">{c.sm}</th>)}</tr>
        </thead>
        <tbody>{t.dists.map(d => <tr key={d}><td className="font-medium">{t.nama.get(d)}</td>{line(d)}</tr>)}</tbody>
        <tfoot><tr><td>Total</td>{line('__total', true)}</tr></tfoot>
      </table>
    </TableWrap>
  );
}
