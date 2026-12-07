/* ============================================================================
   Tanya Data: margin ongkir (retail) dan harga Loco.
   Margin ongkir sama dengan halaman Subsidi Ongkosan (v_ongkosan_test, 51_ongkosan_test.sql): franco truk retail, tanpa franco floor,
   ongkir toko − bayar truk per zak, hanya dari zak yang punya keduanya. Harga Loco dari v_harga_produk (harga ERP yang berlaku hari ini).
============================================================================ */
import { erpDasar } from './distErp';
import type { Row } from './types';
import { BLN, BULAN, nf, type Jawaban, type Paham } from './tanya';

export const tanyaOngkir = (q: string) => /ongkir|subsidi ongkos|ongkosan|ongkos (kirim|angkut)|bayar truk|biaya (truk|angkut)|margin angkut/.test(q);
export const tanyaHarga = (q: string) => /\bharga\b|\bloco\b/.test(q) && !/om[sz]et|penjualan/.test(q);

const n = (v: unknown) => Number(v) || 0;
const CUKUP = 0.3;
const rp = (v: number) => `${v < 0 ? '−' : ''}Rp${nf(Math.abs(v))}`;
const periodeTeks = (p: Paham) => (p.bulan.length === 1 ? `${BULAN[p.bulan[0]]} ${p.tahun}` : `${BLN[p.bulan[0]]}–${BLN[p.bulan[p.bulan.length - 1]]} ${p.tahun}`);

interface Agr { zak: number; both: number; tagih: number; truk: number }
const kosong = (): Agr => ({ zak: 0, both: 0, tagih: 0, truk: 0 });

/** Kode ERP dasar -> singkatan distributor di master (6984 -> BMM). */
export const pemberiNama = (dists: { code: string }[]) => {
  const m = new Map<string, string>();
  dists.forEach(d => { const k = erpDasar(d.code); if (!m.has(k) || !/(-E|B)$/.test(d.code)) m.set(k, m.get(k) && /(-E|B)$/.test(d.code) ? m.get(k)! : d.code); });
  return (erp: string) => m.get(erp) || erp;
};

export function jawabOngkir(p: Paham, rows: Row[] | null, namaDist: (erp: string) => string): Jawaban {
  const link = { to: '/subsidi-ongkosan', label: 'Buka Subsidi Ongkosan' };
  if (!rows) return { ok: false, paham: ['Subsidi Ongkosan'], teks: 'Akun Anda tidak punya akses ke data ongkos kirim.', catatan: [] };
  const bset = new Set(p.bulan), dset = p.dists.length ? new Set(p.dists.map(erpDasar)) : null;
  const pakai = rows.filter(r => {
    const t = String(r.periode).slice(0, 7), tipe = String(r.tipe || '');
    return Number(t.slice(0, 4)) === p.tahun && bset.has(Number(t.slice(5, 7))) && !/^LOCO|FLOOR/i.test(tipe) && String(r.segmen || 'RETAIL') === 'RETAIL'
      && (!dset || dset.has(erpDasar(r.dist_code)));
  });
  const dimensi = /\bzona\b/.test(p.q) ? 'zona' : /per (distributor|dist|cabang)|distributor (apa|mana)/.test(p.q) ? 'dist'
    : p.tren || p.dimensi === 'bulan' ? 'bulan' : dset && dset.size === 1 ? 'zona' : 'dist';
  const kunci = (r: Row) => (dimensi === 'bulan' ? String(r.periode).slice(0, 7) : dimensi === 'zona' ? String(r.zona || 'Tanpa zona') : erpDasar(r.dist_code));
  const map = new Map<string, Agr>(), total = kosong();
  pakai.forEach(r => {
    const k = kunci(r), a = map.get(k) || kosong();
    for (const x of [a, total]) { x.zak += n(r.zak); x.both += n(r.zak_both); x.tagih += n(r.tagih_both_x); x.truk += n(r.truk_both_x); }
    map.set(k, a);
  });
  const konteks = `${p.dists.length ? p.dists.join(', ') : 'semua distributor'} ${periodeTeks(p)}`;
  const paham = ['Subsidi Ongkosan · margin ongkir', 'Retail, franco truk', p.dists.length ? p.dists.join(', ') : 'Semua distributor', periodeTeks(p),
    `Per ${dimensi === 'bulan' ? 'bulan' : dimensi === 'zona' ? 'zona' : 'distributor'}`];
  const catatan = ['Ongkir toko = Delivery Price − Discount + Add di DO J073 (tanpa handling); bayar truk dari ORDB019; hanya zak yang punya keduanya.',
    'DO proyek, loco, dan franco floor tidak dihitung.'];
  if (total.both < 1) return { ok: true, paham, teks: `Belum ada zak retail yang punya ongkir di DO dan ongkos truk ORDB019 untuk ${konteks}.`, catatan, link };
  const m = (a: Agr) => (a.both >= 1 ? (a.tagih - a.truk) / a.both : null);
  const cakup = (a: Agr) => (a.zak > 0 ? a.both / a.zak : 0);
  const mt = m(total)!;
  let teks = `Margin ongkir ${konteks}: **${rp(mt)} per zak** (ongkir toko ${rp(total.tagih / total.both)} − bayar truk ${rp(total.truk / total.both)}), `
    + `dari ${nf(total.both)} zak yang ada ongkos truknya (${nf(cakup(total) * 100)}% zak terjual).`;
  if (cakup(total) < CUKUP) catatan.unshift(`Data truk baru ${nf(cakup(total) * 100)}% zak, jadi margin belum mewakili.`);
  const baris = [...map.entries()].filter(([, a]) => a.both >= 1)
    .map(([k, a]) => ({ k, a, m: m(a)! }))
    .sort((x, y) => (dimensi === 'bulan' ? x.k.localeCompare(y.k) : x.m - y.m));
  const label = (k: string) => (dimensi === 'bulan' ? `${BLN[Number(k.slice(5, 7))]} ${k.slice(0, 4)}` : dimensi === 'dist' ? namaDist(k) : k);
  if (dimensi !== 'bulan' && baris.length > 1) teks += ` Paling rendah **${label(baris[0].k)}** (${rp(baris[0].m)}/zak).`;
  const tampil = dimensi === 'zona' ? baris.slice(0, 15) : baris;
  if (dimensi === 'zona' && baris.length > 15) catatan.push(`Ditampilkan 15 zona dengan margin terendah dari ${nf(baris.length)}.`);
  return {
    ok: true, paham, teks, catatan, link,
    tabel: { header: [dimensi === 'bulan' ? 'Bulan' : dimensi === 'zona' ? 'Zona' : 'Distributor', 'Ongkir toko /zak', 'Bayar truk /zak', 'Margin /zak', 'Zak ada truk'],
      rows: tampil.map(({ k, a, m: mm }) => [label(k), Math.round(a.tagih / a.both), Math.round(a.truk / a.both), Math.round(mm), `${nf(cakup(a) * 100)}%`]) },
    chart: { labels: tampil.map(b => label(b.k)), values: tampil.map(b => Math.round(b.m)), garis: dimensi === 'bulan' && tampil.length > 2, satuan: 'Rp' },
  };
}

