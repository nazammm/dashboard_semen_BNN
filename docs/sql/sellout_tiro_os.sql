-- Kembaran PostgreSQL (preview) untuk docs/mssql/41_sellout_tiro_os.sql
CREATE OR REPLACE VIEW sementrack.v_sellout_bnn_monthly_dasar AS
WITH subc AS (
         SELECT COALESCE(array_agg(DISTINCT c.c), '{}'::text[]) AS arr
           FROM sementrack.sellout_bnn_peta p,
            LATERAL unnest(p.j028_customers) c(c)
        ), trx AS (
         SELECT (EXTRACT(year FROM t.do_date))::integer AS tahun,
            (EXTRACT(month FROM t.do_date))::integer AS bulan,
            t.dist_code,
                CASE
                    WHEN (t.customer_code = ANY (subc.arr)) THEN t.customer_code
                    ELSE NULL::text
                END AS cc,
                CASE
                    WHEN (upper(t.product_code) ~~ 'RJW%'::text) THEN 'RJW'::text
                    WHEN (upper(t.product_code) ~~ 'CWC%'::text) THEN 'CWC'::text
                    ELSE 'STR'::text
                END AS tipe,
            sum(calc_tonase(t.product_code, t.order_qty)) AS ton
           FROM (transaksi t
             CROSS JOIN subc)
          WHERE ((t.do_date >= make_date(((EXTRACT(year FROM CURRENT_DATE))::integer - 1), 1, 1)) AND (t.dist_code IN ( SELECT sellout_bnn_peta.j028_dist
                   FROM sementrack.sellout_bnn_peta
                  WHERE (sellout_bnn_peta.j028_dist IS NOT NULL))))
          GROUP BY ((EXTRACT(year FROM t.do_date))::integer), ((EXTRACT(month FROM t.do_date))::integer), t.dist_code,
                CASE
                    WHEN (t.customer_code = ANY (subc.arr)) THEN t.customer_code
                    ELSE NULL::text
                END,
                CASE
                    WHEN (upper(t.product_code) ~~ 'RJW%'::text) THEN 'RJW'::text
                    WHEN (upper(t.product_code) ~~ 'CWC%'::text) THEN 'CWC'::text
                    ELSE 'STR'::text
                END
        )
 SELECT p.id AS peta_id,
    x.tahun,
    x.bulan,
    x.tipe,
    sum(x.ton) AS ton,
    'J028'::text AS sumber
   FROM (sementrack.sellout_bnn_peta p
     JOIN trx x ON (((x.dist_code = p.j028_dist) AND ((p.j028_mode = 'penuh'::text) OR ((p.j028_mode = 'tanpa'::text) AND ((x.cc IS NULL) OR (NOT (x.cc = ANY (p.j028_customers))))) OR ((p.j028_mode = 'hanya'::text) AND (x.cc = ANY (p.j028_customers)))))))
  GROUP BY p.id, x.tahun, x.bulan, x.tipe
UNION ALL
 SELECT p.id AS peta_id,
    d.tahun,
    d.bulan,
    d.tipe,
    sum(d.ton) AS ton,
    'DO FAS'::text AS sumber
   FROM (sementrack.sellout_bnn_peta p
     JOIN sementrack.sellout_dofas d ON (((upper(btrim(d.distributor)) = ANY (p.dofas_kode)) AND ((p.dofas_tipe IS NULL) OR (d.tipe = p.dofas_tipe)))))
  GROUP BY p.id, d.tahun, d.bulan, d.tipe
UNION ALL
 SELECT p.id AS peta_id,
    e.tahun,
    e.bulan,
    e.tipe,
    sum(e.ton) AS ton,
    'Sub ERP'::text AS sumber
   FROM (sementrack.sellout_bnn_peta p
     JOIN sementrack.sellout_erp e ON ((e.kode = p.erp_kode)))
  GROUP BY p.id, e.tahun, e.bulan, e.tipe
UNION ALL
 SELECT b.peta_id,
    b.tahun,
    b.bulan,
    b.tipe,
    sum(b.ton) AS ton,
    'J073'::text AS sumber
   FROM sementrack.v_sellout_j073_baris b
  WHERE ((b.asal = 'J073'::text) AND (b.peta_id IS NOT NULL))
  GROUP BY b.peta_id, b.tahun, b.bulan, b.tipe
UNION ALL
 SELECT p.id AS peta_id,
    (EXTRACT(year FROM COALESCE(s.tanggal_order, s.tanggal)))::integer AS tahun,
    (EXTRACT(month FROM COALESCE(s.tanggal_order, s.tanggal)))::integer AS bulan,
    CASE WHEN s.tipe_produk ILIKE '%RAJAWALI%' THEN 'RJW'::text WHEN s.tipe_produk ILIKE '%WHITE%' THEN 'CWC'::text ELSE 'STR'::text END AS tipe,
    sum(s.ton) AS ton,
    'TIRO'::text AS sumber
   FROM (sementrack.sellout_bnn_peta p
     JOIN sementrack.sellin_bnn s ON ((split_part(s.distributor, ' - '::text, 1) = ANY (p.tiro_kode))))
  WHERE (COALESCE(s.tanggal_order, s.tanggal) >= make_date((EXTRACT(year FROM CURRENT_DATE))::integer - 1, 1, 1))
    AND NOT EXISTS (SELECT 1 FROM sementrack.v_outstanding_do x WHERE x.order_no = s.order_no AND x.distributor = s.distributor)
  GROUP BY p.id, 2, 3, 4
UNION ALL
 SELECT p.id AS peta_id, (EXTRACT(year FROM o.tanggal_order))::integer, (EXTRACT(month FROM o.tanggal_order))::integer, o.semen::text,
    sum(o.order_ton), 'TIRO OS'::text
   FROM sementrack.sellout_bnn_peta p
     JOIN sementrack.v_outstanding_do o ON split_part(o.distributor, ' - ', 1) = ANY (p.tiro_kode)
  WHERE o.tanggal_order >= make_date((EXTRACT(year FROM CURRENT_DATE))::integer - 1, 1, 1) AND o.sisa_ton > 0
  GROUP BY p.id, 2, 3, 4;
