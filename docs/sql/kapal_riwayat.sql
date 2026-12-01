-- kembaran PG dari docs/mssql/33_kapal_riwayat.sql (pratinjau)
drop view if exists sementrack.v_kapal_riwayat;
create view sementrack.v_kapal_riwayat as
with po as (
  select p.schedule_code, sum(p.ton) as ton from sementrack.kapal_po p
  where p.ton > 0 and coalesce(p.status, '') not ilike '%cancel%' and coalesce(p.status, '') not ilike '%reject%'
  group by p.schedule_code
)
select v.voyage_code, v.dist_code, coalesce(dn.dist_code, v.dist_code) as kode, coalesce(rg.region, 'Tanpa region') as region,
       v.kapal, v.muatan, v.port_asal, v.port_tujuan, v.schedule_code,
       v.sandar, v.berangkat, v.tiba, v.selesai_bongkar, j.est_tiba,
       case when v.berangkat >= v.sandar then v.berangkat - v.sandar end as hari_muat,
       case when v.tiba >= v.berangkat then v.tiba - v.berangkat end as hari_layar,
       case when v.selesai_bongkar >= v.tiba then v.selesai_bongkar - v.tiba end as hari_bongkar,
       case when v.tiba is not null and j.est_tiba is not null then v.tiba - j.est_tiba::date end as telat_hari,
       coalesce(po.ton, vp.ton) as ton,
       case when v.selesai_bongkar is not null or j.status ilike '%selesai%' then 1 else 0 end as selesai
from sementrack.kapal_voyage v
left join sementrack.kapal_jadwal j on j.schedule_code = v.schedule_code
left join po on po.schedule_code = v.schedule_code
left join sementrack.kapal_voyage_produk vp on vp.voyage_code = v.voyage_code
left join lateral (select d.dist_code from public.distributor d where d.kode_erp = v.dist_code order by d.dist_code limit 1) dn on true
left join lateral (select sd.region from sementrack.stock_gudang g join sementrack.stock_daerah sd on sd.daerah = g.daerah
                   where g.dist_code = v.dist_code order by sd.urutan limit 1) rg on true
where v.berangkat is not null
  and not exists (select 1 from sementrack.kapal_voyage_produk vp where vp.voyage_code = v.voyage_code and vp.semen = false);
grant select on sementrack.v_kapal_riwayat to public;
