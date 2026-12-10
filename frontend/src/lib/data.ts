import { ApiError, apiCount, apiGet, apiGetAll, apiRpc } from './api';
import type { Row } from './types';

const cache = new Map<string, Promise<any>>();
/** Cache per kunci selama sesi tab; kegagalan tidak di-cache. */
export function getData<T>(key: string, loader: () => Promise<T>): Promise<T> {
  let p = cache.get(key);
  if (!p) { p = loader().catch(e => { cache.delete(key); throw e; }); cache.set(key, p); }
  return p as Promise<T>;
}
export const clearDataCache = () => cache.clear();
/** Buang cache untuk kunci berawalan tertentu (mis. setelah upload data baru). */
export const forgetData = (prefix: string) => { [...cache.keys()].filter(k => k.startsWith(prefix)).forEach(k => cache.delete(k)); };
/** Lupakan semua data yang tersimpan (setelah data inti seperti transaksi diubah). */
export const forgetAllData = () => cache.clear();

const pcArg = (codes?: string[] | null) => (codes && codes.length ? codes : null);
const pcKey = (codes?: string[] | null) => (codes && codes.length ? codes.slice().sort().join(',') : 'all');

export interface PeriodSummary { total_qty: number; order_qty: number; bonus_qty: number; num_do: number; num_active_stores: number; num_lines: number; net_amount: number }

/** Ringkasan periode (distinct DO & toko aktif dihitung database). */
export function periodSummary(distCode: string | null, year: number, startMonth: number, endMonth: number, productCodes?: string[] | null): Promise<PeriodSummary> {
  return getData(`period:${distCode || 'all'}:${year}:${startMonth}:${endMonth}:${pcKey(productCodes)}`, async () => {
    const rows = await apiRpc<Row[]>('dashboard_period_summary_v2', {
      p_dist_code: distCode || null, p_year: year, p_start_month: startMonth, p_end_month: endMonth, p_product_codes: pcArg(productCodes),
    });
    return (rows[0] as PeriodSummary) || { total_qty: 0, order_qty: 0, bonus_qty: 0, num_do: 0, num_active_stores: 0, num_lines: 0, net_amount: 0 };
  });
}
export const topCustomers = (distCode: string | null, year: number, startMonth: number, endMonth: number, productCodes: string[] | null | undefined, limit: number) =>
  getData<Row[]>(`topcust:${distCode || 'all'}:${year}:${startMonth}:${endMonth}:${pcKey(productCodes)}:${limit}`, () =>
    apiRpc('dashboard_top_customers_v2', { p_dist_code: distCode || null, p_year: year, p_start_month: startMonth, p_end_month: endMonth, p_product_codes: pcArg(productCodes), p_limit: limit }));
/* ---- Overview: versi rentang tanggal (fungsi sementrack.*_range) ---- */
export interface DateRangeArg { from: string; to: string }
const rangeKey = (distCode: string | null, r: DateRangeArg, productCodes?: string[] | null) => `${distCode || 'all'}:${r.from}:${r.to}:${pcKey(productCodes)}`;
const rangeArgs = (distCode: string | null, r: DateRangeArg, productCodes?: string[] | null) =>
  ({ p_dist_code: distCode || null, p_start_date: r.from, p_end_date: r.to, p_product_codes: pcArg(productCodes) });
/** 404 = backend belum mengenal fungsi *_range (belum di-deploy ulang): beri pesan yang jelas. */
async function rangeRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  try { return await apiRpc<T>(fn, args); }
  catch (e) {
    if (e instanceof ApiError && e.status === 404)
      throw new ApiError('Filter rentang tanggal belum aktif di server: backend dan fungsi database *_range perlu dipasang dulu.', 404);
    throw e;
  }
}
const EMPTY_SUMMARY: PeriodSummary = { total_qty: 0, order_qty: 0, bonus_qty: 0, num_do: 0, num_active_stores: 0, num_lines: 0, net_amount: 0 };
export const rangeSummary = (distCode: string | null, r: DateRangeArg, productCodes?: string[] | null): Promise<PeriodSummary> =>
  getData(`rsum:${rangeKey(distCode, r, productCodes)}`, async () =>
    ((await rangeRpc<Row[]>('dashboard_period_summary_range', rangeArgs(distCode, r, productCodes)))[0] as PeriodSummary) || EMPTY_SUMMARY);
