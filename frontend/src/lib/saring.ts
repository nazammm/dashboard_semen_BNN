/**
 * Saringan pilihan ganda: nilai disimpan sebagai teks dipisah koma, 'all' / '' = semua.
 * cocok('STR,RJW', 'STR') = true; cocok('all', apa saja) = true.
 */
export const daftar = (v: string): string[] => (v && v !== 'all' ? v.split(',') : []);
export const semua = (v: string) => !v || v === 'all';
export const cocok = (v: string, x: unknown) => semua(v) || daftar(v).includes(String(x ?? ''));
/** Buang pilihan yang tidak ada lagi di opsi (mis. distributor yang tidak ada di region terpilih). */
export const rapikan = (v: string, opsi: string[]) => {
  if (semua(v)) return 'all';
  const ada = daftar(v).filter(x => opsi.includes(x));
  return ada.length ? ada.join(',') : 'all';
};
/** Label ringkas untuk judul / unduhan: 'Semua' atau 'STR, RJW'. */
export const teks = (v: string, label: (x: string) => string = x => x, kosong = 'Semua') => (semua(v) ? kosong : daftar(v).map(label).join(', '));
/** Tipe semen bawaan: Tiga Roda + Rajawali (semen putih bisa ditambah sendiri). */
export const SEMEN_BAWAAN = 'STR,RJW';
