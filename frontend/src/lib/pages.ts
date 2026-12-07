// Daftar halaman + ikon menu. Aturan siapa boleh membuka halaman apa ada di SERVER (dikirim saat login).
const ICONS = {
  sellout: '<path d="M4 20h16"/><path d="M6.5 16.5V11M11 16.5V7.5M15.5 16.5v-4M20 16.5V5"/><path d="m4.5 9 4-3.5 4 2.5 6-5"/>',
  beranda: '<path d="M3 11 12 4l9 7"/><path d="M5 10v9h14v-9"/><path d="M10 19v-6h4v6"/>',
  rekap: '<rect x="3.5" y="4" width="17" height="16" rx="1"/><path d="M3.5 9h17"/><path d="M8 4v-1.5M16 4v-1.5"/><path d="M7 13h2M11 13h2M15 13h2M7 16.5h2M11 16.5h2"/>',
  timsales: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6"/><circle cx="17.5" cy="9" r="2.3"/><path d="M15.5 20c.3-2.6 2-4.5 4.3-4.9"/>',
  peta: '<path d="M12 21s7-6.3 7-12a7 7 0 1 0-14 0c0 5.7 7 12 7 12Z"/><circle cx="12" cy="9" r="2.4"/>',
  tanya: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8M9.2 9.3a2 2 0 1 1 2.7 1.9c-.6.3-.9.7-.9 1.3M11 14.6v.1"/>',
  interaksi: '<path d="M4 4h16v12H8l-4 4Z"/><path d="M8 9h8M8 12.5h5"/>',
  kelola: '<circle cx="12" cy="8" r="3.2"/><path d="M4.5 20c.6-4 3.5-6.5 7.5-6.5s6.9 2.5 7.5 6.5"/><path d="M18.5 5.5l1.2 1.2M19.7 4.3l-1.2 1.2" stroke-width="1.3"/>',
  sellin: '<rect x="3.5" y="12.5" width="7.5" height="7" rx=".6"/><rect x="13" y="12.5" width="7.5" height="7" rx=".6"/><rect x="8.25" y="4.5" width="7.5" height="7" rx=".6"/><path d="M7.25 12.5v2M16.75 12.5v2M12 4.5v2"/>',
  database: '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.8"/><path d="M4.5 5.5v6.5c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V5.5"/><path d="M4.5 12v6.5c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V12"/>',
  outstanding: '<rect x="3.5" y="5" width="17" height="14" rx="1.2"/><path d="M3.5 9.5h17"/><path d="M12 12.5v3l2 1.2"/>',
  daftar: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01" stroke-width="2.6"/>',
  stock: '<path d="M3.5 9.5 12 5l8.5 4.5V20h-17V9.5Z"/><path d="M7.5 20v-6h9v6M7.5 16.5h9"/>',
  harga: '<path d="M3.5 12.5 11.5 4.5H19.5V12.5L11.5 20.5Z"/><circle cx="15.5" cy="8.5" r="1.4"/>',
  efek: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="0.8"/>',
  lacak: '<circle cx="5" cy="6" r="2"/><circle cx="19" cy="18" r="2"/><path d="M7 6h7a3 3 0 0 1 0 6h-4a3 3 0 0 0 0 6h7"/>',
  kapal: '<path d="M3 15.5h18l-2.2 4H5.2Z"/><path d="M6 15.5V10h12v5.5"/><path d="M12 10V4.5M9 7h6"/>',
  truk: '<path d="M2.5 6.5h11v9h-11z"/><path d="M13.5 9.5h4l3 3.2v2.8h-7"/><circle cx="6.5" cy="17" r="1.8"/><circle cx="16.5" cy="17" r="1.8"/>',
};

