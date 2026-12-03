-- Kembaran PostgreSQL (preview) untuk docs/mssql/45_kapal_isi.sql
create table if not exists sementrack.kapal_po_lain (
  id bigserial primary key, dist_code text not null, po_code text not null, po_date date not null, status text, principal text,
  product_code text, product_name text, schedule_code text, kapal text, etd date,
  qty numeric not null default 0, qty_grr numeric not null default 0, qty_os numeric not null default 0,
  diambil timestamp not null default now()
);
create index if not exists kapal_po_lain_jadwal_idx on sementrack.kapal_po_lain (schedule_code);
create index if not exists kapal_po_lain_dist_tgl_idx on sementrack.kapal_po_lain (dist_code, po_date);

create or replace function sementrack.kapal_po_lain_simpan(p_po json, p_dists json, p_dari date, p_sampai date)
returns table(po_lain_saved int, po_lain_deleted int)
language plpgsql security definer set search_path to 'sementrack', 'public', 'pg_temp' as $f$
declare v_old int := 0; v_new int := 0;
begin
  if json_typeof(p_po) <> 'array' then raise exception 'Baris PO tidak valid' using errcode = '22023'; end if;
  if p_dari is not null and p_sampai is not null then
    delete from sementrack.kapal_po_lain k
    where k.po_date between p_dari and p_sampai
      and (k.dist_code in (select upper(btrim(d)) from json_array_elements_text(coalesce(p_dists, '[]'::json)) d)
           or k.dist_code in (select upper(btrim(x->>0)) from json_array_elements(p_po) x));
    get diagnostics v_old = row_count;
  end if;
  insert into sementrack.kapal_po_lain (dist_code, po_code, po_date, status, principal, product_code, product_name, schedule_code, kapal, etd, qty, qty_grr, qty_os)
  select upper(btrim(x->>0)), btrim(x->>1), (x->>2)::date, nullif(btrim(x->>3), ''), nullif(btrim(x->>4), ''), nullif(upper(btrim(x->>5)), ''),
         nullif(btrim(x->>6), ''), nullif(upper(btrim(x->>7)), ''), nullif(btrim(x->>8), ''), case when x->>9 ~ '^\d{4}-\d{2}-\d{2}$' then (x->>9)::date end,
         coalesce(nullif(x->>10, '')::numeric, 0), coalesce(nullif(x->>11, '')::numeric, 0), coalesce(nullif(x->>12, '')::numeric, 0)
  from json_array_elements(p_po) x
  where coalesce(btrim(x->>0), '') <> '' and coalesce(btrim(x->>1), '') <> '' and x->>2 ~ '^\d{4}-\d{2}-\d{2}$';
  get diagnostics v_new = row_count;
  return query select v_new, v_old;
end $f$;

-- isi kapal per jadwal: semen (PO semen) + barang lain (PO non-semen), ton barang lain diperkirakan dari kg di nama barang
-- atau berat per unit yang dipelajari dari J082 (v_berat_produk); kalau tidak ada, hanya qty
create or replace view sementrack.v_kapal_isi as
with b as (
  select p.dist_code, p.schedule_code, 1 as semen,
         case when p.product_code like 'RJW%' then 'Rajawali' when p.product_code like 'CWC%' then 'Semen putih' else 'Tiga Roda' end as label,
         p.qty, p.ton, p.ton_os
  from sementrack.kapal_po p where p.schedule_code is not null
  union all
  select k.dist_code, k.schedule_code, 0, coalesce(k.product_name, k.product_code, 'Lainnya'), k.qty,
         case when coalesce(public.calc_tonase(k.product_code, k.qty), 0) > 0 then public.calc_tonase(k.product_code, k.qty)
              when k.product_name ~* '\d\s*KG' then k.qty * sementrack.sellin_kg(k.product_name) / 1000
              when w.kg_per_unit > 0 then k.qty * w.kg_per_unit / 1000 end,
         case when coalesce(public.calc_tonase(k.product_code, k.qty_os), 0) > 0 then public.calc_tonase(k.product_code, k.qty_os)
              when k.product_name ~* '\d\s*KG' then k.qty_os * sementrack.sellin_kg(k.product_name) / 1000
              when w.kg_per_unit > 0 then k.qty_os * w.kg_per_unit / 1000 end
  from sementrack.kapal_po_lain k left join sementrack.v_berat_produk w on w.product_name = k.product_name
  where k.schedule_code is not null)
select dist_code, schedule_code, semen, label, round(sum(qty), 3) as qty,
       case when count(ton) = count(*) then round(sum(ton), 3) end as ton, case when count(ton_os) = count(*) then round(sum(ton_os), 3) end as ton_os
from b group by dist_code, schedule_code, semen, label;
