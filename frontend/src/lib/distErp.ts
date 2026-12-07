import { useEffect, useState } from 'react';
import { DataSource } from './data';
import { daftar, semua } from './saring';
import type { Row } from './types';

/* ============================================================================
   Distributor di data ERP / TIRO memakai kode ERP (6984, 1001P, 4094E, "1001 - PT. ..."); di master memakai singkatan (BMM).
   Semua halaman menampilkan singkatan (BMM, PTK, KTP, INSA-E, NCB); kode dengan akhiran tidak disatukan dengan induknya.
============================================================================ */

/** Singkatan distributor (master) → kode ERP. */
export const KODE_ERP: Record<string, string> = {
  BMM: '6984', PM: '6981', PTK: '1001P', KTP: '1001K', CBS: '4708', NSA: '6987', PKB: '9575', INSA: '4094', 'INSA-E': '4094E',
  JMB: '9757', BKP: '6980', GMD: '6983', NC: '4403', NCB: '4403B',
};

/**
 * Kode ERP lengkap dari kode apa pun: "6984", "1001P", "4094 - PT. ...", "PKB" -> "6984", "1001P", "4094", "9575".
 * Akhiran tetap dipakai: PTK (1001P) dan KTP (1001K), INSA (4094) dan INSA-E (4094E), NC dan NCB dipisah.
 * TIRO hanya punya satu akun 1001 untuk Prima Terang Kencana: dipisah lewat region (Kalbar-KTP / Ketapang -> 1001K, lainnya 1001P).
 * (Namanya tetap erpDasar supaya pemakai lama tidak berubah.)
 */
export function erpDasar(v: unknown, region?: unknown): string {
  const t = String(v ?? '').split(' - ')[0].trim().toUpperCase();
  if (!t) return '';
  const k = KODE_ERP[t] || t;
  if (k === '1001') return /KTP|KETAPANG/i.test(String(region ?? '')) ? '1001K' : '1001P';
  return k;
}

/** Singkatan distributor (BMM, PTK, KTP, INSA-E, NCB, ...) dari kode ERP / singkatan apa pun. */
const SINGKAT: Record<string, string> = Object.fromEntries(Object.entries(KODE_ERP).map(([s, k]) => [k, s]));
/** Distributor di data ERP / TIRO yang tidak ada di master SEMENTRACK. */
const SINGKAT_LAIN: Record<string, string> = { '4401': 'BNN', '7392': 'CB', '7393': 'KB' };
export function singkatDist(v: unknown, region?: unknown): string {
  const t = String(v ?? '').split(' - ')[0].trim().toUpperCase();
  if (!t) return '–';
  if (KODE_ERP[t]) return t;
  const k = erpDasar(t, region);
  return SINGKAT[k] || SINGKAT_LAIN[k] || SUBDIST.get(k)?.nama || t;
}

/**
 * Subdist yang punya kode ERP sendiri (S006, S0xx, ...): nama dan region diambil dari peta Sell Out (kolom Sub ERP).
 * Dipakai untuk nama di filter / tabel dan untuk region stok / kapal yang di ERP tidak punya gudang terdaftar ("Tanpa region").
 */
const SUBDIST = new Map<string, { nama: string; region: string }>();
let muat: Promise<void> | null = null;
export function muatSubdist(): Promise<void> {
  if (!muat) muat = DataSource.selloutPeta().then(rs => {
    rs.forEach(r => {
      const k = String(r.erp_kode ?? '').split(' - ')[0].trim().toUpperCase();
      if (k && !SUBDIST.has(k)) SUBDIST.set(k, { nama: String(r.nama ?? k), region: String(r.region ?? '') });
    });
  }).catch(() => { /* tanpa akses Sell Out: kode tampil apa adanya */ });
  return muat;
}

/** Nama tampilan distributor = singkatan (BMM, PTK, INSA-E, ...); kode tanpa singkatan tampil apa adanya. */
export function useNamaDist(): (kode: unknown) => string {
  const [, setSiap] = useState(false);
  useEffect(() => { let hidup = true; muatSubdist().then(() => hidup && setSiap(true)); return () => { hidup = false; }; }, []);
  return (kode: unknown) => singkatDist(kode);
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
export const daerahDari = (v: unknown, dist?: unknown) => {
  let t = String(v ?? '').trim();
  // tanpa region di ERP (mis. subdist S006 tanpa gudang terdaftar): pakai region subdist itu di peta Sell Out
  if ((!t || /^(tanpa region|lainnya|belum dipetakan)$/i.test(t)) && dist != null) t = SUBDIST.get(erpDasar(dist))?.region || t;
  return DAERAH[t.toLowerCase()] || t || 'Lainnya';
};