/** Semua halaman yang aksesnya diatur per akun (Kelola Akses), dikelompokkan seperti menu. id = id izin di server. */
export const NAV_GROUPS = [
  { label: '', items: [
    { id: 'overview', label: 'Ringkasan', icon: ICONS.beranda },
    { id: 'tanya-data', label: 'Tanya Data', icon: ICONS.tanya },
  ] },
  { label: 'Penjualan', items: [
    { id: 'sell-in-bnn', label: 'Sell In', icon: ICONS.sellin },
    { id: 'sell-out-bnn', label: 'Sell Out', icon: ICONS.sellout },
    { id: 'rekap-harian', label: 'Rekap Harian', icon: ICONS.rekap },
    { id: 'beranda', label: 'Penjualan per Toko', icon: ICONS.daftar },
    { id: 'daftar-toko', label: 'Daftar Toko', icon: ICONS.daftar },
    { id: 'peta-toko', label: 'Peta Toko', icon: ICONS.peta },
    { id: 'tim-sales', label: 'Tim Sales', icon: ICONS.timsales },
  ] },
  { label: 'Operasional', items: [
    { id: 'lacak', label: 'Logistik', icon: ICONS.lacak },
    { id: 'outstanding-do', label: 'Pesanan ke Pabrik (OS DO)', icon: ICONS.outstanding },
    { id: 'os-do-toko', label: 'Pesanan Toko', icon: ICONS.outstanding },
    { id: 'ongkos-kirim', label: 'Subsidi Ongkosan', icon: ICONS.truk },
    { id: 'efektivitas', label: 'Efektivitas angkutan', icon: ICONS.efek },
    { id: 'harga-produk', label: 'Harga Produk', icon: ICONS.harga },
  ] },
  { label: 'Administrasi', items: [
    { id: 'kelola-data', label: 'Kelola Data', icon: ICONS.database },
    { id: 'kelola-akses', label: 'Kelola Akses', icon: ICONS.kelola },
    { id: 'interaksi-web', label: 'Interaksi Web', icon: ICONS.interaksi },
  ] },
];

/**
 * Menu: satu baris per pertanyaan, halaman sejenis jadi tab di dalamnya (hemat menu).
 * tabs[].id = id halaman (izin). dalam = tab diatur halaman itu sendiri lewat ?tab= (Logistik), bukan rute terpisah.
 */
export interface MenuItem { key: string; label: string; icon: string; tabs: { id: string; label: string; to?: string }[]; dalam?: boolean }
export const MENU: { label: string; items: MenuItem[] }[] = [
  { label: '', items: [
    { key: 'ringkasan', label: 'Ringkasan', icon: ICONS.beranda, tabs: [{ id: 'overview', label: 'Ringkasan' }] },
    { key: 'tanya', label: 'Tanya Data', icon: ICONS.tanya, tabs: [{ id: 'tanya-data', label: 'Tanya Data' }] },
  ] },
  { label: 'Penjualan', items: [
    { key: 'sellin', label: 'Sell In', icon: ICONS.sellin, tabs: [{ id: 'sell-in-bnn', label: 'Sell In' }] },
    { key: 'sellout', label: 'Sell Out', icon: ICONS.sellout, tabs: [{ id: 'sell-out-bnn', label: 'Bulanan' }, { id: 'rekap-harian', label: 'Rekap harian' }] },
    { key: 'toko', label: 'Toko', icon: ICONS.daftar, tabs: [{ id: 'beranda', label: 'Penjualan per toko' }, { id: 'daftar-toko', label: 'Daftar toko' }, { id: 'peta-toko', label: 'Peta toko' }] },
    { key: 'sales', label: 'Tim Sales', icon: ICONS.timsales, tabs: [{ id: 'tim-sales', label: 'Tim Sales' }] },
  ] },
  { label: 'Stok', items: [
    { key: 'log-ringkas', label: 'Semua stok', icon: ICONS.lacak, dalam: true, tabs: [{ id: 'lacak', label: 'Semua stok' }] },
    { key: 'log-stok', label: 'Gudang', icon: ICONS.stock, dalam: true, tabs: [{ id: 'logistik-stok', label: 'Gudang' }] },
    { key: 'log-kapal', label: 'Kapal', icon: ICONS.kapal, dalam: true, tabs: [{ id: 'logistik-kapal', label: 'Kapal' }] },
    { key: 'log-darat', label: 'Darat', icon: ICONS.truk, dalam: true, tabs: [{ id: 'logistik-darat', label: 'Darat' }] },
  ] },
  { label: 'Logistik', items: [
    { key: 'log-pabrik', label: 'Order ke pabrik', icon: ICONS.outstanding, dalam: true, tabs: [{ id: 'logistik-pabrik', label: 'Order ke pabrik' }] },
    { key: 'pesanan-toko', label: 'Pesanan Toko', icon: ICONS.outstanding, dalam: true, tabs: [{ id: 'pesanan-toko', label: 'Pesanan Toko' }] },
    { key: 'log-toko', label: 'Vendor', icon: ICONS.truk, dalam: true, tabs: [{ id: 'logistik-toko', label: 'Vendor' }] },
  ] },
  { label: 'Harga & Ongkos', items: [
    { key: 'log-biaya', label: 'Efektivitas angkutan', icon: ICONS.truk, dalam: true, tabs: [{ id: 'logistik-biaya', label: 'Efektivitas angkutan' }] },
    { key: 'log-harga', label: 'Harga & promo', icon: ICONS.harga, dalam: true, tabs: [{ id: 'logistik-harga', label: 'Harga & promo' }] },
    { key: 'subsidi-ongkosan', label: 'Subsidi Ongkosan', icon: ICONS.truk, dalam: true, tabs: [{ id: 'subsidi-ongkosan', label: 'Subsidi Ongkosan' }] },
  ] },
  { label: '', items: [
    { key: 'pengaturan', label: 'Pengaturan', icon: ICONS.kelola, tabs: [{ id: 'kelola-data', label: 'Kelola data' }, { id: 'kelola-akses', label: 'Akses akun' }, { id: 'interaksi-web', label: 'Interaksi web' }] },
  ] },
];
/**
 * Halaman Logistik dipisah per bagian (rute sendiri), izinnya tetap memakai id halaman lama di server:
 * halaman tampil kalau akun boleh membuka salah satu id di daftar.
 */