export const topCustomersRange = (distCode: string | null, r: DateRangeArg, productCodes: string[] | null | undefined, limit: number) =>
  getData<Row[]>(`rtop:${rangeKey(distCode, r, productCodes)}:${limit}`, () =>
    rangeRpc('dashboard_top_customers_range', { ...rangeArgs(distCode, r, productCodes), p_limit: limit }));
const rangeBreakdown = (fn: string, tag: string) => (distCode: string | null, r: DateRangeArg, productCodes?: string[] | null) =>
  getData<Row[]>(`${tag}:${rangeKey(distCode, r, productCodes)}`, () => rangeRpc(fn, rangeArgs(distCode, r, productCodes)));
export const channelRange = rangeBreakdown('dashboard_channel_breakdown_range', 'rch');
export const paymentRange = rangeBreakdown('dashboard_payment_breakdown_range', 'rpay');
export const deliveryTypeRange = rangeBreakdown('dashboard_delivery_type_breakdown_range', 'rdel');
export const productMixRange = rangeBreakdown('dashboard_product_breakdown_range', 'rprod');
/** Satu baris per toko (tanpa subdist): do_online, do_offline, total_qty. */
export const tokoChannelRange = rangeBreakdown('dashboard_toko_channel_range', 'rtc');

export const dailyMatrix = (year: number, month: number, productCodes?: string[] | null) =>
  getData<Row[]>(`daily:${year}:${month}:${pcKey(productCodes)}`, () => apiRpc('dashboard_daily_matrix', { p_year: year, p_month: month, p_product_codes: pcArg(productCodes) }));

function breakdown(fn: string, tag: string) {
  return (distCode: string | null, year: number, startMonth: number, endMonth: number, productCodes?: string[] | null) =>
    getData<Row[]>(`${tag}:${distCode || 'all'}:${year}:${startMonth}:${endMonth}:${pcKey(productCodes)}`, () =>
      apiRpc(fn, { p_dist_code: distCode || null, p_year: year, p_start_month: startMonth, p_end_month: endMonth, p_product_codes: pcArg(productCodes) }));
}
export const deliveryTypeBreakdown = breakdown('dashboard_delivery_type_breakdown', 'delivery');
export const channelBreakdown = breakdown('dashboard_channel_breakdown', 'channel');
export const paymentBreakdown = breakdown('dashboard_payment_breakdown', 'payment');

const enc = encodeURIComponent;

/** Transaksi satu toko. Top customer di Penjualan Toko memakai kode induk (parent_customer_code) kalau ada,
 *  jadi detail toko membaca transaksi dengan customer_code = kode ATAU parent_customer_code = kode. */
async function trxToko(custCode: string, q: string): Promise<Row[]> {
  const [langsung, induk] = await Promise.all([
    apiGet<Row[]>(`v_transaksi_detail?select=*&customer_code=eq.${enc(custCode)}${q}`),
    apiGet<Row[]>(`v_transaksi_detail?select=*&parent_customer_code=eq.${enc(custCode)}${q}`),
  ]);
  return [...langsung, ...induk.filter(r => String(r.customer_code) !== custCode)];
}

