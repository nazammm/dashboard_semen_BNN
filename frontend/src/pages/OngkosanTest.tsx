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
   Ongkosan test — cara hitung Dashboard_Current_Price.pbix (Power BI lama), untuk dicoba berdampingan dengan halaman Ongkos kirim.
   Sumber: v_ongkosan_test (51_ongkosan_test.sql) = zak J073 per distributor x bulan x produk x tipe kirim x zona x gudang, dipasangkan
   ke tarif ERP (harga_kirim) yang berlaku di tanggal DO.
     % share       = zak baris itu / zak semua baris distributor x produk (yang punya tarif)
     Rasio Ongkir  = jumlah (Transport x % share)  = rata-rata Transport per zak ditimbang zak terjual
     Rasio Subsidi / Handling / Handling Disc: sama, dengan kolom masing-masing
   Loco ikut dengan tarif kirim 0 (seperti Power BI); bisa dipilih franco saja.
============================================================================ */

const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);
const fmtPct = (v: number | null, d = 1) => (v == null || !isFinite(v) ? '–' : fmt(v * 100, d) + '%');
const tgl = (v: unknown) => (v ? String(v).slice(0, 10) : '');
const bulanLabel = (k: string) => `${MONTHS_FULL[Number(k.slice(5, 7))].slice(0, 3)} ${k.slice(0, 4)}`;
const judul = (s: unknown) => String(s ?? '').toLowerCase().replace(/(^|[\s(/.-])([a-z])/g, (_, a, b) => a + b.toUpperCase());

type Agr = { zak: number; zakT: number; tr: number; sub: number; hand: number; hdisc: number; ong: number };
const baru = (): Agr => ({ zak: 0, zakT: 0, tr: 0, sub: 0, hand: 0, hdisc: 0, ong: 0 });
const tambah = (a: Agr, r: Row) => {
  a.zak += n(r.zak); a.zakT += n(r.zak_bertarif); a.tr += n(r.transport_x); a.sub += n(r.subsidi_x);
  a.hand += n(r.handling_x); a.hdisc += n(r.handling_disc_x); a.ong += n(r.ongkir_x);
};
const per = (x: number, a: Agr) => (a.zakT > 0 ? x / a.zakT : null);
const Angka = ({ v }: { v: number | null }) => <>{v == null ? '–' : fmt(v)}</>;

export default function OngkosanTest() {
  useDocTitle('Ongkosan test');
  const load = useAsync(() => DataSource.ongkosanTest(), []);
  const nama = useNamaDist();
  const bulan = useMemo(() => [...new Set((load.data || []).map(r => tgl(r.periode).slice(0, 7)))].sort(), [load.data]);
  const [dari, setDari] = useState('');
  const [sampai, setSampai] = useState('');
  const [dist, setDist] = useState('all');
  const [produk, setProduk] = useState('all');
  const [tipe, setTipe] = useState('semua');
  // bawaan: kuartal terakhir yang ada datanya (Power BI lama memakai Jan-Mar)
  const sampaiOk = sampai && bulan.includes(sampai) ? sampai : bulan[bulan.length - 1] || '';
  const dariOk = dari && bulan.includes(dari) && dari <= sampaiOk ? dari : bulan[Math.max(0, bulan.indexOf(sampaiOk) - 2)] || '';

  const rows = useMemo(() => (load.data || []).filter(r => {
    const b = tgl(r.periode).slice(0, 7);
    return b >= dariOk && b <= sampaiOk && (tipe === 'semua' || !(r.loco === true || r.loco === 1 || r.loco === 't'));
  }).map(r => ({ ...r, _d: erpDasar(r.dist_code), _p: `${r.product_code}` }) as Row & { _d: string; _p: string }), [load.data, dariOk, sampaiOk, tipe]);
  const namaProduk = useMemo(() => { const m = new Map<string, string>(); rows.forEach(r => m.set(r._p, String(r.product_name || r._p))); return m; }, [rows]);

  const opsiDist = useMemo(() => [...new Set(rows.filter(r => cocok(produk, r._p)).map(r => r._d))].sort().map(d => ({ value: d, label: nama(d) })), [rows, produk, nama]);
  const opsiProduk = useMemo(() => [...new Set(rows.filter(r => cocok(dist, r._d)).map(r => r._p))].sort().map(p => ({ value: p, label: `${p} · ${namaProduk.get(p)}` })), [rows, dist, namaProduk]);
  const ubahDist = (v: string) => { setDist(v); setProduk(x => rapikan(x, rows.filter(r => cocok(v, r._d)).map(r => r._p))); };
  const ubahProduk = (v: string) => { setProduk(v); setDist(x => rapikan(x, rows.filter(r => cocok(v, r._p)).map(r => r._d))); };

  const v = useMemo(() => {
    const pilih = rows.filter(r => cocok(dist, r._d) && cocok(produk, r._p));
    const total = baru(), perProduk = new Map<string, Agr>(), perDP = new Map<string, Agr & { d: string; p: string }>();
    pilih.forEach(r => {
      tambah(total, r);
      if (!perProduk.has(r._p)) perProduk.set(r._p, baru()); tambah(perProduk.get(r._p)!, r);
      const k = `${r._d}|${r._p}`; if (!perDP.has(k)) perDP.set(k, { ...baru(), d: r._d, p: r._p }); tambah(perDP.get(k)!, r);
    });
    // detail: distributor x zona x produk x tipe x gudang, dengan % share terhadap distributor x produk (zak bertarif)
    const det = new Map<string, Agr & { d: string; p: string; zona: string; tipe: string; gudang: string }>();
    pilih.forEach(r => {
      const k = `${r._d}|${r._p}|${r.zona}|${r.tipe}|${r.warehouse}`;
      if (!det.has(k)) det.set(k, { ...baru(), d: r._d, p: r._p, zona: String(r.zona || ''), tipe: String(r.tipe || ''), gudang: String(r.warehouse || '') });
      tambah(det.get(k)!, r);
    });
    const detail = [...det.values()].map(x => {
      const dp = perDP.get(`${x.d}|${x.p}`)!, share = dp.zakT > 0 ? x.zakT / dp.zakT : 0;
      return { ...x, share, kontribusi: per(x.tr, x) == null ? null : per(x.tr, x)! * share };
    }).sort((a, b) => a.d.localeCompare(b.d) || a.p.localeCompare(b.p) || b.zak - a.zak);
    return { total, perProduk: [...perProduk.entries()].sort((a, b) => a[0].localeCompare(b[0])), perDP: [...perDP.values()].sort((a, b) => a.d.localeCompare(b.d) || a.p.localeCompare(b.p)), detail };
  }, [rows, dist, produk]);

  if (load.error) return <><PageHeader title="Ongkosan test" /><ErrorBox error={/v_ongkosan_test|Invalid object|does not exist/i.test(String(load.error)) ? new Error('Jalankan 51_ongkosan_test.sql di SSMS dulu.') : load.error} /></>;
  if (!load.data) return <><PageHeader title="Ongkosan test" /><PageSkeleton /></>;

  const t = v.total;
  const kolom = (a: Agr) => <>
    <td className="num font-mono">{fmt(a.zak)}</td>
    <td className={cx('num font-mono', a.zak > 0 && a.zakT / a.zak < 0.9 && 'text-amber')}>{a.zak > 0 ? fmtPct(a.zakT / a.zak, 0) : '–'}</td>
    <td className="num font-mono font-semibold"><Angka v={per(a.tr, a)} /></td>
    <td className="num font-mono"><Angka v={per(a.sub, a)} /></td>
    <td className="num font-mono"><Angka v={per(a.hand, a)} /></td>
    <td className="num font-mono"><Angka v={per(a.hdisc, a)} /></td>
    <td className="num font-mono"><Angka v={per(a.ong, a)} /></td>
  </>;
  const kepala = <>
    <th className="num">Zak</th><th className="num" title="Zak yang ketemu tarifnya di harga ERP (zona, tipe kirim, gudang, tanggal)">Ada tarif</th>
    <th className="num" title="Rata-rata Transport per zak, ditimbang zak terjual (Power BI: Rasio Ongkir)">Rasio Ongkir</th>
    <th className="num">Rasio Subsidi</th><th className="num">Rasio Handling</th><th className="num" title="Kolom Subsidi kedua (setelah Handling) di harga ERP">Rasio Handling Disc</th>
    <th className="num" title="Net Price − (Price − Discount): ongkir bersih yang dibayar toko per zak">Ongkir bersih</th>
  </>;

  return (
    <>
      <PageHeader title="Ongkosan test" desc="Cara hitung Power BI lama (Dashboard Current Price): tarif ongkir ERP ditimbang zak yang benar-benar terjual. Halaman uji; halaman Ongkos kirim tetap." />
      <FilterBar label="Filter ongkosan" stickyMobile={false} className="max-[880px]:grid max-[880px]:grid-cols-2 max-[880px]:gap-2 max-[880px]:[&_select]:w-full max-[880px]:[&_select]:min-w-0">
        <Select label="Bulan DO dari" value={dariOk} onChange={e => setDari(e.target.value)} style={{ minWidth: 130 }} options={bulan.map(b => ({ value: b, label: bulanLabel(b) }))} />
        <Select label="s.d." value={sampaiOk} onChange={e => setSampai(e.target.value)} style={{ minWidth: 130 }} options={bulan.filter(b => b >= dariOk).map(b => ({ value: b, label: bulanLabel(b) }))} />
        <MultiSelect label="Distributor" value={dist} onChange={ubahDist} semuaLabel="Semua distributor" minWidth={200} options={opsiDist} />
        <MultiSelect label="Produk" value={produk} onChange={ubahProduk} semuaLabel="Semua produk" minWidth={180} options={opsiProduk} />
        <Select label="Tipe kirim" value={tipe} onChange={e => setTipe(e.target.value)} style={{ minWidth: 190 }}
          options={[{ value: 'semua', label: 'Franco + loco (seperti Power BI)' }, { value: 'franco', label: 'Franco saja' }]} />
        {(!semua(dist) || !semua(produk) || tipe !== 'semua') && <button type="button" className="btn btn-sm self-end" onClick={() => { setDist('all'); setProduk('all'); setTipe('semua'); }}>Reset filter</button>}
      </FilterBar>

      {!rows.length ? <EmptyBox>Belum ada DO J073 pada bulan ini.</EmptyBox> : (
        <>
          <div className="grid-kpi min-[1180px]:grid-cols-5">
            <Kpi title="Rasio Ongkir" value={per(t.tr, t) == null ? '–' : fmt(per(t.tr, t)!)} unit="/zak" delta={`${fmt(t.zakT)} zak ada tarif dari ${fmt(t.zak)} zak`} />
            <Kpi title="Rasio Subsidi" value={per(t.sub, t) == null ? '–' : fmt(per(t.sub, t)!)} unit="/zak" />
            <Kpi title="Rasio Handling" value={per(t.hand, t) == null ? '–' : fmt(per(t.hand, t)!)} unit="/zak" />
            <Kpi title="Rasio Handling Disc" value={per(t.hdisc, t) == null ? '–' : fmt(per(t.hdisc, t)!)} unit="/zak" />
            <Kpi title="Ongkir bersih" value={per(t.ong, t) == null ? '–' : fmt(per(t.ong, t)!)} unit="/zak" delta="Net Price − (Price − Discount)" />
          </div>

          <h2 className="section-title mt-7">Per produk <span className="n">{bulanLabel(dariOk)} – {bulanLabel(sampaiOk)}</span></h2>
          <TableWrap><table className="tbl-dense !min-w-[860px]">
            <thead><tr><th>Produk</th>{kepala}</tr></thead>
            <tbody>{v.perProduk.map(([p, a]) => <tr key={p}><td>{p} <span className="text-soft text-[12px]">· {namaProduk.get(p)}</span></td>{kolom(a)}</tr>)}</tbody>
          </table></TableWrap>

          <h2 className="section-title mt-7">Per distributor × produk</h2>
          <TableWrap><table className="tbl-dense !min-w-[960px]">
            <thead><tr><th>Distributor</th><th>Produk</th>{kepala}</tr></thead>
            <tbody>{v.perDP.map(a => <tr key={a.d + a.p}><td>{nama(a.d)}</td><td className="text-[12.5px]">{a.p}</td>{kolom(a)}</tr>)}</tbody>
          </table></TableWrap>

          <h2 className="section-title mt-7">Detail per zona, tipe kirim, gudang <span className="n">{fmt(Math.min(400, v.detail.length))} dari {fmt(v.detail.length)} baris; saring distributor / produk untuk melihat semua</span></h2>
          <TableWrap><table className="tbl-dense !min-w-[1240px]">
            <thead><tr>
              <th>Distributor</th><th>Produk</th><th>Zona</th><th>Tipe kirim</th><th>Gudang</th><th className="num">Zak</th>
              <th className="num" title="Zak baris ini / zak distributor x produk (yang ada tarif)">% share</th>
              <th className="num">Transport</th><th className="num">Subsidi</th><th className="num">Handling</th><th className="num">Handling Disc</th><th className="num">Ongkir bersih</th>
              <th className="num" title="Transport x % share; dijumlah per distributor x produk = Rasio Ongkir">Kontribusi ke Rasio Ongkir</th>
            </tr></thead>
            <tbody>{v.detail.slice(0, 400).map(x => (
              <tr key={`${x.d}|${x.p}|${x.zona}|${x.tipe}|${x.gudang}`}>
                <td className="text-[12px]">{nama(x.d)}</td><td className="text-[12px]">{x.p}</td><td className="text-[12px]">{judul(x.zona) || '–'}</td>
                <td className="text-[12px]">{judul(x.tipe)}</td><td className="text-[12px] text-soft">{x.gudang || '–'}</td>
                <td className="num font-mono">{fmt(x.zak)}</td><td className="num font-mono">{x.zakT > 0 ? fmtPct(x.share, 1) : <span className="text-amber">tanpa tarif</span>}</td>
                <td className="num font-mono"><Angka v={per(x.tr, x)} /></td><td className="num font-mono"><Angka v={per(x.sub, x)} /></td>
                <td className="num font-mono"><Angka v={per(x.hand, x)} /></td><td className="num font-mono"><Angka v={per(x.hdisc, x)} /></td>
                <td className="num font-mono"><Angka v={per(x.ong, x)} /></td><td className="num font-mono"><Angka v={x.kontribusi} /></td>
              </tr>
            ))}</tbody>
          </table></TableWrap>

          <div className="text-faint text-[12px] mt-3 leading-relaxed max-w-[1000px]">
            <p><b>Rumus (sama dengan Power BI lama):</b> % share = zak baris / zak distributor × produk; Rasio Ongkir = Σ (Transport × % share) = rata-rata Transport per zak,
              ditimbang zak terjual di tiap zona, tipe kirim, dan gudang. Rasio Subsidi, Handling, Handling Disc sama dengan kolom masing-masing. Loco ikut dengan tarif 0
              (seperti baris LOCO GUDANG di Power BI), kecuali dipilih "Franco saja".</p>
            <p className="mt-1"><b>Beda dengan Power BI lama:</b> tiap DO memakai tarif yang berlaku di tanggal DO-nya. Di Power BI, zak dijumlah untuk semua DO setelah
              Effective Date, jadi kalau tarif berganti, zak sesudahnya ikut terhitung juga di tarif lama (dobel). Bulan juga bisa dipilih, tidak dikunci Jan–Mar 2026.
              Zak yang tidak ketemu tarifnya (kolom "Ada tarif" &lt; 100%) tidak ikut rasio.</p>
          </div>
        </>
      )}
    </>
  );
}
