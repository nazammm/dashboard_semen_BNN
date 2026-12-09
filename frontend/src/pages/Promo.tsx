import { useMemo, useState } from 'react';
import { exportRowsToExcel } from '../lib/xlsx';
import { Link } from 'react-router-dom';
import type { ChartConfiguration } from 'chart.js';
import { DataSource } from '../lib/data';
import { useAsync } from '../lib/hooks';
import { COLORS, MONTHS_ID, fmt, fmtCompact, fmtIDR, fmtIDRCompact } from '../lib/format';
import { fmtDate } from '../lib/dates';
import type { Row } from '../lib/types';
import { MultiSelect } from '../components/MultiSelect';
import { cocok, rapikan, semua } from '../lib/saring';
import { erpDasar, useNamaDist } from '../lib/distErp';
import { JENIS_PROMO } from '../lib/promoImport';
import { ATURAN_LOKAL, kelompokPromo } from '../lib/promoKelompok';
import { Card, ChartBox, EmptyBox, ErrorBox, FilterBar, Kpi, Select, TableWrap, cx } from '../components/ui';

/* ============================================================================
   Harga & promo → Promo. Detail promo dari ERP J078 (DO Promo Detail), ditarik Nazam Auto Task ke sementrack.promo_do:
   - potongan      : potongan langsung per zak (Diskon x Qty Diskon = Total Diskon)
   - voucher       : cash back voucher diberikan (nilai voucher)
   - pakai_voucher : voucher lama dipakai (bukan biaya baru; tidak dijumlah lagi)
   - produk        : baris produk DO yang dapat promo (zak di DO berpromo)
   v_promo_produk (48_pemesan_promo.sql): per bulan x distributor x program x produk, dengan kg per zak dari nama produk.
   v_promo_efek (25_efektivitas.sql): toko yang sama, ton per bulan saat dapat promo vs bulan beli tanpa promo itu (J073).
   J078 memuat semua DO (zak dan potongannya sama dengan J073, dicek 4 Des); zak_promo = zak yang dapat potongan / voucher.
============================================================================ */

const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);
const tgl = (v: unknown) => (v ? String(v).slice(0, 10) : '');
const fmtTon = (t: number) => fmt(t, Math.abs(t) < 10 && t % 1 ? 1 : 0);
const semenDari = (kode: unknown) => (/^RJW/i.test(String(kode)) ? 'RJW' : /^CWC/i.test(String(kode)) ? 'CWC' : 'STR');
const SEMEN = [{ value: 'STR', label: 'Tiga Roda' }, { value: 'RJW', label: 'Rajawali' }, { value: 'CWC', label: 'White Cement' }];
const JENIS = [{ value: 'potongan', label: 'Potongan langsung' }, { value: 'voucher', label: 'Cash back voucher' }];
const PERIODE = [{ value: '3', label: '3 bulan terakhir' }, { value: '6', label: '6 bulan terakhir' }, { value: '12', label: '12 bulan terakhir' }, { value: 'all', label: 'Semua data' }];
const VONIS: Record<string, { label: string; cls: string }> = {
  efektif: { label: 'Efektif', cls: 'text-green' },
  lemah: { label: 'Lemah (naik < 10%)', cls: 'text-amber' },
  kurangi: { label: 'Tidak menambah volume', cls: 'text-red' },
  kurang: { label: 'Data belum cukup', cls: 'text-faint' },
};
const WARNA: Record<string, string> = { potongan: '#C9822B', voucher: '#7A5AA6' };

type P = Row & { _d: string; _s: string; _k: string; _w: string | null; _kode: boolean };
const MEREK: Record<string, string> = { STR: 'Tiga Roda', RJW: 'Rajawali', CWC: 'White' };