export const DataSource = {
  transaksiMonthly: () => getData('transaksiMonthly', () => apiGetAll('v_transaksi_monthly', '?select=*&order=year.asc,month.asc')),
  distributors: () => getData('distributors', () => apiGetAll('v_distributor_summary', '?select=*&order=total_qty_ytd.desc')),
  salesman: () => getData('salesman', () => apiGetAll('v_salesman_performance', '?select=*')),
  /** v_toko_agg: 1 baris per (toko, distributor). */
  toko: () => getData('toko', () => apiGetAll('v_toko_agg', '?select=*')),
  /** Master toko mentah (1 baris per toko+distributor). */
  tokoMaster: () => getData('tokoMaster', () => apiGetAll('toko', '?select=*&order=cust_name.asc')),
  tokoMonthly: (year: number, month: number) => getData<Row[]>(`tokoMonthly:${year}:${month}`, () => apiRpc('dashboard_toko_monthly_v2', { p_year: year, p_month: month })),
  yearlyTotals: () => getData('yearlyTotals', () => apiGetAll('v_yearly_totals', '?select=*&order=year.asc')),
  /** Toko aktif per bulan tanpa subdist (dist_code '*' = semua distributor, toko unik). */
  /** Penjualan Toko tanpa subdist: per bulan x distributor x produk, dan per bulan x distributor. */
  penjualanTokoBulanan: () => getData('ptBulanan', () => apiGetAll('v_penjualan_toko_bulanan', '?select=*&order=year.asc,month.asc,dist_code.asc,product_code.asc')),
  penjualanTokoDistBulanan: () => getData('ptDistBulanan', () => apiGetAll('v_penjualan_toko_dist_bulanan', '?select=*&order=dist_code.asc,year.asc,month.asc')),
  tokoAktifBulanan: () => getData('tokoAktifBulanan', () => apiGetAll('v_toko_aktif_bulanan', '?select=*&order=dist_code.asc,year.asc,month.asc')),
  monthlyTotals: () => getData('monthlyTotals', () => apiGetAll('v_monthly_totals', '?select=*&order=year.asc,month.asc')),
  distMonthlyTotals: () => getData('distMonthlyTotals', () => apiGetAll('v_dist_monthly_totals', '?select=*&order=dist_code.asc,year.asc,month.asc')),
  produk: () => getData('produk', () => apiGetAll('produk', '?select=*')),
  /** Jumlah toko UNIK. */
  tokoCount: () => getData('tokoCount', async () => {
    try {
      const r = await apiGet<{ count: number }>('toko-count');   // dihitung database (1 request ringan)
      if (typeof r?.count === 'number') return r.count;
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 404) throw e;  // 404 = backend lama belum punya endpoint ini
    }
    return new Set((await apiGetAll('v_toko_agg', '?select=cust_code')).map(r => r.cust_code)).size; // cadangan (lambat)
  }),
  /** Target jumlah salesman aktif per distributor (flat per bulan). */
  targetSalesman: () => getData('targetSalesman', () => apiGetAll('distributor_target_salesman', '?select=*&order=dist_code.asc')),
  targetDist: () => getData('targetDist', () => apiGetAll('v_target_dist', '?select=*')),
  /** Target per tahun (sementrack.target): format panjang, satu baris per tahun x bulan. */
  targetSellIn: () => getData('target:sellin', () => apiGetAll('v_target_sell_in', '?select=*')),
  targetSellOut: () => getData('target:sellout', () => apiGetAll('v_target_sell_out', '?select=*')),
  /** Sell In BNN: ringkasan harian (tanggal x region x produk x tipe pesanan). Urutan lengkap supaya paging stabil. */
  selloutMonthly: () => getData('sellout:monthly', () => apiGetAll('v_sellout_bnn_monthly', '?select=*')),
  selloutTa: () => getData('sellout:ta', () => apiGetAll('v_sellout_bnn_ta', '?select=*')),
  selloutPeta: () => getData('sellout:peta', () => apiGetAll('v_sellout_bnn_peta', '?select=*&order=urutan.asc')),
  sellinDaily: () => getData('sellin:daily', () => apiGetAll('v_sellin_bnn_daily', '?select=*&order=tanggal.asc,region.asc,produk.asc,tipe_pesanan.asc,loco_franco.asc')),
  /** Outstanding DO: ringkasan (region x distributor x semen x status x tanggal order), info posisi, order per bulan. */
  outstandingRingkas: () => getData('po:ringkas', () => apiGetAll('v_outstanding_do_ringkas', '?select=*&order=tanggal_order.asc,region.asc,distributor.asc,semen.asc,status.asc,estimasi_kirim.asc,posisi.asc')),
  osDoPemesan: () => getData('po:pemesan', () => apiGetAll('v_os_do_pemesan', '?select=*')),
  promoJ073Bulanan: () => getData('promo:j073:bulan', () => apiGetAll('v_promo_j073_bulanan', '?select=*&order=periode.asc')),
  promoProduk: () => getData('promo:produk', () => apiGetAll('v_promo_produk', '?select=*&order=periode.asc')),
  /** Promo per toko x produk dari J078 (66_promo_toko.sql): dasar klaim promo ITP dan promo distributor. */
  promoToko: () => getData('promo:toko', () => apiGetAll('v_promo_toko', '?select=*&order=periode.asc')),
  outstandingInfo: () => getData<Row | null>('po:info', async () => (await apiGet<Row[]>('v_outstanding_do_info?select=*'))[0] || null),
  poBulanan: () => getData('po:bulanan', () => apiGetAll('v_sellin_po_bulanan', '?select=*&order=tahun.asc,bulan.asc,region.asc,distributor.asc,semen.asc')),
  /** Stock semen: info tanggal, ringkasan harian (tanggal x region x jenis), dan isi per daerah untuk tanggal tertentu. */
  stockInfo: () => getData<Row | null>('stock:info', async () => (await apiGet<Row[]>('v_stock_info?select=*'))[0] || null),
  kapal: () => getData('stock:kapal', () => apiGetAll('v_kapal', '?select=*&order=dist_code.asc,perkiraan_tiba.asc')),
  /** Isi tiap kapal dari PO ERP: semen + barang lain (45_kapal_isi.sql). */
  /** Semen di jalan darat menuju gudang (46_darat.sql): kiriman Sell In TIRO yang menurut lama perjalanan belum sampai. */
  daratJalan: () => getData('stock:darat', () => apiGetAll('v_darat_jalan', '?select=*&order=tanggal.desc')),
  kapalIsi: () => getData('stock:kapal-isi', () => apiGetAll('v_kapal_isi', '?select=*')),
  /** Riwayat pelayaran per voyage (33_kapal_riwayat.sql). */
  kapalRiwayat: () => getData('stock:kapal-riwayat', () => apiGetAll('v_kapal_riwayat', '?select=*&order=berangkat.desc')),
  kapalWaktu: () => getData('stock:kapal-waktu', () => apiGetAll('v_kapal_waktu', '?select=*&order=periode.asc,dist_code.asc')),
  stockHarian: () => getData('stock:harian', () => apiGetAll('v_stock_harian', '?select=*&order=tanggal.asc,region.asc,jenis.asc')),
  /** Lacak Pesanan (30_lacak.sql): posisi barang per tahap, dan semua kejadian yang tersambung ke satu dokumen. */
  alurRingkas: () => getData('lacak:alur', () => apiGetAll('v_alur_ringkas', '?select=*&order=urut.asc')),
  lacak: (q: string) => apiRpc<Row[]>('lacak_cari', { p_q: q }),
  /** Peta alur barang (31_peta_alur.sql): titik pabrik / terminal / pelabuhan, titik gudang, arus kirim pabrik 30 hari. */
  titikPeta: () => getData('peta:titik', () => apiGetAll('v_titik_peta', '?select=*')),
  wilayahTitik: () => getData('peta:wilayah', () => apiGetAll('v_wilayah_titik', '?select=*')),
  gudangTitik: () => getData('peta:gudang', () => apiGetAll('v_gudang_titik', '?select=*')),
  logistikHari: () => getData('logistik:hari', () => apiGetAll('v_logistik_hari', '?select=*')),
  vendorRapor: () => getData('logistik:vendor', () => apiGetAll('v_vendor_rapor', '?select=*&order=periode.desc,ton.desc')),
  kirimToko: () => getData('peta:kirimtoko', () => apiGetAll('v_kirim_toko', '?select=*&order=ton.desc')),
  arusKirim: () => getData('peta:arus', () => apiGetAll('v_arus_kirim', '?select=*&order=ton.desc')),
  stockPetaTerakhir: () => getData('peta:stok', async () => {
    const t = await apiGet<Row[]>('v_stock_peta?select=tanggal&order=tanggal.desc&limit=1');
    return t.length ? apiGetAll('v_stock_peta', `?select=*&tanggal=eq.${enc(String(t[0].tanggal).slice(0, 10))}`) : [];
  }),
  /** Stok per gudang ERP + titik peta (29_gudang_peta.sql). */
  stockPeta: (tanggal: string[]) => getData(`stock:peta:${tanggal.join(',')}`, () =>
    apiGetAll('v_stock_peta', `?select=*&tanggal=in.(${tanggal.map(enc).join(',')})&order=dist_code.asc,gudang_kode.asc`)),
  stockTanggal: (tanggal: string[]) => getData(`stock:tgl:${tanggal.join(',')}`, () =>
    apiGetAll('v_stock_semen', `?select=*&tanggal=in.(${tanggal.map(enc).join(',')})&order=urutan.asc,daerah.asc,produk.asc`)),
  /** Ongkos kirim ke toko (ORDB019 + J073): bulan x distributor yang tersedia, perjalanan, dan DO pada filter. */
  /** OS DO toko: DO J073 yang belum dikirim (Qty Remains) + harga sekarang (21_os_do_toko.sql). */
  /** DO non-semen belum dikirim (44_muatan.sql). */
  osDoTokoNon: () => getData('osdotoko:non', () => apiGetAll('v_os_do_toko_non', '?select=*&order=dist_code.asc,do_date.asc')),
  osDoToko: () => getData('osdotoko', () => apiGetAll('v_os_do_toko', '?select=*&order=dist_code.asc,do_date.asc')),
  ongkosInfo: () => getData('ongkos:info', () => apiGetAll('v_ongkos_info', '?select=*&order=periode.desc,dist_code.asc')),
  ongkosTrip: (dists: string[] | null, dari: string, sampai: string) => getData(`ongkos:trip:${dists?.join(',') || '*'}:${dari}:${sampai}`, () =>
    apiGetAll('v_ongkos_trip', `?select=*&periode=gte.${dari}&periode=lte.${sampai}${dists ? `&dist_code=in.(${dists.map(enc).join(',')})` : ''}&order=dist_code.asc,periode.asc,foad.asc`)),
  ongkosDo: (dists: string[] | null, dari: string, sampai: string) => getData(`ongkos:do:${dists?.join(',') || '*'}:${dari}:${sampai}`, () =>
    apiGetAll('v_ongkos_do', `?select=*&periode=gte.${dari}&periode=lte.${sampai}${dists ? `&dist_code=in.(${dists.map(enc).join(',')})` : ''}&order=dist_code.asc,periode.asc,do_no.asc`)),
  /** Libur nasional dari database (37_tahun_berikut.sql); belum ada tabelnya → daftar bawaan saja. */
  hariLibur: () => getData('libur', () => apiGetAll('v_hari_libur', '?select=tanggal').catch(() => [] as Row[])),
  /** Ongkos per kemasan sebenarnya (36_ongkos_kemasan.sql): zak 40 kg / 50 kg per zona & tipe kirim. */
  /** Ongkir dari toko vs bayar truk per perjalanan (49_ongkos_perjalanan.sql). */
  ongkosPerjalanan: (dists: string[] | null, dari: string, sampai: string) => getData(`ongkos:perjalanan:${dists?.join(',') || '*'}:${dari}:${sampai}`, () =>
    apiGetAll('v_ongkos_perjalanan', `?select=*&periode=gte.${dari}&periode=lte.${sampai}${dists ? `&dist_code=in.(${dists.map(enc).join(',')})` : ''}&order=dist_code.asc,periode.asc,foad.asc`)),
  /** Bayar truk per zak sungguhan (50_ongkos_zak.sql): per baris ORDB019 / rekap, zak 40 dan 50 kg sendiri. */
  ongkosZak: (dists: string[] | null, dari: string, sampai: string) => getData(`ongkos:zak:${dists?.join(',') || '*'}:${dari}:${sampai}`, () =>
    apiGetAll('v_ongkos_zak', `?select=*&periode=gte.${dari}&periode=lte.${sampai}${dists ? `&dist_code=in.(${dists.map(enc).join(',')})` : ''}`)),
  /** Halaman Subsidi Ongkosan (dulu Margin ongkir / Ongkosan test): tarif ERP ditimbang zak J073 (51_ongkosan_test.sql, cara Power BI lama). */
  ongkosanTest: () => getData('ongkosan:test', () => apiGetAll('v_ongkosan_test', '?select=*')),
  /** DO + produk franco yang ongkir di DO (termasuk handling) beda dengan tarif ERP (51_ongkosan_test.sql). */
  ongkirSelisihDo: () => getData('ongkir:selisih', () => apiGetAll('v_ongkir_selisih_do', '?select=*')),
  ongkosKemasan: (dists: string[] | null, dari: string, sampai: string) => getData(`ongkos:kemasan:${dists?.join(',') || '*'}:${dari}:${sampai}`, () =>
    apiGetAll('v_ongkos_kemasan', `?select=*&periode=gte.${dari}&periode=lte.${sampai}${dists ? `&dist_code=in.(${dists.map(enc).join(',')})` : ''}&order=dist_code.asc,kemasan_kg.asc`)),
  /** Muatan truk semen + non-semen, biaya bagian semen (44_muatan.sql). */
  muatanBulanan: (dari: string, sampai: string) => getData(`muatan:${dari}:${sampai}`, () =>
    apiGetAll('v_muatan_bulanan', `?select=*&periode=gte.${dari}&periode=lte.${sampai}&order=dist_code.asc,periode.asc`)),
  /** Rekap DO Harian admin BNN + status TIRO / PO ERP (42_rekap_do.sql). */
  rekapDo: (tahun: number) => getData(`rekapdo:${tahun}`, () => apiGetAll('v_rekap_do', `?select=*&tahun=eq.${tahun}&order=tgl_do.desc,baris.desc`)),
  /** Angkutan per lokasi (39_rencana_kirim.sql): per dist x bulan x kecamatan x zona x transporter. */
  angkutLokasi: (dari: string, sampai: string) => getData(`angkut:lokasi:${dari}:${sampai}`, () =>
    apiGetAll('v_angkut_lokasi', `?select=*&periode=gte.${dari}&periode=lte.${sampai}&order=dist_code.asc,periode.asc`)),
  /** Efektivitas Ongkos & Promo (25_efektivitas.sql): per bulan dari..sampai (tanggal 1 bulan). */
  ongkosZona: (dari: string, sampai: string) => getData(`efek:zona:${dari}:${sampai}`, () =>
    apiGetAll('v_ongkos_zona', `?select=*&periode=gte.${dari}&periode=lte.${sampai}&order=dist_code.asc,periode.asc,zona.asc`)),
  isiTruk: (dari: string, sampai: string) => getData(`efek:isi:${dari}:${sampai}`, () =>
    apiGetAll('v_isi_truk', `?select=*&periode=gte.${dari}&periode=lte.${sampai}&order=dist_code.asc,periode.asc`)),
  promoBulanan: (dari: string, sampai: string) => getData(`efek:promo:${dari}:${sampai}`, () =>
    apiGetAll('v_promo_bulanan', `?select=*&periode=gte.${dari}&periode=lte.${sampai}&order=dist_code.asc,periode.asc`)),
  promoEfek: () => getData('efek:promo-efek', () => apiGetAll('v_promo_efek', '?select=*&order=dist_code.asc,promo.asc')),
  /** Daftar order outstanding sesuai filter. limit = null: semua (untuk unduhan). */
  outstandingList: (f: { regions?: string[]; distributor?: string[]; semen?: string[]; status: string[]; dari?: string; sampai?: string }, limit: number | null) => {
    const q = [`status=in.(${f.status.map(enc).join(',')})`];
    if (f.regions) q.push(`region=in.(${f.regions.map(enc).join(',') || '-'})`);
    if (f.distributor?.length) q.push(`distributor=in.(${f.distributor.map(enc).join(',')})`);
    if (f.semen?.length) q.push(`semen=in.(${f.semen.map(enc).join(',')})`);
    if (f.dari) q.push(`tanggal_order=gte.${enc(f.dari)}`);
    if (f.sampai) q.push(`tanggal_order=lte.${enc(f.sampai)}`);
    const qs = `?select=*&${q.join('&')}&order=tanggal_order.asc,distributor.asc,order_no.asc,produk.asc`;
    // v_outstanding_do_harga (18_harga_loco.sql) = v_outstanding_do + harga Loco Net; belum dibuat -> tanpa harga
    const ambil = (v: string) => (limit == null ? apiGetAll(v, qs) : apiGet<Row[]>(`${v}${qs}&limit=${limit}`));
    return ambil('v_outstanding_do_harga').catch(() => ambil('v_outstanding_do'));
  },
  /** Harga Loco Net yang tersimpan per distributor x produk. */
  /** Riwayat harga ERP: Loco gudang + harga kirim per zona (24_harga_produk.sql). */
  hargaProduk: () => getData('harga:produk', () => apiGetAll('v_harga_produk', '?select=*&order=dist_code.asc,product_code.asc,berlaku_dari.asc')),
  hargaInfo: () => getData('harga:info', () => apiGetAll('v_harga_loco_info', '?select=*&order=dist_code.asc,product_code.asc')),
  sellinInfo: () => getData<Row | null>('sellin:info', async () => (await apiGet<Row[]>('v_sellin_bnn_info?select=*'))[0] || null),
  transaksiDetail: (date: string, distCode?: string | null, productCodes?: string[] | null) => {
    const distFilter = distCode && distCode !== 'all' ? `&dist_code=eq.${enc(distCode)}` : '';
    const prodFilter = productCodes && productCodes.length ? `&product_code=in.(${productCodes.join(',')})` : '';
    return apiGetAll('v_transaksi_detail', `?select=*&do_date=eq.${date}${distFilter}${prodFilter}&order=do_no.asc`);
  },
  /** Transaksi satu salesman, satu tahun penuh. */
  transaksiDetailBySalesmanYear: (salesmanCode: string, year: number) =>
    apiGetAll('v_transaksi_detail', `?select=*&salesman_code=eq.${enc(salesmanCode)}&do_date=gte.${year}-01-01&do_date=lt.${year + 1}-01-01&order=do_date.asc,do_no.asc`),
  tokoPegangan: (salesmanCode: string, month: number) =>
    apiGetAll('v_toko_pegangan_sales', `?select=*&salesman_code=eq.${enc(salesmanCode)}&month=eq.${month}&order=omset.desc`),
  /** Kesegaran tiap sumber data (transaksi, sell in harian, sell out & sell in bulanan). */
  dataStatus: () => getData('dataStatus', () => apiGet<Row[]>('v_data_status?select=*')),
  statusSync: () => getData<Row | null>('statusSync', async () => (await apiGet<Row[]>('status_sync?select=*&id=eq.1'))[0] || null),
  dataFreshness: () => getData<Row>('dataFreshness', () => apiGet<Row>('data-freshness')),
  storeInfo: async (custCode: string) => (await apiGet<Row[]>(`toko?select=*&cust_code=eq.${enc(custCode)}`))[0] || null,
  /** Rekap bulanan toko. Dihitung dari transaksi (bukan RPC dashboard_store_year) supaya kode induk ikut terbaca. */
  storeYear: async (custCode: string, year: number) => {
    const rows = await trxToko(custCode, `&do_date=gte.${year}-01-01&do_date=lt.${year + 1}-01-01&limit=10000`);
    const per = new Map<number, { month: number; total_qty: number; net_amount: number; dos: Set<string>; aktif: number; sub: boolean }>();
    for (const r of rows) {
      const m = Number(String(r.do_date ?? '').slice(5, 7)); if (!m) continue;
      const x = per.get(m) || { month: m, total_qty: 0, net_amount: 0, dos: new Set<string>(), aktif: 0, sub: true };
      x.total_qty += Number(r.tonase) || 0; x.net_amount += Number(r.net_amount) || 0; x.dos.add(String(r.do_no));
      if (!r.is_subdist) { x.aktif += Number(r.net_amount) || 0; x.sub = false; }
      per.set(m, x);
    }
    return [...per.values()].sort((a, b) => a.month - b.month).map(x => ({
      month: x.month, total_qty: x.total_qty, net_amount: x.net_amount, num_do: x.dos.size, is_active: x.aktif >= 200000, is_subdist: x.sub,
    })) as Row[];
  },
  storeRecentTx: async (custCode: string, limit = 50) =>
    (await trxToko(custCode, `&order=do_date.desc,do_no.desc&limit=${limit}`))
      .sort((a, b) => String(b.do_date).localeCompare(String(a.do_date)) || String(b.do_no).localeCompare(String(a.do_no))).slice(0, limit),
};
export { apiCount };

