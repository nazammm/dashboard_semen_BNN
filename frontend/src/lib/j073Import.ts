/* ============================================================================
   Import J073 (transaksi warehouse per distributor) untuk Sell Out BNN dan Ongkos Kirim.
   Yang dipakai hanya Product Category SEMEN / WHITE CEMENT. Cust group selain RETAIL (proyek) ikut
   disimpan untuk Ongkos Kirim; Sell Out BNN hanya membaca RETAIL.
   Kolom pengiriman (Delivery Type, Zone Pengiriman, Delivery Price, ...) dipakai halaman Ongkos Kirim
   dan boleh tidak ada (file lama).
   Pembagian ke baris Sell Out BNN (INSA, INSA-E, INSA - ACEH, PKB, Dumai-PKB, Dumai-Patent)
   dilakukan di database (sementrack.sellout_j073_aturan), bukan di sini.
   Murni (tanpa DOM) supaya bisa jalan di Web Worker dan diuji di Node.
   Urutan kolom yang dikirim = urutan argumen sementrack.sellout_j073_simpan
   (indeks 19 = cust group, 20 = Product Price per zak, 21 = Qty Remains, 22-41 = kolom lengkap untuk transaksi).
============================================================================ */
import { DateOrderDetector, isAmbiguousDate, kgPerZak, normHeader, toISODate, toNumber, type DateOrder, type DateOrderInfo, type RowCollector } from './sellin';

const COLS = [
  { key: 'dist_code', header: 'Distributor Code', required: true },
  { key: 'do_date', header: 'DO Date', required: true },
  { key: 'do_no', header: 'No. DO', alias: ['DO No.'], required: true },
  { key: 'customer_code', header: 'Customer Code', required: true },
  { key: 'customer_name', header: 'Customer Name' },
  { key: 'product_code', header: 'Product Code', required: true },
  { key: 'product_name', header: 'Product Name' },
  { key: 'order_qty', header: 'Order Qty', required: true },
  { key: 'net_amount', header: 'Net Amount', alias: ['tdNetAmount'], required: true },
  { key: 'warehouse', header: 'Warehouse', required: true },
  // pengiriman (opsional): harga per unit (zak)
  { key: 'delivery_type', header: 'Delivery Type', alias: ['tdDeliveryType'] },
  { key: 'zona_kirim', header: 'Zone Pengiriman', alias: ['Zona Pengiriman', 'tdZonePengiriman'] },
  { key: 'harga_kirim', header: 'Delivery Price', alias: ['tdDeliveryPrice'] },
  { key: 'diskon_kirim', header: 'Delivery Discount Price', alias: ['tdDeliveryDiscountPrice'] },
  { key: 'tambah_kirim', header: 'Delivery Add Price', alias: ['tdDeliveryAddPrice'] },
  { key: 'handling', header: 'Handling Cost', alias: ['tdHandlingCost'] },
  { key: 'qty_kirim', header: 'Qty Delivery', alias: ['tdQtyDelivery'] },
  { key: 'kecamatan', header: 'kecamatan' },
  { key: 'kabupaten', header: 'kabupaten' },
  { key: 'cust_group', header: 'Cust Group', required: true },
  // harga per zak di DO (Product Price), sudah termasuk ongkir untuk DO kirim; opsional (file lama)
  { key: 'harga_produk', header: 'Product Price', alias: ['tdProductPrice'] },
  { key: 'qty_sisa', header: 'Qty Remains', alias: ['tdQtyRemains'] },   // DO yang belum dikirim (OS DO toko)
  // hanya untuk saringan, tidak dikirim
  { key: 'category', header: 'Product Category', required: true },
  { key: 'dist_name', header: 'Distributor Name' },
  // indeks 22-41: kolom J073 lengkap untuk transaksi (pengganti J028: bonus, promo, salesman, ...); opsional (file lama)
  { key: 'product_qty', header: 'Product Qty' },
  { key: 'bonus_qty', header: 'Bonus Qty' },
  { key: 'salesman_code', header: 'Salesman Code' },
  { key: 'salesman_name', header: 'Salesman Name' },
  { key: 'do_status', header: 'DO Status' },
  { key: 'payment', header: 'Payment' },
  { key: 'mss_no_order', header: 'No. Order MSS' },
  { key: 'tiro_no_order', header: 'No. Order TIRO' },
  { key: 'customer_tiro_code', header: 'Customer TIRO Code' },
  { key: 'parent_code', header: 'Parent Code' },
  { key: 'parent_name', header: 'Parent Name' },
  { key: 'promo_id', header: 'Promo ID' },
  { key: 'bonus_amount', header: 'Bonus Amount' },
  { key: 'discount_amount', header: 'Discount Amount' },
  { key: 'cash_back_amount', header: 'Cash Back Amount' },
  { key: 'promo_amount', header: 'Promo Amount' },
  { key: 'sales_tim', header: 'salesTim', alias: ['Sales Tim'] },
  { key: 'pelunasan_hari', header: 'Pelunasan (hari)' },
  { key: 'destination', header: 'Destination Toko' },
] as const;
type Key = (typeof COLS)[number]['key'];
const KIRIM: Key[] = ['delivery_type', 'zona_kirim', 'harga_kirim', 'diskon_kirim', 'tambah_kirim', 'handling', 'qty_kirim', 'kecamatan', 'kabupaten'];
const ANGKA_KIRIM = new Set<Key>(['harga_kirim', 'diskon_kirim', 'tambah_kirim', 'handling', 'qty_kirim']);