export function jawabHarga(p: Paham, rows: Row[] | null, namaDist: (erp: string) => string): Jawaban {
  const link = { to: '/logistik-harga', label: 'Buka Harga & promo' };
  if (!rows) return { ok: false, paham: ['Harga Loco'], teks: 'Akun Anda tidak punya akses ke data harga.', catatan: [] };
  const hari = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const dset = p.dists.length ? new Set(p.dists.map(erpDasar)) : null;
  const jenisCocok = (kode: string) => !p.jenis || (p.jenis === 'RJW' ? kode.startsWith('RJW') : p.jenis === 'CWC' ? kode.startsWith('CWC') : !kode.startsWith('RJW') && !kode.startsWith('CWC'));
  const loco = rows.filter(r => String(r.delivery_type) === 'LOCO GUDANG' && String(r.berlaku_dari).slice(0, 10) <= hari
    && (!r.berlaku_sampai || String(r.berlaku_sampai).slice(0, 10) >= hari) && (!dset || dset.has(erpDasar(r.dist_code))) && jenisCocok(String(r.product_code)));
  // satu harga per distributor x produk x gudang: versi yang mulai berlaku paling akhir
  const map = new Map<string, Row>();
  loco.forEach(r => { const k = [erpDasar(r.dist_code), r.product_code, r.warehouse].join('|'); const x = map.get(k); if (!x || String(r.berlaku_dari) > String(x.berlaku_dari)) map.set(k, r); });
  const baris = [...map.values()].sort((a, b) => String(a.dist_code).localeCompare(String(b.dist_code)) || String(a.product_code).localeCompare(String(b.product_code)));
  const paham = ['Harga Loco (ambil di gudang)', p.dists.length ? p.dists.join(', ') : 'Semua distributor', ...(p.jenis ? [p.jenis] : []), `Berlaku ${hari}`];
  const catatan = ['Harga Loco = Net Price LOCO GUDANG di daftar harga ERP yang berlaku hari ini. Tarif kirim per zona ada di halaman Subsidi Ongkosan.'];
  if (p.bulanDisebut || p.tahunDisebut) catatan.unshift('Harga selalu dijawab dengan yang berlaku hari ini; riwayat perubahan ada di halaman Harga & promo.');
  if (!baris.length) return { ok: true, paham, teks: 'Belum ada harga Loco yang berlaku hari ini untuk pilihan itu.', catatan, link };
  const a = baris[0];
  const teks = baris.length === 1
    ? `Harga Loco **${a.product_name || a.product_code}** ${namaDist(erpDasar(a.dist_code))} gudang ${a.warehouse || '–'}: **Rp${nf(n(a.net_price))}** per zak, berlaku sejak ${String(a.berlaku_dari).slice(0, 10)}.`
    : `Ada **${nf(baris.length)} harga Loco** yang berlaku hari ini (distributor x produk x gudang). Rinciannya di tabel.`;
  return {
    ok: true, paham, teks, catatan, link,
    tabel: { header: ['Distributor', 'Produk', 'Gudang', 'Harga Loco (Rp/zak)', 'Berlaku sejak'],
      rows: baris.slice(0, 60).map(r => [namaDist(erpDasar(r.dist_code)), String(r.product_name || r.product_code), String(r.warehouse || '–'), Math.round(n(r.net_price)), String(r.berlaku_dari).slice(0, 10)]) },
  };
}
