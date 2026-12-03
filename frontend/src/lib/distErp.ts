import { useEffect, useState } from 'react';
import { DataSource } from './data';
import { daftar, semua } from './saring';
import type { Row } from './types';

/* ============================================================================
   Distributor di data ERP / TIRO memakai kode ERP (6984, 1001P, 4094E, "1001 - PT. ..."); di master memakai singkatan (BMM).
   Untuk saringan halaman Stok, semua kode disatukan ke kode ERP dasar (angka saja: 1001P/1001K → 1001, 4094E → 4094)
   dan ditampilkan dengan nama distributor, bukan kode.
============================================================================ */

/** Singkatan distributor (master) → kode ERP. */
export const KODE_ERP: Record<string, string> = {
  BMM: '6984', PM: '6981', PTK: '1001P', KTP: '1001K', CBS: '4708', NSA: '6987', PKB: '9575', INSA: '4094', 'INSA-E': '4094E',
  JMB: '9757', BKP: '6980', GMD: '6983', NC: '4403', NCB: '4403B',
};

/** Kode ERP dasar dari kode apa pun: "6984", "1001P", "4094 - PT. ...", "PKB" → "6984", "1001", "4094", "9575". */
export function erpDasar(v: unknown): string {
  const t = String(v ?? '').split(' - ')[0].trim().toUpperCase();
  if (!t) return '';
  const k = KODE_ERP[t] || t;
  const m = /^(\d{3,5})[A-Z]?$/.exec(k);
  return m ? m[1] : k;
}

const rapikanNama = (s: string) => s.replace(/^(PT|CV|TK)\.?\s+/i, '').replace(/,?\s*(PT|CV)\.?$/i, '').replace(/\s+-\s+(PONTI|KTP|TJ\. BALAI|E)$/i, '')
  .toLowerCase().replace(/\b\w/g, c => c.toUpperCase()).trim();

/** Distributor yang tidak ada di master SEMENTRACK (subdist BNN di TIRO). */
const NAMA_LAIN: Record<string, string> = {
  '4401': 'Bangunsukses Niagatama Nusantara (subdist Riau)', '7392': 'Cahaya Baru (CB)', '7393': 'Kencana (KB)',
};

/** Nama tampilan per kode ERP dasar, dari master distributor; cadangan: kode apa adanya. */
export function useNamaDist(): (kode: unknown) => string {
  const [peta, setPeta] = useState<Map<string, string> | null>(null);
  useEffect(() => {
    let hidup = true;
    DataSource.distributors().then((rs: Row[]) => {
      const m = new Map<string, { nama: string; singkat: string[] }>();
      rs.forEach(r => {
        const singkat = String(r.dist_code ?? '');
        if (!KODE_ERP[singkat]) return;
        const k = erpDasar(singkat);
        const x = m.get(k) || { nama: rapikanNama(String(r.dist_name ?? singkat)), singkat: [] };
        if (!/(-E|B)$/.test(singkat) || !x.singkat.length) x.singkat.push(singkat);
        m.set(k, x);
      });
      if (hidup) setPeta(new Map([...m.entries()].map(([k, x]) => [k, `${x.nama} (${x.singkat.filter(s => !/-E$/.test(s)).join('/')})`])));
    }).catch(() => hidup && setPeta(new Map()));
    return () => { hidup = false; };
  }, []);
  return (kode: unknown) => { const k = erpDasar(kode); return peta?.get(k) || NAMA_LAIN[k] || k || '–'; };
}

/** Saringan halaman Stok: daerah (nama ringkas) dan distributor (kode ERP dasar). */
export interface SaringStok { daerah: string; dist: string }
export const cocokStok = (s: SaringStok, dist: unknown, daerah: string | null) =>
  (semua(s.dist) || daftar(s.dist).includes(erpDasar(dist))) && (semua(s.daerah) || (daerah != null && daftar(s.daerah).includes(daerah)));

/** Nama daerah dari region stok (bahasa Inggris), region OS DO TIRO, dan region kapal → satu nama. */
export const DAERAH: Record<string, string> = {
  'north sum': 'Sumut', sumut: 'Sumut', 'south sum': 'Sumsel', sumsel: 'Sumsel', 'west sum': 'Sumbar', padang: 'Sumbar', sumbar: 'Sumbar',
  'west kal': 'Kalbar', 'kalbar-ptk': 'Kalbar', 'kalbar-ktp': 'Kalbar', kalbar: 'Kalbar', riau: 'Riau', pekanbaru: 'Riau', dumai: 'Riau',
  'riau island': 'Kepri', kepri: 'Kepri', batam: 'Kepri', babel: 'Babel', bangka: 'Babel', belitung: 'Babel',
  jambi: 'Jambi', lampung: 'Lampung', bengkulu: 'Bengkulu',
  'south sumatera': 'Sumsel', 'north sumatera': 'Sumut', 'west sumatera': 'Sumbar', 'west kalimantan': 'Kalbar', 'bangka belitung': 'Babel',
};
export const daerahDari = (v: unknown) => { const t = String(v ?? '').trim(); return DAERAH[t.toLowerCase()] || t || 'Lainnya'; };
