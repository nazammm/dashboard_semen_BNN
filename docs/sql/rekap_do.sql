-- Kembaran PostgreSQL (preview) untuk docs/mssql/42_rekap_do.sql
alter table sementrack.kelola_log drop constraint if exists kelola_log_dataset_check;
alter table sementrack.kelola_log add constraint kelola_log_dataset_check
  check (dataset in ('transaksi', 'sellin', 'dofas', 'erp', 'j073', 'target', 'outstanding', 'tabel', 'stock', 'ongkos', 'harga', 'logistik', 'promo', 'kapal', 'rekapdo'));
create table if not exists sementrack.rekap_do (
  tahun int not null, jenis text not null, baris int not null,
  tgl_do date, daerah text, wilayah text, nama_do text, ket_do text, kapal text, pel text, tipe text, semen text,
  zak numeric, ton numeric, harga numeric, total numeric, cif text, sj numeric, kelipatan numeric, no_order text, ket text,
  bnn text, pr text, po text, sdo text, mdo text, bulan int, status text, warna text, status_admin text,
  diunggah timestamp not null default now(),
  primary key (tahun, jenis, baris)
);
create table if not exists sementrack.rekapdo_wilayah (wilayah text primary key, tiro_kode text not null);
create table if not exists sementrack.rekapdo_wilayah_auto (wilayah text primary key, tiro_kode text not null, cocok int not null);
insert into sementrack.tabel_edit (id, urutan, grup, label, keterangan, objek, pk, kolom, filter, urut)
values ('rekapdo_wilayah', 81, 'Master', 'Wilayah Rekap DO -> kode TIRO',
  'Kolom WILAYAH / NAMA DO di Rekap DO Harian dan kode distributor TIRO-nya. Kosong = ditebak otomatis dari order yang nomor & tanggalnya sama.',
  'sementrack.rekapdo_wilayah', array['wilayah'],
  '[{"name":"wilayah","label":"Wilayah / nama DO","tipe":"text","wajib":true},{"name":"tiro_kode","label":"Kode TIRO","tipe":"text","wajib":true}]'::jsonb, '{}', 'wilayah')
on conflict (id) do update set label = excluded.label, keterangan = excluded.keterangan, kolom = excluded.kolom;

