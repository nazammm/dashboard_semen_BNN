import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { addBasemap } from '../lib/basemap';
import { Link } from 'react-router-dom';
import { DataSource } from '../lib/data';
import { useAsync, useDocTitle } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { COLORS, fmt } from '../lib/format';
import { fmtDate } from '../lib/dates';
import type { Row } from '../lib/types';
import { DataBadge } from '../components/DataStatus';
import { Card, ErrorBox, FileIcon, FilterBar, Kpi, PageHeader, PageSkeleton, Select, TableWrap, cx } from '../components/ui';
import { exportRowsToExcel } from '../lib/xlsx';

/* ============================================================================
   Stock Semen: stok gudang per tanggal, daerah, dan produk. Sumber: ERP Antrian Gudang (Nazam Auto Task,
   27_stok_erp_kapal.sql; gudang ERP → daerah di tabel Gudang ERP stok) atau file stok harian lama (Kelola Data → Stock).
   Region dari tabel Daerah stok.
   - KPI dan tabel: posisi satu tanggal (bawaan tanggal terakhir), dibanding tanggal sebelumnya yang ada
   - Peta: stok per gudang ERP pada tanggal terpilih (titik dari tabel Lokasi gudang, 29_gudang_peta.sql)
============================================================================ */

const fmtTon = (t: number) => fmt(t, Math.abs(t) < 10 && t % 1 ? 1 : 0);
const fmtDelta = (d: number) => (Math.abs(d) < 0.05 ? '0' : (d > 0 ? '+' : '−') + fmtTon(Math.abs(d)));
/** Ada perubahan berarti dibanding tanggal sebelumnya (stok sama persis tidak ditampilkan). */
const berubah = (x: number, p: number | null) => p != null && Math.abs(x - p) >= 0.05;
const JENIS = [
  { value: 'STR', label: 'Tiga Roda (STR)', color: COLORS.accent },
  { value: 'RJW', label: 'Rajawali (RJW)', color: COLORS.mark },
  { value: 'CWC', label: 'Semen putih (CWC)', color: COLORS.amber },
];
const URUT_PRODUK = ['PCC 50', 'PCC 40', 'WC 40', 'RAJAWALI 50', 'RAJAWALI 40'];
const urutProduk = (a: string, b: string) => {
  const ia = URUT_PRODUK.indexOf(a), ib = URUT_PRODUK.indexOf(b);
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
};

export default function Stock() {
  useDocTitle('Stok Gudang & Kapal');
  const load = useAsync(async () => {
    const [info, harian] = await Promise.all([DataSource.stockInfo(), DataSource.stockHarian()]);
    return { info, harian };
  }, []);
  if (load.error) return <ErrorBox error={load.error} />;
  if (!load.data) return <PageSkeleton />;
  if (!load.data.info?.tanggal_terakhir) return <EmptyState />;
  return <Body info={load.data.info} harian={load.data.harian} />;
}

function EmptyState() {
  const { pageAllowed } = useAuth();
  return (
    <>
      <PageHeader title="Stok Gudang &amp; Kapal" />
      <div className="card max-w-[620px]">
        <h2 className="!text-[20px]">Belum ada data stok</h2>
        <p className="text-soft text-[13.5px] mt-2 leading-relaxed">
          Stok dibaca langsung dari ERP oleh Nazam Auto Task (bagian Stock), atau dari file Stock Semen bulanan yang diunggah admin di Kelola Data.
        </p>
        {pageAllowed('kelola-data') && <Link to="/kelola-data?data=stock" className="btn btn-primary no-underline mt-4">Upload file stok</Link>}
      </div>
    </>
  );
}

