import { useMemo, useRef, useState } from 'react';
import { DataSource } from '../lib/data';
import { useAsync, useDocTitle, useSort } from '../lib/hooks';
import { fmt } from '../lib/format';
import { MONTHS_FULL } from '../lib/dates';
import type { Row } from '../lib/types';
import { MultiSelect } from '../components/MultiSelect';
import { cocok, rapikan, semua } from '../lib/saring';
import { erpDasar, useNamaDist } from '../lib/distErp';
import { EmptyBox, ErrorBox, ExportButton, FilterBar, Kpi, PageHeader, PageSkeleton, Select, TableWrap, Th, cx } from '../components/ui';

/* ============================================================================
   Margin ongkir (dulu "Ongkosan test") — bentuk Dashboard_Current_Price.pbix (Power BI lama: tarif ERP ditimbang zak terjual), sekarang dengan data SUNGGUHAN:
     Ongkir dibayar toko = ongkir yang tertulis di baris DO J073 (Delivery Price - Discount + Add), per zak; handling kolom sendiri
     Bayar truk          = ORDB019 per baris produk (Qty x Harga UOM = Total) / rekap; perjalanan tanpa harga per baris dibagi berat
     Tarif ERP           = Transport / Subsidi / Handling / Handling Disc yang berlaku di tanggal DO (rumus Power BI, pembanding)
   Semua "per zak" = jumlah rupiah / jumlah zak = rata-rata ditimbang zak terjual (sama dengan Σ nilai x % share di Power BI).
   Ongkir toko, bayar truk, dan margin dihitung hanya dari DO + produk yang punya KEDUANYA (*_both), supaya sebanding.
   Kunci baris: distributor x bulan DO x produk x tipe kirim x zona x gudang. Sumber: v_ongkosan_test (51_ongkosan_test.sql).
============================================================================ */