create or replace function sementrack.rekapdo_simpan(p_tahun int, p_rows json, p_user text, p_file text default null)
returns table(rows_saved int, rows_deleted int, ton numeric, tgl_terakhir date)
language plpgsql security definer set search_path to 'sementrack', 'public', 'pg_temp' as $f$
declare v_old int; v_new int;
begin
  if p_tahun is null or p_tahun < 2020 or p_tahun > 2100 then raise exception 'Tahun Rekap DO tidak valid' using errcode = '22023'; end if;
  if json_typeof(p_rows) <> 'array' or json_array_length(p_rows) = 0 then raise exception 'Tidak ada baris Rekap DO' using errcode = '22023'; end if;
  delete from sementrack.rekap_do where tahun = p_tahun; get diagnostics v_old = row_count;
  insert into sementrack.rekap_do (tahun, jenis, baris, tgl_do, daerah, wilayah, nama_do, ket_do, kapal, pel, tipe, semen, zak, ton, harga, total, cif,
    sj, kelipatan, no_order, ket, bnn, pr, po, sdo, mdo, bulan, status, warna, status_admin)
  select p_tahun, x->>'jenis', (x->>'baris')::int, case when x->>'tgl_do' ~ '^\d{4}-\d{2}-\d{2}$' then (x->>'tgl_do')::date end,
    nullif(btrim(x->>'daerah'), ''), nullif(btrim(x->>'wilayah'), ''), nullif(btrim(x->>'nama_do'), ''), nullif(btrim(x->>'ket_do'), ''),
    nullif(btrim(x->>'kapal'), ''), nullif(btrim(x->>'pel'), ''), nullif(btrim(x->>'tipe'), ''), nullif(nullif(btrim(x->>'semen'), ''), '-'),
    case when x->>'zak' ~ '^-?[0-9.]+$' then (x->>'zak')::numeric end, case when x->>'ton' ~ '^-?[0-9.]+$' then (x->>'ton')::numeric end,
    case when x->>'harga' ~ '^-?[0-9.]+$' then (x->>'harga')::numeric end, case when x->>'total' ~ '^-?[0-9.]+$' then (x->>'total')::numeric end,
    nullif(btrim(x->>'cif'), ''), case when x->>'sj' ~ '^-?[0-9.]+$' then (x->>'sj')::numeric end, case when x->>'kelipatan' ~ '^-?[0-9.]+$' then (x->>'kelipatan')::numeric end,
    nullif(btrim(x->>'no_order'), ''), nullif(nullif(btrim(x->>'ket'), ''), '-'), nullif(nullif(btrim(x->>'bnn'), ''), '-'), nullif(nullif(btrim(x->>'pr'), ''), '-'),
    nullif(nullif(btrim(x->>'po'), ''), '-'), nullif(nullif(btrim(x->>'sdo'), ''), '-'), nullif(nullif(btrim(x->>'mdo'), ''), '-'),
    case when x->>'bulan' ~ '^[0-9]+$' then (x->>'bulan')::int end, nullif(btrim(x->>'status'), ''), nullif(x->>'warna', ''), nullif(btrim(x->>'status_admin'), '')
  from json_array_elements(p_rows) x;
  get diagnostics v_new = row_count;
  insert into sementrack.kelola_log (dataset, aksi, created_by, source, file_name, date_from, date_to, rows_read, rows_saved, rows_deleted, status, finished_at)
  values ('rekapdo', 'upload', p_user, 'file', p_file, (select min(r.tgl_do) from sementrack.rekap_do r where r.tahun = p_tahun),
          (select max(r.tgl_do) from sementrack.rekap_do r where r.tahun = p_tahun), v_new, v_new, v_old, 'selesai', now());
  perform sementrack.rekapdo_hitung();
  return query select v_new, v_old, (select sum(r.ton) from sementrack.rekap_do r where r.tahun = p_tahun and coalesce(r.status, '') <> 'CANCEL'),
    (select max(r.tgl_do) from sementrack.rekap_do r where r.tahun = p_tahun);
end $f$;

-- order mortar / thinbed (TR-30, TR-15) dari file OS DO TIRO: tidak masuk angka OS DO semen, hanya untuk mencocokkan Rekap DO
create table if not exists sementrack.sellin_po_mortar (
  distributor text not null, order_no text not null, tipe_produk text not null, tanggal_order date not null, estimasi_kirim date, kirim_terakhir date,
  status_order text not null, alasan_reject text, asal_pengiriman text, tipe_pesanan text, loco_franco text,
  order_qty numeric not null default 0, delivery_qty numeric not null default 0, kg numeric not null default 40,
  sdo_awal text, sdo_akhir text, sdo_jumlah int not null default 0, truk_jumlah int not null default 0, kirim_pertama date,
  diunggah timestamp not null default now(), primary key (distributor, order_no, tipe_produk)
);
create index if not exists sellin_po_mortar_tgl_idx on sementrack.sellin_po_mortar (tanggal_order);

