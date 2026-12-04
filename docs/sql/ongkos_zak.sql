-- Kembaran PostgreSQL (preview) untuk docs/mssql/50_ongkos_zak.sql
create or replace view sementrack.v_ongkos_zak as
with r as (
  select k.dist_code, k.periode, k.foad, k.do_no, k.product_code, k.qty, k.total, k.ton
  from sementrack.ongkos_kirim k where k.ton > 0 and k.qty > 0 and coalesce(btrim(k.do_no), '') not in ('-', '')
  union all
  select l.dist_code, l.periode, l.foad, l.do_no, l.product_code, l.qty, coalesce(l.jml_harga, 0), l.ton
  from sementrack.logistik_kirim l
  where l.ton > 0 and l.qty > 0 and coalesce(btrim(l.do_no), '') not in ('-', '') and coalesce(l.jalur, '') not in ('gudang_gudang', 'pabrik_gudang')
    and not exists (select 1 from sementrack.ongkos_kirim k where k.dist_code = l.dist_code and k.foad = l.foad)
), tb as (select b.dist_code, b.foad, sum(b.total) as total_baris from sementrack.v_ongkos_baris b group by 1, 2
), ts as (select dist_code, foad, sum(ton) as ton_semen from r group by 1, 2
), x as (
  select r.dist_code, r.periode, r.foad, r.do_no, r.qty, round(r.ton * 1000 / r.qty)::int as kg, r.ton,
         t.zona, t.segmen, t.transporter, t.truk, t.jalur, t.status_transporter,
         case when tb.total_baris > 0 then case when r.total > 0 then r.total end when t.biaya > 0 then t.biaya * r.ton / nullif(ts.ton_semen + coalesce(m.ton_non_semen, 0), 0) end as biaya,
         case when tb.total_baris > 0 then case when r.total > 0 then 'per_baris' end when t.biaya > 0 then 'bagi_berat' end as sumber
  from r
  join sementrack.v_ongkos_trip t on t.dist_code = r.dist_code and t.periode = r.periode and t.foad = r.foad
  join ts on ts.dist_code = r.dist_code and ts.foad = r.foad
  left join tb on tb.dist_code = r.dist_code and tb.foad = r.foad
  left join sementrack.v_muatan_trip m on m.dist_code = r.dist_code and m.foad = r.foad
  where not t.ke_gudang and t.status_transporter <> 'truk_toko'
)
select x.dist_code, x.periode, x.zona, x.segmen, x.transporter, x.truk, x.jalur, x.kg, x.sumber, d.tipe_kirim, d.kecamatan, d.kabupaten, coalesce(nullif(d.zona_kirim, ''), x.zona) as zona_kirim,
       count(distinct x.foad)::int as trip, count(distinct x.do_no)::int as do_n, round(sum(x.qty), 2) as zak, round(sum(x.ton), 3) as ton,
       round(sum(coalesce(x.biaya, 0)), 2) as biaya
from x left join sementrack.v_ongkos_do d on d.dist_code = x.dist_code and d.periode = x.periode and d.do_no = x.do_no
group by 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13;
