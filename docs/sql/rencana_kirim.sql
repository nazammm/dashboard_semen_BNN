-- Kembaran PostgreSQL (preview) untuk docs/mssql/39_rencana_kirim.sql
create or replace view sementrack.v_angkut_lokasi as
select d.dist_code, d.periode,
       coalesce(nullif(d.kabupaten, ''), '(tanpa kabupaten)') as kabupaten,
       coalesce(nullif(d.kecamatan, ''), '(tanpa kecamatan)') as kecamatan,
       coalesce(nullif(d.zona_kirim, ''), nullif(d.zona, ''), '(tanpa zona)') as zona,
       coalesce(d.tipe_kirim, '') as tipe_kirim,
       coalesce(nullif(d.transporter, ''), '(tanpa nama)') as transporter,
       max(d.truk) as truk,
       count(*)::int as jumlah_do, count(distinct d.customer_code)::int as toko,
       sum(coalesce(d.trip, 0))::int as trip, sum(coalesce(d.ton_do, 0)) as ton_do, sum(coalesce(d.ton_kirim, 0)) as ton_kirim,
       sum(case when d.biaya > 0 then d.biaya else 0 end) as biaya,
       sum(case when d.biaya > 0 then d.ton_kirim else 0 end) as ton_berbiaya,
       sum(case when d.tagih is not null then d.tagih else 0 end) as tagih,
       sum(case when d.tagih is not null then d.ton_do else 0 end) as ton_tagih,
       sum(coalesce(d.subsidi, 0)) as subsidi,
       max(d.do_date) as terakhir
from sementrack.v_ongkos_do d
where coalesce(d.ton_kirim, 0) > 0 or coalesce(d.ton_do, 0) > 0
group by 1, 2, 3, 4, 5, 6, 7;
grant select on sementrack.v_angkut_lokasi to public;
