import { useMemo, useState } from 'react';
import { useSort } from '../lib/hooks';
import { fmt, fmtIDR } from '../lib/format';
import type { Row } from '../lib/types';
import { TableWrap, Th, cx } from './ui';

/* Efektivitas per kecamatan (39_rencana_kirim.sql, v_angkut_lokasi): ton, bayar truk per ton, ongkir ditagih ke toko per ton,
   selisihnya, transporter yang dipakai. Satu baris = distributor x kabupaten x kecamatan (semua zona & tipe kirim digabung). */
const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);
const fmtTon = (t: number) => fmt(t, Math.abs(t) < 10 && t % 1 ? 1 : 0);

export default function EfekKecamatan({ rows, nm, semua }: { rows: Row[]; nm: (d: unknown) => string; semua: boolean }) {
  const data = useMemo(() => {
    type K = { dist: string; kab: string; kec: string; zona: Set<string>; ton: number; tonB: number; biaya: number; tonT: number; tagih: number; doN: number; trip: number; vendor: Map<string, number> };
    const m = new Map<string, K>();
    rows.filter(r => r.kecamatan !== '(tanpa kecamatan)').forEach(r => {
      const k = `${r.dist_code}|${r.kabupaten}|${r.kecamatan}`;
      const x = m.get(k) || { dist: String(r.dist_code), kab: String(r.kabupaten), kec: String(r.kecamatan), zona: new Set<string>(), ton: 0, tonB: 0, biaya: 0, tonT: 0, tagih: 0, doN: 0, trip: 0, vendor: new Map() };
      x.zona.add(String(r.zona)); x.ton += n(r.ton_do) || n(r.ton_kirim); x.tonB += n(r.ton_berbiaya); x.biaya += n(r.biaya); x.tonT += n(r.ton_tagih); x.tagih += n(r.tagih);
      x.doN += n(r.jumlah_do); x.trip += n(r.trip);
      if (r.transporter !== '(tanpa nama)') x.vendor.set(String(r.transporter), (x.vendor.get(String(r.transporter)) || 0) + n(r.ton_kirim));
      m.set(k, x);
    });
    return [...m.values()].map(x => {
      const biayaTon = x.tonB > 0 ? x.biaya / x.tonB : null, tagihTon = x.tonT > 0 ? x.tagih / x.tonT : null;
      const top = [...x.vendor.entries()].sort((a, b) => b[1] - a[1]);
      return { ...x, biayaTon, tagihTon, selisih: biayaTon != null && tagihTon != null ? tagihTon - biayaTon : null, perRit: x.trip > 0 ? x.ton / x.trip : null,
        vendorUtama: top[0]?.[0] || '', vendorN: top.length };
    });
  }, [rows]);
  const s = useSort(data, 'selisih', 'asc', (x, k) => (k === 'kec' ? x.kec : k === 'ton' ? x.ton : k === 'biaya' ? x.biayaTon : k === 'tagih' ? x.tagihTon
    : k === 'selisih' ? x.selisih : k === 'rit' ? x.perRit : null));
  const [semuaBaris, setSemuaBaris] = useState(false);
  const th = (k: string, label: string, num = false, title?: string) => <Th sortable num={num} ariaSort={s.ariaSort(k)} onSort={() => s.toggle(k)} title={title}>{label}</Th>;
  if (!data.length) return <p className="text-soft text-[13px]">Belum ada data kecamatan (kolom kecamatan J073 + ORDB019 periode ini).</p>;
  const rugi = data.filter(x => x.selisih != null && x.selisih < 0);
  return (
    <>
      <p className="text-[12.5px] text-soft mb-2">{fmt(data.length)} kecamatan · {fmt(rugi.length)} dengan ongkir toko di bawah bayar truk ({fmtTon(rugi.reduce((a, x) => a + x.ton, 0))} ton).</p>
      <TableWrap>
        <table className="tbl-dense">
          <thead><tr>
            {semua && <Th>Distributor</Th>}<Th>Kabupaten</Th>{th('kec', 'Kecamatan')}{th('ton', 'Ton', true)}<Th num>DO</Th>
            {th('rit', 'Ton / rit', true)}{th('biaya', 'Bayar truk / ton', true)}{th('tagih', 'Ongkir toko / ton', true)}{th('selisih', 'Selisih / ton', true, 'Ongkir ditagih ke toko − bayar truk, per ton')}<Th>Transporter utama</Th>
          </tr></thead>
          <tbody>{(semuaBaris ? s.sorted : s.sorted.slice(0, 25)).map(x => (
            <tr key={`${x.dist}|${x.kab}|${x.kec}`}>
              {semua && <td>{nm(x.dist)}</td>}
              <td className="text-[12.5px]">{x.kab}</td><td className="text-[12.5px]">{x.kec}<span className="text-faint"> · {[...x.zona].slice(0, 2).join(', ')}{x.zona.size > 2 ? '…' : ''}</span></td>
              <td className="num font-mono">{fmtTon(x.ton)}</td><td className="num font-mono">{fmt(x.doN)}</td>
              <td className="num font-mono">{x.perRit == null ? '–' : fmt(x.perRit, 1)}</td>
              <td className="num font-mono">{x.biayaTon == null ? '–' : fmtIDR(x.biayaTon)}</td>
              <td className="num font-mono">{x.tagihTon == null ? '–' : fmtIDR(x.tagihTon)}</td>
              <td className={cx('num font-mono', x.selisih != null && (x.selisih < 0 ? 'text-red' : 'text-green'))}>{x.selisih == null ? '–' : fmtIDR(x.selisih)}</td>
              <td className="text-[12px]">{x.vendorUtama || '–'}{x.vendorN > 1 && <span className="text-faint"> +{x.vendorN - 1}</span>}</td>
            </tr>
          ))}</tbody>
        </table>
      </TableWrap>
      {data.length > 25 && <button type="button" className="btn mt-2" onClick={() => setSemuaBaris(v => !v)}>{semuaBaris ? 'Tampilkan 25 saja' : `Tampilkan semua ${fmt(data.length)} kecamatan`}</button>}
      <p className="text-faint text-[12px] mt-2">Ton = ton DO J073 ke kecamatan itu. Bayar truk / ton hanya dari DO yang biaya perjalanannya ada. Kecamatan rugi + ton / rit kecil: gabungkan kiriman (Logistik → Rencana kirim).</p>
    </>
  );
}