const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);
const fmtPct = (v: number | null, d = 1) => (v == null || !isFinite(v) ? '–' : fmt(v * 100, d) + '%');
const tgl = (v: unknown) => (v ? String(v).slice(0, 10) : '');
const bulanLabel = (k: string) => (k ? `${MONTHS_FULL[Number(k.slice(5, 7))].slice(0, 3)} ${k.slice(0, 4)}` : '–');
const judul = (s: unknown) => String(s ?? '').toLowerCase().replace(/(^|[\s(/.-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
const kunci = (r: Row) => [erpDasar(r.dist_code), tgl(r.periode).slice(0, 7), r.product_code, r.tipe, r.zona || '', r.warehouse || '', r.segmen || 'RETAIL'].join('|');

type Agr = { zak: number; zakT: number; tr: number; sub: number; hand: number; hdisc: number; ong: number; zakTagih: number; handToko: number; zakTruk: number;
  zakBoth: number; tagihB: number; trukB: number; handB: number; tagihAll: number;
  // ongkir DO vs tarif ERP (franco)
  zakCek: number; zakSesuai: number; zakMahal: number; zakMurah: number; sel: number; selMahal: number; selMurah: number;
  selTr: number; selSub: number; selHand: number; selAdd: number; zakTanpaTarif: number; zakTanpaRinci: number;
  zakDalamHarga: number; zakTidakDitagih: number; zakTarifLama: number };
const AGR_KEYS: (keyof Agr)[] = ['zak', 'zakT', 'tr', 'sub', 'hand', 'hdisc', 'ong', 'zakTagih', 'handToko', 'zakTruk', 'zakBoth', 'tagihB', 'trukB', 'handB', 'tagihAll',
  'zakCek', 'zakSesuai', 'zakMahal', 'zakMurah', 'sel', 'selMahal', 'selMurah', 'selTr', 'selSub', 'selHand', 'selAdd', 'zakTanpaTarif', 'zakTanpaRinci', 'zakDalamHarga', 'zakTidakDitagih', 'zakTarifLama'];
const baru = (): Agr => Object.fromEntries(AGR_KEYS.map(k => [k, 0])) as Agr;
const tambah = (a: Agr, b: Agr) => { AGR_KEYS.forEach(k => { a[k] += b[k]; }); };
const bagi = (x: number, z: number) => (z >= 1 ? x / z : null);
const Angka = ({ v, tebal }: { v: number | null; tebal?: boolean }) => <span className={cx(tebal && 'font-semibold')}>{v == null ? '–' : fmt(v)}</span>;
const Sel = ({ v }: { v: number | null }) => (v == null ? <>–</> : <span className={cx(Math.abs(v) < 1 && 'text-faint')}>{v > 0 ? '+' : ''}{fmt(v)}</span>);
/** Batas kecukupan data truk: di bawah ini ongkir toko, bayar truk, dan margin belum mewakili (abu-abu + label). */
const CUKUP = 0.3;
const cakup = (a: Agr) => (a.zak > 0 ? Math.min(1, a.zakBoth / a.zak) : 0);
const Margin = ({ v, lemah }: { v: number | null; lemah?: boolean }) => (v == null ? <>–</>
  : <span className={lemah ? 'text-faint' : v < 0 ? 'text-red' : 'text-green'}>{v > 0 ? '+' : ''}{fmt(v)}</span>);

type Baris = Agr & { d: string; b: string; p: string; nama: string; tipe: string; loco: boolean; zona: string; gudang: string; proyek: boolean };

export default function OngkosanTest() {
  useDocTitle('Margin ongkir');
  const load = useAsync(async () => {
    const [tarif, selisih] = await Promise.all([DataSource.ongkosanTest(), DataSource.ongkirSelisihDo().catch(() => null)]);
    return { tarif, selisih };
  }, []);
  const nama = useNamaDist();

  /* gabung tarif + ongkir DO + bayar truk per kunci */
  const semuaBaris = useMemo(() => {
    const m = new Map<string, Baris>();
    const ambil = (r: Row) => {
      const k = kunci(r);
      if (!m.has(k)) m.set(k, { ...baru(), d: erpDasar(r.dist_code), b: tgl(r.periode).slice(0, 7), p: String(r.product_code), nama: String(r.product_name || r.product_code),
        tipe: String(r.tipe || '?'), loco: /^LOCO/i.test(String(r.tipe || '')), zona: String(r.zona || ''), gudang: String(r.warehouse || ''),
        proyek: String(r.segmen || 'RETAIL').toUpperCase() !== 'RETAIL' });
      return m.get(k)!;
    };
    (load.data?.tarif || []).forEach(r => {
      const x = ambil(r); x.nama = String(r.product_name || x.nama);
      x.zak += n(r.zak); x.hand += n(r.handling_x); x.hdisc += n(r.handling_disc_x); x.ong += n(r.ongkir_x); x.handToko += n(r.handling_toko_x);
      // tarif vs ongkir di DO: hanya retail. DO proyek memakai harga nego (Harga LG proyek + Biaya Transport sendiri), tarif tidak berlaku.
      if (!x.proyek) { x.zakT += n(r.zak_bertarif); x.tr += n(r.transport_x); x.sub += n(r.subsidi_x); x.zakTagih += n(r.zak_tagih); x.tagihAll += n(r.tagih_x); }
      x.zakTruk += n(r.zak_truk); x.zakBoth += n(r.zak_both); x.tagihB += n(r.tagih_both_x); x.trukB += n(r.truk_both_x); x.handB += n(r.handling_both_x);
      x.zakCek += n(r.zak_cek); x.zakSesuai += n(r.zak_sesuai); x.zakMahal += n(r.zak_mahal); x.zakMurah += n(r.zak_murah);
      x.sel += n(r.selisih_x); x.selMahal += n(r.sel_mahal_x); x.selMurah += n(r.sel_murah_x);
      x.selTr += n(r.sel_transport_x); x.selSub += n(r.sel_subsidi_x); x.selHand += n(r.sel_handling_x); x.selAdd += n(r.sel_tambah_x);
      x.zakTanpaTarif += n(r.zak_tanpa_tarif); x.zakTanpaRinci += n(r.zak_tanpa_rinci);
      x.zakDalamHarga += n(r.zak_dalam_harga); x.zakTidakDitagih += n(r.zak_tidak_ditagih); x.zakTarifLama += n(r.zak_tarif_lama);
    });
    return [...m.values()];
  }, [load.data]);

  const bulan = useMemo(() => [...new Set(semuaBaris.map(r => r.b))].filter(Boolean).sort(), [semuaBaris]);
  const [dari, setDari] = useState('');
  const [sampai, setSampai] = useState('');
  const [dist, setDist] = useState('all');
  const [produk, setProduk] = useState('all');
  const [tipe, setTipe] = useState('franco');
  const [segmen, setSegmen] = useState('all');
  const sampaiOk = sampai && bulan.includes(sampai) ? sampai : bulan[bulan.length - 1] || '';
  const dariOk = dari && bulan.includes(dari) && dari <= sampaiOk ? dari : bulan[Math.max(0, bulan.indexOf(sampaiOk) - 2)] || '';

  const floor = (r: Baris) => /FLOOR/i.test(r.tipe);
  const tipeOk = (r: Baris) => (tipe === 'semua' || (!r.loco && !floor(r))) && (segmen === 'all' || (segmen === 'proyek') === r.proyek);
  const rows = useMemo(() => semuaBaris.filter(r => r.b >= dariOk && r.b <= sampaiOk), [semuaBaris, dariOk, sampaiOk]);
  const namaProduk = useMemo(() => { const m = new Map<string, string>(); rows.forEach(r => m.set(r.p, r.nama)); return m; }, [rows]);
  const opsiDist = useMemo(() => [...new Set(rows.filter(r => cocok(produk, r.p)).map(r => r.d))].sort().map(d => ({ value: d, label: nama(d) })), [rows, produk, nama]);
  const opsiProduk = useMemo(() => [...new Set(rows.filter(r => cocok(dist, r.d)).map(r => r.p))].sort().map(p => ({ value: p, label: `${p} · ${namaProduk.get(p)}` })), [rows, dist, namaProduk]);
  const ubahDist = (x: string) => { setDist(x); setProduk(y => rapikan(y, rows.filter(r => cocok(x, r.d)).map(r => r.p))); };
  const ubahProduk = (x: string) => { setProduk(x); setDist(y => rapikan(y, rows.filter(r => cocok(x, r.p)).map(r => r.d))); };

  const v = useMemo(() => {
    const semuaPilih = rows.filter(r => cocok(dist, r.d) && cocok(produk, r.p)), pilih = semuaPilih.filter(tipeOk);
    const tCek = baru();
    const total = baru(), perProduk = new Map<string, Agr>(), perDP = new Map<string, Agr & { d: string; p: string }>(), perZona = new Map<string, Agr & { zona: string }>();
    const det = new Map<string, Agr & { d: string; p: string; zona: string; tipe: string; gudang: string }>();
    const perBulan = new Map<string, Agr>();
    const perDist = new Map<string, Agr & { d: string }>(), perDZ = new Map<string, Agr & { d: string; zona: string; tipe: string }>();
    pilih.forEach(r => {
      tambah(total, r);
      if (!perBulan.has(r.b)) perBulan.set(r.b, baru()); tambah(perBulan.get(r.b)!, r);
      if (!perProduk.has(r.p)) perProduk.set(r.p, baru()); tambah(perProduk.get(r.p)!, r);
      const kd = `${r.d}|${r.p}`; if (!perDP.has(kd)) perDP.set(kd, { ...baru(), d: r.d, p: r.p }); tambah(perDP.get(kd)!, r);
      if (!perZona.has(r.zona)) perZona.set(r.zona, { ...baru(), zona: r.zona }); tambah(perZona.get(r.zona)!, r);
      const k = `${r.d}|${r.p}|${r.zona}|${r.tipe}|${r.gudang}`;
      if (!det.has(k)) det.set(k, { ...baru(), d: r.d, p: r.p, zona: r.zona, tipe: r.tipe, gudang: r.gudang }); tambah(det.get(k)!, r);
    });
    // ongkir DO vs tarif: semua franco (termasuk floor), tidak ikut saringan tipe
    semuaPilih.forEach(r => {
      tambah(tCek, r);
      if (!perDist.has(r.d)) perDist.set(r.d, { ...baru(), d: r.d }); tambah(perDist.get(r.d)!, r);
      if (!r.loco) { const kz = `${r.d}|${r.zona}|${r.tipe}`; if (!perDZ.has(kz)) perDZ.set(kz, { ...baru(), d: r.d, zona: r.zona, tipe: r.tipe }); tambah(perDZ.get(kz)!, r); }
    });
    const detail = [...det.values()].map(x => {
      const dp = perDP.get(`${x.d}|${x.p}`)!, share = dp.zakBoth > 0 ? x.zakBoth / dp.zakBoth : 0;
      const tk = bagi(x.trukB, x.zakBoth);
      return { ...x, share, kontribusi: tk == null ? null : tk * share };
    }).sort((a, b) => a.d.localeCompare(b.d) || a.p.localeCompare(b.p) || b.zak - a.zak);
    return { total, tCek, perBulan: [...perBulan.entries()].sort((a, b) => a[0].localeCompare(b[0])),
      perProduk: [...perProduk.entries()].map(([p, a]) => ({ ...a, p })),
      perDP: [...perDP.values()].sort((a, b) => a.d.localeCompare(b.d) || a.p.localeCompare(b.p)),
      perZona: [...perZona.values()].filter(z => z.zak > 0 || z.zakTruk > 0).sort((a, b) => b.zak - a.zak), detail,
      cekDist: [...perDist.values()].filter(x => x.zakCek > 0 || x.zakTanpaTarif > 0 || x.zakTanpaRinci > 0).sort((a, b) => a.d.localeCompare(b.d)),
      cekZona: [...perDZ.values()].filter(x => x.zakMahal + x.zakMurah > 0).sort((a, b) => (b.selMahal - b.selMurah) - (a.selMahal - a.selMurah)) };
  }, [rows, dist, produk, tipe, segmen]);

  /* DO berselisih, saringan sama (bulan DO, distributor, produk) */
  const doSelisih = useMemo(() => (load.data?.selisih || [])
    .map(r => ({ d: erpDasar(r.dist_code), b: tgl(r.periode).slice(0, 7), r }))
    .filter(x => x.b >= dariOk && x.b <= sampaiOk && cocok(dist, x.d) && cocok(produk, String(x.r.product_code)))
    .sort((a, b) => Math.abs(n(b.r.selisih_x)) - Math.abs(n(a.r.selisih_x))), [load.data, dariOk, sampaiOk, dist, produk]);

  /* F5: tabel bisa diurutkan; awalnya margin terburuk dulu */
  type Urut = Agr & { p?: string; zona?: string; d?: string };
  const nilai = (a: Urut, k: string): string | number | null => {
    if (k === 'nama') return a.p ?? a.zona ?? a.d ?? '';
    if (k === 'zak') return a.zak;
    if (k === 'tarif') return bagi(a.tr + a.sub, a.zakT);
    if (k === 'do') return bagi(a.tagihAll, a.zakTagih);
    if (k === 'cover') return cakup(a);
    const tg = bagi(a.tagihB, a.zakBoth), tr = bagi(a.trukB, a.zakBoth);
    if (k === 'ongkir') return tg;
    if (k === 'truk') return tr;
    if (k === 'margin') return tg == null || tr == null ? null : tg - tr;
    return null;
  };
  const sProduk = useSort<Urut>(v.perProduk, 'nama', 'asc', nilai);
  const sZona = useSort<Urut>(v.perZona, 'margin', 'asc', nilai);
  const sDetail = useSort<Urut>(v.detail, 'margin', 'asc', nilai);
  const tblProduk = useRef<HTMLTableElement>(null), tblZona = useRef<HTMLTableElement>(null), tblDetail = useRef<HTMLTableElement>(null);
  const [semuaDetail, setSemuaDetail] = useState(false);

  if (load.error) return <><PageHeader title="Margin ongkir" /><ErrorBox error={/v_ongkosan|Invalid object|does not exist/i.test(String(load.error)) ? new Error('Jalankan 51_ongkosan_test.sql di SSMS dulu.') : load.error} /></>;
  if (!load.data) return <><PageHeader title="Margin ongkir" /><PageSkeleton /></>;

  const t = v.total;
  const tagihZ = (a: Agr) => bagi(a.tagihB, a.zakBoth), trukZ = (a: Agr) => bagi(a.trukB, a.zakBoth);
  const marginZ = (a: Agr) => { const x = tagihZ(a), y = trukZ(a); return x == null || y == null ? null : x - y; };
  const tarifZ = (a: Agr) => bagi(a.tr + a.sub, a.zakT), doZ = (a: Agr) => bagi(a.tagihAll, a.zakTagih);
  const lemahT = cakup(t) < CUKUP;
  const periode = `${bulanLabel(dariOk)} – ${bulanLabel(sampaiOk)}`;

  // F2: dua kelompok kolom, masing-masing dari kumpulan zak sendiri
  const th = (s: ReturnType<typeof useSort<Urut>>, k: string, label: string, title?: string, num = true) =>
    <Th sortable num={num} ariaSort={s.ariaSort(k)} onSort={() => s.toggle(k)} title={title}>{label}</Th>;
  const grup = (lead: number) => (
    <tr><th colSpan={lead + 2}></th>
      <th colSpan={2} className="text-center">Tarif vs DO · zak retail</th>
      <th colSpan={4} className="text-center">Margin · zak yang ada ongkos truk</th></tr>
  );
  const kepala = (s: ReturnType<typeof useSort<Urut>>) => <>
    {th(s, 'zak', 'Zak terjual')}
    {th(s, 'tarif', 'Tarif ongkir', 'Tarif ERP Transport + Subsidi, ditimbang zak')}
    {th(s, 'do', 'Ongkir di DO', 'Delivery Price − Discount + Add di baris DO J073, semua DO yang ada rinciannya')}
    {th(s, 'ongkir', 'Ongkir toko', 'Ongkir di DO, hanya zak yang ada ongkos truknya')}
    {th(s, 'truk', 'Bayar truk', 'ORDB019 per baris produk')}
    {th(s, 'margin', 'Margin', 'Ongkir toko − bayar truk')}
    {th(s, 'cover', 'Zak ada truk', 'Zak yang ada ongkos truknya ÷ zak terjual; di bawah 30% angka margin belum mewakili')}
  </>;
  const kolom = (a: Agr) => {
    const c = cakup(a), lemah = a.zakBoth > 0 && c < CUKUP;
    return <>
      <td className="num font-mono">{fmt(a.zak)}</td>
      <td className="num font-mono"><Angka v={tarifZ(a)} /></td>
      <td className="num font-mono"><Angka v={doZ(a)} tebal /></td>
      <td className={cx('num font-mono', lemah && 'text-faint')}><Angka v={tagihZ(a)} /></td>
      <td className={cx('num font-mono', lemah && 'text-faint')}><Angka v={trukZ(a)} tebal={!lemah} /></td>
      <td className="num font-mono"><Margin v={marginZ(a)} lemah={lemah} /></td>
      <td className={cx('num font-mono text-[12px]', a.zak > 0 && c < CUKUP ? 'text-amber font-semibold' : 'text-soft')}>{a.zak > 0 ? fmtPct(c, 0) : '–'}</td>
    </>;
  };
  // F11: kolom pertama menempel saat tabel digeser di layar sempit
  const lengket = '[&_td:first-child]:sticky [&_td:first-child]:left-0 [&_td:first-child]:bg-surface [&_td:first-child]:z-[1] [&_thead_tr:last-child_th:first-child]:sticky [&_thead_tr:last-child_th:first-child]:left-0 [&_thead_tr:last-child_th:first-child]:z-[2]';
  const Langkah = ({ label, v, op, kuat, lemah, kecil }: { label: string; v: number | null; op?: string; kuat?: boolean; lemah?: boolean; kecil?: string }) => (
    <div className="flex items-start gap-2">
      {op && <span className="mt-[22px] text-[18px] leading-none text-faint font-mono w-5 text-center" aria-hidden="true">{op}</span>}
      <div className="min-w-0">
        <div className="text-[12px] text-soft leading-tight">{label}</div>
        <div className={cx('font-mono tabular-nums text-[24px] max-[420px]:text-[21px] leading-tight mt-1', kuat && 'font-semibold', lemah && 'text-faint')}>
          {v == null ? '–' : `${op === '=' && v > 0 && label === 'Margin' ? '+' : ''}${fmt(v)}`}
        </div>
        {kecil && <div className="text-[11.5px] text-faint mt-0.5">{kecil}</div>}
      </div>
    </div>
  );
  const m = marginZ(t);

  return (
    <>
      <PageHeader title="Margin ongkir"
        desc="Apakah ongkir yang ditagih ke toko menutup bayar truk? Ongkir dari baris DO J073, bayar truk dari ORDB019, tarif ERP sebagai pembanding.">
        <ExportButton pageId="logistik-ongkosan-test" filename={() => `margin-ongkir-${dariOk}-${sampaiOk}.xlsx`}
          getTables={() => [{ name: 'Per produk', el: tblProduk.current }, { name: 'Per zona', el: tblZona.current }, { name: 'Detail', el: tblDetail.current }]} />
      </PageHeader>
      <FilterBar label="Filter margin ongkir" stickyMobile={false} className="max-[880px]:grid max-[880px]:grid-cols-2 max-[880px]:gap-2 max-[880px]:[&_select]:w-full max-[880px]:[&_select]:min-w-0">
        <Select label="Bulan DO dari" value={dariOk} onChange={e => setDari(e.target.value)} style={{ minWidth: 130 }} options={bulan.map(b => ({ value: b, label: bulanLabel(b) }))} />
        <Select label="s.d." value={sampaiOk} onChange={e => setSampai(e.target.value)} style={{ minWidth: 130 }} options={bulan.filter(b => b >= dariOk).map(b => ({ value: b, label: bulanLabel(b) }))} />
        <MultiSelect label="Distributor" value={dist} onChange={ubahDist} semuaLabel="Semua distributor" minWidth={200} options={opsiDist} />
        <MultiSelect label="Produk" value={produk} onChange={ubahProduk} semuaLabel="Semua produk" minWidth={180} options={opsiProduk} />
        <Select label="Tipe kirim" value={tipe} onChange={e => setTipe(e.target.value)} style={{ minWidth: 170 }}
          options={[{ value: 'franco', label: 'Franco truk' }, { value: 'semua', label: 'Semua tipe' }]} />
        <Select label="Segmen" value={segmen} onChange={e => setSegmen(e.target.value)} style={{ minWidth: 150 }}
          options={[{ value: 'all', label: 'Retail + proyek' }, { value: 'retail', label: 'Retail' }, { value: 'proyek', label: 'Proyek' }]} />
        {(!semua(dist) || !semua(produk) || tipe !== 'franco' || segmen !== 'all') && <button type="button" className="btn btn-sm self-end" onClick={() => { setDist('all'); setProduk('all'); setTipe('franco'); setSegmen('all'); }}>Reset filter</button>}
      </FilterBar>

      {!rows.length ? <EmptyBox>Belum ada DO J073 pada bulan ini.</EmptyBox> : (
        <>
          {/* F1 + F2: dua persamaan, masing-masing dengan kumpulan zak-nya; angka dari data truk yang belum cukup diabu-abukan */}
          <div className="grid gap-3 min-[1100px]:grid-cols-[1fr_1.25fr]">
            <section className="card" aria-labelledby="h-tarif">
              <h2 id="h-tarif" className="text-[14px] font-semibold">Tarif vs ongkir di DO <span className="font-normal text-faint">· zak retail, {periode}</span></h2>
              <div className="mt-3 flex flex-wrap items-start gap-x-3 gap-y-3">
                <Langkah label="Transport" v={bagi(t.tr, t.zakT)} />
                <Langkah label="Subsidi" v={bagi(t.sub, t.zakT)} op="+" />
                <Langkah label="Tarif ongkir" v={tarifZ(t)} op="=" kuat />
                <Langkah label="Ongkir di DO" v={doZ(t)} op="vs" kuat kecil={`${fmt(t.zakTagih)} zak`} />
              </div>
              <p className="text-[12px] text-soft mt-3">Per zak, retail saja: DO proyek memakai harga nego, tarif tidak berlaku. Subsidi minus = potongan ke toko.
                {t.zakDalamHarga + t.zakTidakDitagih > 0 && <> Ongkir di DO termasuk {fmt(t.zakDalamHarga)} zak yang kolom ongkirnya kosong tapi ongkirnya masuk ke harga semen, dan {fmt(t.zakTidakDitagih)} zak yang tidak ditagih ongkir (harga = Loco).</>}</p>
            </section>
            <section className={cx('card', lemahT && 'border-amber')} aria-labelledby="h-margin">
              <h2 id="h-margin" className="text-[14px] font-semibold">Margin <span className="font-normal text-faint">· zak yang ada ongkos truk: {fmt(t.zakBoth)} ({fmtPct(cakup(t), 0)})</span></h2>
              <div className="mt-3 flex flex-wrap items-start gap-x-3 gap-y-3">
                <Langkah label="Ongkir toko" v={tagihZ(t)} lemah={lemahT} />
                <Langkah label="Bayar truk" v={trukZ(t)} op="−" lemah={lemahT} />
                <Langkah label="Margin" v={m} op="=" kuat lemah={lemahT} kecil={m == null ? undefined : m < 0 ? 'rugi per zak' : 'untung per zak'} />
              </div>
              {lemahT
                ? <p className="text-[12px] text-amber font-medium mt-3" role="status">Data truk belum cukup: baru {fmtPct(cakup(t), 0)} zak yang ada ORDB019, jadi margin belum mewakili. Lihat kecukupan per bulan di bawah.</p>
                : <p className="text-[12px] text-soft mt-3">Per zak, tanpa handling. Franco floor belum dibandingkan (ORDB019 tanpa kolom handling).</p>}
            </section>
          </div>

          {/* F9: kecukupan data truk per bulan */}
          <section className="mt-4" aria-labelledby="h-cakup">
            <h2 id="h-cakup" className="text-[13px] font-semibold text-soft">Zak yang ada ongkos truk (ORDB019), per bulan DO</h2>
            <ul className="mt-2 flex flex-wrap gap-2">
              {v.perBulan.map(([b, a]) => {
                const c = cakup(a);
                return (
                  <li key={b} className="w-[112px] rounded border border-line bg-surface px-2.5 py-2" title={`${fmt(a.zakBoth)} dari ${fmt(a.zak)} zak`}>
                    <div className="flex items-baseline justify-between text-[12px]"><span className="text-soft">{bulanLabel(b)}</span>
                      <span className={cx('font-mono', c < CUKUP ? 'text-amber font-semibold' : 'text-ink')}>{fmtPct(c, 0)}</span></div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-surface3 overflow-hidden" aria-hidden="true">
                      <div className={cx('h-full rounded-full', c < CUKUP ? 'bg-amber' : 'bg-accent')} style={{ width: `${Math.round(c * 100)}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* F10: arti kolom terlihat, bukan hanya tooltip */}
          <details className="mt-5 text-[12.5px] text-soft max-w-[1000px]">
            <summary className="cursor-pointer text-accent-ink font-medium">Arti setiap kolom</summary>
            <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
              <dt className="font-medium text-ink">Tarif ongkir</dt><dd>Tarif ERP Transport + Subsidi yang berlaku di tanggal DO, ditimbang zak.</dd>
              <dt className="font-medium text-ink">Ongkir di DO</dt><dd>Delivery Price − Delivery Discount + Delivery Add di baris DO J073, tanpa handling, dari DO retail. Kalau kolom ongkirnya kosong: Product Price − harga Loco; kalau itu sama dengan tarif, ongkir masuk ke harga (dipakai Transport + Subsidi); kalau 0, ongkir tidak ditagih. Selain itu belum bisa dihitung. Seharusnya ≈ tarif ongkir. DO proyek tidak ikut: harganya hasil nego.</dd>
              <dt className="font-medium text-ink">Ongkir toko</dt><dd>Sama dengan ongkir di DO, tapi hanya zak yang ada ongkos truknya, supaya sebanding dengan bayar truk.</dd>
              <dt className="font-medium text-ink">Bayar truk</dt><dd>ORDB019: Qty × Harga UOM per baris produk; perjalanan yang ongkosnya satu angka dibagi menurut berat.</dd>
              <dt className="font-medium text-ink">Margin</dt><dd>Ongkir toko − bayar truk. Minus = rugi.</dd>
              <dt className="font-medium text-ink">Zak ada truk</dt><dd>Zak yang ada ongkos truknya ÷ zak terjual. Di bawah 30% (kuning) angka margin diabu-abukan karena belum mewakili.</dd>
            </dl>
          </details>

          <h2 className="section-title mt-5">Per produk <span className="n">{periode}</span></h2>
          <TableWrap><table ref={tblProduk} className={cx('tbl-dense !min-w-[860px]', lengket)}>
            <thead>{grup(1)}<tr>{th(sProduk, 'nama', 'Produk', undefined, false)}<th>Nama</th>{kepala(sProduk)}</tr></thead>
            <tbody>{sProduk.sorted.map(a => <tr key={a.p}><td>{a.p}</td><td className="text-soft text-[12px]">{namaProduk.get(a.p!)}</td>{kolom(a)}</tr>)}</tbody>
          </table></TableWrap>

          <h2 className="section-title mt-7">Per zona <span className="n">urut margin terburuk dulu · klik judul kolom untuk mengurutkan</span></h2>
          <TableWrap><table ref={tblZona} className={cx('tbl-dense !min-w-[860px]', lengket)}>
            <thead>{grup(0)}<tr>{th(sZona, 'nama', 'Zona', undefined, false)}{kepala(sZona)}</tr></thead>
            <tbody>{sZona.sorted.slice(0, 200).map(a => <tr key={a.zona}><td>{judul(a.zona) || 'Tanpa zona'}</td>{kolom(a)}</tr>)}</tbody>
          </table></TableWrap>

          {/* F8: cek tarif (kualitas data) sebelum tabel detail */}
          <CekTarif t={v.tCek} cekDist={v.cekDist} cekZona={v.cekZona} doSelisih={doSelisih} adaDo={load.data.selisih != null} nama={nama} />

          {/* F5 + F8: detail dilipat, bisa diurutkan */}
          <details className="mt-9 group" open={semuaDetail} onToggle={e => setSemuaDetail((e.target as HTMLDetailsElement).open)}>
            <summary className="section-title cursor-pointer list-none">
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" className={cx('inline-block mr-1 -mt-0.5 text-accent-ink transition-transform', semuaDetail && 'rotate-90')}>
                <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>Detail per distributor, produk, zona, tipe kirim, gudang <span className="n">{fmt(v.detail.length)} baris</span>
            </summary>
            {semuaDetail && <TableWrap><table ref={tblDetail} className={cx('tbl-dense !min-w-[1280px]', lengket)}>
              <thead>{grup(4)}<tr>
                <th>Distributor</th><th>Produk</th><th>Zona</th><th>Tipe kirim</th><th>Gudang</th>{kepala(sDetail)}
                <th className="num" title="Zak dibandingkan baris ini ÷ zak dibandingkan distributor x produk">% share</th>
                <th className="num" title="Bayar truk /zak x % share; dijumlah per distributor x produk = bayar truk /zak distributor x produk">Kontribusi</th>
              </tr></thead>
              <tbody>{sDetail.sorted.slice(0, 400).map(x => {
                const y = x as typeof v.detail[number];
                return (
                  <tr key={`${y.d}|${y.p}|${y.zona}|${y.tipe}|${y.gudang}`}>
                    <td className="text-[12px]">{nama(y.d)}</td><td className="text-[12px]">{y.p}</td><td className="text-[12px]">{judul(y.zona) || '–'}</td>
                    <td className="text-[12px]">{judul(y.tipe)}</td><td className="text-[12px] text-soft">{y.gudang || '–'}</td>
                    {kolom(y)}
                    <td className="num font-mono">{y.zakBoth > 0 ? fmtPct(y.share, 1) : '–'}</td><td className="num font-mono"><Angka v={y.kontribusi} /></td>
                  </tr>
                );
              })}</tbody>
            </table></TableWrap>}
            {semuaDetail && v.detail.length > 400 && <p className="text-[12px] text-faint mt-2">400 baris pertama dari {fmt(v.detail.length)} (sesuai urutan); saring distributor / produk untuk melihat sisanya.</p>}
          </details>

          <div className="text-faint text-[12px] mt-6 leading-relaxed max-w-[1000px]">
            <p><b>Cara hitung:</b> semua "per zak" = jumlah rupiah ÷ jumlah zak, jadi rata-rata ditimbang zak terjual (sama dengan Σ nilai × % share di Power BI lama).
              Ongkir toko = Delivery Price − Discount + Add di baris DO J073 (= tarif Transport + Subsidi), tanpa handling; margin = ongkir toko − bayar truk.
              Franco floor (dikirim sampai barang turun, ada handling) belum dibandingkan karena ORDB019 tidak punya kolom handling. Bayar truk dari ORDB019 per baris produk
              (Qty × Harga UOM); perjalanan yang ongkosnya hanya satu angka dibagi menurut berat. Subsidi ditanggung distributor sendiri (sudah mengurangi ongkir toko).</p>
          </div>
        </>
      )}
    </>
  );
}

/* ---------------------------------------------------------------------------------------------------------------------------------
   Ongkir DO vs tarif ERP (franco). Padanan kolom sudah dicek di data (52_cek_ongkir_tarif.sql):
     Delivery Price = Transport · Delivery Discount = Subsidi (tanda dibalik) · Handling Cost = Handling + Handling Disc
   Selisih per DO + produk = (Delivery Price − Discount + Add + Handling Cost) − ongkir tarif, per zak; "sesuai" = selisih ≤ Rp1/zak.
--------------------------------------------------------------------------------------------------------------------------------- */
type CekBaris = Agr & { d: string; zona?: string; tipe?: string };
function CekTarif({ t, cekDist, cekZona, doSelisih, adaDo, nama }: {
  t: Agr; cekDist: CekBaris[]; cekZona: CekBaris[]; doSelisih: { d: string; r: Row }[]; adaDo: boolean; nama: (d: string) => string;
}) {
  const pct = (a: number, b: number) => (b > 0 ? fmtPct(a / b, 1) : '–');
  const [zonaSemua, setZonaSemua] = useState(false), [doSemua, setDoSemua] = useState(false);
  const zonaN = zonaSemua ? 40 : 10, doN = doSemua ? 60 : 15;
  const Lagi = ({ on, set, sisa }: { on: boolean; set: (v: boolean) => void; sisa: number }) =>
    sisa > 0 || on ? <button type="button" className="link-btn text-[12.5px] mt-2" onClick={() => set(!on)}>{on ? 'Tampilkan lebih sedikit' : `Tampilkan ${fmt(sisa)} lagi`}</button> : null;
  const kepala = <>
    <th className="num" title="Zak franco yang punya rincian ongkir di DO dan tarif ERP-nya ketemu">Zak dicek</th>
    <th className="num">Sesuai tarif</th>
    <th className="num" title="Toko membayar ongkir lebih dari tarif (lebih dari Rp1/zak); di bawahnya rata-rata selisih per zak">Lebih mahal</th>
    <th className="num" title="Toko membayar ongkir kurang dari tarif">Lebih murah</th>
    <th className="num" title="Jumlah selisih rupiah (lebih mahal + lebih murah). Plus = toko membayar lebih dari tarif">Selisih bersih (Rp)</th>
    <th className="num" title="Selisih per zak dicek yang berasal dari Delivery Price vs Transport">dari Transport /zak</th>
    <th className="num" title="Delivery Discount vs Subsidi">dari Subsidi /zak</th>
    <th className="num" title="Handling Cost vs Handling + Handling Disc">dari Handling /zak</th>
    <th className="num" title="Delivery Add (tidak ada di tarif)">dari Add /zak</th>
    <th className="num" title="Zak franco yang ada rincian ongkir di DO tapi tarif ERP di tanggal DO itu tidak ketemu (zona / gudang / tanggal berlaku)">Tanpa tarif</th>
    <th className="num" title="Zak franco yang kolom pengiriman di DO-nya kosong dan ongkirnya juga tidak bisa dibaca dari Product Price − Loco (bukan sama dengan tarif, bukan 0)">Tanpa rincian</th>
  </>;
  const kolom = (a: Agr) => <>
    <td className="num font-mono">{fmt(a.zakCek)}</td>
    <td className="num font-mono">{pct(a.zakSesuai, a.zakCek)}</td>
    <td className="num font-mono">{a.zakMahal > 0 ? <>{pct(a.zakMahal, a.zakCek)} <span className="text-[11px]"><Sel v={a.selMahal / a.zakMahal} /></span></> : '–'}</td>
    <td className="num font-mono">{a.zakMurah > 0 ? <>{pct(a.zakMurah, a.zakCek)} <span className="text-[11px]"><Sel v={a.selMurah / a.zakMurah} /></span></> : '–'}</td>
    <td className="num font-mono"><Sel v={a.zakCek > 0 ? a.sel : null} /></td>
    <td className="num font-mono text-soft"><Sel v={bagi(a.selTr, a.zakCek)} /></td>
    <td className="num font-mono text-soft"><Sel v={bagi(a.selSub, a.zakCek)} /></td>
    <td className="num font-mono text-soft"><Sel v={bagi(a.selHand, a.zakCek)} /></td>
    <td className="num font-mono text-soft"><Sel v={bagi(a.selAdd, a.zakCek)} /></td>
    <td className={cx('num font-mono', a.zakTanpaTarif > 0 ? 'text-amber' : 'text-soft')}>{a.zakTanpaTarif > 0 ? fmt(a.zakTanpaTarif) : '–'}</td>
    <td className={cx('num font-mono', a.zakTanpaRinci > 0 ? 'text-amber' : 'text-soft')}>{a.zakTanpaRinci > 0 ? fmt(a.zakTanpaRinci) : '–'}</td>
  </>;
  const franco = t.zakCek + t.zakTanpaTarif + t.zakTanpaRinci;
  return (
    <>
      <h2 className="section-title mt-9">Ongkir DO vs tarif ERP <span className="n">franco retail tanpa franco floor (DO proyek tidak dicek: harga nego) · ongkir di baris DO J073 (termasuk handling) dibanding tarif yang berlaku di tanggal DO</span></h2>
      {!t.zakCek ? <EmptyBox>Belum ada DO franco yang bisa dicek (rincian ongkir di DO dan tarif ERP). Jalankan ulang 51_ongkosan_test.sql kalau kolomnya belum muncul.</EmptyBox> : <>
        <div className="grid-kpi min-[1180px]:grid-cols-4">
          <Kpi title="Sesuai tarif" value={pct(t.zakSesuai, t.zakCek)} delta={`${fmt(t.zakSesuai)} dari ${fmt(t.zakCek)} zak dicek (${pct(t.zakCek, franco)} zak franco)${t.zakTarifLama > 0 ? ` · ${fmt(t.zakTarifLama)} zak memakai tarif versi saat dipesan (tarif berganti sebelum tanggal DO)` : ''}`} />
          <Kpi title="Lebih mahal dari tarif" value={pct(t.zakMahal, t.zakCek)}
            delta={t.zakMahal > 0 ? `${fmt(t.zakMahal)} zak · rata-rata +${fmt(t.selMahal / t.zakMahal)}/zak · +Rp ${fmt(t.selMahal)}` : 'tidak ada'} />
          <Kpi title="Lebih murah dari tarif" value={pct(t.zakMurah, t.zakCek)}
            delta={t.zakMurah > 0 ? `${fmt(t.zakMurah)} zak · rata-rata ${fmt(t.selMurah / t.zakMurah)}/zak · Rp ${fmt(t.selMurah)}` : 'tidak ada'} />
          <Kpi title="Selisih bersih" value={`${t.sel > 0 ? '+' : ''}Rp ${fmt(t.sel)}`}
            delta={`plus = toko bayar lebih dari tarif · belum bisa dicek: ${fmt(t.zakTanpaTarif)} zak tanpa tarif, ${fmt(t.zakTanpaRinci)} zak tanpa rincian`} />
        </div>

        <h3 className="section-title mt-6 !text-[15px]">Per distributor</h3>
        <TableWrap><table className="tbl-dense !min-w-[1150px]">
          <thead><tr><th>Distributor</th>{kepala}</tr></thead>
          <tbody>{cekDist.map(a => <tr key={a.d}><td>{nama(a.d)}</td>{kolom(a)}</tr>)}</tbody>
        </table></TableWrap>

        {cekZona.length > 0 && <>
          <h3 className="section-title mt-6 !text-[15px]">Zona yang ongkirnya beda dari tarif <span className="n">urut selisih terbesar · {fmt(cekZona.length)} zona</span></h3>
          <TableWrap><table className="tbl-dense !min-w-[1300px]">
            <thead><tr><th>Distributor</th><th>Zona</th><th>Tipe kirim</th>{kepala}</tr></thead>
            <tbody>{cekZona.slice(0, zonaN).map(a => (
              <tr key={`${a.d}|${a.zona}|${a.tipe}`}><td className="text-[12px]">{nama(a.d)}</td><td className="text-[12px]">{judul(a.zona) || '–'}</td>
                <td className="text-[12px]">{judul(a.tipe)}</td>{kolom(a)}</tr>
            ))}</tbody>
          </table></TableWrap>
          <Lagi on={zonaSemua} set={setZonaSemua} sisa={Math.min(40, cekZona.length) - zonaN} />
        </>}

        <h3 className="section-title mt-6 !text-[15px]">DO yang ongkirnya beda dari tarif <span className="n">{adaDo ? `urut selisih rupiah terbesar · ${fmt(doSelisih.length)} DO + produk` : 'jalankan ulang 51_ongkosan_test.sql'}</span></h3>
        {adaDo && (!doSelisih.length ? <EmptyBox>Semua DO yang dicek sesuai tarif.</EmptyBox> :
          <TableWrap><table className="tbl-dense !min-w-[1500px]">
            <thead>
              <tr><th colSpan={7}></th><th colSpan={5} className="text-center">Di DO J073 (per zak)</th><th colSpan={5} className="text-center">Tarif ERP (per zak)</th><th colSpan={2}></th></tr>
              <tr><th>Distributor</th><th>No DO</th><th>Tanggal</th><th>Produk</th><th>Zona</th><th>Tipe</th><th className="num">Zak</th>
                <th className="num">Delivery Price</th><th className="num">Discount</th><th className="num">Add</th><th className="num">Handling</th><th className="num">Total</th>
                <th className="num">Transport</th><th className="num">Subsidi</th><th className="num" title="Handling + Handling Disc">Handling</th><th className="num">Total</th>
                <th title="Tarif yang dipakai mulai berlaku tanggal ini">Berlaku dari</th>
                <th className="num">Selisih /zak</th><th className="num">Selisih (Rp)</th></tr>
            </thead>
            <tbody>{doSelisih.slice(0, doN).map(({ d, r }) => (
              <tr key={`${r.dist_code}|${r.do_no}|${r.product_code}`}>
                <td className="text-[12px]">{nama(d)}</td><td className="font-mono text-[12px]">{String(r.do_no)}</td><td className="text-[12px]">{tgl(r.do_date)}</td>
                <td className="text-[12px]">{String(r.product_code)}</td><td className="text-[12px]">{judul(r.zona) || '–'}</td><td className="text-[12px]">{judul(r.tipe)}</td>
                <td className="num font-mono">{fmt(n(r.zak))}</td>
                <td className="num font-mono">{fmt(n(r.do_transport))}</td><td className="num font-mono">{fmt(n(r.do_diskon))}</td>
                <td className="num font-mono">{fmt(n(r.do_tambah))}</td><td className="num font-mono">{fmt(n(r.do_handling))}</td>
                <td className="num font-mono font-semibold">{fmt(n(r.do_ongkir))}</td>
                <td className="num font-mono text-soft">{fmt(n(r.t_transport))}</td><td className="num font-mono text-soft">{fmt(n(r.t_subsidi))}</td>
                <td className="num font-mono text-soft">{fmt(n(r.t_handling) + n(r.t_subsidi2))}</td><td className="num font-mono font-semibold">{fmt(n(r.t_ongkir))}</td>
                <td className="text-[12px] text-soft">{tgl(r.tarif_berlaku_dari)}</td>
                <td className="num font-mono"><Sel v={n(r.selisih_per_zak)} /></td><td className="num font-mono"><Sel v={n(r.selisih_x)} /></td>
              </tr>
            ))}</tbody>
          </table></TableWrap>)}
        {adaDo && doSelisih.length > 0 && <Lagi on={doSemua} set={setDoSemua} sisa={Math.min(60, doSelisih.length) - doN} />}

        <div className="text-faint text-[12px] mt-3 leading-relaxed max-w-[1000px]">
          <p><b>Padanan kolom</b> (dicek di 20.786 baris DO franco Jan–Nov 2026): Delivery Price = Transport, Delivery Discount = Subsidi (di tarif bertanda minus),
            Handling Cost = Handling + Handling Disc. Total ongkir di DO = ongkir tarif pada 94,6% baris. Selisih dipecah per komponen; jumlah keempat kolom "dari …" = selisih bersih per zak.</p>
          <p className="mt-1">Plus = toko membayar lebih dari tarif, minus = lebih murah. Kuning dipakai hanya untuk peringatan data (tanpa tarif / tanpa rincian).
            ERP memakai tarif di tanggal ORDER: kalau tarif berganti di antara tanggal order dan tanggal DO, DO dicocokkan juga dengan tarif versi sebelumnya ("Berlaku dari" menunjukkan versi yang dipakai). Selisih yang tersisa = harga di DO memang diisi beda dari daftar harga.</p>
        </div>
      </>}
    </>
  );
}
