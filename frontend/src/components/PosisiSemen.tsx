import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { fmt } from '../lib/format';
import { useAuth } from '../lib/auth';

/* ============================================================================
   Kartu posisi semen (gudang, kapal, jalan darat, siap di pabrik) dan stok per daerah, untuk halaman Semua stok.
============================================================================ */

export interface Pos { ton: number; judul: string; sub?: ReactNode; ke: string; catatan?: ReactNode; peringatan?: string; rincian?: { label: string; ton: number; warna: string }[] }
export interface DaerahPos { daerah: string; gudang: number; kapal: number; darat: number; siap: number; menunggu: number }

const fmtTon = (t: number) => fmt(t, Math.abs(t) < 10 && t % 1 ? 1 : 0);

export const WARNA_POS = { gudang: '#2E7D4F', kapal: '#1D5F8A', darat: '#B45309', pabrik: '#D18A00' };

export function KartuPos({ p, warna }: { p: Pos; warna: string }) {
  const { pageAllowed } = useAuth();
  const isi = (
    <>
      <div className="flex items-center gap-1.5 text-[12px] text-soft"><span className="w-2 h-2 rounded-full shrink-0" style={{ background: warna }} aria-hidden="true" />{p.judul}</div>
      <div className="text-[22px] font-semibold leading-tight mt-0.5">{fmtTon(p.ton)} <span className="text-[12px] font-normal text-soft">ton</span></div>
      {p.sub && <div className="text-[11.5px] text-faint leading-snug">{p.sub}</div>}
      {p.rincian && p.ton > 0 && (
        <>
          <div className="flex h-1.5 rounded-full overflow-hidden mt-2 bg-line">
            {p.rincian.filter(r => r.ton > 0).map(r => <span key={r.label} style={{ width: `${(r.ton / p.ton) * 100}%`, background: r.warna }} />)}
          </div>
          <div className="text-[11px] text-soft mt-1 leading-snug">{p.rincian.filter(r => r.ton > 0).map(r => `${r.label} ${fmtTon(r.ton)}`).join(' · ')}</div>
        </>
      )}
      {p.catatan && <div className="text-[11.5px] text-soft mt-1 leading-snug">{p.catatan}</div>}
      {p.peringatan && <div className="text-[11.5px] text-red mt-1">{p.peringatan}</div>}
    </>
  );
  return pageAllowed(p.ke.split('?')[0]) ? <Link to={`/${p.ke}`} className="kartu-angka no-underline text-ink">{isi}</Link> : <div className="kartu-angka">{isi}</div>;
}

/** Batang = semen milik distributor (gudang + kapal + jalan darat menuju daerah itu); order TIRO di pabrik sebagai angka. */
export function PerDaerah({ rows }: { rows: DaerahPos[] }) {
  const fisik = (r: DaerahPos) => r.gudang + r.kapal + r.darat;
  const maks = Math.max(1, ...rows.map(fisik));
  const seg: ['gudang' | 'kapal' | 'darat', string][] = [['gudang', 'Di gudang'], ['kapal', 'Di kapal'], ['darat', 'Di jalan darat']];
  return (
    <div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-soft mb-3">
        {seg.map(([k, l]) => <span key={k} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: WARNA_POS[k] }} aria-hidden="true" />{l}</span>)}
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: WARNA_POS.pabrik }} aria-hidden="true" />Order siap dikirim pabrik (angka)</span>
      </div>
      <div className="grid gap-2.5">
        {rows.map(r => (
          <div key={r.daerah} className="grid grid-cols-[84px_1fr] sm:grid-cols-[110px_1fr_250px] items-center gap-x-3 gap-y-0.5">
            <div className="text-[13px] font-medium truncate" title={r.daerah}>{r.daerah}</div>
            <div className="h-4 flex" title={seg.filter(([k]) => r[k] > 0).map(([k, l]) => `${l}: ${fmtTon(r[k])} ton`).join('\n')}>
              <div className="flex rounded overflow-hidden" style={{ width: `${Math.max(1.5, (fisik(r) / maks) * 100)}%` }}>
                {seg.map(([k]) => (r[k] > 0 ? <span key={k} className="posisi-batang" style={{ width: `${(r[k] / Math.max(fisik(r), 1e-9)) * 100}%`, background: WARNA_POS[k] }} /> : null))}
              </div>
            </div>
            <div className="col-start-2 sm:col-start-3 text-[12px] text-soft tabular-nums leading-snug">
              <b className="text-ink font-semibold">{fmtTon(r.gudang)}</b> t gudang
              {r.kapal > 0 && <> · <b className="font-semibold" style={{ color: WARNA_POS.kapal }}>{fmtTon(r.kapal)}</b> kapal</>}
              {r.darat > 0 && <> · <b className="font-semibold" style={{ color: WARNA_POS.darat }}>{fmtTon(r.darat)}</b> darat</>}
              {(r.siap > 0 || r.menunggu > 0) && <span className="block text-faint"><span style={{ color: WARNA_POS.pabrik }}>●</span> {fmtTon(r.siap)} t siap di pabrik{r.menunggu > 0 && ` · ${fmtTon(r.menunggu)} t menunggu verifikasi`}</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