create or replace function sementrack.sellin_po_mortar_simpan(p_from date, p_to date, p_rows jsonb)
returns table(rows_saved int, rows_deleted int)
language plpgsql security definer set search_path to 'sementrack', 'public', 'pg_temp' as $f$
declare v_old int := 0; v_new int := 0;
begin
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Baris mortar tidak valid' using errcode = '22023'; end if;
  if p_from is not null and p_to is not null then
    delete from sementrack.sellin_po_mortar m where m.tanggal_order between p_from and p_to; get diagnostics v_old = row_count;
  end if;
  insert into sementrack.sellin_po_mortar as m (distributor, order_no, tipe_produk, tanggal_order, estimasi_kirim, kirim_terakhir, status_order, alasan_reject,
    asal_pengiriman, tipe_pesanan, loco_franco, order_qty, delivery_qty, kg, sdo_awal, sdo_akhir, sdo_jumlah, truk_jumlah, kirim_pertama)
  select x.distributor, x.order_no, x.tipe_produk, x.tanggal_order, x.estimasi_kirim, x.kirim_terakhir, x.status_order, x.alasan_reject,
    x.asal_pengiriman, x.tipe_pesanan, x.loco_franco, coalesce(x.order_qty, 0), coalesce(x.delivery_qty, 0), coalesce(x.kg, 40),
    x.sdo_awal, x.sdo_akhir, coalesce(x.sdo_jumlah, 0), coalesce(x.truk_jumlah, 0), x.kirim_pertama
  from jsonb_to_recordset(p_rows) as x(distributor text, order_no text, tipe_produk text, tanggal_order date, estimasi_kirim date, kirim_terakhir date,
    status_order text, alasan_reject text, asal_pengiriman text, tipe_pesanan text, loco_franco text, order_qty numeric, delivery_qty numeric, kg numeric,
    sdo_awal text, sdo_akhir text, sdo_jumlah int, truk_jumlah int, kirim_pertama date)
  where x.distributor is not null and x.order_no is not null and x.tanggal_order is not null
  on conflict (distributor, order_no, tipe_produk) do update set tanggal_order = excluded.tanggal_order, estimasi_kirim = excluded.estimasi_kirim,
    kirim_terakhir = excluded.kirim_terakhir, status_order = excluded.status_order, alasan_reject = excluded.alasan_reject,
    asal_pengiriman = excluded.asal_pengiriman, tipe_pesanan = excluded.tipe_pesanan, loco_franco = excluded.loco_franco, order_qty = excluded.order_qty,
    delivery_qty = excluded.delivery_qty, kg = excluded.kg, sdo_awal = excluded.sdo_awal, sdo_akhir = excluded.sdo_akhir, sdo_jumlah = excluded.sdo_jumlah,
    truk_jumlah = excluded.truk_jumlah, kirim_pertama = excluded.kirim_pertama, diunggah = now();
  get diagnostics v_new = row_count;
  perform sementrack.rekapdo_hitung();
  return query select v_new, v_old;
end $f$;

drop view if exists sementrack.v_tiro_order;
create view sementrack.v_tiro_order as
with p as (
  select p.distributor, p.order_no, p.tanggal_order, p.estimasi_kirim, p.kirim_terakhir, p.status_order, p.alasan_reject, p.asal_pengiriman, p.tipe_pesanan,
         p.loco_franco, p.order_qty, p.delivery_qty, sementrack.sellin_kg(p.tipe_produk) as kg, u.posisi, 0 as mortar
  from sementrack.sellin_po p join sementrack.sellin_po_upload u on u.id = p.upload_id
  union all
  select m.distributor, m.order_no, m.tanggal_order, m.estimasi_kirim, m.kirim_terakhir, m.status_order, m.alasan_reject, m.asal_pengiriman, m.tipe_pesanan,
         m.loco_franco, m.order_qty, m.delivery_qty, m.kg, null::date, 1
  from sementrack.sellin_po_mortar m)
select split_part(p.distributor, ' - ', 1) as kode, split_part(p.order_no, ' - ', 1) as order_no,
       min(p.tanggal_order) as tanggal_order, max(p.estimasi_kirim) as estimasi_kirim, max(p.kirim_terakhir) as kirim_terakhir,
       round(sum(case when p.status_order <> 'Reject' then p.order_qty * p.kg / 1000 else 0 end), 3) as ton_order,
       round(sum(coalesce(p.delivery_qty, 0) * p.kg / 1000), 3) as ton_kirim,
       round(sum(case when p.status_order = 'Reject' then p.order_qty * p.kg / 1000 else 0 end), 3) as ton_tolak,
       max(case when p.status_order = 'Not Verified' then 1 else 0 end) as ada_belum_verifikasi,
       max(p.alasan_reject) as alasan_tolak, max(p.asal_pengiriman) as asal, max(p.tipe_pesanan) as tipe_pesanan, max(p.loco_franco) as loco_franco,
       count(*)::int as baris, max(p.posisi) as posisi, max(p.mortar) as mortar
