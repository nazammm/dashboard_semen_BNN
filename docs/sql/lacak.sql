-- PG twin dari docs/mssql/30_lacak.sql
CREATE INDEX IF NOT EXISTS sellin_bnn_order_idx ON sementrack.sellin_bnn (order_no text_pattern_ops);
CREATE INDEX IF NOT EXISTS sellin_bnn_sdo_idx ON sementrack.sellin_bnn (sdo);
CREATE INDEX IF NOT EXISTS sellin_bnn_truk_idx ON sementrack.sellin_bnn (nomor_truk);
CREATE INDEX IF NOT EXISTS sellin_po_order_idx ON sementrack.sellin_po (order_no text_pattern_ops);
CREATE INDEX IF NOT EXISTS kapal_po_po_idx ON sementrack.kapal_po (po_code);
CREATE INDEX IF NOT EXISTS kapal_po_sch_idx ON sementrack.kapal_po (schedule_code);
CREATE INDEX IF NOT EXISTS sellout_j073_do_idx ON sementrack.sellout_j073 (do_no);
CREATE INDEX IF NOT EXISTS sellout_j073_cust_idx ON sementrack.sellout_j073 (customer_code, do_date);
CREATE INDEX IF NOT EXISTS logistik_kirim_do_idx ON sementrack.logistik_kirim (do_no);
CREATE INDEX IF NOT EXISTS logistik_kirim_sj_idx ON sementrack.logistik_kirim (sj_no);
CREATE INDEX IF NOT EXISTS logistik_kirim_plat_idx ON sementrack.logistik_kirim (plat, kirim_date);
CREATE INDEX IF NOT EXISTS ongkos_kirim_do_idx ON sementrack.ongkos_kirim (do_no);

CREATE OR REPLACE VIEW sementrack.v_alur_ringkas AS
SELECT 1 AS urut, 'pesan'::text AS tahap, o.jalur::text AS rincian, SUM(o.ton) AS ton, SUM(o.orders)::bigint AS jumlah,
       SUM(CASE WHEN o.estimasi_kirim < o.posisi THEN o.ton ELSE 0 END) AS ton_lewat, MAX(o.posisi) AS tanggal
FROM sementrack.v_outstanding_do_ringkas o GROUP BY o.jalur
UNION ALL
SELECT 2, 'kirim_pabrik', d.tipe_pesanan, SUM(d.ton), SUM(d.pengiriman)::bigint, 0, MAX(d.tanggal)
FROM sementrack.v_sellin_bnn_daily d
WHERE d.tanggal >= (SELECT date_trunc('month', MAX(x.tanggal))::date FROM sementrack.v_sellin_bnn_daily x)
GROUP BY d.tipe_pesanan
UNION ALL
SELECT 3, 'kapal', k.tahap, SUM(k.ton_os), COUNT(*),
       SUM(CASE WHEN k.tahap = 'd_berlayar' AND k.perkiraan_tiba < CURRENT_DATE THEN k.ton_os ELSE 0 END),
       MAX(COALESCE(k.tiba, k.berangkat, k.sandar, k.est_muat))
FROM sementrack.v_kapal k WHERE k.tahap IN ('b_terjadwal', 'c_muat', 'd_berlayar', 'e_bongkar') GROUP BY k.tahap
UNION ALL
SELECT 4, 'stok', s.jenis, SUM(s.ton), COUNT(DISTINCT s.region), 0, MAX(s.tanggal)
FROM sementrack.v_stock_harian s WHERE s.tanggal = (SELECT MAX(tanggal) FROM sementrack.v_stock_harian) GROUP BY s.jenis
UNION ALL
SELECT 5, 'do_toko', '', SUM(t.ton_sisa), COUNT(DISTINCT t.dist_code || '|' || t.do_no),
       SUM(CASE WHEN t.umur_hari > 7 THEN t.ton_sisa ELSE 0 END), MAX(t.data_per)
FROM sementrack.v_os_do_toko t
UNION ALL
SELECT 6, 'jual_toko', m.sumber, SUM(m.ton), COUNT(DISTINCT m.peta_id), 0, MAX(make_date(m.tahun, m.bulan, 1))
FROM sementrack.v_sellout_bnn_monthly m
WHERE m.tahun * 100 + m.bulan = (SELECT MAX(x.tahun * 100 + x.bulan) FROM sementrack.v_sellout_bnn_monthly x WHERE x.ton > 0)
GROUP BY m.sumber;

