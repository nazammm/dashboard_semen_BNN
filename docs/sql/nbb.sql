-- kembaran PG dari docs/mssql/35_nbb.sql (pratinjau)
insert into sementrack.subdist_customer (dist_code, customer_code, subdist) values ('PTK', '4505', 'NBB') on conflict do nothing;
update sementrack.sellout_bnn_peta set j028_mode = 'tanpa', j028_customers = array['4505'] where nama = 'PTK' and j028_dist = 'PTK' and j028_mode = 'penuh';
do $$ declare u int; r text; begin
  if not exists (select 1 from sementrack.sellout_bnn_peta where nama = 'NBB') then
    select urutan, region into u, r from sementrack.sellout_bnn_peta where nama = 'PTK' limit 1;
    update sementrack.sellout_bnn_peta set urutan = urutan + 1 where urutan > coalesce(u, 0);
    insert into sementrack.sellout_bnn_peta (id, urutan, region, nama, j028_dist, j028_mode, j028_customers, dofas_kode, j073)
    values ((select coalesce(max(id), 0) + 1 from sementrack.sellout_bnn_peta), coalesce(u, 0) + 1, coalesce(r, 'West Kal'), 'NBB', 'PTK', 'hanya', array['4505'], array['NBB'], false);
  end if; end $$;