from p group by 1, 2;

create table if not exists sementrack.rekap_do_tiro (
  tahun int not null, jenis text not null, baris int not null, tiro_kode text, tiro_tanggal date, estimasi_kirim date, kirim_terakhir date,
  tiro_ton numeric, tiro_kirim numeric, tiro_tolak numeric, alasan_tolak text, tiro_asal text, tiro_posisi date, status_tiro text not null,
  ton_order_rekap numeric, selisih_ton numeric, erp_kapal text, erp_sdo text, erp_ton numeric, erp_ton_grr numeric, kapal_beda int not null,
  dihitung timestamp not null default now(), primary key (tahun, jenis, baris)
);
alter table sementrack.rekap_do_tiro add column if not exists sdo_awal text, add column if not exists sdo_akhir text, add column if not exists sdo_jumlah int,
  add column if not exists truk_jumlah int, add column if not exists kirim_pertama date, add column if not exists kirim_ton numeric;
-- pencocokan lebih teliti: akun TIRO lain, saran no. order (salah ketik), baris dobel, sumber Sell In, order mortar
alter table sementrack.rekap_do_tiro add column if not exists kode_wilayah text, add column if not exists akun_lain int, add column if not exists dobel int,
  add column if not exists saran_order text, add column if not exists mortar int, add column if not exists sumber text;

create or replace function sementrack.rekapdo_hitung() returns void
language plpgsql security definer set search_path to 'sementrack', 'public', 'pg_temp' set jit to off as $f$
declare v_posisi date := (select max(u.posisi) from sementrack.sellin_po_upload u);
        -- order bertanggal sesudah akhir rentang file OS DO TIRO terakhir belum mungkin ada di TIRO
        v_batas date := (select max(u.date_to) from sementrack.sellin_po_upload u where u.status = 'selesai');
