import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { fmt } from '../lib/format';
import { useAuth } from '../lib/auth';
import { cx } from './ui';

/* ============================================================================
   Posisi semen sekarang, digambar sebagai satu pemandangan:
   pabrik ITP → kapal di laut → gudang distributor → toko.
   Karung kecil berjalan di sepanjang rute = arah barang. Angka di bawah tiap tempat = ton saat ini.
   Animasi berhenti kalau pengguna memilih "kurangi gerakan" di sistemnya.
============================================================================ */

export interface Pos { ton: number; judul: string; sub?: ReactNode; ke: string; catatan?: ReactNode; peringatan?: string; rincian?: { label: string; ton: number; warna: string }[] }
export interface DaerahPos { daerah: string; gudang: number; kapal: number; siap: number; menunggu: number }

const n = (v: unknown) => Number(v) || 0;
const fmtTon = (t: number) => fmt(t, Math.abs(t) < 10 && t % 1 ? 1 : 0);

function useKurangiGerak() {
  const [kurangi, setKurangi] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const m = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!m) return;
    const f = () => setKurangi(m.matches);
    m.addEventListener?.('change', f);
    return () => m.removeEventListener?.('change', f);
  }, []);
  return kurangi;
}

/** Rute barang (dipakai karung yang berjalan): pabrik → dermaga → laut → gudang → toko. */
const RUTE = 'M150 196 L238 196 C262 196 272 214 300 214 L560 214 C590 214 600 196 626 196 L860 196';

