/* Bayar truk per zak sungguhan dari v_ongkos_zak (50_ongkos_zak.sql): ongkos baris ORDB019 / rekap untuk zak itu sendiri,
   zak 40 kg dan 50 kg terpisah (perjalanan yang ongkosnya hanya satu angka dibagi menurut berat). */
import type { Row } from './types';

export type PerKg = Map<number, { zak: number; biaya: number }>;
export const tambahPerKg = (m: PerKg, r: Row) => {
  if (!r.sumber) return;                                  // zak yang ongkos perjalanannya belum ada
  const kg = Number(r.kg) || 0, x = m.get(kg) || { zak: 0, biaya: 0 };
  x.zak += Number(r.zak) || 0; x.biaya += Number(r.biaya) || 0; m.set(kg, x);
};
/** Rp per zak untuk berat itu; null kalau belum ada zak berbiaya dengan berat itu. */
export const rpZak = (m: PerKg | undefined, kg: number) => { const x = m?.get(kg); return x && x.zak >= 1 ? x.biaya / x.zak : null; };
