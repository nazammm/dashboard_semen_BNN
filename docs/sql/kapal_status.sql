-- Kembaran PostgreSQL (preview) untuk docs/mssql/47_kapal_status.sql
create or replace view sementrack.v_kapal_erp as
with po as (
  select p.dist_code, p.schedule_code, max(p.kapal) as kapal_po, max(p.etd) as etd,
         sum(p.ton) as ton, sum(p.ton_grr) as ton_grr, sum(p.ton_os) as ton_os, count(distinct p.po_code)::int as jumlah_po
  from sementrack.kapal_po p
  where p.ton > 0 and p.schedule_code like 'S%' and coalesce(p.status, '') not ilike '%cancel%' and coalesce(p.status, '') not ilike '%reject%'
  group by p.dist_code, p.schedule_code
), vy as (
  select v.*, row_number() over (partition by v.schedule_code order by v.sandar desc nulls last, v.voyage_code desc) as n
  from sementrack.kapal_voyage v where v.schedule_code is not null
), kode as (
  select schedule_code from sementrack.kapal_jadwal union select schedule_code from vy where n = 1 union select schedule_code from po
), layar as (
  select dist_code, avg(tiba - berangkat) as hari from sementrack.kapal_voyage
  where berangkat is not null and tiba is not null and tiba >= berangkat group by dist_code
), x as (
  select k.schedule_code, coalesce(vy.dist_code, j.dist_code, po.dist_code) as dist_code, vy.voyage_code, coalesce(vy.kapal, j.kapal, po.kapal_po) as kapal, vy.muatan,
         coalesce(vy.port_asal, j.port_asal) as port_asal, coalesce(vy.port_tujuan, j.port_tujuan) as port_tujuan,
         j.est_muat, coalesce(j.est_berangkat, po.etd) as est_berangkat, j.est_tiba, j.status as status_jadwal,
         vy.sandar, vy.berangkat, vy.tiba, vy.selesai_bongkar, coalesce(po.ton, vp.ton) as ton, po.ton_grr,
         coalesce(po.ton_os, case when vy.selesai_bongkar is null then vp.ton else 0 end) as ton_os, po.jumlah_po, vp.semen
  from kode k
  left join sementrack.kapal_jadwal j on j.schedule_code = k.schedule_code
  left join vy on vy.schedule_code = k.schedule_code and vy.n = 1
  left join po on po.schedule_code = k.schedule_code
  left join sementrack.kapal_voyage_produk vp on vp.voyage_code = vy.voyage_code
)
select x.dist_code, coalesce(dn.dist_code, x.dist_code) as kode, coalesce(dn.dist_name, x.dist_code) as nama, coalesce(rg.region, 'Tanpa region') as region,
       x.schedule_code, x.voyage_code, x.kapal, x.muatan, x.port_asal, x.port_tujuan,
       x.est_muat, x.est_berangkat, x.est_tiba, x.status_jadwal, x.sandar, x.berangkat, x.tiba, x.selesai_bongkar,
       case when x.tiba is not null then x.tiba
            when x.berangkat is not null then coalesce(case when x.est_tiba >= x.berangkat then x.est_tiba end, x.berangkat + round(coalesce(l.hari, 5))::int)
            else x.est_tiba end as perkiraan_tiba,
       case when x.selesai_bongkar is not null or x.status_jadwal ilike '%selesai%' then 'f_selesai'
            when x.tiba is not null then 'e_bongkar'
            when x.berangkat is not null or x.status_jadwal ilike '%depart%' then 'd_berlayar'
            when x.sandar is not null or x.status_jadwal ilike '%loading%' then 'c_muat'
            else 'b_terjadwal' end as tahap,
       x.ton, x.ton_grr, x.ton_os, coalesce(x.jumlah_po, 0) as jumlah_po