/* ---------- Target per tahun -> bentuk baris lama (kolom bertahun) untuk tahun Y ---------- */
type TargetMetric = { from: string; tahun: number; as: string };
/** Gabungkan target tahun Y dan realisasi pembanding tahun Y-1 jadi satu baris per kunci x bulan.
 *  keys = kolom pengenal (mis. region, sub_region, tipe); metrics = kolom nilai yang diambil dari tahun tertentu. */
function pivotTargets(rows: Row[], keys: [string, string][], metrics: TargetMetric[]) {
  const out = new Map<string, Row>();
  rows.forEach(r => {
    const tahun = Number(r.tahun);
    const used = metrics.filter(mt => mt.tahun === tahun && r[mt.from] != null);
    if (!used.length) return;
    const k = keys.map(([src]) => String(r[src] ?? '')).join('|') + '|' + r.bulan;
    let o = out.get(k);
    if (!o) {
      o = { month_num: Number(r.bulan) };
      keys.forEach(([src, dst]) => { o![dst] = r[src]; });
      metrics.forEach(mt => { o![mt.as] = 0; });
      out.set(k, o);
    }
    used.forEach(mt => { o![mt.as] = Number(o![mt.as] || 0) + Number(r[mt.from] || 0); });
  });
  return [...out.values()];
}
/** Sell In: kolom lama v_delivery_ext (target_Y, realisasi_P). */
export const sellInTargetsFor = (rows: Row[], Y: number) => pivotTargets(rows,
  [['region', 'region'], ['sub_region', 'sub_region'], ['tipe', 'type_cement']],
  [{ from: 'target', tahun: Y, as: `target_${Y}` }, { from: 'realisasi', tahun: Y - 1, as: `realisasi_${Y - 1}` }]);
/** Sell Out: kolom lama v_cement_targets_ext (target_do_Y, do_P, target_ta_Y). */
export const sellOutTargetsFor = (rows: Row[], Y: number) => pivotTargets(rows,
  [['region', 'region'], ['distributor', 'distributor'], ['tipe', 'type_cement']],
  [{ from: 'target_ton', tahun: Y, as: `target_do_${Y}` }, { from: 'realisasi_ton', tahun: Y - 1, as: `do_${Y - 1}` },
   { from: 'target_ta', tahun: Y, as: `target_ta_${Y}` }]);

/** Tahun & bulan data terakhir dari v_monthly_totals (bukan angka tetap), cadangan: bulan ini. */
export function latestPeriod(monthly: Row[]) {
  let best = 0;
  monthly.forEach(r => { const k = Number(r.year) * 100 + Number(r.month); if (k > best && Number(r.total_qty || r.num_do || 0) > 0) best = k; });
  if (!best) { const d = new Date(); return { year: d.getFullYear(), month: d.getMonth() + 1 }; }
  return { year: Math.floor(best / 100), month: best % 100 };
}