export const J073_CATEGORIES = ['SEMEN', 'WHITE CEMENT'];
/** Kolom lengkap (indeks 22-41 baris yang dikirim): teks atau angka. dist_name ikut di akhir. */
const LENGKAP: Key[] = ['product_qty', 'bonus_qty', 'salesman_code', 'salesman_name', 'do_status', 'payment', 'mss_no_order', 'tiro_no_order',
  'customer_tiro_code', 'parent_code', 'parent_name', 'promo_id', 'bonus_amount', 'discount_amount', 'cash_back_amount', 'promo_amount',
  'sales_tim', 'pelunasan_hari', 'destination', 'dist_name'];
const ANGKA_LENGKAP = new Set<Key>(['product_qty', 'bonus_qty', 'bonus_amount', 'discount_amount', 'cash_back_amount', 'promo_amount', 'pelunasan_hari']);
export type J073Row = (string | number | null)[];
export interface J073Group { dist: string; gudang: string; rows: number; ton: number }
export interface J073Stats {
  rowsRead: number;
  rowsUsed: number;
  skippedProduk: number;      // bukan semen / white cement
  proyek: number;             // cust group selain RETAIL: disimpan untuk Ongkos Kirim, tidak masuk Sell Out
  kolomKirim: boolean;        // file punya kolom pengiriman (Delivery Type / Delivery Price)
  invalid: number;
  issues: { row: number; reason: string }[];
  dateFrom: string | null;
  dateTo: string | null;
  ton: number;
  distNames: Record<string, string>;
  groups: J073Group[];                                   // per distributor x gudang
  byMonth: Record<string, { ton: number; rows: number }>;
  dateOrder?: DateOrderInfo;
}
/** Baris non-semen (barang lain di DO yang sama): untuk muatan truk & rencana kirim, tidak masuk penjualan semen.
 *  [dist, tgl, do_no, customer_code, customer_name, product_code, product_name, category, order_qty, qty_sisa, warehouse, zona_kirim, delivery_type, cust_group] */
export type J073NonRow = (string | number | null)[];
export interface J073ParseResult { ok: boolean; error?: string; missing?: string[]; rows: J073Row[]; non?: J073NonRow[]; stats: J073Stats }

const up = (v: unknown) => String(v ?? '').trim().toUpperCase();
/** Kode di sel angka (4094, 107, 2517332) → teks tanpa ".0". */
const code = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? String(v) : String(v ?? '').trim());
/** Tonase sama dengan database: zak × berat dari nama produk (PCC@50KG = 50 kg, lainnya 40 kg). */
export const j073Ton = (qty: number, productName: unknown) => qty * kgPerZak(productName) / 1000;

