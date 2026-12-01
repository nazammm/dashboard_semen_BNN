-- kembaran PG dari docs/mssql/34_kinerja.sql (pratinjau)
create or replace view sementrack.v_ongkos_info as
with t as (
  select t.dist_code, t.periode,
         (count(*) filter (where not t.ke_gudang))::int as trip,
         coalesce(sum(t.ton) filter (where not t.ke_gudang), 0) as ton,
         coalesce(sum(t.ton) filter (where not t.ke_gudang and t.biaya > 0), 0) as ton_berbiaya,
         coalesce(sum(t.biaya) filter (where not t.ke_gudang), 0) as biaya,
         (count(*) filter (where t.ke_gudang))::int as trip_gudang,
         coalesce(sum(t.ton) filter (where t.ke_gudang), 0) as ton_gudang,
         coalesce(sum(t.biaya) filter (where t.ke_gudang), 0) as biaya_gudang,
         coalesce(sum(t.ton) filter (where not t.ke_gudang and t.sumber_biaya = 'logistik'), 0) as ton_biaya_rekap,
         coalesce(sum(t.ton) filter (where not t.ke_gudang and t.jalur is not null), 0) as ton_rekap,
         coalesce(sum(t.ton) filter (where not t.ke_gudang and not t.dari_erp), 0) as ton_tanpa_ordb
  from sementrack.v_ongkos_trip t
  where t.ton > 0 and t.periode >= '2026-01-01'
  group by t.dist_code, t.periode
), l as (
  select o.dist_code, o.periode, sum(o.biaya) as real_lengkap, sum(o.ton_kirim) as ton_lengkap,
         sum(o.tagih) filter (where o.tagih is not null) as tagih_lengkap, sum(o.ton_kirim) filter (where o.tagih is not null) as ton_tagih
  from sementrack.v_ongkos_do o
  where o.trip_tanpa_biaya = 0 and o.periode >= '2026-01-01'
  group by o.dist_code, o.periode
), j as (select dist_code, max(do_date) as j073_sampai from sementrack.sellout_j073 group by dist_code)
select t.dist_code, d.kode, d.nama, t.periode, t.trip, t.ton, t.ton_berbiaya, t.biaya, t.trip_gudang, t.ton_gudang, t.biaya_gudang,
       t.ton_biaya_rekap, t.ton_rekap, t.ton_tanpa_ordb, j.j073_sampai, l.real_lengkap, l.ton_lengkap, l.tagih_lengkap, l.ton_tagih
from t join sementrack.v_ongkos_dist d on d.dist_code = t.dist_code
left join l on l.dist_code = t.dist_code and l.periode = t.periode
left join j on j.dist_code = t.dist_code;