export const IZIN_HALAMAN: Record<string, string[]> = {
  lacak: ['lacak'],
  'logistik-pabrik': ['outstanding-do'],
  'logistik-kapal': ['lacak'],
  'logistik-darat': ['lacak'],
  'logistik-stok': ['lacak', 'stock'],
  'logistik-toko': ['lacak'],
  'pesanan-toko': ['os-do-toko'],
  'logistik-biaya': ['efektivitas'],
  'logistik-harga': ['harga-produk', 'efektivitas'],
  'subsidi-ongkosan': ['ongkos-kirim'],
  'logistik-ongkosan-test': ['ongkos-kirim'],
};
/** Bagian Logistik untuk tab lama (?tab=...) supaya tautan lama tetap jalan. */
export const BAGIAN_TAB: Record<string, string> = {
  pabrik: 'logistik-pabrik', rekapdo: 'logistik-pabrik', stok: 'logistik-stok', kapal: 'logistik-kapal', darat: 'logistik-darat',
  toko: 'pesanan-toko', rencana: 'logistik-toko', vendor: 'logistik-toko', ongkos: 'subsidi-ongkosan', efektivitas: 'logistik-biaya', harga: 'logistik-harga', promo: 'logistik-harga',
};
export const keLogistik = (tab: string) => `/${BAGIAN_TAB[tab] || 'lacak'}?tab=${tab}`;
/** Menu tempat sebuah halaman berada. */
export const menuDari = (id: string) => MENU.flatMap(g => g.items).find(m => m.tabs.some(t => t.id === id));

export const PAGE_LABEL: Record<string, string> = {
  ...Object.fromEntries(NAV_GROUPS.flatMap(g => g.items).map(p => [p.id, p.label])),
  'transaksi-detail': 'Detail Transaksi',
  'toko-detail': 'Detail Toko',
  stock: 'Stok Gudang (pindah ke Logistik)',
  lacak: 'Semua Stok',
  'logistik-pabrik': 'Order ke Pabrik', 'logistik-kapal': 'Kapal', 'logistik-darat': 'Darat', 'logistik-stok': 'Stok Gudang', 'logistik-toko': 'Vendor', 'pesanan-toko': 'Pesanan Toko', 'subsidi-ongkosan': 'Subsidi Ongkosan', 'logistik-biaya': 'Efektivitas Angkutan', 'logistik-harga': 'Harga & Promo', 'logistik-ongkosan-test': 'Subsidi Ongkosan',
};