DROP FUNCTION IF EXISTS sementrack.lacak_cari(text, text[]);
CREATE FUNCTION sementrack.lacak_cari(p_q text, p_dist_code text[] DEFAULT NULL)
RETURNS TABLE (urut int, tahap text, tanggal date, dokumen text, induk text, dist_code text, pihak text, dari text, ke text,
               ton numeric, status text, ket text, ton2 numeric, tgl2 date)
LANGUAGE plpgsql STABLE AS $$
DECLARE
  q text := upper(btrim(coalesce(p_q, '')));
  pl text := replace(upper(btrim(coalesce(p_q, ''))), ' ', '');
  ord text[]; jad text[]; dos text[];
  semua boolean := coalesce(cardinality(p_dist_code), 0) = 0;
BEGIN
  IF length(q) < 4 THEN RETURN; END IF;
  SELECT array_agg(DISTINCT split_part(b.order_no, ' - ', 1)) INTO ord FROM (
    SELECT x.order_no FROM sementrack.sellin_bnn x WHERE x.order_no LIKE q || '%' OR x.sdo = q OR replace(upper(x.nomor_truk), ' ', '') = pl LIMIT 200) b;
  ord := coalesce(ord, '{}') || coalesce((SELECT array_agg(DISTINCT split_part(x.order_no, ' - ', 1)) FROM sementrack.sellin_po x WHERE x.order_no LIKE q || '%'), '{}');
  SELECT array_agg(DISTINCT y.s) INTO jad FROM (
    SELECT x.schedule_code s FROM sementrack.kapal_po x WHERE x.schedule_code IS NOT NULL AND (x.po_code = q OR x.schedule_code = q OR upper(x.kapal) LIKE q || '%')
    UNION SELECT x.schedule_code FROM sementrack.kapal_voyage x WHERE x.schedule_code IS NOT NULL AND (x.voyage_code = q OR x.schedule_code = q OR upper(x.kapal) LIKE q || '%')
    UNION SELECT x.schedule_code FROM sementrack.kapal_jadwal x WHERE x.schedule_code = q OR upper(x.kapal) LIKE q || '%') y;
  jad := coalesce(jad, '{}');
  SELECT array_agg(DISTINCT y.k) INTO dos FROM (
    SELECT x.dist_code || '|' || x.do_no k FROM sementrack.sellout_j073 x WHERE x.do_no = q OR (x.customer_code = q AND x.do_date >= CURRENT_DATE - 90)
    UNION SELECT x.dist_code || '|' || x.do_no FROM sementrack.logistik_kirim x
      WHERE x.do_no IS NOT NULL AND (x.do_no = q OR x.sj_no = q OR (replace(upper(x.plat), ' ', '') = pl AND x.kirim_date >= CURRENT_DATE - 60))) y;
  dos := coalesce(dos, '{}');

  RETURN QUERY
  SELECT * FROM (
    SELECT 1, 'pesan'::text, o.tanggal_order, o.order_no::text, NULL::text, split_part(o.distributor, ' - ', 1), o.nama_tujuan::text,
           o.asal_pengiriman::text, o.nama_tujuan::text, o.order_ton::numeric, o.status::text,
           'estimasi kirim ' || coalesce(o.estimasi_kirim::text, '-') || ' · belum terkirim ' || to_char(o.sisa_ton, 'FM999G990D0') || ' ton · ' || coalesce(o.jalur, ''),
           o.sisa_ton::numeric, o.estimasi_kirim
    FROM sementrack.v_outstanding_do o WHERE split_part(o.order_no, ' - ', 1) = ANY(ord)
    UNION ALL
    SELECT 2, 'kirim_pabrik', b.tanggal, b.sdo, b.order_no, split_part(b.distributor, ' - ', 1), b.nomor_truk, b.asal_pengiriman,
           b.nama_tujuan || coalesce(', ' || b.kota_tujuan, ''), b.ton, b.status_order,
           'order ' || b.tanggal_order || ' · ' || coalesce(b.tipe_pesanan, '') || ' · ' || coalesce(b.tipe_produk, ''),
           NULL::numeric, NULL::date
    FROM sementrack.sellin_bnn b WHERE split_part(b.order_no, ' - ', 1) = ANY(ord)
    UNION ALL
    SELECT 3, 'po', p.po_date, p.po_code, p.schedule_code, p.dist_code, p.kapal, p.principal, NULL, p.ton, p.status,
           p.product_name || ' · diterima gudang ' || to_char(p.ton_grr, 'FM999G990D0') || ' ton · belum ' || to_char(p.ton_os, 'FM999G990D0') || ' ton',
           p.ton_grr, NULL
    FROM sementrack.kapal_po p WHERE p.po_code = q OR p.schedule_code = ANY(jad)
    UNION ALL
    SELECT 4, 'jadwal', j.est_muat, j.schedule_code, NULL, j.dist_code, j.kapal, j.port_asal, j.port_tujuan, NULL, j.status,
           'rencana muat ' || coalesce(j.est_muat::text, '-') || ' · berangkat ' || coalesce(j.est_berangkat::text, '-') || ' · tiba ' || coalesce(j.est_tiba::text, '-'),
           NULL, j.est_tiba
    FROM sementrack.kapal_jadwal j WHERE j.schedule_code = ANY(jad)
    UNION ALL
    SELECT 5, e.tahap, e.tgl, v.voyage_code, v.schedule_code, v.dist_code, v.kapal, v.port_asal, v.port_tujuan, NULL, e.nama, v.muatan,
           NULL, NULL
    FROM sementrack.kapal_voyage v
    CROSS JOIN LATERAL (VALUES ('muat', v.sandar, 'Sandar / mulai muat'), ('berlayar', v.berangkat, 'Berangkat'),
                               ('tiba', v.tiba, 'Tiba di pelabuhan tujuan'), ('bongkar', v.selesai_bongkar, 'Selesai bongkar'),
                               ('selesai', v.selesai, 'Voyage selesai')) e (tahap, tgl, nama)
    WHERE e.tgl IS NOT NULL AND (v.voyage_code = q OR v.schedule_code = ANY(jad))
    UNION ALL
    SELECT 6, 'do_toko', j.do_date, j.do_no, NULL, j.dist_code, j.customer_name, j.warehouse,
           coalesce(j.kecamatan, '') || coalesce(', ' || j.kabupaten, ''), coalesce(sementrack.j073_ton(j.product_code, j.product_name, j.order_qty), 0),
           CASE WHEN coalesce(j.qty_sisa, 0) > 0 THEN 'Belum terkirim semua' ELSE 'Terkirim' END,
           j.product_name || ' · ' || j.order_qty || ' zak' || CASE WHEN coalesce(j.qty_sisa, 0) > 0 THEN ' · sisa ' || j.qty_sisa ELSE '' END || ' · ' || coalesce(j.delivery_type, ''),
           coalesce(sementrack.j073_ton(j.product_code, j.product_name, j.qty_sisa), 0), NULL
    FROM sementrack.sellout_j073 j WHERE (j.dist_code || '|' || j.do_no) = ANY(dos)
    UNION ALL
    SELECT 7, 'kirim_toko', coalesce(l.kirim_date, l.do_date), l.sj_no, l.do_no, l.dist_code, l.plat || coalesce(' · ' || l.transporter, ''),
           l.gudang_asal, l.cust_name, coalesce(nullif(l.ton, 0), l.berat_ton), l.status_sj,
           coalesce(l.product_name, '') || coalesce(' · diterima toko ' || l.terima_toko, '') || coalesce(' · ' || l.tipe_truk, ''),
           NULL, l.terima_toko
    FROM sementrack.logistik_kirim l WHERE (l.dist_code || '|' || l.do_no) = ANY(dos)
    UNION ALL
    SELECT 8, 'ongkos', o.kirim_date, o.do_no, NULL, o.dist_code, o.truk || ' · ' || o.transporter, o.asal, o.tujuan, o.ton, o.kategori,
           'ongkos Rp' || to_char(o.total, 'FM999G999G999G990') || ' · ' || coalesce(o.zona, ''),
           o.total, NULL
    FROM sementrack.ongkos_kirim o WHERE (o.dist_code || '|' || o.do_no) = ANY(dos)
  ) h (urut, tahap, tanggal, dokumen, induk, dist_code, pihak, dari, ke, ton, status, ket, ton2, tgl2)
  WHERE semua OR h.dist_code = ANY(p_dist_code)
  LIMIT 1500;
END $$;