function Pemandangan({ gerak, kapalAda, tokoAda }: { gerak: boolean; kapalAda: boolean; tokoAda: boolean }) {
  return (
    <svg viewBox="0 0 1000 250" className="posisi-svg" role="img" aria-label="Gambar alur semen: pabrik, kapal di laut, gudang distributor, toko">
      <defs>
        <linearGradient id="ps-langit" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#EAF3FB" /><stop offset="1" stopColor="#F8FAFC" /></linearGradient>
        <linearGradient id="ps-laut" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8EC3E6" /><stop offset="1" stopColor="#4F97C9" /></linearGradient>
        <linearGradient id="ps-silo" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#9AA7B5" /><stop offset=".5" stopColor="#C9D2DB" /><stop offset="1" stopColor="#8D9AA8" /></linearGradient>
        <path id="ps-rute" d={RUTE} />
        <g id="ps-karung">
          <rect x="-7" y="-5" width="14" height="10" rx="3" fill="#E7D3A6" stroke="#B9975A" strokeWidth="1" />
          <path d="M-4 -1 H4 M-4 2 H4" stroke="#B9975A" strokeWidth=".8" />
        </g>
      </defs>

      {/* langit, matahari, awan */}
      <rect width="1000" height="250" fill="url(#ps-langit)" />
      <circle cx="930" cy="42" r="18" fill="#FFE2A0" opacity=".9" />
      <g className={cx(gerak && 'ps-awan')} opacity=".9">
        <g fill="#fff"><ellipse cx="300" cy="46" rx="34" ry="11" /><ellipse cx="322" cy="38" rx="20" ry="12" /><ellipse cx="282" cy="40" rx="16" ry="9" /></g>
        <g fill="#fff"><ellipse cx="640" cy="64" rx="28" ry="9" /><ellipse cx="658" cy="57" rx="16" ry="10" /></g>
      </g>

      {/* daratan kiri & kanan, laut di tengah */}
      <path d="M0 200 H262 C282 200 290 232 300 250 H0 Z" fill="#DDE6D5" />
      <path d="M560 250 C572 232 580 200 600 200 H1000 V250 Z" fill="#DDE6D5" />
      <rect x="250" y="206" width="360" height="44" fill="url(#ps-laut)" />
      <g className={cx(gerak && 'ps-ombak')}>
        <path d="M200 214 q15 -6 30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="2" />
        <path d="M215 230 q15 -5 30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0" fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="2" />
      </g>
      <path d="M0 200 H262 C282 200 290 232 300 250 H0 Z M560 250 C572 232 580 200 600 200 H1000 V250 Z" fill="none" />
      {/* jalan darat */}
      <rect x="0" y="198" width="262" height="6" fill="#C7CFC0" />
      <rect x="600" y="198" width="400" height="6" fill="#C7CFC0" />
      <path d="M612 201 H990" stroke="#fff" strokeWidth="1.4" strokeDasharray="10 9" />

      {/* PABRIK: silo, gedung bergerigi, cerobong berasap */}
      <g>
        <rect x="34" y="112" width="26" height="86" fill="url(#ps-silo)" /><ellipse cx="47" cy="112" rx="13" ry="4" fill="#B8C3CE" />
        <rect x="64" y="100" width="26" height="98" fill="url(#ps-silo)" /><ellipse cx="77" cy="100" rx="13" ry="4" fill="#B8C3CE" />
        <path d="M96 198 V140 L114 128 V140 L132 128 V140 L150 128 V140 L168 128 V198 Z" fill="#53657A" />
        <rect x="104" y="156" width="10" height="10" fill="#FFD77A" /><rect x="122" y="156" width="10" height="10" fill="#FFD77A" /><rect x="140" y="156" width="10" height="10" fill="#FFD77A" />
        <rect x="150" y="70" width="12" height="62" fill="#6B7C8F" /><rect x="148" y="68" width="16" height="6" fill="#53657A" />
        <rect x="120" y="178" width="22" height="20" fill="#3C4A5A" />
        <g className={cx(gerak && 'ps-asap')} fill="#C9D1DA">
          <circle cx="156" cy="58" r="7" /><circle cx="162" cy="46" r="9" /><circle cx="170" cy="32" r="11" />
        </g>
      </g>

      {/* DERMAGA + derek */}
      <g>
        <rect x="236" y="194" width="34" height="6" fill="#8A6F4D" />
        <path d="M250 194 V120 H292 M250 132 L286 120 M286 120 V146" stroke="#D18A00" strokeWidth="4" fill="none" strokeLinecap="round" />
        <rect x="280" y="146" width="12" height="8" fill="#E7D3A6" stroke="#B9975A" />
      </g>

      {/* KAPAL */}
      {kapalAda && (
        <g className={cx(gerak && 'ps-kapal-jalan')}>
          <g className={cx(gerak && 'ps-kapal-ayun')}>
            <rect x="372" y="164" width="22" height="16" fill="#2E7D4F" /><rect x="396" y="164" width="22" height="16" fill="#D9A400" />
            <rect x="420" y="164" width="22" height="16" fill="#2E7D4F" /><rect x="396" y="150" width="22" height="14" fill="#7FB894" />
            <rect x="448" y="146" width="24" height="34" fill="#F2F5F8" /><rect x="452" y="152" width="16" height="6" fill="#8EC3E6" />
            <rect x="462" y="134" width="6" height="12" fill="#C62828" />
            <path d="M352 180 H490 L476 206 H368 Z" fill="#27435C" />
            <path d="M356 186 H486" stroke="#C62828" strokeWidth="3" />
          </g>
        </g>
      )}

      {/* GUDANG: atap, pintu terbuka berisi tumpukan karung */}
      <g>
        <path d="M640 198 V128 H780 V198 Z" fill="#E9EEF3" stroke="#B5C0CB" />
        <path d="M630 132 L710 94 L790 132 Z" fill="#2E7D4F" />
        <rect x="662" y="146" width="96" height="52" fill="#3C4A5A" />
        {[0, 1, 2, 3, 4, 5].map(i => <use key={`a${i}`} href="#ps-karung" x={674 + i * 15} y={192} />)}
        {[0, 1, 2, 3, 4].map(i => <use key={`b${i}`} href="#ps-karung" x={681 + i * 15} y={182} />)}
        {[0, 1, 2, 3].map(i => <use key={`c${i}`} href="#ps-karung" x={688 + i * 15} y={172} />)}
        {[0, 1, 2].map(i => <use key={`d${i}`} href="#ps-karung" x={695 + i * 15} y={162} />)}
        <text x="710" y="122" textAnchor="middle" fontSize="11" fontWeight="600" fill="#2E7D4F" letterSpacing="1">GUDANG</text>
      </g>

      {/* TRUK menuju toko */}
      {tokoAda && (
        <g className={cx(gerak && 'ps-truk')}>
          <rect x="800" y="172" width="34" height="20" rx="2" fill="#D9A400" />
          <path d="M834 178 H848 L856 186 V192 H834 Z" fill="#53657A" /><rect x="838" y="180" width="8" height="5" fill="#8EC3E6" />
          <circle cx="810" cy="194" r="5" fill="#27435C" /><circle cx="846" cy="194" r="5" fill="#27435C" />
        </g>
      )}

      {/* TOKO: kanopi bergaris */}
      <g>
        <rect x="880" y="138" width="92" height="60" fill="#F2F5F8" stroke="#B5C0CB" />
        <path d="M874 124 H978 L972 142 H880 Z" fill="#C62828" />
        {[0, 2, 4].map(i => <path key={i} d={`M${880 + i * 15.3} 124 h15.3 l-1 18 h-15.3 z`} fill="#fff" />)}
        <rect x="890" y="152" width="30" height="46" fill="#3C4A5A" /><rect x="930" y="152" width="34" height="24" fill="#8EC3E6" />
        <use href="#ps-karung" x={944} y={190} /><use href="#ps-karung" x={958} y={190} />
        <text x="926" y="117" textAnchor="middle" fontSize="11" fontWeight="600" fill="#C62828" letterSpacing="1">TOKO</text>
      </g>

      {/* karung berjalan di rute */}
      <use href="#ps-rute" fill="none" stroke="#B9975A" strokeOpacity=".35" strokeWidth="1.5" strokeDasharray="3 6" />
      {gerak && [0, 1, 2, 3, 4].map(i => (
        <use key={i} href="#ps-karung">
          <animateMotion dur="10s" repeatCount="indefinite" begin={`${-i * 2}s`} rotate="0"><mpath href="#ps-rute" /></animateMotion>
        </use>
      ))}
    </svg>
  );
}

