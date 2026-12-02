import { useMemo } from 'react';
import { fmt, fmtIDR, fmtIDRCompact } from '../lib/format';
import type { Row } from '../lib/types';
import { Kpi, TableWrap, Th, cx } from './ui';

/* Muatan truk semen + non-semen (44_muatan.sql, v_muatan_bulanan). Biaya perjalanan dibagi menurut berat:
   bagian semen = biaya x ton semen / (ton semen + ton non-semen). Berat non-semen dari J082 (Total Berat) kalau ada,
   kalau tidak perkiraan dari berat per unit yang dipelajari dari perjalanan J082 lain. */
const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);
const fmtTon = (t: number) => fmt(t, Math.abs(t) < 10 && t % 1 ? 1 : 0);

export default function MuatanCampur({ rows, nm, semua }: { rows: Row[]; nm: (d: unknown) => string; semua: boolean }) {
  const d = useMemo(() => {
    type V = { dist: string; transporter: string; trip: number; campur: number; semen: number; non: number; kira: number; biaya: number; biayaSemen: number; tonB: number; isi: number; kap: number };
    const tot: V = { dist: '', transporter: '', trip: 0, campur: 0, semen: 0, non: 0, kira: 0, biaya: 0, biayaSemen: 0, tonB: 0, isi: 0, kap: 0 };
    const per = new Map<string, V>();
    rows.forEach(r => {
      const k = `${r.dist_code}|${r.transporter}`;
      const x = per.get(k) || { ...tot, dist: String(r.dist_code), transporter: String(r.transporter) };
      for (const v of [x, tot]) {
        v.trip += n(r.trip); v.campur += n(r.trip_campur); v.semen += n(r.ton_semen); v.non += n(r.ton_non_semen); v.kira += n(r.ton_non_perkiraan);
        v.biaya += n(r.biaya); v.biayaSemen += n(r.biaya_semen); v.tonB += n(r.ton_semen_berbiaya); v.isi += n(r.muatan_isi); v.kap += n(r.kapasitas);
      }
      per.set(k, x);
    });
    return { tot, rows: [...per.values()].filter(v => v.trip > 0).sort((a, b) => b.non - a.non || b.trip - a.trip) };
  }, [rows]);
  const t = d.tot;
  if (!t.trip) return <p className="text-soft text-[13px]">Belum ada rekap logistik (ORDB019 / rekap tim logistik) di periode ini.</p>;
  const lama = t.tonB > 0 ? t.biaya / t.tonB : null, baru = t.tonB > 0 ? t.biayaSemen / t.tonB : null;
  return (
    <>
      <div className="grid-kpi">
        <Kpi title="Perjalanan bawa non-semen" value={`${fmt((t.campur / t.trip) * 100)}%`} delta={<span className="text-faint text-[11.5px]">{fmt(t.campur)} dari {fmt(t.trip)} perjalanan</span>} />
        <Kpi title="Muatan non-semen" value={fmtTon(t.non)} unit="ton" delta={<span className="text-faint text-[11.5px]">{fmt(t.semen + t.non > 0 ? (t.non / (t.semen + t.non)) * 100 : 0)}% dari muatan{t.kira > 0 ? `, ${fmtTon(t.kira)} t perkiraan` : ''}</span>} />
        <Kpi title="Biaya angkut per ton semen" value={baru != null ? fmtIDR(baru) : '–'} delta={<span className="text-faint text-[11.5px]">biaya dibagi menurut berat; kalau semua dibebankan ke semen {lama != null ? fmtIDR(lama) : '–'}</span>} />
        <Kpi title="Biaya yang ditanggung non-semen" value={fmtIDRCompact(t.biaya - t.biayaSemen)} delta={<span className="text-faint text-[11.5px]">dari total biaya {fmtIDRCompact(t.biaya)}</span>} />
      </div>
      <TableWrap className="mt-3.5">
        <table className="tbl-dense">
          <thead><tr>{semua && <Th>Distributor</Th>}<Th>Transporter</Th><Th num>Perjalanan</Th><Th num>Campur</Th><Th num>Ton semen</Th><Th num>Ton non-semen</Th>
            <Th num>Isi truk</Th><Th num title="Biaya dibagi ton semen saja">Rp/ton semen (lama)</Th><Th num title="Biaya dibagi menurut berat semen + non-semen">Rp/ton semen (dibagi berat)</Th></tr></thead>
          <tbody>{d.rows.slice(0, 25).map(v => (
            <tr key={v.dist + v.transporter}>
              {semua && <td>{nm(v.dist)}</td>}<td className="text-[12.5px]">{v.transporter}</td>
              <td className="num font-mono">{fmt(v.trip)}</td><td className="num font-mono">{fmt(v.campur)}</td>
              <td className="num font-mono">{fmtTon(v.semen)}</td><td className="num font-mono">{fmtTon(v.non)}{v.kira > 0 && <span className="text-faint">*</span>}</td>
              <td className={cx('num font-mono', v.kap > 0 && v.isi / v.kap < 0.6 && 'text-red')}>{v.kap > 0 ? fmt((v.isi / v.kap) * 100) + '%' : '–'}</td>
              <td className="num font-mono text-soft">{v.tonB > 0 ? fmtIDR(v.biaya / v.tonB) : '–'}</td>
              <td className="num font-mono">{v.tonB > 0 ? fmtIDR(v.biayaSemen / v.tonB) : '–'}</td>
            </tr>
          ))}</tbody>
        </table>
      </TableWrap>
      <p className="text-faint text-[12px] mt-2">
        Non-semen = barang lain di perjalanan yang sama (GRC board, kawat, pompa, tangki, TR30, …) dari rekap logistik. Berat dari J082 (Total Berat) kalau ada;
        * = sebagian perkiraan dari berat per unit yang dipelajari dari perjalanan J082 lain. Isi truk = (semen + non-semen) / kapasitas truk.
      </p>
    </>
  );
}