export class J073Collector implements RowCollector<J073ParseResult> {
  rows: J073Row[] = [];
  non: J073NonRow[] = [];
  private nonRaw: unknown[] = [];
  stats: J073Stats = { rowsRead: 0, rowsUsed: 0, skippedProduk: 0, proyek: 0, kolomKirim: false, invalid: 0, issues: [], dateFrom: null, dateTo: null, ton: 0, distNames: {}, groups: [], byMonth: {} };
  private cols: number[] = [];
  private missing: string[] = [];
  private ready = false;
  private tons: number[] = [];
  private dates = new DateOrderDetector();
  private recheck: [number, string][] = [];
  angkaErp = false;
  constructor(private order?: DateOrder | null) {}
  /** Angka sel: TXT mentah ERP memakai titik desimal ("100.000" = 100); file Excel/CSV memakai toNumber biasa. */
  private angka(v: unknown) {
    const s = String(v ?? '').trim();
    if (this.angkaErp) return s === '' || s === '-' ? null : /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : toNumber(s);
    return toNumber(v);
  }

  header(cells: unknown[]) {
    const idx = new Map<string, number>();
    cells.forEach((h, i) => { const k = normHeader(h); if (k && !idx.has(k)) idx.set(k, i); });
    this.cols = COLS.map(c => [c.header, ...('alias' in c ? c.alias : [])].map(h => idx.get(normHeader(h))).find(i => i != null) ?? -1);
    this.missing = COLS.filter((c, i) => 'required' in c && c.required && this.cols[i] < 0).map(c => c.header);
    this.ready = this.missing.length === 0;
    const at = (k: Key) => this.cols[COLS.findIndex(c => c.key === k)];
    this.stats.kolomKirim = at('delivery_type') >= 0 && at('harga_kirim') >= 0;
    return this.ready;
  }

  private bad(row: number, reason: string) {
    this.stats.invalid++;
    if (this.stats.issues.length < 20) this.stats.issues.push({ row, reason });
  }