function Kartu({ p, warna }: { p: Pos; warna: string }) {
  const { pageAllowed } = useAuth();
  const isi = (
    <>
      <div className="flex items-center gap-1.5 text-[12px] text-soft"><span className="w-2 h-2 rounded-full shrink-0" style={{ background: warna }} aria-hidden="true" />{p.judul}</div>
      <div className="text-[24px] font-semibold leading-tight mt-0.5">{fmtTon(p.ton)} <span className="text-[12px] font-normal text-soft">ton</span></div>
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

export const WARNA_POS = { pabrik: '#D18A00', laut: '#2E7D9F', gudang: '#2E7D4F', toko: '#C62828', menunggu: '#C9D1DA' };

/** Pemandangan + 4 kartu ton yang sejajar dengan tempatnya. */
export default function PosisiSemen({ pabrik, laut, gudang, toko }: { pabrik: Pos; laut: Pos; gudang: Pos; toko: Pos }) {
  const gerak = !useKurangiGerak();
  return (
    <div>
      <div className="posisi-wadah">
        <Pemandangan gerak={gerak} kapalAda={laut.ton > 0} tokoAda={toko.ton > 0} />
      </div>
      <div className="grid gap-3 mt-3 grid-cols-2 lg:grid-cols-4">
        <Kartu p={pabrik} warna={WARNA_POS.pabrik} />
        <Kartu p={laut} warna={WARNA_POS.laut} />
        <Kartu p={gudang} warna={WARNA_POS.gudang} />
        <Kartu p={toko} warna={WARNA_POS.toko} />
      </div>
    </div>
  );
}

/** Semen per daerah: batang = barang yang sudah ada fisiknya (gudang + kapal menuju daerah itu); order TIRO di pabrik sebagai angka. */
export function PerDaerah({ rows }: { rows: DaerahPos[] }) {
  const fisik = (r: DaerahPos) => r.gudang + r.kapal;
  const maks = Math.max(1, ...rows.map(fisik));
  return (
    <div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-soft mb-3">
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: WARNA_POS.gudang }} aria-hidden="true" />Di gudang</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: WARNA_POS.laut }} aria-hidden="true" />Di kapal menuju daerah ini</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: WARNA_POS.pabrik }} aria-hidden="true" />Order siap dikirim pabrik (angka)</span>
      </div>
      <div className="grid gap-2.5">
        {rows.map(r => (
          <div key={r.daerah} className="grid grid-cols-[84px_1fr] sm:grid-cols-[110px_1fr_230px] items-center gap-x-3 gap-y-0.5">
            <div className="text-[13px] font-medium truncate" title={r.daerah}>{r.daerah}</div>
            <div className="h-4 flex" title={`Di gudang: ${fmtTon(r.gudang)} ton${r.kapal > 0 ? `\nDi kapal: ${fmtTon(r.kapal)} ton` : ''}`}>
              <div className="flex rounded overflow-hidden" style={{ width: `${Math.max(1.5, (fisik(r) / maks) * 100)}%` }}>
                {r.gudang > 0 && <span className="posisi-batang" style={{ width: `${(r.gudang / Math.max(fisik(r), 1e-9)) * 100}%`, background: WARNA_POS.gudang }} />}
                {r.kapal > 0 && <span className="posisi-batang" style={{ width: `${(r.kapal / Math.max(fisik(r), 1e-9)) * 100}%`, background: WARNA_POS.laut }} />}
              </div>
            </div>
            <div className="col-start-2 sm:col-start-3 text-[12px] text-soft tabular-nums leading-snug">
              <b className="text-ink font-semibold">{fmtTon(r.gudang)}</b> t gudang{r.kapal > 0 && <> · <b className="font-semibold" style={{ color: WARNA_POS.laut }}>{fmtTon(r.kapal)}</b> di kapal</>}
              {(r.siap > 0 || r.menunggu > 0) && <span className="block text-faint"><span style={{ color: WARNA_POS.pabrik }}>●</span> {fmtTon(r.siap)} t siap di pabrik{r.menunggu > 0 && ` · ${fmtTon(r.menunggu)} t menunggu verifikasi`}</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