from x
left join layar l on l.dist_code = x.dist_code
left join lateral (select d.dist_code, d.dist_name from public.distributor d where d.kode_erp = x.dist_code order by d.dist_code limit 1) dn on true
left join lateral (select sd.region from sementrack.stock_gudang g join sementrack.stock_daerah sd on sd.daerah = g.daerah
                   where g.dist_code = x.dist_code order by sd.urutan limit 1) rg on true
where x.dist_code is not null
  and (x.semen or (x.semen is null and coalesce(x.jumlah_po, 0) > 0))
  and (coalesce(x.ton_os, 0) > 0 or (x.selesai_bongkar is null and coalesce(x.status_jadwal, '') not ilike '%selesai%'
       and coalesce(x.tiba, x.est_tiba) >= (now() at time zone 'Asia/Jakarta')::date - 45));


create or replace view sementrack.v_kapal as
with h as (select (now() at time zone 'Asia/Jakarta')::date as hari_ini)
select k.dist_code, k.kode, k.nama, k.region, k.schedule_code, k.voyage_code, k.kapal, k.muatan, k.port_asal, k.port_tujuan,
       k.est_muat, k.est_berangkat, k.est_tiba, k.status_jadwal, k.sandar, k.berangkat, k.tiba, k.selesai_bongkar, k.perkiraan_tiba,
       case when k.tahap <> 'f_selesai' and coalesce(k.ton, 0) > 0 and coalesce(k.ton_os, 0) <= 0.5 then 'f_selesai'
            when k.tahap = 'e_bongkar' and coalesce(k.jumlah_po, 0) = 0 and k.tiba < h.hari_ini - 7 then 'f_selesai'
            when k.tahap in ('b_terjadwal', 'c_muat', 'd_berlayar') and k.perkiraan_tiba < h.hari_ini - 7 then 'e_bongkar'
            else k.tahap end as tahap,
       k.ton, k.ton_grr,
       case when coalesce(k.jumlah_po, 0) = 0 and k.tiba < h.hari_ini - 7 then 0 else k.ton_os end as ton_os, k.jumlah_po, k.tahap as tahap_erp,
       case when k.tahap <> 'f_selesai' and coalesce(k.ton, 0) > 0 and coalesce(k.ton_os, 0) <= 0.5 and k.tahap in ('b_terjadwal', 'c_muat', 'd_berlayar')
                 and k.perkiraan_tiba >= h.hari_ini then 'GRR penuh sebelum perkiraan tiba'
            when k.tahap <> 'f_selesai' and coalesce(k.ton, 0) > 0 and coalesce(k.ton_os, 0) <= 0.5 then 'Sudah diterima gudang, status ERP belum selesai bongkar'
            when k.tahap = 'd_berlayar' and k.perkiraan_tiba < h.hari_ini - 3 then 'Berlayar, perkiraan tiba lewat ' || (h.hari_ini - k.perkiraan_tiba) || ' hari'
            when k.tahap = 'b_terjadwal' and k.est_muat < h.hari_ini - 2 then 'Masih terjadwal, rencana muat lewat ' || (h.hari_ini - k.est_muat) || ' hari'
            when k.tahap = 'c_muat' and k.est_berangkat < h.hari_ini - 3 then 'Masih muat, rencana berangkat lewat ' || (h.hari_ini - k.est_berangkat) || ' hari'
            when k.tahap = 'e_bongkar' and k.tiba < h.hari_ini - 10 then 'Bongkar sudah ' || (h.hari_ini - k.tiba) || ' hari, belum selesai' || case when coalesce(k.jumlah_po, 0) = 0 then ' (tanpa PO di ERP, dianggap sudah diterima)' else '' end
            when coalesce(k.ton_grr, 0) > 0.5 and k.tahap in ('b_terjadwal', 'c_muat', 'd_berlayar') and k.perkiraan_tiba >= h.hari_ini
                 then 'Sebagian sudah GRR sebelum tiba' end as perlu_update
from sementrack.v_kapal_erp k cross join h;