begin
  -- semua order TIRO di tanggal / nomor yang dipakai Rekap (satu kali rangkum)
  drop table if exists rdo_t;
  create temp table rdo_t on commit drop as select t.* from sementrack.v_tiro_order t
  where t.order_no in (select no_order from sementrack.rekap_do) or t.tanggal_order in (select tgl_do from sementrack.rekap_do);
  create index on rdo_t (order_no);
  create index on rdo_t (tanggal_order);
  analyze rdo_t;

  -- tebakan wilayah -> kode TIRO: minimal 3 order cocok (nomor & tanggal sama) dan mayoritas
  delete from sementrack.rekapdo_wilayah_auto;
  insert into sementrack.rekapdo_wilayah_auto (wilayah, tiro_kode, cocok)
  select wilayah, kode, n from (
    select r.wilayah, t.kode, count(*)::int n, sum(count(*)) over (partition by r.wilayah) tot,
           row_number() over (partition by r.wilayah order by count(*) desc, t.kode) rn
    from sementrack.rekap_do r join rdo_t t on t.order_no = r.no_order and t.tanggal_order = r.tgl_do
    where r.wilayah is not null group by r.wilayah, t.kode) x
  where rn = 1 and n >= 3 and n * 2 > tot;

  -- SDO yang sudah keluar per order: Sell In TIRO + order mortar
  drop table if exists rdo_s;
  create temp table rdo_s on commit drop as
    select x.kode, x.o, min(x.sdo_awal) sdo_awal, max(x.sdo_akhir) sdo_akhir, sum(x.sdo_jumlah)::int sdo_jumlah, sum(x.truk_jumlah)::int truk_jumlah,
           min(x.kirim_pertama) kirim_pertama, sum(x.kirim_ton) kirim_ton, min(x.tgl_order) tgl_order
    from (select split_part(b.distributor, ' - ', 1) kode, split_part(b.order_no, ' - ', 1) o, min(b.sdo) sdo_awal, max(b.sdo) sdo_akhir,
                 count(distinct b.sdo)::int sdo_jumlah, count(distinct b.nomor_truk)::int truk_jumlah, min(b.tanggal) kirim_pertama, sum(b.ton) kirim_ton,
                 min(b.tanggal_order) tgl_order
          from sementrack.sellin_bnn b where b.sdo is not null and split_part(b.order_no, ' - ', 1) in (select no_order from sementrack.rekap_do) group by 1, 2
          union all
          select split_part(m.distributor, ' - ', 1), split_part(m.order_no, ' - ', 1), m.sdo_awal, m.sdo_akhir, m.sdo_jumlah, m.truk_jumlah, m.kirim_pertama,
                 round(m.delivery_qty * m.kg / 1000, 3), m.tanggal_order
          from sementrack.sellin_po_mortar m where m.sdo_jumlah > 0 and split_part(m.order_no, ' - ', 1) in (select no_order from sementrack.rekap_do)) x
    group by 1, 2;
  create index on rdo_s (o);
  analyze rdo_s;

  delete from sementrack.rekap_do_tiro;
  insert into sementrack.rekap_do_tiro (tahun, jenis, baris, tiro_kode, tiro_tanggal, estimasi_kirim, kirim_terakhir, tiro_ton, tiro_kirim, tiro_tolak,
    alasan_tolak, tiro_asal, tiro_posisi, status_tiro, ton_order_rekap, selisih_ton, erp_kapal, erp_sdo, erp_ton, erp_ton_grr, kapal_beda,
    sdo_awal, sdo_akhir, sdo_jumlah, truk_jumlah, kirim_pertama, kirim_ton, kode_wilayah, akun_lain, dobel, saran_order, mortar, sumber)
  with r0 as (select r.*, coalesce(w.tiro_kode, wa.tiro_kode) kode,
                case when coalesce(r.status, '') <> 'CANCEL' and r.no_order is not null
                     then row_number() over (partition by r.tahun, r.jenis, r.no_order, r.tgl_do, r.ton, coalesce(r.semen, ''), coalesce(r.kapal, ''), coalesce(r.wilayah, '')
                                             order by r.baris) else 1 end rn,
                sum(case when coalesce(r.status, '') <> 'CANCEL' then r.ton end) over (partition by r.tahun, r.no_order, r.tgl_do) s_tgl
         from sementrack.rekap_do r
         left join sementrack.rekapdo_wilayah w on w.wilayah = r.wilayah left join sementrack.rekapdo_wilayah_auto wa on wa.wilayah = r.wilayah),
  -- order TIRO: utamakan akun wilayahnya; akun lain hanya kalau nomor, tanggal DAN ton sama
  -- (nomor order TIRO berurut per akun, jadi nomor yang sama di akun lain sering ada di awal bulan)
  r1 as (select r0.*, t.kode t_kode, t.order_no t_order, t.tanggal_order, t.estimasi_kirim, t.kirim_terakhir, t.ton_order, t.ton_kirim, t.ton_tolak,
                t.alasan_tolak, t.asal, t.ada_belum_verifikasi, t.mortar
         from r0 left join lateral (
           select t.* from rdo_t t
           where t.order_no = r0.no_order
             and (t.kode = r0.kode
                  or (abs(t.tanggal_order - r0.tgl_do) <= case when r0.kode is null then 7 else 0 end
                      and (abs(t.ton_order + t.ton_tolak - coalesce(r0.ton, 0)) <= greatest(1, 0.05 * coalesce(r0.ton, 0))
                           or abs(t.ton_order + t.ton_tolak - coalesce(r0.s_tgl, 0)) <= greatest(1, 0.05 * coalesce(r0.s_tgl, 0))
                           or abs(t.ton_order - coalesce(r0.s_tgl, 0)) <= greatest(1, 0.05 * coalesce(r0.s_tgl, 0)))))
           order by coalesce(t.kode = r0.kode, false) desc, abs(t.tanggal_order - r0.tgl_do), abs(t.ton_order - coalesce(r0.ton, 0)) limit 1) t on true),
  -- total Rekap per order: semua baris, dan tanpa baris kembar (nomor, tanggal, ton, kapal sama)
  r as (select r1.*,
               sum(case when coalesce(r1.status, '') <> 'CANCEL' then r1.ton end) over w s_all,
               sum(case when coalesce(r1.status, '') <> 'CANCEL' and r1.rn = 1 then r1.ton end) over w s_unik,
               r1.ton_order + r1.ton_tolak t_tot
        from r1 window w as (partition by coalesce(r1.t_kode, r1.kode), r1.no_order, r1.tahun)),
  -- Rekap dianggap sama dengan TIRO kalau sama dengan ton yang diterima ITP, atau dengan ton order termasuk yang ditolak (selisih <= 5%)
  -- baris kembar dianggap dobel hanya kalau tanpa baris itu total Rekap jadi sama dengan TIRO
  g0 as (select r.*,
                abs(r.s_all - r.ton_order) <= greatest(1, 0.05 * r.ton_order) or abs(r.s_all - r.t_tot) <= greatest(1, 0.05 * r.t_tot) sama_all,
                abs(r.s_unik - r.ton_order) <= greatest(1, 0.05 * r.ton_order) or abs(r.s_unik - r.t_tot) <= greatest(1, 0.05 * r.t_tot) sama_unik
         from r),
  g1 as (select g0.*, (g0.t_order is not null and not g0.sama_all and g0.sama_unik) pakai_unik from g0),
  g as (select g1.*, case when g1.pakai_unik then g1.s_unik else g1.s_all end s_pakai from g1)
  select r.tahun, r.jenis, r.baris, coalesce(r.t_kode, sx.kode, r.kode), r.tanggal_order, r.estimasi_kirim, r.kirim_terakhir, r.ton_order, r.ton_kirim, r.ton_tolak,
    r.alasan_tolak, r.asal, v_posisi,
    case when r.status = 'CANCEL' then 'Batal'
         when r.no_order is null or r.no_order !~ '^[0-9]+$' then 'Tanpa no. order'
         when r.t_order is null and sx.o is not null then 'Terkirim'
         when r.t_order is null and r.tgl_do > coalesce(v_batas, v_posisi) then 'Menunggu data TIRO'
         when r.t_order is null then 'Belum ada di TIRO'
         when r.ton_order = 0 and r.ton_tolak > 0 then 'Ditolak ITP'
         when r.ada_belum_verifikasi = 1 then 'Belum verifikasi ITP'
         when r.ton_kirim >= r.ton_order - 0.01 then 'Terkirim'
         when r.ton_kirim > 0 then 'Terkirim sebagian'
         else 'Belum dikirim' end,
    r.s_pakai,
    -- selisih terhadap ton diterima ITP; kalau Rekap = order termasuk yang ditolak, selisihnya terhadap angka itu (yang ditolak tampil terpisah)
    case when r.t_order is null or coalesce(r.status, '') = 'CANCEL' then null
         when abs(r.s_pakai - r.ton_order) <= greatest(1, 0.05 * r.ton_order) then r.s_pakai - r.ton_order
         when abs(r.s_pakai - r.t_tot) <= greatest(1, 0.05 * r.t_tot) then r.s_pakai - r.t_tot
         else r.s_pakai - r.ton_order end,
    po.kapal, po.schedule_code, po.ton, po.ton_grr,
    case when po.kapal is not null and r.kapal is not null
          and upper(replace(replace(po.kapal, ',KM', ''), ' ', '')) <> upper(replace(replace(r.kapal, ',KM', ''), ' ', '')) then 1 else 0 end,
    sx.sdo_awal, sx.sdo_akhir, sx.sdo_jumlah, sx.truk_jumlah, sx.kirim_pertama, sx.kirim_ton,
    r.kode, case when r.kode is not null and coalesce(r.t_kode, sx.kode) is not null and coalesce(r.t_kode, sx.kode) <> r.kode then 1 else 0 end,
    case when r.pakai_unik and r.rn > 1 then 1 else 0 end, sg.order_no, coalesce(r.mortar, 0),
    case when r.t_order is not null then 'OS DO' when sx.o is not null then 'Sell In' end
  from g r
  left join lateral (select sd.* from rdo_s sd
                     where sd.o = r.no_order
                       and (sd.kode = r.t_kode
                            or (r.t_kode is null and (sd.kode = r.kode
                                or (sd.tgl_order = r.tgl_do and abs(sd.kirim_ton - coalesce(r.ton, 0)) <= greatest(1, 0.05 * coalesce(r.ton, 0))))))
                     order by coalesce(sd.kode = r.kode, false) desc limit 1) sx on true
  -- saran no. order: nomor beda tipis (±30), tanggal & ton sama, di akun yang sama, belum dipakai baris Rekap lain
  left join lateral (select t.order_no from rdo_t t
                     where r.t_order is null and sx.o is null and coalesce(r.status, '') <> 'CANCEL' and r.no_order ~ '^[0-9]{6,12}$'
                       and t.tanggal_order = r.tgl_do and (r.kode is null or t.kode = r.kode) and t.order_no ~ '^[0-9]{6,12}$'
                       and abs(t.order_no::bigint - r.no_order::bigint) between 1 and 30
                       and abs(t.ton_order - coalesce(r.ton, 0)) <= greatest(1, 0.05 * coalesce(r.ton, 0))
                       and not exists (select 1 from sementrack.rekap_do q where q.no_order = t.order_no)
                     order by abs(t.order_no::bigint - r.no_order::bigint) limit 1) sg on true
  left join lateral (select p.kapal, p.schedule_code, sum(p.ton) over () as ton, sum(p.ton_grr) over () as ton_grr
                     from sementrack.kapal_po p where r.po is not null and p.po_code = r.po limit 1) po on true;
