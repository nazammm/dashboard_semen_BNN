import { useMemo, useState } from 'react';
import { DataSource } from '../lib/data';
import { useAsync, useDocTitle } from '../lib/hooks';
import { fmt } from '../lib/format';
import { MONTHS_FULL } from '../lib/dates';
import type { Row } from '../lib/types';
import { MultiSelect } from '../components/MultiSelect';
import { cocok, rapikan, semua } from '../lib/saring';
import { erpDasar, useNamaDist } from '../lib/distErp';
import { EmptyBox, ErrorBox, FilterBar, Kpi, PageHeader, PageSkeleton, Select, TableWrap, cx } from '../components/ui';

/* ============================================================================
   Ongkosan test — bentuk Dashboard_Current_Price.pbix (Power BI lama: tarif ERP ditimbang zak terjual), sekarang dengan data SUNGGUHAN:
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
const kunci = (r: Row) => [erpDasar(r.dist_code), tgl(r.periode).slice(0, 7), r.product_code, r.tipe, r.zona || '', r.warehouse || ''].join('|');

type Agr = { zak: number; zakT: number; tr: number; sub: number; hand: number; hdisc: number; ong: number; zakTagih: number; handToko: number; zakTruk: number;
  zakBoth: number; tagihB: number; trukB: number };
const AGR_KEYS: (keyof Agr)[] = ['zak', 'zakT', 'tr', 'sub', 'hand', 'hdisc', 'ong', 'zakTagih', 'handToko', 'zakTruk', 'zakBoth', 'tagihB', 'trukB'];
const baru = (): Agr => ({ zak: 0, zakT: 0, tr: 0, sub: 0, hand: 0, hdisc: 0, ong: 0, zakTagih: 0, handToko: 0, zakTruk: 0, zakBoth: 0, tagihB: 0, trukB: 0 });
const tambah = (a: Agr, b: Agr) => { AGR_KEYS.forEach(k => { a[k] += b[k]; }); };
const bagi = (x: number, z: number) => (z >= 1 ? x / z : null);
const Angka = ({ v, tebal }: { v: number | null; tebal?: boolean }) => <span className={cx(tebal && 'font-semibold')}>{v == null ? '–' : fmt(v)}</span>;
const Margin = ({ v }: { v: number | null }) => (v == null ? <>–</> : <span className={v < 0 ? 'text-red' : 'text-green'}>{v > 0 ? '+' : ''}{fmt(v)}</span>);

type Baris = Agr & { d: string; b: string; p: string; nama: string; tipe: string; loco: boolean; zona: string; gudang: string };

export default function OngkosanTest() {
  useDocTitle('Ongkosan test');
  const load = useAsync(async () => ({ tarif: await DataSource.ongkosanTest() }), []);
  const nama = useNamaDist();

  /* gabung tarif + ongkir DO + bayar truk per kunci */
  const semuaBaris = useMemo(() => {
    const m = new Map<string, Baris>();
    const ambil = (r: Row) => {
      const k = kunci(r);
      if (!m.has(k)) m.set(k, { ...baru(), d: erpDasar(r.dist_code), b: tgl(r.periode).slice(0, 7), p: String(r.product_code), nama: String(r.product_name || r.product_code),
        tipe: String(r.tipe || '?'), loco: /^LOCO/i.test(String(r.tipe || '')), zona: String(r.zona || ''), gudang: String(r.warehouse || '') });
      return m.get(k)!;
    };
    (load.data?.tarif || []).forEach(r => {
      const x = ambil(r); x.nama = String(r.product_name || x.nama);
      x.zak += n(r.zak); x.zakT += n(r.zak_bertarif); x.tr += n(r.transport_x); x.sub += n(r.subsidi_x); x.hand += n(r.handling_x);
      x.hdisc += n(r.handling_disc_x); x.ong += n(r.ongkir_x); x.zakTagih += n(r.zak_tagih); x.handToko += n(r.handling_toko_x);
      x.zakTruk += n(r.zak_truk); x.zakBoth += n(r.zak_both); x.tagihB += n(r.tagih_both_x); x.trukB += n(r.truk_both_x);
    });
    return [...m.values()];
  }, [load.data]);

  const bulan = useMemo(() => [...new Set(semuaBaris.map(r => r.b))].filter(Boolean).sort(), [semuaBaris]);
  const [dari, setDari] = useState('');
  const [sampai, setSampai] = useState('');
  const [dist, setDist] = useState('all');
  const [produk, setProduk] = useState('all');
  const [tipe, setTipe] = useState('franco');
  const sampaiOk = sampai && bulan.includes(sampai) ? sampai : bulan[bulan.length - 1] || '';
  const dariOk = dari && bulan.includes(dari) && dari <= sampaiOk ? dari : bulan[Math.max(0, bulan.indexOf(sampaiOk) - 2)] || '';

  const rows = useMemo(() => semuaBaris.filter(r => r.b >= dariOk && r.b <= sampaiOk && (tipe === 'semua' || !r.loco)), [semuaBaris, dariOk, sampaiOk, tipe]);
  const namaProduk = useMemo(() => { const m = new Map<string, string>(); rows.forEach(r => m.set(r.p, r.nama)); return m; }, [rows]);
  const opsiDist = useMemo(() => [...new Set(rows.filter(r => cocok(produk, r.p)).map(r => r.d))].sort().map(d => ({ value: d, label: nama(d) })), [rows, produk, nama]);
  const opsiProduk = useMemo(() => [...new Set(rows.filter(r => cocok(dist, r.d)).map(r => r.p))].sort().map(p => ({ value: p, label: `${p} · ${namaProduk.get(p)}` })), [rows, dist, namaProduk]);
  const ubahDist = (x: string) => { setDist(x); setProduk(y => rapikan(y, rows.filter(r => cocok(x, r.d)).map(r => r.p))); };
  const ubahProduk = (x: string) => { setProduk(x); setDist(y => rapikan(y, rows.filter(r => cocok(x, r.p)).map(r => r.d))); };

  const v = useMemo(() => {
    const pilih = rows.filter(r => cocok(dist, r.d) && cocok(produk, r.p));
    const total = baru(), perProduk = new Map<string, Agr>(), perDP = new Map<string, Agr & { d: string; p: string }>(), perZona = new Map<string, Agr & { zona: string }>();
    const det = new Map<string, Agr & { d: string; p: string; zona: string; tipe: string; gudang: string }>();
    pilih.forEach(r => {
      tambah(total, r);
      if (!perProduk.has(r.p)) perProduk.set(r.p, baru()); tambah(perProduk.get(r.p)!, r);
      const kd = `${r.d}|${r.p}`; if (!perDP.has(kd)) perDP.set(kd, { ...baru(), d: r.d, p: r.p }); tambah(perDP.get(kd)!, r);
      if (!perZona.has(r.zona)) perZona.set(r.zona, { ...baru(), zona: r.zona }); tambah(perZona.get(r.zona)!, r);
      const k = `${r.d}|${r.p}|${r.zona}|${r.tipe}|${r.gudang}`;
      if (!det.has(k)) det.set(k, { ...baru(), d: r.d, p: r.p, zona: r.zona, tipe: r.tipe, gudang: r.gudang }); tambah(det.get(k)!, r);
    });
    const detail = [...det.values()].map(x => {
      const dp = perDP.get(`${x.d}|${x.p}`)!, share = dp.zakBoth > 0 ? x.zakBoth / dp.zakBoth : 0;
      const tk = bagi(x.trukB, x.zakBoth);
      return { ...x, share, kontribusi: tk == null ? null : tk * share };
    }).sort((a, b) => a.d.localeCompare(b.d) || a.p.localeCompare(b.p) || b.zak - a.zak);
    return { total, perProduk: [...perProduk.entries()].sort((a, b) => a[0].localeCompare(b[0])),
      perDP: [...perDP.values()].sort((a, b) => a.d.localeCompare(b.d) || a.p.localeCompare(b.p)),
      perZona: [...perZona.values()].filter(z => z.zak > 0 || z.zakTruk > 0).sort((a, b) => b.zak - a.zak), detail };
  }, [rows, dist, produk]);

  if (load.error) return <><PageHeader title="Ongkosan test" /><ErrorBox error={/v_ongkosan|Invalid object|does not exist/i.test(String(load.error)) ? new Error('Jalankan 51_ongkosan_test.sql di SSMS dulu.') : load.error} /></>;
  if (!load.data) return <><PageHeader title="Ongkosan test" /><PageSkeleton /></>;

  const t = v.total;
  // ongkir toko, bayar truk, margin: hanya zak yang punya keduanya (ongkir di DO dan ongkos truk)
  const tagihZ = (a: Agr) => bagi(a.tagihB, a.zakBoth), trukZ = (a: Agr) => bagi(a.trukB, a.zakBoth);
  const marginZ = (a: Agr) => { const x = tagihZ(a), y = trukZ(a); return x == null || y == null ? null : x - y; };
  const kepala = <>
    <th className="num">Zak terjual</th>
    <th className="num" title="Ongkir yang tertulis di baris DO J073 (Delivery Price − Discount + Add, tanpa handling) ÷ zak">Ongkir toko /zak</th>
    <th className="num" title="ORDB019: Total baris produk ÷ Qty (perjalanan tanpa harga per baris dibagi menurut berat)">Bayar truk /zak</th>
    <th className="num">Margin /zak</th>
    <th className="num" title="Zak yang punya ongkir di DO dan ongkos truk (dipakai untuk 3 kolom sebelumnya) ÷ zak terjual">Dibandingkan</th>
    <th className="num" title="Handling Cost di baris DO J073 ÷ zak; dibayar toko untuk bongkar, tidak termasuk di ongkir dan margin">Handling toko /zak</th>
    <th className="num" title="Tarif ERP Transport ditimbang zak (Power BI: Rasio Ongkir)">Tarif Transport</th>
    <th className="num">Tarif Subsidi</th><th className="num">Tarif Handling</th><th className="num" title="Subsidi kedua (setelah Handling) di harga ERP">Tarif H. Disc</th>
  </>;
  const kolom = (a: Agr) => <>
    <td className="num font-mono">{fmt(a.zak)}</td>
    <td className="num font-mono"><Angka v={tagihZ(a)} /></td>
    <td className="num font-mono"><Angka v={trukZ(a)} tebal /></td>
    <td className="num font-mono"><Margin v={marginZ(a)} /></td>
    <td className={cx('num font-mono text-[12px]', a.zak > 0 && a.zakBoth / a.zak < 0.8 ? 'text-amber' : 'text-soft')}>{a.zak > 0 ? fmtPct(Math.min(1, a.zakBoth / a.zak), 0) : '–'}</td>
    <td className="num font-mono text-soft"><Angka v={bagi(a.handToko, a.zakTagih)} /></td>
    <td className="num font-mono text-soft"><Angka v={bagi(a.tr, a.zakT)} /></td>
    <td className="num font-mono text-soft"><Angka v={bagi(a.sub, a.zakT)} /></td>
    <td className="num font-mono text-soft"><Angka v={bagi(a.hand, a.zakT)} /></td>
    <td className="num font-mono text-soft"><Angka v={bagi(a.hdisc, a.zakT)} /></td>
  </>;

  return (
    <>
      <PageHeader title="Ongkosan test" desc="Bentuk Power BI lama (Dashboard Current Price), dengan ongkir dan bayar truk sungguhan: ongkir dari baris DO J073, bayar truk dari ORDB019. Tarif ERP tetap ditampilkan sebagai pembanding." />
      <FilterBar label="Filter ongkosan" stickyMobile={false} className="max-[880px]:grid max-[880px]:grid-cols-2 max-[880px]:gap-2 max-[880px]:[&_select]:w-full max-[880px]:[&_select]:min-w-0">
        <Select label="Bulan DO dari" value={dariOk} onChange={e => setDari(e.target.value)} style={{ minWidth: 130 }} options={bulan.map(b => ({ value: b, label: bulanLabel(b) }))} />
        <Select label="s.d." value={sampaiOk} onChange={e => setSampai(e.target.value)} style={{ minWidth: 130 }} options={bulan.filter(b => b >= dariOk).map(b => ({ value: b, label: bulanLabel(b) }))} />
        <MultiSelect label="Distributor" value={dist} onChange={ubahDist} semuaLabel="Semua distributor" minWidth={200} options={opsiDist} />
        <MultiSelect label="Produk" value={produk} onChange={ubahProduk} semuaLabel="Semua produk" minWidth={180} options={opsiProduk} />
        <Select label="Tipe kirim" value={tipe} onChange={e => setTipe(e.target.value)} style={{ minWidth: 170 }}
          options={[{ value: 'franco', label: 'Franco saja' }, { value: 'semua', label: 'Franco + loco' }]} />
        {(!semua(dist) || !semua(produk) || tipe !== 'franco') && <button type="button" className="btn btn-sm self-end" onClick={() => { setDist('all'); setProduk('all'); setTipe('franco'); }}>Reset filter</button>}
      </FilterBar>

      {!rows.length ? <EmptyBox>Belum ada DO J073 pada bulan ini.</EmptyBox> : (
        <>
          <div className="grid-kpi min-[1180px]:grid-cols-4">
            <Kpi title="Ongkir dibayar toko /zak" value={tagihZ(t) == null ? '–' : fmt(tagihZ(t)!)} delta={`dari baris DO J073, tanpa handling · ${fmt(t.zakBoth)} zak dibandingkan (${fmtPct(t.zak ? Math.min(1, t.zakBoth / t.zak) : null, 0)})`} />
            <Kpi title="Bayar truk /zak" value={trukZ(t) == null ? '–' : fmt(trukZ(t)!)} delta="ORDB019 per baris produk; zak yang sama dengan kartu ongkir" />
            <Kpi title="Margin /zak" value={marginZ(t) == null ? '–' : `${marginZ(t)! > 0 ? '+' : ''}${fmt(marginZ(t)!)}`}
              delta={marginZ(t) == null ? '–' : marginZ(t)! < 0 ? 'rugi: bayar truk lebih besar dari ongkir toko' : 'untung'} />
            <Kpi title="Tarif ERP Transport /zak" value={bagi(t.tr, t.zakT) == null ? '–' : fmt(bagi(t.tr, t.zakT)!)} delta="pembanding: daftar harga (rumus Power BI lama)" />
          </div>

          <h2 className="section-title mt-7">Per produk <span className="n">{bulanLabel(dariOk)} – {bulanLabel(sampaiOk)}</span></h2>
          <TableWrap><table className="tbl-dense !min-w-[1000px]">
            <thead><tr><th>Produk</th>{kepala}</tr></thead>
            <tbody>{v.perProduk.map(([p, a]) => <tr key={p}><td>{p} <span className="text-soft text-[12px]">· {namaProduk.get(p)}</span></td>{kolom(a)}</tr>)}</tbody>
          </table></TableWrap>

          <h2 className="section-title mt-7">Per zona</h2>
          <TableWrap><table className="tbl-dense !min-w-[1000px]">
            <thead><tr><th>Zona</th>{kepala}</tr></thead>
            <tbody>{v.perZona.slice(0, 200).map(a => <tr key={a.zona}><td>{judul(a.zona) || 'Tanpa zona'}</td>{kolom(a)}</tr>)}</tbody>
          </table></TableWrap>

          <h2 className="section-title mt-7">Detail per zona, tipe kirim, gudang <span className="n">{fmt(Math.min(400, v.detail.length))} dari {fmt(v.detail.length)} baris; saring distributor / produk untuk melihat semua</span></h2>
          <TableWrap><table className="tbl-dense !min-w-[1320px]">
            <thead><tr>
              <th>Distributor</th><th>Produk</th><th>Zona</th><th>Tipe kirim</th><th>Gudang</th>{kepala}
              <th className="num" title="Zak dibandingkan baris ini ÷ zak dibandingkan distributor x produk">% share</th>
              <th className="num" title="Bayar truk /zak x % share; dijumlah per distributor x produk = bayar truk /zak distributor x produk">Kontribusi</th>
            </tr></thead>
            <tbody>{v.detail.slice(0, 400).map(x => (
              <tr key={`${x.d}|${x.p}|${x.zona}|${x.tipe}|${x.gudang}`}>
                <td className="text-[12px]">{nama(x.d)}</td><td className="text-[12px]">{x.p}</td><td className="text-[12px]">{judul(x.zona) || '–'}</td>
                <td className="text-[12px]">{judul(x.tipe)}</td><td className="text-[12px] text-soft">{x.gudang || '–'}</td>
                {kolom(x)}
                <td className="num font-mono">{x.zakBoth > 0 ? fmtPct(x.share, 1) : '–'}</td><td className="num font-mono"><Angka v={x.kontribusi} /></td>
              </tr>
            ))}</tbody>
          </table></TableWrap>

          <div className="text-faint text-[12px] mt-3 leading-relaxed max-w-[1000px]">
            <p><b>Cara hitung:</b> semua "per zak" = jumlah rupiah ÷ jumlah zak, jadi otomatis rata-rata ditimbang zak terjual (sama dengan Σ nilai × % share di Power BI lama).
              Ongkir toko = Delivery Price − Discount + Add di baris DO J073 (handling dipisah: biaya bongkar, bukan ongkos angkut); bayar truk dari ORDB019 per baris produk
              (Qty × Harga UOM), perjalanan yang ongkosnya hanya satu angka dibagi menurut berat. Ongkir toko, bayar truk, dan margin hanya dari DO + produk yang punya
              keduanya, supaya sebanding. Kolom tarif (abu-abu) = daftar harga ERP yang berlaku di tanggal DO, sebagai pembanding.</p>
            <p className="mt-1">Kolom "Dibandingkan" = zak yang punya ongkir di DO dan ongkos truk ÷ zak terjual. Di bawah 80% (kuning) berarti ORDB019 / rekap atau rincian
              ongkir DO bulan itu belum lengkap, jadi angkanya baru mewakili sebagian. Subsidi belum dihitung sebagai pemasukan.</p>
          </div>
        </>
      )}
    </>
  );
}
