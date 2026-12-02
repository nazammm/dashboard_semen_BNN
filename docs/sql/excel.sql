-- Kembaran PostgreSQL (preview) untuk docs/mssql/40_excel.sql
create or replace view sementrack.v_excel_sellout as
select p.region, p.nama, p.jenis, p.urutan, x.tahun, x.bulan, x.tipe, sum(x.ton) as ton, sum(x.ta) as ta
from (
  select m.peta_id, m.tahun, m.bulan, m.tipe, m.ton, null::numeric as ta from sementrack.v_sellout_bnn_monthly m
  union all
  select t.peta_id, t.tahun, t.bulan, t.tipe, null::numeric, t.ta from sementrack.v_sellout_bnn_ta t
) x
join sementrack.v_sellout_bnn_peta p on p.id = x.peta_id
group by 1, 2, 3, 4, 5, 6, 7;