  push(cells: unknown[], rowNumber: number) {
    if (!this.ready) return;
    const get = (k: Key) => { const i = this.cols[COLS.findIndex(c => c.key === k)]; return i >= 0 ? cells[i] : null; };
    if (get('dist_code') == null && get('do_no') == null && get('product_code') == null) return;   // baris kosong
    const st = this.stats;
    st.rowsRead++;
    if (!J073_CATEGORIES.includes(up(get('category')))) {
      st.skippedProduk++;
      // non-semen disimpan terpisah (muatan truk / rencana kirim); baris rusak dilewati diam-diam
      const tg = toISODate(get('do_date')), q = this.angka(get('order_qty')), qs = get('qty_sisa');
      if (tg && code(get('dist_code')) && code(get('do_no')) && up(get('product_code')) && q != null) {
        this.dates.note(get('do_date'));
        this.nonRaw.push(get('do_date'));
        this.non.push([code(get('dist_code')), tg, code(get('do_no')), this.angkaErp ? code(get('customer_code')).replace(/^0+(?=\d)/, '') : code(get('customer_code')),
          String(get('customer_name') ?? '').trim() || null, up(get('product_code')), String(get('product_name') ?? '').trim() || null, up(get('category')) || null,
          q, qs == null || ['', '-'].includes(String(qs).trim()) ? null : this.angka(qs), up(get('warehouse')) || null,
          String(get('zona_kirim') ?? '').trim() || null, String(get('delivery_type') ?? '').trim() || null, up(get('cust_group')) || null]);
      }
      return;
    }
    const grup = up(get('cust_group'));

    const rawDate = get('do_date');
    this.dates.note(rawDate);
    const tgl = toISODate(rawDate);
    const qty = this.angka(get('order_qty'));
    const net = get('net_amount') == null || ['', '-'].includes(String(get('net_amount')).trim()) ? 0 : this.angka(get('net_amount'));
    const dist = code(get('dist_code')), doNo = code(get('do_no')), cust = this.angkaErp ? code(get('customer_code')).replace(/^0+(?=\d)/, '') : code(get('customer_code')), prod = up(get('product_code'));
    let reason = '';
    if (!dist) reason = 'Distributor Code kosong';
    else if (!tgl) reason = `DO Date tidak terbaca ("${String(rawDate ?? '')}")`;
    else if (!doNo) reason = 'No. DO kosong';
    else if (!cust) reason = 'Customer Code kosong';
    else if (!prod) reason = 'Product Code kosong';
    else if (qty == null) reason = `Order Qty bukan angka ("${String(get('order_qty') ?? '')}")`;
    else if (net == null) reason = `Net Amount bukan angka ("${String(get('net_amount') ?? '')}")`;
    if (reason) { this.bad(rowNumber, reason); return; }

    if (isAmbiguousDate(rawDate)) this.recheck.push([this.rows.length, String(rawDate)]);
    const name = String(get('product_name') ?? '').trim();
    const out: J073Row = [dist, tgl, doNo, cust, String(get('customer_name') ?? '').trim() || null, prod, name || null, qty, net, up(get('warehouse')) || null];
    for (const k of KIRIM) {
      const v = get(k);
      out.push(ANGKA_KIRIM.has(k) ? (v == null || ['', '-'].includes(String(v).trim()) ? null : this.angka(v)) : String(v ?? '').trim() || null);
    }
    out.push(grup || null);
    const hp = get('harga_produk');
    out.push(hp == null || ['', '-'].includes(String(hp).trim()) ? null : this.angka(hp));
    const qs = get('qty_sisa');
    out.push(qs == null || ['', '-'].includes(String(qs).trim()) ? null : this.angka(qs));
    for (const k of LENGKAP) {
      const v = get(k);
      const kosong = v == null || ['', '-'].includes(String(v).trim());
      out.push(kosong ? null : ANGKA_LENGKAP.has(k) ? this.angka(v) : String(v).trim());
    }
    if (grup !== 'RETAIL') st.proyek++;
    this.rows.push(out);
    this.tons.push(j073Ton(qty!, name));
    st.rowsUsed++;
    if (!(dist in st.distNames) && get('dist_name')) st.distNames[dist] = String(get('dist_name')).trim();
  }

  result(): J073ParseResult {
    if (this.missing.length) return { ok: false, error: 'Kolom wajib tidak ditemukan di baris judul.', missing: this.missing, rows: [], stats: this.stats };
    if (!this.cols.length) return { ok: false, error: 'Baris judul tidak ditemukan.', rows: [], stats: this.stats };
    const st = this.stats, info = st.dateOrder = this.dates.decide(this.order);
    if (info.used === 'mdy') {
      for (const [r, raw] of this.recheck) this.rows[r][1] = toISODate(raw, 'mdy');
      this.nonRaw.forEach((raw, i) => { if (isAmbiguousDate(raw)) this.non[i][1] = toISODate(raw, 'mdy'); });
    }
    const g = new Map<string, J073Group>();
    st.ton = 0; st.byMonth = {};
    this.rows.forEach((row, i) => {
      const tgl = String(row[1]), ton = this.tons[i];
      if (!st.dateFrom || tgl < st.dateFrom) st.dateFrom = tgl;
      if (!st.dateTo || tgl > st.dateTo) st.dateTo = tgl;
      const bm = st.byMonth[tgl.slice(0, 7)] || (st.byMonth[tgl.slice(0, 7)] = { ton: 0, rows: 0 });
      bm.ton += ton; bm.rows++;
      st.ton += ton;
      const k = `${row[0]}|${row[9] ?? ''}`;
      const x = g.get(k) || { dist: String(row[0]), gudang: String(row[9] ?? '–'), rows: 0, ton: 0 };
      x.rows++; x.ton += ton; g.set(k, x);
    });
    st.groups = [...g.values()].sort((a, b) => a.dist.localeCompare(b.dist) || b.ton - a.ton);
    return { ok: true, rows: this.rows, non: this.non, stats: st };
  }
}