function Body({ info, harian }: { info: Row; harian: Row[] }) {
  const { canDownload } = useAuth();
  const dates = useMemo(() => [...new Set(harian.map(r => String(r.tanggal).slice(0, 10)))].sort().reverse(), [harian]);
  const [tgl, setTgl] = useState(() => String(info.tanggal_terakhir).slice(0, 10));
  const prev = dates[dates.indexOf(tgl) + 1] || null;
  const [region, setRegion] = useState('all');
  const [jenis, setJenis] = useState('all');
  const [satuan, setSatuan] = useState<'ton' | 'zak'>('ton');

  const detail = useAsync(() => DataSource.stockTanggal(prev ? [tgl, prev] : [tgl]), [tgl, prev]);
  const rows = detail.data || [];
  const cocok = (r: Row) => (region === 'all' || r.region === region) && (jenis === 'all' || r.jenis === jenis);

  // urutan region mengikuti urutan daerah di file stok
  const regionOrder = useMemo(() => {
    const m = new Map<string, number>();
    rows.forEach(r => { const u = Number(r.urutan); const reg = String(r.region); m.set(reg, Math.min(m.get(reg) ?? 1e9, u)); });
    return (a: string, b: string) => (a === 'Tanpa region' ? 1 : b === 'Tanpa region' ? -1 : (m.get(a) ?? 1e9) - (m.get(b) ?? 1e9) || a.localeCompare(b));
  }, [rows]);
  const regions = useMemo(() => [...new Set(harian.map(r => String(r.region)))].sort(regionOrder), [harian, regionOrder]);

  /* ---------- posisi tanggal terpilih vs tanggal sebelumnya ---------- */
  const v = useMemo(() => {
    const now = rows.filter(r => String(r.tanggal).slice(0, 10) === tgl && cocok(r));
    const before = prev ? rows.filter(r => String(r.tanggal).slice(0, 10) === prev && cocok(r)) : [];
    const sum = (rs: Row[], f: (r: Row) => boolean = () => true) => rs.filter(f).reduce((a, r) => a + Number(r.ton || 0), 0);
    const produk = [...new Set(now.map(r => String(r.produk)))].sort(urutProduk);
    // per daerah (dikelompokkan per region)
    type D = { region: string; daerah: string; urutan: number; nilai: Record<string, number>; ton: number; tonPrev: number | null };
    const byD = new Map<string, D>();
    now.forEach(r => {
      const k = String(r.daerah);
      const d = byD.get(k) || { region: String(r.region), daerah: k, urutan: Number(r.urutan), nilai: {}, ton: 0, tonPrev: prev ? 0 : null };
      d.nilai[String(r.produk)] = (d.nilai[String(r.produk)] || 0) + Number(satuan === 'ton' ? r.ton : r.zak);
      d.ton += Number(r.ton || 0);
      byD.set(k, d);
    });
    before.forEach(r => { const d = byD.get(String(r.daerah)); if (d) d.tonPrev = (d.tonPrev || 0) + Number(r.ton || 0); });
    const daerah = [...byD.values()].sort((a, b) => regionOrder(a.region, b.region) || a.urutan - b.urutan || a.daerah.localeCompare(b.daerah));
    const grup = [...new Set(daerah.map(d => d.region))].map(reg => {
      const ds = daerah.filter(d => d.region === reg);
      const nilai: Record<string, number> = {};
      ds.forEach(d => produk.forEach(p => { nilai[p] = (nilai[p] || 0) + (d.nilai[p] || 0); }));
      return { region: reg, daerah: ds, nilai, ton: ds.reduce((a, d) => a + d.ton, 0), tonPrev: prev ? ds.reduce((a, d) => a + (d.tonPrev || 0), 0) : null };
    });
    return {
      produk, daerah, grup,
      total: sum(now), totalPrev: prev ? sum(before) : null,
      perJenis: JENIS.map(j => ({ ...j, ton: sum(now, r => r.jenis === j.value), prev: prev ? sum(before, r => r.jenis === j.value) : null })),
    };
  }, [rows, tgl, prev, region, jenis, satuan, regionOrder]);

  const scope = [region !== 'all' && region, jenis !== 'all' && JENIS.find(j => j.value === jenis)?.label].filter(Boolean).join(' · ') || 'Semua region';
  const prevLabel = prev ? fmtDate(prev) : null;
  const filterActive = region !== 'all' || jenis !== 'all';
  const nilai = (x: number) => (satuan === 'ton' ? fmtTon(x) : fmt(x));

  const [buka, setBuka] = useState<Set<string>>(() => new Set());
  const toggle = (reg: string) => setBuka(s => { const n = new Set(s); if (n.has(reg)) n.delete(reg); else n.add(reg); return n; });
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      await exportRowsToExcel([{
        name: `Stok ${tgl}`,
        header: ['Region', 'Daerah', ...v.produk.map(p => `${p} (${satuan})`), 'Total (ton)', ...(prev ? [`Total ${prev} (ton)`, 'Perubahan (ton)'] : [])],
        rows: v.daerah.map(d => [d.region, d.daerah, ...v.produk.map(p => d.nilai[p] || 0), d.ton, ...(prev ? [d.tonPrev || 0, d.ton - (d.tonPrev || 0)] : [])]),
        widths: [14, 26, ...v.produk.map(() => 13), 12, ...(prev ? [16, 14] : [])],
      }], `Stock_Semen_${tgl}.xlsx`, 'stock');
    } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader title="Stok Gudang &amp; Kapal" status={<DataBadge source="stock" />}>
        <p className="text-soft text-[13px] -mt-2">
          Posisi {fmtDate(tgl)}{prevLabel ? `, dibanding ${prevLabel}` : ''} · data {fmt(info.jumlah_tanggal)} tanggal
          ({fmtDate(String(info.tanggal_awal).slice(0, 10))} s.d. {fmtDate(String(info.tanggal_terakhir).slice(0, 10))})
        </p>
      </PageHeader>

      <FilterBar label="Filter stok" stickyMobile={false} className="max-[880px]:grid max-[880px]:grid-cols-2 max-[880px]:gap-2 max-[880px]:[&_select]:w-full max-[880px]:[&_select]:min-w-0">
        <Select label="Tanggal" value={tgl} onChange={e => setTgl(e.target.value)} style={{ minWidth: 140 }}
          options={dates.map(d => ({ value: d, label: fmtDate(d) }))} />
        <Select label="Region" value={region} onChange={e => setRegion(e.target.value)} style={{ minWidth: 140 }}
          options={[{ value: 'all', label: 'Semua Region' }, ...regions.map(r => ({ value: r, label: r }))]} />
        <Select label="Jenis" value={jenis} onChange={e => setJenis(e.target.value)} style={{ minWidth: 150 }}
          options={[{ value: 'all', label: 'Semua Jenis' }, ...JENIS.map(j => ({ value: j.value, label: j.label }))]} />
        <Select label="Satuan tabel" value={satuan} onChange={e => setSatuan(e.target.value as 'ton' | 'zak')} style={{ minWidth: 110 }}
          options={[{ value: 'ton', label: 'Ton' }, { value: 'zak', label: 'Zak' }]} />
        {filterActive && <button type="button" className="btn btn-sm self-end max-[880px]:col-span-2 max-[880px]:justify-center" onClick={() => { setRegion('all'); setJenis('all'); }}>Reset filter</button>}
      </FilterBar>

      {detail.error && <div className="mb-3"><ErrorBox error={detail.error} /></div>}

      <div className="grid-kpi">
        <Kpi title={`Total stok · ${scope}`} value={fmtTon(v.total)} unit="ton"
          delta={berubah(v.total, v.totalPrev) ? `${fmtDelta(v.total - v.totalPrev!)} ton dari ${prevLabel}` : undefined} />
        {v.perJenis.map(j => (
          <Kpi key={j.value} title={j.label} value={fmtTon(j.ton)} unit="ton"
            delta={berubah(j.ton, j.prev) ? `${fmtDelta(j.ton - j.prev!)} ton dari ${prevLabel}` : undefined} />
        ))}
      </div>

      <PetaStok tgl={tgl} prev={prev} region={region} jenis={jenis} scope={scope} />

      <div className="flex items-baseline justify-between flex-wrap gap-2.5 mt-[38px] mb-3.5">
        <h2 className="section-title !m-0">Stok per daerah <span className="n">{satuan} · {fmtDate(tgl)} · {scope}</span></h2>
        {canDownload('stock') && (
          <button type="button" className="btn" onClick={download} disabled={busy || !v.daerah.length}>
            <FileIcon />{busy ? 'Menyiapkan…' : 'Download Excel'}
          </button>
        )}
      </div>
      <TableWrap>
        <table className={cx(detail.loading && detail.data && 'opacity-60')}>
          <caption className="sr-only">Stok semen per daerah dan produk</caption>
          <thead>
            <tr>
              <th>Daerah</th>
              {v.produk.map(p => <th key={p} className="num">{p}</th>)}
              <th className="num">Total (ton)</th>
              {prev && <th className="num">Perubahan (ton)</th>}
            </tr>
          </thead>
          <tbody>
            {!detail.data && <tr><td colSpan={v.produk.length + 3} className="!text-center !text-faint !p-5">Memuat…</td></tr>}
            {detail.data && !v.daerah.length && <tr><td colSpan={v.produk.length + 3} className="!text-center !text-faint !p-5">Tidak ada stok pada filter ini.</td></tr>}
            {v.grup.map(g => (
              <RegionRows key={g.region} g={g} produk={v.produk} prev={!!prev} nilai={nilai}
                buka={region !== 'all' || buka.has(g.region)} onToggle={region === 'all' ? () => toggle(g.region) : undefined} />
            ))}
          </tbody>
          {v.grup.length > 1 && (
            <tfoot>
              <tr className="font-semibold">
                <td>Total</td>
                {v.produk.map(p => <td key={p} className="num font-mono">{nilai(v.grup.reduce((a, g) => a + (g.nilai[p] || 0), 0))}</td>)}
                <td className="num font-mono">{fmtTon(v.total)}</td>
                {prev && <td className="num font-mono">{fmtDelta(v.total - (v.totalPrev || 0))}</td>}
              </tr>
            </tfoot>
          )}
        </table>
      </TableWrap>

      <Kapal region={region} totalStok={v.total} scope={scope} />
    </>
  );
}