end $f$;
drop view if exists sementrack.v_rekap_do;
create view sementrack.v_rekap_do as
select r.tahun, r.jenis, r.baris, r.tgl_do, r.daerah, r.wilayah, r.nama_do, r.ket_do, r.kapal, r.pel, r.tipe, r.semen, r.zak, r.ton, r.harga, r.total, r.cif,
       r.sj, r.kelipatan, r.no_order, r.ket, r.bnn, r.pr, r.po, r.sdo, r.mdo, r.bulan, r.status, r.warna, r.status_admin, r.diunggah,
       x.tiro_kode, x.tiro_tanggal, x.estimasi_kirim, x.kirim_terakhir, x.tiro_ton, x.tiro_kirim, x.tiro_tolak, x.alasan_tolak, x.tiro_asal, x.tiro_posisi,
       coalesce(x.status_tiro, 'Belum dicocokkan') as status_tiro, x.ton_order_rekap, x.selisih_ton,
       x.erp_kapal, x.erp_sdo, x.erp_ton, x.erp_ton_grr, coalesce(x.kapal_beda, 0) as kapal_beda,
       x.sdo_awal, x.sdo_akhir, x.sdo_jumlah, x.truk_jumlah, x.kirim_pertama, x.kirim_ton,
       x.kode_wilayah, coalesce(x.akun_lain, 0) as akun_lain, coalesce(x.dobel, 0) as dobel, x.saran_order, coalesce(x.mortar, 0) as mortar, x.sumber
from sementrack.rekap_do r left join sementrack.rekap_do_tiro x on x.tahun = r.tahun and x.jenis = r.jenis and x.baris = r.baris;
select sementrack.rekapdo_hitung();
