import { MultiSelect } from '../components/MultiSelect';
import * as saring from '../lib/saring';
import { useMemo, useState } from 'react';
import FilterStok, { useSaringStok } from '../components/FilterStok';
import { Link } from 'react-router-dom';
import { DataSource } from '../lib/data';
import { useAsync, useDocTitle, useBersama } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { COLORS, fmt } from '../lib/format';
import { fmtDate } from '../lib/dates';
import type { Row } from '../lib/types';
import { DataBadge } from '../components/DataStatus';
import { Card, EmptyBox, ErrorBox, FileIcon, FilterBar, Kpi, PageHeader, PageSkeleton, Select, TableWrap, cx } from '../components/ui';
import { exportRowsToExcel } from '../lib/xlsx';
import { cocokStok, daerahDari, erpDasar, muatSubdist, useNamaDist } from '../lib/distErp';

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

/** tertanam: tampil sebagai tab di halaman Logistik (tanpa judul halaman dan tanpa bagian kapal, yang punya tab sendiri). */
export default function Stock({ tertanam = false }: { tertanam?: boolean }) {
  useDocTitle(tertanam ? 'Logistik · Stok gudang' : 'Stok Gudang & Kapal');
  const load = useAsync(async () => {
    await muatSubdist();
    const [info, harian] = await Promise.all([DataSource.stockInfo(), DataSource.stockHarian()]);
    return { info, harian };
  }, []);
  if (load.error) return <ErrorBox error={load.error} />;
  if (!load.data) return <PageSkeleton />;
  if (!load.data.info?.tanggal_terakhir) return <EmptyState />;
  return <Body info={load.data.info} harian={load.data.harian} tertanam={tertanam} />;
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

function Body({ info, harian, tertanam }: { info: Row; harian: Row[]; tertanam: boolean }) {
  const { canDownload } = useAuth();
  const dates = useMemo(() => [...new Set(harian.map(r => String(r.tanggal).slice(0, 10)))].sort().reverse(), [harian]);
  const [tgl, setTgl] = useState(() => String(info.tanggal_terakhir).slice(0, 10));
  const prev = dates[dates.indexOf(tgl) + 1] || null;
  const [sar, ubahSar] = useSaringStok();
  const nama = useNamaDist();
  const [jenis, setJenis] = useBersama('semen2', saring.SEMEN_BAWAAN);
  const [satuan, setSatuan] = useState<'ton' | 'zak'>('ton');

  const detail = useAsync(() => DataSource.stockTanggal(prev ? [tgl, prev] : [tgl]), [tgl, prev]);
  const rows = detail.data || [];
  // daerah stok -> distributor (dari stok per gudang ERP), untuk saringan distributor
  const peta = useAsync(() => DataSource.stockPeta(prev ? [tgl, prev] : [tgl]).catch(() => [] as Row[]), [tgl, prev]);
  const distDaerah = useMemo(() => {
    const m = new Map<string, Set<string>>();
    (peta.data || []).forEach(r => { if (!r.daerah) return; const k = String(r.daerah); if (!m.has(k)) m.set(k, new Set()); m.get(k)!.add(erpDasar(r.dist_code)); });
    return m;
  }, [peta.data]);
  const pasangan = useMemo(() => rows.flatMap(r => [...(distDaerah.get(String(r.daerah)) || [])].map(dist => ({ daerah: daerahDari(r.region), dist }))), [rows, distDaerah]);
  const cocok = (r: Row) => saring.cocok(jenis, r.jenis) && saring.cocok(sar.daerah, daerahDari(r.region))
    && (saring.semua(sar.dist) || saring.daftar(sar.dist).some(d => distDaerah.get(String(r.daerah))?.has(d)));
  const region = sar.daerah;

  // urutan region mengikuti urutan daerah di file stok
  const regionOrder = useMemo(() => {
    const m = new Map<string, number>();
    rows.forEach(r => { const u = Number(r.urutan); const reg = String(r.region); m.set(reg, Math.min(m.get(reg) ?? 1e9, u)); });
    return (a: string, b: string) => (a === 'Tanpa region' ? 1 : b === 'Tanpa region' ? -1 : (m.get(a) ?? 1e9) - (m.get(b) ?? 1e9) || a.localeCompare(b));
  }, [rows]);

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
  }, [rows, tgl, prev, sar.daerah, sar.dist, distDaerah, jenis, satuan, regionOrder]); // eslint-disable-line react-hooks/exhaustive-deps

  const scope = [!saring.semua(sar.daerah) && saring.teks(sar.daerah), !saring.semua(sar.dist) && saring.teks(sar.dist, nama), jenis !== 'all' && saring.teks(jenis, x => JENIS.find(j => j.value === x)?.label || x)].filter(Boolean).join(' · ') || 'Semua region';
  const prevLabel = prev ? fmtDate(prev) : null;
  const filterActive = jenis !== saring.SEMEN_BAWAAN;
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
      {tertanam ? (
        <p className="text-soft text-[13px] mb-3">
          Posisi {fmtDate(tgl)}{prevLabel ? `, dibanding ${prevLabel}` : ''} · data {fmt(info.jumlah_tanggal)} tanggal
          ({fmtDate(String(info.tanggal_awal).slice(0, 10))} s.d. {fmtDate(String(info.tanggal_terakhir).slice(0, 10))})
        </p>
      ) : (
      <PageHeader title="Stok Gudang &amp; Kapal" status={<DataBadge source="stock" />}>
        <p className="text-soft text-[13px] -mt-2">
          Posisi {fmtDate(tgl)}{prevLabel ? `, dibanding ${prevLabel}` : ''} · data {fmt(info.jumlah_tanggal)} tanggal
          ({fmtDate(String(info.tanggal_awal).slice(0, 10))} s.d. {fmtDate(String(info.tanggal_terakhir).slice(0, 10))})
        </p>
      </PageHeader>
      )}

      <FilterStok pasangan={pasangan} nilai={sar} ubah={ubahSar} />
      <FilterBar label="Filter stok" stickyMobile={false} className="max-[880px]:grid max-[880px]:grid-cols-2 max-[880px]:gap-2 max-[880px]:[&_select]:w-full max-[880px]:[&_select]:min-w-0"
        lainAktif={satuan !== 'ton' ? 1 : 0}
        lain={<Select label="Satuan tabel" value={satuan} onChange={e => setSatuan(e.target.value as 'ton' | 'zak')} style={{ minWidth: 110 }}
          options={[{ value: 'ton', label: 'Ton' }, { value: 'zak', label: 'Zak' }]} />}>
        <Select label="Tanggal" value={tgl} onChange={e => setTgl(e.target.value)} style={{ minWidth: 140 }}
          options={dates.map(d => ({ value: d, label: fmtDate(d) }))} />
        <MultiSelect label="Tipe semen" value={jenis} onChange={setJenis} semuaLabel="Semua tipe" minWidth={150}
          options={JENIS.map(j => ({ value: j.value, label: j.label }))} />
        {filterActive && <button type="button" className="btn btn-sm self-end max-[880px]:col-span-2 max-[880px]:justify-center" onClick={() => setJenis(saring.SEMEN_BAWAAN)}>Reset tipe</button>}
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
                buka={saring.daftar(region).length === 1 || buka.has(g.region)} onToggle={saring.daftar(region).length === 1 ? undefined : () => toggle(g.region)} />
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

      {!tertanam && <KapalBagian cocok={r => cocokStok(sar, r.dist_code, daerahDari(r.region, r.dist_code))} totalStok={v.total} scope={scope} />}
    </>
  );
}