/* ============================================================================
   Peta stok gudang: satu titik per lokasi gudang (gudang yang berbagi titik digabung), besar titik = ton.
   Hijau = gudang yang dihitung ke daerah stok; abu-abu bergaris = stok ada di ERP tapi gudangnya belum/tidak dihitung
   (transit, virtual, atau belum diberi daerah di Kelola Data → Gudang ERP stok).
============================================================================ */
interface TitikGudang { kunci: string; lat: number; lng: number; gudang: { nama: string; dist: string; daerah: string | null; ton: number; prev: number | null; jenis: Record<string, number> }[]; ton: number; dihitung: boolean }

function PetaStok({ tgl, prev, region, jenis, scope }: { tgl: string; prev: string | null; region: string; jenis: string; scope: string }) {
  const { pageAllowed } = useAuth();
  const load = useAsync(() => DataSource.stockPeta(prev ? [tgl, prev] : [tgl]), [tgl, prev]);
  const [tidakDihitung, setTidakDihitung] = useState(true);
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  const data = useMemo(() => {
    const rows = (load.data || []).filter(r => (jenis === 'all' || r.jenis === jenis) && (region === 'all' || r.region === region));
    type G = TitikGudang['gudang'][number] & { lat: number | null; lng: number | null };
    const per = new Map<string, G>();
    rows.forEach(r => {
      const k = `${r.dist_code}|${r.gudang_kode}`;
      const g = per.get(k) || { nama: String(r.gudang), dist: String(r.dist_code), daerah: r.daerah ? String(r.daerah) : null, ton: 0, prev: prev ? 0 : null, jenis: {},
        lat: r.lat == null ? null : Number(r.lat), lng: r.lng == null ? null : Number(r.lng) };
      const t = Number(r.ton || 0);
      if (String(r.tanggal).slice(0, 10) === tgl) { g.ton += t; g.jenis[String(r.jenis)] = (g.jenis[String(r.jenis)] || 0) + t; }
      else if (g.prev != null) g.prev += t;
      per.set(k, g);
    });
    const ada = [...per.values()].filter(g => g.ton > 0.05);
    const titik = new Map<string, TitikGudang>();
    ada.filter(g => g.lat != null && g.lng != null && (tidakDihitung || g.daerah)).forEach(g => {
      const k = `${g.lat!.toFixed(4)},${g.lng!.toFixed(4)}`;
      const t = titik.get(k) || { kunci: k, lat: g.lat!, lng: g.lng!, gudang: [], ton: 0, dihitung: false };
      t.gudang.push(g); t.ton += g.ton; t.dihitung = t.dihitung || !!g.daerah;
      titik.set(k, t);
    });
    return {
      titik: [...titik.values()].sort((a, b) => b.ton - a.ton),
      tanpaTitik: ada.filter(g => g.lat == null || g.lng == null).sort((a, b) => b.ton - a.ton),
      tonTidakDihitung: ada.filter(g => !g.daerah).reduce((a, g) => a + g.ton, 0),
      kosong: !(load.data || []).length,
    };
  }, [load.data, tgl, prev, region, jenis, tidakDihitung]);

  useEffect(() => {
    if (!el.current || mapRef.current) return;
    const map = L.map(el.current, { scrollWheelZoom: false, preferCanvas: true, zoomControl: false }).setView([-2.5, 104.5], 5);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    addBasemap(map);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    return () => { map.remove(); mapRef.current = null; layerRef.current = null; };
  }, [data.kosong]);

  useEffect(() => {
    const map = mapRef.current, layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const maks = Math.max(1, ...data.titik.map(t => t.ton));
    const esc = (x: string) => x.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    data.titik.forEach(t => {
      const r = 6 + 24 * Math.sqrt(t.ton / maks);
      const m = L.circleMarker([t.lat, t.lng], t.dihitung
        ? { radius: r, color: '#fff', weight: 1.5, fillColor: COLORS.accent, fillOpacity: 0.78 }
        : { radius: r, color: '#7a8691', weight: 1.5, dashArray: '3 3', fillColor: '#b9c1cc', fillOpacity: 0.35 });
      const isi = t.gudang.map(g => {
        const per = JENIS.filter(j => g.jenis[j.value] > 0.05).map(j => `${j.label}: ${fmtTon(g.jenis[j.value])} ton`).join('<br>');
        const d = g.prev != null && berubah(g.ton, g.prev) ? `<br><span style="color:${g.ton >= g.prev ? '#1d6b4f' : '#b42318'}">${fmtDelta(g.ton - g.prev)} ton dari ${fmtDate(prev!)}</span>` : '';
        return `<b>${esc(g.nama)}</b> <span style="color:#6b7280">· ${esc(g.dist)}</span><br>${g.daerah ? `Daerah ${esc(g.daerah)}` : '<i>Tidak dihitung ke daerah stok</i>'}<br><b>${fmtTon(g.ton)}</b> ton${per ? '<br>' + per : ''}${d}`;
      }).join('<hr style="margin:6px 0;border:0;border-top:1px solid #e5e7eb">');
      m.bindPopup(isi);
      m.bindTooltip(`${t.gudang.map(g => g.nama).join(', ')} · ${fmtTon(t.ton)} ton`, { direction: 'top', offset: [0, -r] });
      layer.addLayer(m);
      // label nama + ton di samping titik yang dihitung, supaya peta terbaca tanpa diklik
      if (t.dihitung) layer.addLayer(L.marker([t.lat, t.lng], {
        interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'peta-label', iconSize: [0, 0], iconAnchor: [-r - 4, 9],
          html: `<span>${esc(t.gudang.filter(g => g.daerah).map(g => g.daerah!).filter((x, i, a) => a.indexOf(x) === i).join(' · '))}</span><b>${fmtTon(t.ton)} t</b>` }),
      }));
    });
    if (data.titik.length) map.fitBounds(L.latLngBounds(data.titik.map(t => [t.lat, t.lng] as [number, number])), { padding: [40, 40], maxZoom: 9 });
    setTimeout(() => map.invalidateSize(), 50);
  }, [data, prev]);

  return (
    <Card title={`Peta stok gudang · ${fmtDate(tgl)} · ${scope}`} className="mt-4">
      {load.error && <ErrorBox error={load.error} />}
      {!load.data && !load.error && <div className="h-[460px] grid place-items-center text-faint">Memuat peta…</div>}
      {load.data && data.kosong && (
        <p className="text-soft text-[13px]">Peta tersedia untuk stok yang dibaca langsung dari ERP (Nazam Auto Task, bagian Stock). Tanggal ini berasal dari file stok lama.</p>
      )}
      {load.data && !data.kosong && (
        <>
          <div className="flex items-center flex-wrap gap-x-5 gap-y-1.5 text-[12.5px] text-soft mb-2">
            <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="w-3 h-3 rounded-full" style={{ background: COLORS.accent }} />Gudang dihitung ke stok daerah</span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={tidakDihitung} onChange={e => setTidakDihitung(e.target.checked)} />
              <span aria-hidden="true" className="w-3 h-3 rounded-full border border-dashed border-[#7a8691] bg-[#b9c1cc]/40" />
              Gudang transit / belum dihitung{data.tonTidakDihitung > 0.05 ? ` (${fmtTon(data.tonTidakDihitung)} ton, tidak masuk total)` : ''}
            </label>
            <span>Besar titik = ton stok · klik titik untuk rincian</span>
          </div>
          <div ref={el} className="h-[460px] max-[700px]:h-[340px] rounded-md overflow-hidden border border-line" role="region" aria-label="Peta stok per gudang" />
          {data.tanpaTitik.length > 0 && (
            <p className="text-[12.5px] text-soft mt-2">
              Belum ada titik peta: {data.tanpaTitik.map(g => `${g.nama} (${g.dist}, ${fmtTon(g.ton)} ton)`).join('; ')}.
              {pageAllowed('kelola-data') && <> Isi di <Link to="/kelola-data?data=tabel">Kelola Data → Tabel → Lokasi gudang</Link>.</>}
            </p>
          )}
        </>
      )}
    </Card>
  );
}