function PromoEfektivitas() {
  const load = useAsync(async () => {
    const [produk, efek] = await Promise.all([DataSource.promoProduk(), DataSource.promoEfek().catch(() => [] as Row[])]);
    return { produk, efek };
  }, []);
  const nama = useNamaDist();
  const [per, setPer] = useState('6');
  const [dist, setDist] = useState('all');
  const [promo, setPromo] = useState('all');
  const [kel, setKel] = useState('all');
  const [jenis, setJenis] = useState('all');
  const [semen, setSemen] = useState('all');

  const terakhir = useMemo(() => (load.data?.produk || []).reduce((a, r) => (tgl(r.periode) > a ? tgl(r.periode) : a), ''), [load.data]);
  const batas = useMemo(() => {
    if (per === 'all' || !terakhir) return '';
    const d = new Date(terakhir + 'T00:00:00'); d.setMonth(d.getMonth() - Number(per) + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  }, [per, terakhir]);
  const rows: P[] = useMemo(() => (load.data?.produk || []).filter(r => tgl(r.periode) >= batas)
    .map(r => { const k = kelompokPromo(r.promo); return { ...r, _d: erpDasar(r.dist_code), _s: semenDari(r.product_code), _k: k.kelompok, _w: k.wilayah, _kode: k.berkode } as P; }).filter(r => cocok(semen, r._s)), [load.data, batas, semen]);
  const biayaRows = useMemo(() => rows.filter(r => r.jenis === 'potongan' || r.jenis === 'voucher'), [rows]);

  // distributor, kelompok, program saling menyempit
  const lolos = (r: P, kecuali: string) => (kecuali === 'dist' || cocok(dist, r._d)) && (kecuali === 'kel' || cocok(kel, r._k))
    && (kecuali === 'promo' || cocok(promo, r.promo)) && cocok(jenis, r.jenis);
  const opsi = (kunci: 'dist' | 'kel' | 'promo', ambil: (r: P) => string, label: (x: string) => string = x => x) => {
    const m = new Map<string, number>();
    biayaRows.filter(r => lolos(r, kunci)).forEach(r => m.set(ambil(r), (m.get(ambil(r)) || 0) + n(r.biaya)));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([x, b]) => ({ value: x, label: label(x), ket: fmtIDRCompact(b) }));
  };
  const opsiDist = opsi('dist', r => r._d, nama), opsiKel = opsi('kel', r => r._k), opsiPromo = opsi('promo', r => String(r.promo));
  const ubah = (kunci: 'dist' | 'kel' | 'promo', x: string) => {
    const baru = { dist, kel, promo, [kunci]: x };
    const sisa = biayaRows.filter(r => cocok(baru.dist, r._d) && cocok(baru.kel, r._k) && cocok(baru.promo, r.promo));
    setDist(kunci === 'dist' ? x : rapikan(baru.dist, sisa.map(r => r._d)));
    setKel(kunci === 'kel' ? x : rapikan(baru.kel, sisa.map(r => r._k)));
    setPromo(kunci === 'promo' ? x : rapikan(baru.promo, sisa.map(r => String(r.promo))));
  };

  const v = useMemo(() => {
    const b = biayaRows.filter(r => lolos(r, ''));
    const pot = b.filter(r => r.jenis === 'potongan'), vou = b.filter(r => r.jenis === 'voucher');
    const sum = (xs: P[], k: string) => xs.reduce((a, r) => a + n(r[k]), 0);
    // J078 memuat SEMUA DO (cocok dengan J073: zak dan potongan sama). Baris produk: zak semua DO, zak_promo = zak yang dapat potongan / voucher.
    // Satu zak bisa dapat beberapa baris potongan (promo bertumpuk), jadi "per zak" dibagi zak_promo, bukan jumlah Qty Diskon.
    const prod = rows.filter(r => r.jenis === 'produk' && cocok(dist, r._d));
    const zakDoPromo = sum(prod, 'zak_promo'), zakSemua = sum(prod, 'zak');
    const zakPromoProduk = new Map<string, number>();
    prod.forEach(r => { const k = String(r.product_code || r.product_name); zakPromoProduk.set(k, (zakPromoProduk.get(k) || 0) + n(r.zak_promo)); });
    const bulan = new Map<string, { potongan: number; voucher: number; zak: number }>();
    b.forEach(r => { const k = tgl(r.periode).slice(0, 7), x = bulan.get(k) || { potongan: 0, voucher: 0, zak: 0 };
      if (r.jenis === 'potongan') { x.potongan += n(r.biaya); x.zak += n(r.zak); } else x.voucher += n(r.biaya); bulan.set(k, x); });
    // per produk (kemasan sebenarnya): potongan langsung per zak, voucher per zak produk yang dapat voucher
    const produk = new Map<string, { nama: string; kg: number | null; zak: number; pot: number; vou: number }>();
    b.forEach(r => { const k = String(r.product_code || r.product_name), x = produk.get(k) || { nama: String(r.product_name || k), kg: r.kg == null ? null : n(r.kg), zak: zakPromoProduk.get(k) || 0, pot: 0, vou: 0 };
      if (r.jenis === 'potongan') x.pot += n(r.biaya); else x.vou += n(r.biaya); produk.set(k, x); });
    const kemasan = new Map<string, { zak: number; pot: number; vou: number }>();
    [...produk.values()].forEach(p => { const k = p.kg ? `Zak ${p.kg} kg` : 'Berat tidak diketahui', x = kemasan.get(k) || { zak: 0, pot: 0, vou: 0 };
      x.zak += p.zak; x.pot += p.pot; x.vou += p.vou; kemasan.set(k, x); });
    const pakaiVoucher = sum(rows.filter(r => r.jenis === 'pakai_voucher' && cocok(dist, r._d)), 'biaya');
    return { pot: sum(pot, 'biaya'), zakPot: sum(pot, 'zak'), vou: sum(vou, 'biaya'), vouN: vou.reduce((a, r) => a + n(r.do_n), 0), zakDoPromo, zakSemua, pakaiVoucher,
      bulan: [...bulan.entries()].sort((a, c) => a[0].localeCompare(c[0])), produk: [...produk.values()].sort((a, c) => (c.pot + c.vou) - (a.pot + a.vou)),
      kemasan: [...kemasan.entries()].sort((a, c) => a[0].localeCompare(c[0])), program: new Set(b.map(r => `${r.jenis}|${r.promo}`)).size };
  }, [biayaRows, rows, dist, kel, promo, jenis, load.data, batas, semen]); // eslint-disable-line react-hooks/exhaustive-deps

  const program = useMemo(() => {
    // biaya & zak dari periode terpilih; efek (toko yang sama) dari v_promo_efek, seluruh masa data J078
    const m = new Map<string, { dist: string; kel: string; jenis: string; promo: string; zak: number; biaya: number; doN: number; awal: string; akhir: string }>();
    biayaRows.filter(r => lolos(r, '')).forEach(r => {
      const k = `${r._d}|${r.jenis}|${r.promo}`;
      const x = m.get(k) || { dist: r._d, kel: r._k, jenis: String(r.jenis), promo: String(r.promo), zak: 0, biaya: 0, doN: 0, awal: tgl(r.periode), akhir: tgl(r.periode) };
      x.zak += n(r.zak); x.biaya += n(r.biaya); x.doN += n(r.do_n);
      if (tgl(r.periode) < x.awal) x.awal = tgl(r.periode);
      if (tgl(r.periode) > x.akhir) x.akhir = tgl(r.periode);
      m.set(k, x);
    });
    const efek = new Map<string, Row>();
    (load.data?.efek || []).forEach(r => efek.set(`${erpDasar(r.dist_code)}|${r.jenis}|${r.promo}`, r));
    return [...m.entries()].map(([k, x]) => {
      const e = efek.get(k);
      const saat = e?.ton_saat == null ? null : n(e.ton_saat), tanpa = e?.ton_tanpa == null ? null : n(e.ton_tanpa);
      const lift = saat != null && tanpa ? saat / tanpa - 1 : null;
      const tambahTon = saat != null && tanpa != null && e ? (saat - tanpa) * n(e.bulan_saat) : null;
      const banding = n(e?.toko_dibanding);
      const vonis = !e || banding < 5 || !n(e.bulan_tanpa) || lift == null ? 'kurang' : lift <= 0 ? 'kurangi' : lift < 0.1 ? 'lemah' : 'efektif';
      return { ...x, saat, tanpa, lift, banding, vonis, perZak: x.zak > 0 ? x.biaya / x.zak : null,
        // biaya promo (seluruh masa) per zak 40 kg tambahan: ton tambahan dibagi 0,04 ton per zak
        perZakTambah: e && tambahTon && tambahTon > 0 ? n(e.biaya) / (tambahTon / 0.04) : null };
    }).sort((a, b) => b.biaya - a.biaya);
  }, [biayaRows, load.data, dist, kel, promo, jenis]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- per kelompok: gabungan program yang kodenya sama (atau tema promo lokal yang sama) ---------- */
  const grup = useMemo(() => {
    type G = { nama: string; kode: boolean; biaya: number; pot: number; zakPot: number; vou: number; program: Set<string>; wilayah: Set<string>; dists: Set<string>;
      merek: Map<string, number>; bulan: Map<string, number>; bs: number; bt: number; ts: number; tt: number; banding: number; biayaE: number; tambah: number };
    const m = new Map<string, G>();
    biayaRows.filter(r => lolos(r, 'kel')).forEach(r => {
      const g = m.get(r._k) || { nama: r._k, kode: r._kode, biaya: 0, pot: 0, zakPot: 0, vou: 0, program: new Set<string>(), wilayah: new Set<string>(), dists: new Set<string>(),
        merek: new Map<string, number>(), bulan: new Map<string, number>(), bs: 0, bt: 0, ts: 0, tt: 0, banding: 0, biayaE: 0, tambah: 0 };
      g.biaya += n(r.biaya); if (r.jenis === 'potongan') { g.pot += n(r.biaya); g.zakPot += n(r.zak); } else g.vou += n(r.biaya);
      g.program.add(`${r.jenis}|${r.promo}`); if (r._w) g.wilayah.add(r._w); g.dists.add(r._d);
      g.merek.set(r._s, (g.merek.get(r._s) || 0) + n(r.biaya));
      const b = tgl(r.periode).slice(0, 7); g.bulan.set(b, (g.bulan.get(b) || 0) + n(r.biaya));
      m.set(r._k, g);
    });
    // efek gabungan: rata-rata ton per toko per bulan, ditimbang jumlah bulan tiap program
    const dipakai = new Set(biayaRows.filter(r => lolos(r, 'kel')).map(r => `${r._d}|${r.jenis}|${r.promo}`));
    (load.data?.efek || []).forEach(e => {
      const kunci = `${erpDasar(e.dist_code)}|${e.jenis}|${e.promo}`; if (!dipakai.has(kunci)) return;
      const g = m.get(kelompokPromo(e.promo).kelompok); if (!g) return;
      const bs = n(e.bulan_saat), bt = n(e.bulan_tanpa); if (!bs || !bt || e.ton_saat == null || e.ton_tanpa == null) return;
      g.bs += bs; g.bt += bt; g.ts += n(e.ton_saat) * bs; g.tt += n(e.ton_tanpa) * bt; g.banding += n(e.toko_dibanding); g.biayaE += n(e.biaya);
      g.tambah += (n(e.ton_saat) - n(e.ton_tanpa)) * bs;
    });
    const bulan = [...new Set([...m.values()].flatMap(g => [...g.bulan.keys()]))].sort();
    return { bulan, rows: [...m.values()].map(g => {
      const saat = g.bs ? g.ts / g.bs : null, tanpa = g.bt ? g.tt / g.bt : null;
      const lift = saat != null && tanpa ? saat / tanpa - 1 : null;
      const vonis = g.banding < 5 || lift == null ? 'kurang' : lift <= 0 ? 'kurangi' : lift < 0.1 ? 'lemah' : 'efektif';
      return { ...g, saat, tanpa, lift, vonis, perZakTambah: g.tambah > 0 ? g.biayaE / (g.tambah / 0.04) : null };
    }).sort((a, b) => b.biaya - a.biaya) };
  }, [biayaRows, load.data, dist, promo, jenis]); // eslint-disable-line react-hooks/exhaustive-deps

  if (load.error) return <ErrorBox error={/v_promo_produk|promo_do|Invalid object|does not exist/i.test(String(load.error)) ? new Error('View promo belum dibuat: jalankan 25_efektivitas.sql lalu 48_pemesan_promo.sql di SSMS.') : load.error} />;
  if (!load.data) return <div className="h-[300px] skel rounded-md" />;

  const adaData = load.data.produk.some(r => r.jenis === 'potongan' || r.jenis === 'voucher');
  const filterAktif = !semua(dist) || !semua(kel) || !semua(promo) || !semua(jenis) || !semua(semen) || per !== '6';
  const labels = v.bulan.map(([k]) => `${MONTHS_ID[Number(k.slice(5))]} ${k.slice(2, 4)}`);
  const total = v.pot + v.vou;

  return (
    <>
      <FilterBar label="Filter promo" stickyMobile={false} className="max-[880px]:grid max-[880px]:grid-cols-2 max-[880px]:gap-2 max-[880px]:[&_select]:w-full max-[880px]:[&_select]:min-w-0">
        <Select label="Periode DO" value={per} onChange={e => setPer(e.target.value)} style={{ minWidth: 150 }} options={PERIODE} />
        <MultiSelect label="Distributor" tunggal value={dist} onChange={x => ubah('dist', x)} semuaLabel="Semua distributor" minWidth={200} options={opsiDist} />
        <MultiSelect label="Kelompok promo" value={kel} onChange={x => ubah('kel', x)} semuaLabel="Semua kelompok" minWidth={180} options={opsiKel} />
        <MultiSelect label="Program" value={promo} onChange={x => ubah('promo', x)} semuaLabel="Semua program" minWidth={200} options={opsiPromo} />
        <MultiSelect label="Jenis" value={jenis} onChange={setJenis} semuaLabel="Semua jenis" minWidth={160} options={JENIS} />
        <MultiSelect label="Semen" value={semen} onChange={setSemen} semuaLabel="Semua semen" minWidth={140} options={SEMEN} />
        {filterAktif && <button type="button" className="btn btn-sm self-end max-[880px]:col-span-2 max-[880px]:justify-center"
          onClick={() => { setDist('all'); setKel('all'); setPromo('all'); setJenis('all'); setSemen('all'); setPer('6'); }}>Reset filter</button>}
      </FilterBar>

      {!adaData ? (
        <EmptyBox>Belum ada data promo. Datanya dari job ERP J078 DO Promo Detail (Nazam Auto Task), atau upload di <Link to="/kelola-data?data=ongkos&menu=promo">Kelola Data</Link>.</EmptyBox>
      ) : (
        <>
          <div className="grid-kpi min-[1180px]:grid-cols-5">
            <Kpi title="Biaya promo" value={fmtIDRCompact(total)} delta={`${fmt(v.program)} program · potongan ${fmtIDRCompact(v.pot)} + voucher ${fmtIDRCompact(v.vou)}`} />
            <Kpi title="Biaya promo per zak" value={v.zakDoPromo > 0 ? fmtIDR(total / v.zakDoPromo) : '–'} delta={v.zakDoPromo > 0 ? `potongan ${fmtIDR(v.pot / v.zakDoPromo)} + voucher ${fmtIDR(v.vou / v.zakDoPromo)} per zak yang dapat promo` : '–'} />
            <Kpi title="Cash back voucher" value={fmtIDRCompact(v.vou)} delta={`${fmt(v.vouN)} DO dapat voucher`} />
            <Kpi title="Zak yang dapat promo" value={fmt(v.zakDoPromo)} unit="zak"
              delta={v.zakSemua > 0 ? `${fmt(v.zakDoPromo / v.zakSemua * 100, 1)}% dari ${fmt(v.zakSemua)} zak semen terkirim` : '–'} />
            <Kpi title="Efektif / tidak menambah" value={`${fmt(program.filter(p => p.vonis === 'efektif').length)} / ${fmt(program.filter(p => p.vonis === 'kurangi').length)}`}
              delta={`dari ${fmt(program.length)} program · ${fmt(program.filter(p => p.vonis === 'kurang').length)} datanya belum cukup`} />
          </div>

          <h2 className="section-title mt-7">Per kelompok promo <span className="n">program dengan kode yang sama digabung (TRPL, RJPL, RJLOY, ...); klik untuk menyaring</span></h2>
          <TableWrap>
            <table className="tbl-dense">
              <caption className="sr-only">Biaya dan hasil per kelompok promo</caption>
              <thead><tr>
                <th>Kelompok</th><th className="num">Program</th><th>Wilayah</th><th className="num">Biaya</th><th className="num">Potongan /zak</th>
                <th className="num" title="Rata-rata ton per toko per bulan, digabung dari semua program kelompok ini">Ton/bulan saat vs tanpa</th>
                <th className="num">Kenaikan</th><th className="num" title="Biaya promo dibagi zak tambahan (ton tambahan ÷ 0,04 ton per zak 40 kg)">Biaya per zak tambahan</th><th>Penilaian</th>
              </tr></thead>
              <tbody>
                {grup.rows.map(g => {
                  const pilih = !semua(kel) && kel.split(',').includes(g.nama);
                  return (
                    <tr key={g.nama} className={cx(pilih && 'bg-[#f3f7f5]')}>
                      <td><button type="button" className="link-btn !no-underline font-medium text-left" onClick={() => ubah('kel', pilih ? 'all' : g.nama)}>{g.nama}</button>
                        {g.kode && <span className="text-faint text-[11px]"> · program berkode</span>}</td>
                      <td className="num font-mono">{fmt(g.program.size)}</td>
                      <td className="text-[12px] text-soft">{[...g.wilayah].join(', ') || '–'}</td>
                      <td className="num font-mono font-semibold">{fmtIDRCompact(g.biaya)}</td>
                      <td className="num font-mono">{g.zakPot > 0 ? fmt(g.pot / g.zakPot) : '–'}</td>
                      <td className="num font-mono whitespace-nowrap">{g.saat == null || g.tanpa == null ? '–' : `${fmtTon(g.saat)} vs ${fmtTon(g.tanpa)}`}</td>
                      <td className={cx('num font-mono', g.lift != null && (g.lift <= 0 ? 'text-red' : g.lift >= 0.1 ? 'text-green' : ''))}>{g.lift == null ? '–' : `${g.lift > 0 ? '+' : ''}${fmt(g.lift * 100, 0)}%`}</td>
                      <td className="num font-mono">{g.perZakTambah == null ? '–' : fmt(g.perZakTambah)}</td>
                      <td className={cx('text-[12px]', VONIS[g.vonis].cls)}>{VONIS[g.vonis].label}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>

          {grup.bulan.length > 1 && (
            <>
              <h2 className="section-title mt-7">Kapan tiap kelompok jalan <span className="n">isi sel = biaya promo bulan itu (rb = ribu, jt = juta); sel kosong = tidak ada promo; makin gelap makin besar</span></h2>
              <TableWrap>
                <table className="tbl-dense">
                  <caption className="sr-only">Biaya promo per kelompok per bulan</caption>
                  <thead><tr><th>Kelompok</th>{grup.bulan.map(b => <th key={b} className="num">{MONTHS_ID[Number(b.slice(5))]} {b.slice(2, 4)}</th>)}</tr></thead>
                  <tbody>
                    {(() => {
                      const maks = Math.max(1, ...grup.rows.flatMap(g => [...g.bulan.values()]));
                      return grup.rows.slice(0, 25).map(g => (
                        <tr key={g.nama}>
                          <td className="text-[12.5px] whitespace-nowrap">{g.nama}</td>
                          {grup.bulan.map(b => {
                            const x = g.bulan.get(b) || 0, a = x > 0 ? 0.12 + 0.78 * Math.sqrt(x / maks) : 0;
                            return <td key={b} className="num font-mono text-[11.5px]" style={{ background: a ? `rgba(201,130,43,${a})` : undefined, color: a > 0.6 ? '#fff' : undefined }}
                              title={`${g.nama} ${b}: ${fmtIDR(x)}`}>{x > 0 ? fmtCompact(x) : ''}</td>;
                          })}
                        </tr>
                      ));
                    })()}
                  </tbody>
                </table>
              </TableWrap>
            </>
          )}

          <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] max-[1100px]:grid-cols-1 gap-4 mt-7">
            <Card title="Biaya promo per bulan">
              {(() => {
                const top = [...v.bulan].sort((a, b) => (b[1].potongan + b[1].voucher) - (a[1].potongan + a[1].voucher))[0];
                if (!top) return null;
                const akhir = v.bulan[v.bulan.length - 1];
                return <p className="text-[13.5px] text-soft -mt-1 mb-2">Satu batang = biaya promo satu bulan (potongan + voucher). Terbesar {MONTHS_ID[Number(top[0].slice(5))]} {top[0].slice(0, 4)}: <b className="text-ink">{fmtIDRCompact(top[1].potongan + top[1].voucher)}</b>
                  {akhir && akhir[0] !== top[0] && <>; bulan terakhir ({MONTHS_ID[Number(akhir[0].slice(5))]}) {fmtIDRCompact(akhir[1].potongan + akhir[1].voucher)}</>}.</p>;
              })()}
              <div className="legend">
                <span><i style={{ background: WARNA.potongan }} aria-hidden="true" />Potongan langsung</span>
                <span><i style={{ background: WARNA.voucher }} aria-hidden="true" />Cash back voucher</span>
              </div>
              <ChartBox label={`Biaya promo per bulan: ${v.bulan.map(([k, x]) => `${k} ${fmt(x.potongan + x.voucher)}`).join('; ')}`} deps={[v.bulan.map(([k, x]) => `${k}${x.potongan}${x.voucher}`).join('|')]}
                build={() => ({
                  type: 'bar',
                  data: { labels, datasets: [
                    { label: 'Potongan langsung', data: v.bulan.map(([, x]) => x.potongan), backgroundColor: WARNA.potongan, maxBarThickness: 26, stack: 's' },
                    { label: 'Cash back voucher', data: v.bulan.map(([, x]) => x.voucher), backgroundColor: WARNA.voucher, maxBarThickness: 26, stack: 's' },
                  ] },
                  options: {
                    responsive: true, maintainAspectRatio: false,
                    scales: { y: { stacked: true, beginAtZero: true, grid: { color: COLORS.line }, border: { display: false }, title: { display: true, text: 'Rupiah' }, ticks: { callback: (x: any) => fmtIDRCompact(x) } }, x: { stacked: true, grid: { display: false } } },
                    plugins: { legend: { display: false }, tooltip: { callbacks: {
                      label: (c: any) => ` ${c.dataset.label}: ${fmtIDR(c.parsed.y)}`,
                      footer: (it: any[]) => { const x = v.bulan[it[0].dataIndex][1]; return [`Total ${fmtIDR(x.potongan + x.voucher)}`, ...(x.zak > 0 ? [`Potongan langsung ${fmtIDR(x.potongan / x.zak)}/zak · ${fmt(x.zak)} zak`] : [])]; },
                    } } },
                  },
                } as ChartConfiguration)} />
            </Card>
            <Card title="Per kemasan dan produk">
              <table className="tbl-dense !min-w-0">
                <thead><tr><th>Produk</th><th className="num">Zak dapat promo</th><th className="num">Potongan /zak</th><th className="num">Voucher /zak</th></tr></thead>
                <tbody>
                  {v.kemasan.map(([k, x]) => (
                    <tr key={k} className="bg-[#f3f7f5]">
                      <td className="font-semibold">{k}</td><td className="num font-mono font-semibold">{fmt(x.zak)}</td>
                      <td className="num font-mono font-semibold">{x.zak > 0 ? fmt(x.pot / x.zak) : '–'}</td>
                      <td className="num font-mono font-semibold">{x.zak > 0 ? fmt(x.vou / x.zak) : '–'}</td>
                    </tr>
                  ))}
                  {v.produk.map(p => (
                    <tr key={p.nama}>
                      <td className="!pl-6 text-[12.5px] text-soft">{p.nama}</td><td className="num font-mono">{fmt(p.zak)}</td>
                      <td className="num font-mono">{p.zak > 0 ? fmt(p.pot / p.zak) : '–'}</td><td className="num font-mono">{p.zak > 0 ? fmt(p.vou / p.zak) : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-faint text-[12px] mt-2">Per zak = total potongan (atau voucher) produk itu ÷ zak produk itu yang dapat promo. Satu zak bisa dapat beberapa potongan sekaligus, jadi tidak dibagi Qty Diskon. Zak 40 kg dan 50 kg terpisah.</p>
            </Card>
          </div>

          <h2 className="section-title mt-8">Rincian per program <span className="n">toko yang sama: ton per bulan saat dapat promo vs bulan beli tanpa promo itu</span></h2>
          {!program.length ? <EmptyBox>Tidak ada program pada pilihan ini.</EmptyBox> : (
            <TableWrap>
              <table className="tbl-dense">
                <caption className="sr-only">Hasil program promo</caption>
                <thead><tr>
                  <th>Program</th><th>Jenis</th><th>Distributor</th><th>Bulan</th><th className="num">Zak</th>
                  <th className="num">Biaya</th><th className="num">Per zak</th>
                  <th className="num" title="Rata-rata ton per toko per bulan (J073)">Ton/bulan saat vs tanpa</th><th className="num">Kenaikan</th>
<th>Penilaian</th>
                </tr></thead>
                <tbody>
                  {program.slice(0, 80).map(p => (
                    <tr key={`${p.dist}|${p.jenis}|${p.promo}`}>
                      <td className="font-medium text-[12.5px]">{p.promo}</td>
                      <td className="text-[12px]">{JENIS_PROMO[p.jenis] || p.jenis}</td>
                      <td className="text-[12px]">{nama(p.dist)}</td>
                      <td className="text-[12px] whitespace-nowrap">{fmtDate(p.awal).replace(/^\d+\s/, '')}{p.akhir !== p.awal && ` – ${fmtDate(p.akhir).replace(/^\d+\s/, '')}`}</td>
                      <td className="num font-mono font-semibold">{fmt(p.zak)}</td>
                      <td className="num font-mono">{fmtIDRCompact(p.biaya)}</td>
                      <td className="num font-mono">{p.perZak == null ? '–' : fmt(p.perZak)}</td>
                      <td className="num font-mono whitespace-nowrap">{p.saat == null || p.tanpa == null ? '–' : `${fmtTon(p.saat)} vs ${fmtTon(p.tanpa)}`}</td>
                      <td className={cx('num font-mono', p.lift != null && (p.lift <= 0 ? 'text-red' : p.lift >= 0.1 ? 'text-green' : ''))}>{p.lift == null ? '–' : `${p.lift > 0 ? '+' : ''}${fmt(p.lift * 100, 0)}%`}</td>
                      <td className={cx('text-[12px]', VONIS[p.vonis].cls)}>{VONIS[p.vonis].label}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
          <div className="text-faint text-[12px] mt-2 leading-relaxed max-w-[980px]">
            <p>Sumber: ERP J078 DO Promo Detail, semen saja. Biaya = potongan langsung (Total Diskon) + cash back voucher yang diberikan.
              {v.pakaiVoucher > 0 && ` Pemakaian voucher lama ${fmtIDRCompact(v.pakaiVoucher)} tidak dihitung lagi (sudah dihitung saat voucher diberikan).`}</p>
            <p className="mt-1">Kelompok: nama promo yang memuat kode TR / RJ + wilayah (mis. "Promo RJPL-NSUM-a", "Voucher TRPL-WKAL") digabung per kode; arti kodenya tidak ditebak.
              Promo lokal tanpa kode dikelompokkan dari kata di namanya: {ATURAN_LOKAL.map(a => a.grup).join(', ')}, sisanya "lainnya".</p>
            <p className="mt-1">Kenaikan = ton per bulan toko saat dapat promo dibanding bulan toko itu membeli tanpa promo tersebut (J073, toko yang sama, semua bulan sejak data J078 ada).
              Ini petunjuk, bukan bukti: musim, harga, dan promo lain ikut berpengaruh. Penilaian butuh minimal 5 toko pembanding; naik 10% atau lebih = efektif.</p>
          </div>
        </>
      )}
    </>
  );
}


/* ============================================================================
   Promo per toko (v_promo_toko, 66_promo_toko.sql, dari J078):
   - Promo ITP: nama promo memuat kode program ITP (TRPL-NSUM-a, RJLOY-RISL, TRPLLK-MUBA, ...). Promo ini disediakan ITP
     dan nanti diklaim ke ITP: rekap per kode (Rp per 40 / 50 kg, ton per bulan, total) + daftar toko penerima seperti file klaim.
   - Promo distributor: potongan / voucher tanpa kode program, biaya distributor sendiri. Bentuk sama.
============================================================================ */
const KODE_ITP = /\b((?:TR|RJ)[A-Z0-9]{2,}-[A-Z]{2,}(?:-[A-Z0-9]{1,2})?)(?![A-Z0-9])/i;
/** Kode program ITP di nama promo J078 ("Promo RJPL-NSUM-a" → RJPL-NSUM-A), atau null untuk promo distributor. */
export const kodeItp = (nama: unknown): string | null => { const m = KODE_ITP.exec(String(nama ?? '')); return m ? m[1].toUpperCase() : null; };
const KOLOM_PRODUK: { code: string; label: string }[] = [
  { code: 'CMT001', label: 'PCC 40' }, { code: 'CMT002', label: 'PCC 50' }, { code: 'RJW004', label: 'RJW 40' }, { code: 'RJW003', label: 'RJW 50' }, { code: 'CWC001', label: 'WC 40' },
];
const kuartal = (p: string) => `${p.slice(0, 4)}-Q${Math.floor((Number(p.slice(5, 7)) - 1) / 3) + 1}`;
const bulanKuartal = (q: string) => { const y = q.slice(0, 4), k = Number(q.slice(6)); return [0, 1, 2].map(i => `${y}-${String((k - 1) * 3 + i + 1).padStart(2, '0')}`); };
const labelBulan = (b: string) => `${MONTHS_ID[Number(b.slice(5, 7))]} ${b.slice(2, 4)}`;

type T = Row & { _p: string; _d: string; _kode: string | null; _prog: string };

function PromoToko({ itp }: { itp: boolean }) {
  const nama = useNamaDist();
  const load = useAsync(() => DataSource.promoToko(), []);
  const [q, setQ] = useState('');
  const [dist, setDist] = useState('all');
  const [semen, setSemen] = useState('all');
  const [prog, setProg] = useState('');
  const [cari, setCari] = useState('');
  const [semuaToko, setSemuaToko] = useState(false);

  const dasar: T[] = useMemo(() => (load.data || []).map(r => {
    const kode = kodeItp(r.promo);
    return { ...r, _p: tgl(r.periode).slice(0, 7), _d: erpDasar(r.dist_code), _kode: kode, _prog: kode || String(r.promo) } as T;
  }).filter(r => (itp ? !!r._kode : !r._kode)), [load.data, itp]);
  const daftarQ = useMemo(() => [...new Set(dasar.map(r => kuartal(r._p)))].sort().reverse(), [dasar]);
  const qAktif = q && daftarQ.includes(q) ? q : daftarQ[0] || '';
  const bulan = qAktif ? bulanKuartal(qAktif) : [];
  const diQ = useMemo(() => dasar.filter(r => bulan.includes(r._p) && cocok(semen, semenDari(r.product_code))), [dasar, qAktif, semen]); // eslint-disable-line react-hooks/exhaustive-deps
  const opsiDist = useMemo(() => {
    const m = new Map<string, number>(); diQ.forEach(r => m.set(r._d, (m.get(r._d) || 0) + n(r.biaya)));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([x, b]) => ({ value: x, label: nama(x), ket: fmtIDRCompact(b) }));
  }, [diQ, nama]);
  const rows = useMemo(() => diQ.filter(r => cocok(dist, r._d)), [diQ, dist]);

  // rekap per distributor x program: Rp per 40 / 50 kg, ton per bulan, total
  const rekap = useMemo(() => {
    type R = { dist: string; prog: string; nama: Set<string>; ton: Record<string, number>; tonTot: number; biaya: number; z40: number; b40: number; z50: number; b50: number; toko: Set<string> };
    const m = new Map<string, R>();
    rows.forEach(r => {
      const k = `${r._d}|${r._prog}`;
      const x = m.get(k) || { dist: r._d, prog: r._prog, nama: new Set<string>(), ton: {}, tonTot: 0, biaya: 0, z40: 0, b40: 0, z50: 0, b50: 0, toko: new Set<string>() };
      x.nama.add(String(r.promo)); x.ton[r._p] = (x.ton[r._p] || 0) + n(r.ton); x.tonTot += n(r.ton); x.biaya += n(r.biaya); x.toko.add(String(r.cust_code));
      if (n(r.kg) === 40) { x.z40 += n(r.zak); x.b40 += n(r.biaya); } else if (n(r.kg) === 50) { x.z50 += n(r.zak); x.b50 += n(r.biaya); }
      m.set(k, x);
    });
    return [...m.values()].sort((a, b) => a.dist.localeCompare(b.dist) || b.biaya - a.biaya);
  }, [rows]);
  const progAktif = prog && rekap.some(r => `${r.dist}|${r.prog}` === prog) ? prog : '';

  // daftar toko (program terpilih, atau semua program pada saringan): ton per produk, total, Rp
  const toko = useMemo(() => {
    type K = { dist: string; kode: string; nama: string; tiro: string; kab: string; ton: Record<string, number>; tot: number; biaya: number; doN: number };
    const m = new Map<string, K>();
    rows.filter(r => !progAktif || `${r._d}|${r._prog}` === progAktif).forEach(r => {
      const k = `${r._d}|${r.cust_code}`;
      const x = m.get(k) || { dist: r._d, kode: String(r.cust_code || ''), nama: String(r.cust_name || r.cust_code || '–'), tiro: String(r.cust_tiro || ''), kab: String(r.kabupaten || ''), ton: {}, tot: 0, biaya: 0, doN: 0 };
      const pc = String(r.product_code || '');
      x.ton[pc] = (x.ton[pc] || 0) + n(r.ton); x.tot += n(r.ton); x.biaya += n(r.biaya); x.doN += n(r.do_n);
      m.set(k, x);
    });
    const s = cari.trim().toUpperCase();
    return [...m.values()].filter(t => !s || `${t.nama} ${t.kode} ${t.tiro} ${t.kab}`.toUpperCase().includes(s)).sort((a, b) => b.tot - a.tot);
  }, [rows, progAktif, cari]);
  const kolom = KOLOM_PRODUK.filter(k => toko.some(t => (t.ton[k.code] || 0) > 0.0005));

  if (load.error) return <ErrorBox error={/v_promo_toko|Invalid object|does not exist/i.test(String(load.error)) ? new Error('View promo per toko belum dibuat: jalankan 66_promo_toko.sql di SSMS.') : load.error} />;
  if (!load.data) return <div className="h-[300px] skel rounded-md" />;
  if (!dasar.length) return <EmptyBox>{itp ? 'Belum ada promo ITP (nama promo berkode program, mis. TRPL-NSUM-a) di data J078.' : 'Belum ada promo distributor di data J078.'}</EmptyBox>;

  const totBiaya = rekap.reduce((a, r) => a + r.biaya, 0), totTon = rekap.reduce((a, r) => a + r.tonTot, 0);
  const jumlahToko = new Set(rows.map(r => `${r._d}|${r.cust_code}`)).size;
  const tampilToko = semuaToko ? toko : toko.slice(0, 40);
  const pilihNama = progAktif ? progAktif.split('|')[1] : '';
  const unduh = () => exportRowsToExcel([
    { name: itp ? 'Rekap klaim' : 'Rekap promo', header: ['Distributor', itp ? 'Kode promo' : 'Promo', 'Rp/40 kg', 'Rp/50 kg', ...bulan.map(b => `${labelBulan(b)} (ton)`), 'Total ton', 'Total Rp', 'Toko'],
      rows: rekap.map(r => [nama(r.dist), r.prog, r.z40 ? Math.round(r.b40 / r.z40) : null, r.z50 ? Math.round(r.b50 / r.z50) : null, ...bulan.map(b => r.ton[b] ? Math.round(r.ton[b] * 100) / 100 : null), Math.round(r.tonTot * 100) / 100, Math.round(r.biaya), r.toko.size]) },
    { name: 'Toko', header: ['Distributor', 'Kode toko', 'Nama toko', 'Kode TIRO', 'Kabupaten', ...kolom.map(k => `${k.label} (ton)`), 'Total ton', 'Rp', 'DO'],
      rows: toko.map(t => [nama(t.dist), t.kode, t.nama, t.tiro, t.kab, ...kolom.map(k => t.ton[k.code] ? Math.round(t.ton[k.code] * 100) / 100 : null), Math.round(t.tot * 100) / 100, Math.round(t.biaya), t.doN]) },
  ], `${itp ? 'Promo ITP' : 'Promo distributor'} ${qAktif}${pilihNama ? ` ${pilihNama}` : ''}.xlsx`);

  return (
    <>
      <FilterBar label="Filter promo" stickyMobile={false}>
        <Select label="Kuartal" value={qAktif} onChange={e => { setQ(e.target.value); setProg(''); }} style={{ minWidth: 130 }}
          options={daftarQ.map(x => ({ value: x, label: `${x.slice(5)} ${x.slice(0, 4)}` }))} />
        <MultiSelect label="Distributor" tunggal value={dist} onChange={x => { setDist(x); setProg(''); }} semuaLabel="Semua distributor" minWidth={190} options={opsiDist} />
        <MultiSelect label="Semen" value={semen} onChange={setSemen} semuaLabel="Semua semen" minWidth={140} options={SEMEN} />
        <button type="button" className="btn btn-sm self-end" onClick={unduh}>Unduh Excel</button>
      </FilterBar>

      <div className="grid-kpi">
        <Kpi title={itp ? 'Nilai klaim ke ITP' : 'Biaya promo distributor'} value={fmtIDRCompact(totBiaya)} delta={`${fmt(rekap.length)} ${itp ? 'kode promo' : 'promo'} · ${bulan.map(labelBulan).join(', ')}`} />
        <Kpi title="Ton dapat promo" value={fmtTon(totTon)} unit="ton" delta={totTon > 0 ? `rata-rata ${fmtIDR(totBiaya / totTon / 25)} per 40 kg` : '–'} />
        <Kpi title="Toko penerima" value={fmt(jumlahToko)} unit="toko" />
      </div>

      <h2 className="section-title mt-6">{itp ? 'Rekap klaim per kode promo' : 'Rekap per promo'} <span className="n">klik baris untuk melihat tokonya</span></h2>
      <TableWrap>
        <table className="tbl-dense text-[12.5px]">
          <caption className="sr-only">Rekap promo per kode</caption>
          <thead><tr>
            <th>Distributor</th><th>{itp ? 'Kode promo' : 'Promo'}</th><th className="num">Rp/40 kg</th><th className="num">Rp/50 kg</th>
            {bulan.map(b => <th key={b} className="num">{labelBulan(b)} (t)</th>)}
            <th className="num">Total ton</th><th className="num">Total Rp</th><th className="num">Toko</th>
          </tr></thead>
          <tbody>
            {rekap.map((r, i) => {
              const k = `${r.dist}|${r.prog}`, on = progAktif === k, baru = i === 0 || rekap[i - 1].dist !== r.dist;
              return (
                <tr key={k} className={cx('cursor-pointer hover:bg-[#F7F8FA]', on && 'bg-[#EAF3FB]', baru && i > 0 && 'border-t-2 border-[#E3E7EC]')} onClick={() => setProg(on ? '' : k)}>
                  <td className={cx(!baru && 'text-faint')}>{baru ? nama(r.dist) : ''}</td>
                  <td className="font-medium" title={[...r.nama].join('\n')}>{r.prog}</td>
                  <td className="num font-mono">{r.z40 ? fmt(r.b40 / r.z40) : '–'}</td>
                  <td className="num font-mono">{r.z50 ? fmt(r.b50 / r.z50) : '–'}</td>
                  {bulan.map(b => <td key={b} className="num font-mono">{r.ton[b] ? fmtTon(r.ton[b]) : '–'}</td>)}
                  <td className="num font-mono font-semibold">{fmtTon(r.tonTot)}</td>
                  <td className="num font-mono font-semibold">{fmtIDRCompact(r.biaya)}</td>
                  <td className="num font-mono">{fmt(r.toko.size)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr className="font-semibold">
            <td colSpan={4}>Total</td>
            {bulan.map(b => <td key={b} className="num font-mono">{fmtTon(rekap.reduce((a, r) => a + (r.ton[b] || 0), 0))}</td>)}
            <td className="num font-mono">{fmtTon(totTon)}</td><td className="num font-mono">{fmtIDRCompact(totBiaya)}</td><td className="num font-mono">{fmt(jumlahToko)}</td>
          </tr></tfoot>
        </table>
      </TableWrap>

      <div className="flex flex-wrap items-end justify-between gap-3 mt-7 mb-2.5">
        <h2 className="section-title !m-0">Toko penerima {pilihNama ? <span className="n">{nama(progAktif.split('|')[0])} · {pilihNama} <button type="button" className="link-btn" onClick={() => setProg('')}>semua promo</button></span> : <span className="n">semua {itp ? 'kode promo' : 'promo'} pada saringan</span>}</h2>
        <input type="search" className="!w-[240px] !py-[7px]" placeholder="Cari toko, kode, kabupaten" value={cari} onChange={e => setCari(e.target.value)} aria-label="Cari toko" />
      </div>
      <TableWrap>
        <table className="tbl-dense text-[12.5px]">
          <caption className="sr-only">Toko penerima promo</caption>
          <thead><tr>
            <th>Toko</th><th>Kode TIRO</th><th>Kabupaten</th>{!semua(dist) ? null : <th>Dist</th>}
            {kolom.map(k => <th key={k.code} className="num">{k.label}</th>)}<th className="num">Total ton</th><th className="num">Rp</th>
          </tr></thead>
          <tbody>
            {tampilToko.map(t => (
              <tr key={`${t.dist}|${t.kode}`}>
                <td>{t.nama}<span className="text-faint text-[11px]"> · {t.kode}</span></td>
                <td className="font-mono text-[11.5px] text-soft">{t.tiro || '–'}</td>
                <td className="text-soft">{t.kab || '–'}</td>
                {!semua(dist) ? null : <td>{nama(t.dist)}</td>}
                {kolom.map(k => <td key={k.code} className="num font-mono">{t.ton[k.code] ? fmtTon(t.ton[k.code]) : '–'}</td>)}
                <td className="num font-mono font-semibold">{fmtTon(t.tot)}</td>
                <td className="num font-mono">{fmtIDRCompact(t.biaya)}</td>
              </tr>
            ))}
            {!toko.length && <tr><td colSpan={kolom.length + 6} className="!text-center !text-faint !p-5">Tidak ada toko.</td></tr>}
          </tbody>
        </table>
      </TableWrap>
      {toko.length > 40 && <button type="button" className="btn mt-2" onClick={() => setSemuaToko(x => !x)}>{semuaToko ? 'Tampilkan 40 saja' : `Tampilkan semua ${fmt(toko.length)} toko`}</button>}
      <p className="text-faint text-[12px] mt-3 max-w-[900px]">
        {itp ? 'Promo ITP = promo J078 yang namanya memuat kode program ITP (mis. TRPL-NSUM-a); nilainya potongan / voucher yang diberikan ke toko, dasar klaim ke ITP.'
          : 'Promo distributor = potongan / voucher J078 tanpa kode program ITP, dibiayai distributor.'} Rp per 40 / 50 kg = nilai promo ÷ zak yang dapat promo. Ton per produk dari zak J078.
      </p>
    </>
  );
}

const TAB_PROMO = [{ id: 'itp', label: 'Promo ITP (klaim)' }, { id: 'lain', label: 'Promo distributor' }, { id: 'efek', label: 'Efektivitas' }];

export default function Promo() {
  const [tab, setTab] = useState('itp');
  return (
    <>
      <div className="tab-bar mb-4" role="tablist" aria-label="Bagian promo">
        {TAB_PROMO.map(t => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={cx(tab === t.id && 'on')} onClick={() => setTab(t.id)}>{t.label}</button>)}
      </div>
      {tab === 'itp' && <PromoToko key="itp" itp />}
      {tab === 'lain' && <PromoToko key="lain" itp={false} />}
      {tab === 'efek' && <PromoEfektivitas />}
    </>
  );
}