/* ============================================================================
   Barang di kapal (ERP Logistic, 27_stok_erp_kapal.sql + 65_kapal_bongkar.sql)
   - GRR kapal = semen masuk pelabuhan MUAT. Isi kapal = muatan di Voyage Detail; diterima gudang = mutasi bongkar.
   - kartu: di laut, tiba belum dibongkar, sedang muat, PO belum masuk pelabuhan, stok + di kapal
   - tabel kapal (voyage) dengan progres bongkar; tabel jadwal + PO yang belum punya voyage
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

export function KapalBagian({ region = 'all', cocok, scope }: { region?: string; cocok?: (r: Row) => boolean; totalStok?: number; scope: string }) {
  const nama = useNamaDist();
  const load = useAsync(async () => {
    await muatSubdist();
    // isi kapal (45_kapal_isi.sql) opsional: kalau belum dijalankan, kolom isi memakai jenis muatan voyage
    const [kapal, isi] = await Promise.all([DataSource.kapal(), DataSource.kapalIsi().catch(() => [] as Row[])]);
    return { kapal, isi };
  }, []);
  const [semua, setSemua] = useState(false);
  const [semuaJadwal, setSemuaJadwal] = useState(false);
  const v = useMemo(() => {
    if (!load.data) return null;
    const today = hariIni();
    const n = (x: unknown) => Number(x || 0);
    const pilih = load.data.kapal.filter((r: Row) => (cocok ? cocok(r) : saring.cocok(region, r.region)));
    const urut = (t: unknown) => ({ e_bongkar: 0, d_berlayar: 1, c_muat: 2, b_terjadwal: 3, f_selesai: 4 } as Record<string, number>)[String(t)] ?? 5;
    // kapal = baris yang punya voyage; jadwal tanpa voyage dipisah (PO ke pabrik yang menunggu kapal)
    const kapal = pilih.filter((r: Row) => r.voyage_code)
      .sort((a: Row, b: Row) => urut(a.tahap) - urut(b.tahap) || String(a.perkiraan_tiba || '9').localeCompare(String(b.perkiraan_tiba || '9')));
    const jadwal = pilih.filter((r: Row) => !r.voyage_code && (n(r.ton_po) > 0))
      .sort((a: Row, b: Row) => String(a.est_berangkat || a.est_muat || '9').localeCompare(String(b.est_berangkat || b.est_muat || '9')));
    const perluUpdate = pilih.filter((r: Row) => r.perlu_update).sort((a: Row, b: Row) => String(a.dist_code).localeCompare(String(b.dist_code)));
    const di = (t: string) => kapal.filter((r: Row) => r.tahap === t);
    const jumlah = (rs: Row[], k: string) => rs.reduce((a: number, r: Row) => a + n(r[k]), 0);
    const laut = di('d_berlayar'), bongkar = di('e_bongkar'), muat = di('c_muat');
    const isi = new Map<string, Row[]>();
    load.data.isi.forEach((x: Row) => { const k = `${x.dist_code}|${x.schedule_code}`; isi.set(k, [...(isi.get(k) || []), x]); });
    isi.forEach(xs => xs.sort((a, b) => n(b.semen) - n(a.semen) || n(b.ton) - n(a.ton) || n(b.qty) - n(a.qty)));
    return {
      kapal, jadwal, perluUpdate, today, isi,
      tonLaut: jumlah(laut, 'ton_kapal'), kapalLaut: laut.length,
      telat: laut.filter((r: Row) => r.est_tiba && String(r.est_tiba).slice(0, 10) < today).length,
      tonBongkar: jumlah(bongkar, 'ton_kapal'), kapalBongkar: bongkar.length, sudahBongkar: jumlah(bongkar, 'ton_bongkar'),
      tonMuat: jumlah(muat, 'ton_muat'), kapalMuat: muat.length,
      poBelum: jumlah(pilih, 'ton_po_os'), jadwalBelum: pilih.filter((r: Row) => n(r.ton_po_os) > 0.5).length,
      poBasi: jumlah(pilih.filter((r: Row) => !r.berangkat && String(r.est_berangkat || r.est_muat || '9').slice(0, 10) < new Date(Date.now() - 14 * 864e5).toLocaleDateString('en-CA')), 'ton_po_os'),
      adaBongkar: pilih.some((r: Row) => r.ton_kapal !== undefined),
    };
  }, [load.data, region, cocok]);

  // dulu: return null -> halaman Kapal kosong tanpa penjelasan
  if (load.error) return <div className="mt-6"><ErrorBox error={`Data kapal belum bisa dibaca (${load.error instanceof Error ? load.error.message : String(load.error)}).`} /></div>;
  if (!v) return <div className="h-[220px] skel rounded-md mt-6" />;
  if (!load.data!.kapal.length) return <div className="mt-6"><EmptyBox>Tidak ada kapal aktif di data ERP Logistic.</EmptyBox></div>;
  const tampil = semua ? v.kapal : v.kapal.slice(0, 15);
  const tampilJadwal = semuaJadwal ? v.jadwal : v.jadwal.slice(0, 8);
  const kecil = (t: React.ReactNode) => <span className="text-faint text-[11.5px]">{t}</span>;
  return (
    <>
      <div className="flex items-baseline justify-between flex-wrap gap-2.5 mt-[38px] mb-3.5">
        <h2 className="section-title !m-0">Barang di kapal <span className="n">{scope} · ERP Logistic</span></h2>
        <DataBadge source="kapal" />
      </div>
      {!v.adaBongkar && <p className="text-[12.5px] text-[#b42318] mb-2">Jalankan 65_kapal_bongkar.sql supaya angka kapal memakai muatan dan bongkaran voyage.</p>}
      <div className="grid-kpi">
        <Kpi title="Di laut" value={fmtTon(v.tonLaut)} unit="ton"
          delta={kecil(<>{fmt(v.kapalLaut)} kapal berlayar{v.telat ? <span className="text-[#b42318]"> · {fmt(v.telat)} lewat rencana tiba</span> : ''}</>)} />
        <Kpi title="Tiba, belum dibongkar" value={fmtTon(v.tonBongkar)} unit="ton"
          delta={kecil(`${fmt(v.kapalBongkar)} kapal · ${fmtTon(v.sudahBongkar)} t sudah masuk gudang`)} />
        <Kpi title="Sedang muat" value={fmtTon(v.tonMuat)} unit="ton" delta={kecil(`${fmt(v.kapalMuat)} kapal di pelabuhan asal`)} />
        <Kpi title="PO belum masuk pelabuhan" value={fmtTon(v.poBelum)} unit="ton"
          delta={kecil(<>{fmt(v.jadwalBelum)} jadwal, semen masih di pabrik{v.poBasi > 0.5 ? <span className="text-[#b42318]"> · {fmtTon(v.poBasi)} t rencana berangkat lewat &gt;14 hari</span> : ''}</>)} />
      </div>

      {v.kapal.length > 0 && (
        <TableWrap className="mt-4">
          <table>
            <caption className="sr-only">Kapal per distributor</caption>
            <thead>
              <tr>
                <th>Distributor</th><th>Kapal</th><th>Rute</th><th>Tahap</th><th className="min-w-[200px]" title="Dari PO ke pabrik di ERP (semua barang); angka ton hanya semen">Isi kapal</th>
                <th className="num" title="Hitam = sudah terjadi. Abu-abu = rencana di ERP.">Berangkat</th><th className="num" title="Hitam = sudah terjadi. Abu-abu = rencana di ERP.">Tiba</th>
                <th className="num" title="Semen yang dimuat ke kapal ini (Voyage Detail)">Muatan semen</th>
                <th className="min-w-[170px]" title="Semen yang sudah dibongkar ke gudang tujuan (mutasi di Voyage Detail)">Masuk gudang</th>
              </tr>
            </thead>
            <tbody>
              {tampil.map((r: Row) => {
                const t = TAHAP[String(r.tahap)] || { label: String(r.tahap), cls: '' };
                const telat = r.tahap === 'd_berlayar' && r.est_tiba && String(r.est_tiba).slice(0, 10) < v.today;
                return (
                  <tr key={`${r.dist_code}|${r.voyage_code}`} className={cx(r.tahap === 'f_selesai' && 'text-soft')}>
                    <td>{nama(r.dist_code)}</td>
                    <td>{String(r.kapal || '–')}<span className="text-faint text-[11.5px]"> · {String(r.voyage_code)}</span></td>
                    <td className="text-[12px] text-soft">{[r.port_asal, r.port_tujuan].filter(Boolean).map(x => String(x).replace(/^PEL\.\s*/, '')).join(' → ') || '–'}</td>
                    <td className={cx('text-[12.5px]', t.cls)}>{t.label}</td>
                    <td className="text-[12px]"><IsiKapal isi={v.isi.get(`${r.dist_code}|${r.schedule_code}`)} muatan={r.muatan} /></td>
                    <td className="num"><TglKapal aktual={r.berangkat} rencana={r.est_berangkat} kataRencana="rencana" today={v.today} /></td>
                    <td className="num"><TglKapal aktual={r.tiba} rencana={r.est_tiba} kataRencana="rencana" today={v.today} telat={telat} /></td>
                    <td className="num font-mono">
                      {r.ton_muat != null ? fmtTon(Number(r.ton_muat)) : r.ton != null ? <span className="text-faint" title="Muatan belum terbaca dari Voyage Detail: PO jadwal ini">{fmtTon(Number(r.ton))}</span> : '–'}
                      {Number(r.ton_po_os) > 0.5 && <div className="text-[10.5px] text-[#9a6b00] font-sans" title="PO jadwal ini yang belum masuk pelabuhan muat, tidak ikut kapal ini">sisa PO {fmtTon(Number(r.ton_po_os))} t belum di pelabuhan</div>}
                    </td>
                    <td><ProgresBongkar r={r} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
      {v.kapal.length > 15 && <button type="button" className="btn mt-2" onClick={() => setSemua(x => !x)}>{semua ? 'Tampilkan 15 saja' : `Tampilkan semua ${fmt(v.kapal.length)} kapal`}</button>}

      {v.jadwal.length > 0 && (
        <div className="card mt-4">
          <h2 className="text-[15px] font-semibold mb-1">Jadwal kapal belum ada voyage <span className="text-[12px] font-normal text-faint">· PO ke pabrik · {fmt(v.jadwal.length)} jadwal</span></h2>
          <p className="text-[12.5px] text-faint mb-3">Jadwal subdist sering ikut kapal distributor induk, jadi semen yang sudah di pelabuhan bisa sudah dimuat walaupun jadwalnya belum punya voyage.</p>
          <div className="overflow-x-auto">
            <table className="tbl-dense !min-w-[680px] text-[12.5px]">
              <thead><tr><th>Distributor</th><th>Jadwal</th><th>Rute</th><th className="num">Rencana berangkat</th><th className="num">PO semen</th><th className="num">Sudah di pelabuhan</th><th className="num">Belum di pelabuhan</th></tr></thead>
              <tbody>
                {tampilJadwal.map((r: Row) => (
                  <tr key={`j|${r.dist_code}|${r.schedule_code}`}>
                    <td>{nama(r.dist_code)}</td>
                    <td>{String(r.kapal || '–')}<span className="text-faint"> · {String(r.schedule_code)}</span></td>
                    <td className="text-soft">{[r.port_asal, r.port_tujuan].filter(Boolean).map(x => String(x).replace(/^PEL\.\s*/, '')).join(' → ') || '–'}</td>
                    <td className="num"><TglKapal aktual={null} rencana={r.est_berangkat || r.est_muat} kataRencana="rencana" today={v.today} /></td>
                    <td className="num font-mono">{fmtTon(Number(r.ton_po || 0))}</td>
                    <td className="num font-mono">{fmtTon(Number(r.ton_grr || 0))}</td>
                    <td className={cx('num font-mono', Number(r.ton_po_os) > 0.5 && 'text-[#9a6b00]')}>{Number(r.ton_po_os) > 0.5 ? fmtTon(Number(r.ton_po_os)) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {v.jadwal.length > 8 && <button type="button" className="btn mt-2" onClick={() => setSemuaJadwal(x => !x)}>{semuaJadwal ? 'Tampilkan 8 saja' : `Tampilkan semua ${fmt(v.jadwal.length)} jadwal`}</button>}
        </div>
      )}

      {v.perluUpdate.length > 0 && (
        <div className="card mt-4">
          <h2 className="text-[15px] font-semibold mb-1">Status kapal perlu diperbarui <span className="text-[12px] font-normal text-faint">· ERP Logistic · {fmt(v.perluUpdate.length)} kapal</span></h2>
          <div className="overflow-x-auto">
            <table className="tbl-dense !min-w-[640px] text-[12.5px]">
              <thead><tr><th>Distributor</th><th>Kapal</th><th>Tahap</th><th>Alasan</th><th className="num">Muatan</th><th className="num">Masuk gudang</th></tr></thead>
              <tbody>
                {v.perluUpdate.map((r: Row) => (
                  <tr key={`u|${r.dist_code}|${r.schedule_code}|${r.voyage_code}`}>
                    <td>{nama(r.dist_code)}</td>
                    <td>{String(r.kapal || '–')}<span className="text-faint"> · {String(r.voyage_code || r.schedule_code || '')}</span></td>
                    <td>{TAHAP[String(r.tahap)]?.label || String(r.tahap)}</td>
                    <td className={cx(/closing/.test(String(r.perlu_update)) ? 'text-[#9a6b00]' : 'text-[#b42318]')}>{String(r.perlu_update)}</td>
                    <td className="num font-mono">{r.ton_muat != null ? fmtTon(Number(r.ton_muat)) : '–'}</td>
                    <td className="num font-mono">{r.ton_bongkar != null ? fmtTon(Number(r.ton_bongkar)) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}

/** Progres bongkar: semen yang sudah masuk gudang tujuan dari muatan kapal (mutasi di Voyage Detail). */
function ProgresBongkar({ r }: { r: Row }) {
  const muat = Number(r.ton_muat || 0), masuk = Number(r.ton_bongkar || 0), rusak = Number(r.ton_rusak || 0);
  if (!muat || (!masuk && !['e_bongkar', 'f_selesai'].includes(String(r.tahap)))) {
    return <span className="text-faint text-[12px]">{r.tahap === 'd_berlayar' ? 'di laut' : r.tahap === 'c_muat' ? 'sedang dimuat' : '–'}</span>;
  }
  const p = Math.min(1, masuk / muat);
  return (
    <div title={`${fmtTon(masuk)} dari ${fmtTon(muat)} ton sudah dibongkar ke gudang${r.bongkar_akhir ? `, terakhir ${fmtDate(String(r.bongkar_akhir).slice(0, 10))}` : ''}${rusak > 0.05 ? ` · rusak ${fmtTon(rusak)} t` : ''}`}>
      <div className="flex items-baseline justify-between gap-2 text-[12px]">
        <span className="font-mono">{fmtTon(masuk)} t</span>
        <span className={cx('font-mono', p >= 0.99 ? 'text-[#1d6b4f]' : 'text-soft')}>{fmt(p * 100, 0)}%</span>
      </div>
      <div className="h-1.5 rounded-full bg-[#E8EBF0] mt-1 overflow-hidden" aria-hidden="true">
        <div className="h-full rounded-full" style={{ width: `${p * 100}%`, background: p >= 0.99 ? '#1d6b4f' : '#2E7D5B' }} />
      </div>
      {rusak > 0.05 && <div className="text-[10.5px] text-[#b42318] mt-0.5">rusak {fmtTon(rusak)} t</div>}
    </div>
  );
}

/** Tanggal kapal: hitam = sudah terjadi (dengan selisih dari rencana kalau ada), abu-abu = rencana / perkiraan. */
function TglKapal({ aktual, rencana, kataRencana, today, telat }: { aktual: unknown; rencana: unknown; kataRencana: string; today: string; telat?: boolean }) {
  const a = aktual ? String(aktual).slice(0, 10) : '', r = rencana ? String(rencana).slice(0, 10) : '';
  if (a) {
    const sel = r ? Math.round((Date.parse(a) - Date.parse(r)) / 864e5) : 0;
    return (
      <>
        <span className="font-mono font-medium text-ink">{tglPendek(a)}</span>
        {r && sel !== 0 && <div className={cx('text-[11px]', sel > 0 ? 'text-[#b42318]' : 'text-[#1d6b4f]')}>{sel > 0 ? `${sel} hari lebih lambat` : `${-sel} hari lebih cepat`}</div>}
      </>
    );
  }
  if (!r) return <span className="text-faint">–</span>;
  const lewat = r < today;
  return (
    <>
      <span className={cx('font-mono', telat || lewat ? 'text-[#b42318]' : 'text-soft')}>{tglPendek(r)}</span>
      <div className={cx('text-[11px]', telat || lewat ? 'text-[#b42318]' : 'text-faint')}>{kataRencana}{lewat ? `, lewat ${Math.round((Date.parse(today) - Date.parse(r)) / 864e5)} hari` : ''}</div>
    </>
  );
}

/** Isi satu kapal: semen per merek + barang lain (ton kalau beratnya diketahui, kalau tidak qty). */
function IsiKapal({ isi, muatan }: { isi?: Row[]; muatan?: unknown }) {
  if (!isi || !isi.length) return <span className="text-faint">{muatan ? String(muatan) : '–'}</span>;
  const teks = (x: Row) => `${String(x.label)} ${x.ton != null ? `${fmtTon(Number(x.ton))} t` : `${fmt(Number(x.qty))} unit`}`;
  const semen = isi.filter(x => Number(x.semen) === 1), lain = isi.filter(x => Number(x.semen) !== 1);
  return (
    <>
      {semen.length > 0 && <div>{semen.map(teks).join(' · ')}</div>}
      {lain.length > 0 && (
        <div className="text-[#A86300]" title={lain.map(teks).join('\n')}>
          + {lain.slice(0, 2).map(teks).join(' · ')}{lain.length > 2 ? ` · ${lain.length - 2} barang lain` : ''}
        </div>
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