/* ============================================================================
   Barang di kapal (ERP Logistic: Shipping Schedule + Voyage Current + PO For Logistic, 27_stok_erp_kapal.sql)
   - kartu: ton di kapal (berlayar + bongkar), sedang muat, terjadwal, stok + di kapal
   - tabel: kapal per distributor dengan tahap dan perkiraan tiba
   - lama muat / berlayar / bongkar per distributor (3 bulan terakhir)
============================================================================ */
const TAHAP: Record<string, { label: string; cls: string }> = {
  b_terjadwal: { label: 'Terjadwal', cls: 'text-soft' },
  c_muat: { label: 'Sedang muat', cls: 'text-[#9a6b00]' },
  d_berlayar: { label: 'Berlayar', cls: 'text-pri font-semibold' },
  e_bongkar: { label: 'Tiba, bongkar', cls: 'text-[#1d6b4f] font-semibold' },
  f_selesai: { label: 'Selesai bongkar', cls: 'text-faint' },
};
const hariIni = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
const tglPendek = (v: unknown) => (v ? new Date(String(v).slice(0, 10) + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) : '–');

function Kapal({ region, totalStok, scope }: { region: string; totalStok: number; scope: string }) {
  const load = useAsync(async () => {
    const [kapal, waktu] = await Promise.all([DataSource.kapal(), DataSource.kapalWaktu()]);
    return { kapal, waktu };
  }, []);
  const [semua, setSemua] = useState(false);
  const v = useMemo(() => {
    if (!load.data) return null;
    const today = hariIni();
    const batasJadwal = new Date(Date.now() + 14 * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
    const rows = load.data.kapal.filter((r: Row) => (region === 'all' || r.region === region) && r.tahap !== 'f_selesai')
      // jadwal lama yang tidak pernah berangkat tidak ditampilkan
      .filter((r: Row) => r.tahap !== 'b_terjadwal' || String(r.est_berangkat || r.est_muat || '').slice(0, 10) >= new Date(Date.now() - 7 * 864e5).toLocaleDateString('en-CA'))
      .sort((a: Row, b: Row) => String(a.tahap).localeCompare(String(b.tahap)) * -1 || String(a.perkiraan_tiba || '9').localeCompare(String(b.perkiraan_tiba || '9')));
    const n = (x: unknown) => Number(x || 0);
    const ton = (f: (r: Row) => boolean) => rows.filter(f).reduce((a: number, r: Row) => a + n(r.ton_os), 0);
    const ada = (f: (r: Row) => boolean) => rows.filter(f).length;
    const laut = (r: Row) => r.tahap === 'd_berlayar' || r.tahap === 'e_bongkar';
    const adaPo = rows.some((r: Row) => r.ton != null);
    // lama per distributor, 3 bulan terakhir
    const awal = new Date(); awal.setMonth(awal.getMonth() - 3);
    const batas = awal.toLocaleDateString('en-CA');
    const m = new Map<string, { kode: string; voyage: number; muat: number[]; layar: number[]; bongkar: number[]; maksMuat: number; maksBongkar: number }>();
    load.data.waktu.filter((r: Row) => (region === 'all' || r.region === region) && String(r.periode).slice(0, 10) >= batas).forEach((r: Row) => {
      const k = String(r.dist_code);
      const x = m.get(k) || { kode: String(r.kode || k), voyage: 0, muat: [], layar: [], bongkar: [], maksMuat: 0, maksBongkar: 0 };
      const w = n(r.voyage); x.voyage += w;
      if (r.hari_muat != null) x.muat.push(n(r.hari_muat), w);
      if (r.hari_layar != null) x.layar.push(n(r.hari_layar), w);
      if (r.hari_bongkar != null) x.bongkar.push(n(r.hari_bongkar), w);
      x.maksMuat = Math.max(x.maksMuat, n(r.maks_muat)); x.maksBongkar = Math.max(x.maksBongkar, n(r.maks_bongkar));
      m.set(k, x);
    });
    const rata = (a: number[]) => { let s = 0, w = 0; for (let i = 0; i < a.length; i += 2) { s += a[i] * a[i + 1]; w += a[i + 1]; } return w ? s / w : null; };
    const waktu = [...m.values()].map(x => ({ ...x, rMuat: rata(x.muat), rLayar: rata(x.layar), rBongkar: rata(x.bongkar) })).sort((a, b) => a.kode.localeCompare(b.kode));
    return {
      rows, adaPo, waktu, today,
      tonLaut: ton(laut), kapalLaut: ada(laut),
      tonMuat: ton(r => r.tahap === 'c_muat'), kapalMuat: ada(r => r.tahap === 'c_muat'),
      kapalJadwal: ada(r => r.tahap === 'b_terjadwal' && String(r.est_berangkat || r.est_muat || '').slice(0, 10) <= batasJadwal),
      tonJadwal: ton(r => r.tahap === 'b_terjadwal'),
    };
  }, [load.data, region]);

  if (load.error) return null;   // 27_stok_erp_kapal.sql belum dijalankan: bagian ini tidak tampil
  if (!v) return null;
  if (!load.data!.kapal.length && !load.data!.waktu.length) return null;
  const tampil = semua ? v.rows : v.rows.slice(0, 15);
  const tonTeks = (x: number) => (v.adaPo ? `${fmtTon(x)} ton` : '–');
  return (
    <>
      <div className="flex items-baseline justify-between flex-wrap gap-2.5 mt-[38px] mb-3.5">
        <h2 className="section-title !m-0">Barang di kapal <span className="n">{scope} · ERP Logistic</span></h2>
        <DataBadge source="kapal" />
      </div>
      <div className="grid-kpi">
        <Kpi title="Di laut + sedang bongkar" value={v.adaPo ? fmtTon(v.tonLaut) : fmt(v.kapalLaut)} unit={v.adaPo ? 'ton' : 'kapal'}
          delta={<span className="text-faint text-[11.5px]">{fmt(v.kapalLaut)} kapal{v.adaPo ? ', belum diterima gudang' : ''}</span>} />
        <Kpi title="Sedang muat" value={v.adaPo ? fmtTon(v.tonMuat) : fmt(v.kapalMuat)} unit={v.adaPo ? 'ton' : 'kapal'}
          delta={<span className="text-faint text-[11.5px]">{fmt(v.kapalMuat)} kapal di pelabuhan asal</span>} />
        <Kpi title="Terjadwal 14 hari ke depan" value={fmt(v.kapalJadwal)} unit="kapal"
          delta={v.adaPo && v.tonJadwal ? <span className="text-faint text-[11.5px]">{fmtTon(v.tonJadwal)} ton PO terjadwal</span> : undefined} />
        {v.adaPo && (
          <Kpi title="Stok + di laut" value={fmtTon(totalStok + v.tonLaut)} unit="ton"
            delta={<span className="text-faint text-[11.5px]">stok gudang {fmtTon(totalStok)} + di kapal {fmtTon(v.tonLaut)}</span>} />
        )}
      </div>
      {!v.adaPo && <p className="text-faint text-[12px] mt-2">Ton per kapal muncul setelah PO ke prinsipal ikut ditarik (Nazam Auto Task, bagian Kapal).</p>}

      {v.rows.length > 0 && (
        <TableWrap className="mt-4">
          <table>
            <caption className="sr-only">Kapal per distributor</caption>
            <thead>
              <tr>
                <th>Distributor</th><th>Kapal</th><th>Rute</th><th>Tahap</th>
                <th className="num">Berangkat</th><th className="num">Perkiraan tiba</th>
                {v.adaPo && <th className="num">Ton PO</th>}{v.adaPo && <th className="num">Belum diterima</th>}
              </tr>
            </thead>
            <tbody>
              {tampil.map((r: Row) => {
                const t = TAHAP[String(r.tahap)] || { label: String(r.tahap), cls: '' };
                const telat = r.tahap === 'd_berlayar' && r.perkiraan_tiba && String(r.perkiraan_tiba).slice(0, 10) < v.today;
                return (
                  <tr key={`${r.dist_code}|${r.schedule_code}|${r.voyage_code}`}>
                    <td>{String(r.kode || r.dist_code)}</td>
                    <td>{String(r.kapal || '–')}<span className="text-faint text-[11.5px]"> · {String(r.schedule_code || '')}</span></td>
                    <td className="text-[12px] text-soft">{[r.port_asal, r.port_tujuan].filter(Boolean).map(x => String(x).replace(/^PEL\.\s*/, '')).join(' → ') || '–'}</td>
                    <td className={cx('text-[12.5px]', t.cls)}>{t.label}</td>
                    <td className="num font-mono">{tglPendek(r.berangkat || r.est_berangkat)}{!r.berangkat && r.est_berangkat ? <span className="text-faint"> (rencana)</span> : null}</td>
                    <td className={cx('num font-mono', telat && 'text-[#b42318] font-semibold')} title={telat ? 'Melewati perkiraan tiba' : undefined}>
                      {r.tiba ? tglPendek(r.tiba) : tglPendek(r.perkiraan_tiba)}{!r.tiba && r.perkiraan_tiba ? <span className="text-faint"> (perkiraan)</span> : null}
                    </td>
                    {v.adaPo && <td className="num font-mono">{r.ton != null ? fmtTon(Number(r.ton)) : '–'}</td>}
                    {v.adaPo && <td className="num font-mono">{r.ton_os != null ? fmtTon(Number(r.ton_os)) : '–'}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
      {v.rows.length > 15 && <button type="button" className="btn mt-2" onClick={() => setSemua(x => !x)}>{semua ? 'Tampilkan 15 saja' : `Tampilkan semua ${fmt(v.rows.length)} kapal`}</button>}

      {v.waktu.length > 0 && (
        <Card title="Lama muat, berlayar, dan bongkar (rata-rata hari, 3 bulan terakhir)" className="mt-4">
          <TableWrap>
            <table>
              <thead><tr><th>Distributor</th><th className="num">Pelayaran</th><th className="num">Muat</th><th className="num">Berlayar</th><th className="num">Bongkar</th><th className="num">Muat terlama</th><th className="num">Bongkar terlama</th></tr></thead>
              <tbody>
                {v.waktu.map(x => (
                  <tr key={x.kode}>
                    <td>{x.kode}</td>
                    <td className="num font-mono">{fmt(x.voyage)}</td>
                    <td className="num font-mono">{x.rMuat == null ? '–' : fmt(x.rMuat, 1)}</td>
                    <td className="num font-mono">{x.rLayar == null ? '–' : fmt(x.rLayar, 1)}</td>
                    <td className={cx('num font-mono', x.rBongkar != null && x.rBongkar > 7 && 'text-[#b42318] font-semibold')}>{x.rBongkar == null ? '–' : fmt(x.rBongkar, 1)}</td>
                    <td className="num font-mono">{x.maksMuat ? fmt(x.maksMuat) : '–'}</td>
                    <td className="num font-mono">{x.maksBongkar ? fmt(x.maksBongkar) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <p className="text-faint text-[12px] mt-2">Muat = sandar s.d. berangkat, berlayar = berangkat s.d. tiba, bongkar = tiba s.d. selesai bongkar. Bongkar lebih dari 7 hari ditandai merah (risiko biaya tunggu kapal).</p>
        </Card>
      )}
    </>
  );
}

type Grup = { region: string; daerah: { daerah: string; nilai: Record<string, number>; ton: number; tonPrev: number | null }[]; nilai: Record<string, number>; ton: number; tonPrev: number | null };

function RegionRows({ g, produk, prev, nilai, buka, onToggle }: {
  g: Grup; produk: string[]; prev: boolean; nilai: (x: number) => string; buka: boolean; onToggle?: () => void;
}) {
  return (
    <>
      <tr className={cx(buka && 'bg-[#F7F8FA]', onToggle && 'cursor-pointer hover:bg-[#F7F8FA]')} onClick={onToggle}>
        <td className="font-semibold">
          {onToggle ? (
            <button type="button" className="inline-flex items-center gap-1.5 font-semibold text-left" aria-expanded={buka}
              onClick={e => { e.stopPropagation(); onToggle(); }}>
              <span aria-hidden="true" className={cx('inline-block text-faint text-[10px] transition-transform', buka && 'rotate-90')}>▶</span>{g.region}
            </button>
          ) : g.region}
          <span className="text-faint font-normal text-[12px]"> · {fmt(g.daerah.length)} daerah</span>
        </td>
        {produk.map(p => <td key={p} className="num font-mono font-semibold">{g.nilai[p] ? nilai(g.nilai[p]) : '–'}</td>)}
        <td className="num font-mono font-semibold">{fmtTon(g.ton)}</td>
        {prev && <td className="num font-mono font-semibold">{fmtDelta(g.ton - (g.tonPrev || 0))}</td>}
      </tr>
      {buka && g.daerah.map(d => (
        <tr key={d.daerah} className={cx(d.ton === 0 && 'text-faint')}>
          <td className="pl-9">{d.daerah}</td>
          {produk.map(p => <td key={p} className="num font-mono">{d.nilai[p] ? nilai(d.nilai[p]) : '–'}</td>)}
          <td className="num font-mono">{d.ton ? fmtTon(d.ton) : '–'}</td>
          {prev && <td className="num font-mono text-soft">{d.tonPrev != null ? fmtDelta(d.ton - d.tonPrev) : '–'}</td>}
        </tr>
      ))}
    </>
  );
}
