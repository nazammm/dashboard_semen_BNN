/* ============================================================================
   Kelompok promo dari nama promo J078 (Keterangan Promo).
   1. Program berkode: kode TR / RJ diikuti kode wilayah, mis. "Promo RJPL-NSUM-a", "Voucher TRPL-WKAL", "RJPL-WKAL RJW 50 kg"
      → kelompok = kode (RJPL, TRPL, RJLOY, RJPLPAR9, ...), wilayah = kode sesudah tanda '-'. Nama lain dari kode yang sama
      (Promo / Voucher / akhiran -a, ukuran zak) jadi satu kelompok.
   2. Promo lokal tanpa kode: dikelompokkan dari kata di namanya (aturan di bawah, tertulis apa adanya, bisa diubah di sini).
   Arti kode (PL, LOY, PAR9, ...) tidak ditebak; yang ditampilkan kodenya saja.
============================================================================ */

export const WILAYAH_KODE: Record<string, string> = {
  NSUM: 'Sumut', WKAL: 'Kalbar', RIAU: 'Riau', WESTSUM: 'Sumbar', RISL: 'Kepri', SSUM: 'Sumsel', JAMBI: 'Jambi', BKL: 'Bengkulu', LPG: 'Lampung', BABEL: 'Babel',
};

const KODE = /\b((?:TR|RJ)[A-Z0-9]{2,})-([A-Z]+)/;
/** Varian program yang induknya sama (dikonfirmasi Nazam 4 Des): TRPLQ425 → TRPL, RJPLPAR9 → RJPL.
    Akhiran periode Q... (Q425) dan PAR... (PAR9) dibuang dari kode. */
const indukKode = (k: string) => k.replace(/(Q\d{3,4}|PAR\d+)$/, '');
/** Aturan kata kunci promo lokal, urut: yang pertama cocok dipakai. */
export const ATURAN_LOKAL: { grup: string; pola: RegExp }[] = [
  { grup: 'Bundling', pola: /BUNDL/ },
  { grup: 'Volume per DO', pola: /\bDO\s*\d+|\d+\s*ZAK|OPEN DO|TOKO BESAR/ },
  { grup: 'Bayar tunai', pola: /CASH|\bCBD\b|TUNAI|\bCOD\b/ },
  { grup: 'Khusus toko', pola: /KHUSUS TOKO/ },
  { grup: 'Loco kapal / kontainer', pola: /LOCO|KAPAL|\bCONT\b|KONTAINER/ },
  { grup: 'Flash sale', pola: /FLASH/ },
  { grup: 'Voucher per nomor (CBV/...)', pola: /^CBV\// },
];

export interface KelompokPromo { kelompok: string; berkode: boolean; wilayah: string | null }

export function kelompokPromo(nama: unknown): KelompokPromo {
  const s = String(nama ?? '').toUpperCase().trim();
  const m = KODE.exec(s);
  if (m) return { kelompok: indukKode(m[1]), berkode: true, wilayah: WILAYAH_KODE[m[2]] || m[2] };
  const a = ATURAN_LOKAL.find(x => x.pola.test(s));
  return { kelompok: `Lokal: ${a ? a.grup : 'lainnya'}`, berkode: false, wilayah: null };
}
