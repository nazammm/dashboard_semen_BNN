import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { escHtml } from '../lib/html';
import { addBasemap } from '../lib/basemap';
import { DataSource } from '../lib/data';
import { useAsync } from '../lib/hooks';
import { fmt, fmtIDR } from '../lib/format';
import { fmtDate } from '../lib/dates';
import type { Row } from '../lib/types';
import { erpDasar, useNamaDist } from '../lib/distErp';
import { rpZak, tambahPerKg, type PerKg } from '../lib/ongkosZak';
import { Control, EmptyBox, ErrorBox, Select, cx } from '../components/ui';
import { namaTransporter, namaTruk } from './RekapVendor';

/* ============================================================================
   Vendor → Rencana kirim → Simulasi: pilih asal (pabrik / terminal / pelabuhan / gudang) dan tujuan (kecamatan, zona kirim,
   atau gudang), jumlah muatan → pilihan perjalanan dan vendor yang disarankan. Semua dari data:
   - Perjalanan darat: rute jalan OSRM (router.project-osrm.org; hanya koordinat yang dikirim). Kalau rute melewati kapal
     penyeberangan (langkah 'ferry' dari OSRM) atau tidak ada rute jalan, ditandai.
   - Riwayat truk pabrik/terminal → gudang: Sell In TIRO (v_arus_kirim).
   - Vendor truk ke wilayah tujuan: ORDB019 + J073 12 bulan (v_angkut_lokasi): perjalanan, Rp/kg, ton per rit, terakhir.
   - Kapal: riwayat voyage distributor tujuan (v_kapal_riwayat): pelayaran, lama layar, lama bongkar.
   Urutan vendor dipilih pemakai (paling sering / termurah / terbaru), tanpa skor gabungan karangan.
============================================================================ */

const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);
const tgl = (v: unknown) => (v ? String(v).slice(0, 10) : '');
const fmtTon = (t: number) => fmt(t, Math.abs(t) < 10 && t % 1 ? 1 : 0);
const norm = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const judul = (s: unknown) => String(s ?? '').toLowerCase().replace(/(^|[\s(/.-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
const BUKAN_GUDANG = /VIRTUAL|TRANSIT|LULUT|AKSESORIS|CURAH/i;
type Titik = { lat: number; lng: number };
const jarakKm = (a: Titik, b: Titik) => {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
const bulanLalu = (k: number) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - k); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };

type Tempat = Titik & { key: string; nama: string; jenis: 'pabrik' | 'pelabuhan' | 'gudang' | 'kecamatan' | 'zona'; dist?: string; kunci?: string; kab?: string; kec?: string; zona?: string; dists?: Set<string>; toko?: number };
const URUT = [{ value: 'sering', label: 'Paling sering ke tujuan' }, { value: 'murah', label: 'Termurah per kg' }, { value: 'baru', label: 'Terakhir mengirim' }];
const SATUAN = [{ value: 'zak40', label: 'zak 40 kg' }, { value: 'zak50', label: 'zak 50 kg' }, { value: 'ton', label: 'ton' }];

export default function SimulasiKirim() {
  const dari = bulanLalu(11), sampai = bulanLalu(0);
  const load = useAsync(async () => {
    const [titik, gudang, wilayah, angkut, rapor, kapal, arus, zak] = await Promise.all([
      DataSource.titikPeta().catch(() => [] as Row[]), DataSource.gudangTitik().catch(() => [] as Row[]), DataSource.wilayahTitik().catch(() => null),
      DataSource.angkutLokasi(dari, sampai).catch(() => [] as Row[]), DataSource.vendorRapor().catch(() => [] as Row[]),
      DataSource.kapalRiwayat().catch(() => [] as Row[]), DataSource.arusKirim().catch(() => [] as Row[]),
      DataSource.ongkosZak(null, dari, sampai).catch(() => null),
    ]);
    return { titik, gudang, wilayah, angkut, rapor, kapal, arus, zak };
  }, [dari, sampai]);
  const nama = useNamaDist();
  const d = load.data;

  /* ---------- daftar tempat ---------- */
  const tempat = useMemo(() => {
    const asal: Tempat[] = [], tujuan: Tempat[] = [];
    const sudah = new Set<string>();
    (d?.titik || []).forEach(r => {
      if (!n(r.lat) || !n(r.lng)) return;
      const jenis = String(r.jenis) === 'pelabuhan' ? 'pelabuhan' : 'pabrik';
      const k = `${jenis}|${r.nama}`; if (sudah.has(k)) return; sudah.add(k);
      asal.push({ key: k, nama: String(r.nama), jenis, lat: n(r.lat), lng: n(r.lng), kunci: norm(r.kata_kunci) });
    });
    (d?.gudang || []).filter(r => n(r.lat) && n(r.lng) && !BUKAN_GUDANG.test(String(r.gudang))).forEach(r => {
      const t: Tempat = { key: `gudang|${r.dist_code}|${r.gudang}`, nama: `${judul(r.gudang)} · ${nama(r.dist_code)}`, jenis: 'gudang', dist: erpDasar(r.dist_code), lat: n(r.lat), lng: n(r.lng), kunci: norm(r.gudang) };
      asal.push(t); tujuan.push(t);
    });
    // kecamatan dan zona: titik tengah toko (v_wilayah_titik), ditimbang jumlah toko
    const kec = new Map<string, Tempat & { w: number }>(), zon = new Map<string, Tempat & { w: number }>();
    (d?.wilayah || []).forEach(r => {
      const w = n(r.toko); if (!w) return;
      const tambah = (m: Map<string, Tempat & { w: number }>, key: string, base: Omit<Tempat, 'lat' | 'lng' | 'key'>) => {
        const x = m.get(key) || { ...base, key, lat: 0, lng: 0, w: 0, dists: new Set<string>(), toko: 0 };
        x.lat = (x.lat * x.w + n(r.lat) * w) / (x.w + w); x.lng = (x.lng * x.w + n(r.lng) * w) / (x.w + w); x.w += w; x.toko = (x.toko || 0) + w; x.dists!.add(erpDasar(r.dist_code));
        m.set(key, x);
      };
      if (r.kecamatan) tambah(kec, `kec|${norm(r.kabupaten)}|${norm(r.kecamatan)}`, { nama: `${judul(r.kecamatan)}, ${judul(r.kabupaten) || '–'}`, jenis: 'kecamatan', kab: norm(r.kabupaten), kec: norm(r.kecamatan) });
      if (r.zona) tambah(zon, `zona|${norm(r.zona)}`, { nama: `Zona ${String(r.zona).toUpperCase()}`, jenis: 'zona', zona: norm(r.zona) });
    });
    tujuan.push(...[...kec.values()].sort((a, b) => a.nama.localeCompare(b.nama)), ...[...zon.values()].sort((a, b) => a.nama.localeCompare(b.nama)));
    return { asal, tujuan };
  }, [d, nama]);

  const [asalK, setAsalK] = useState('');
  const [tujuanK, setTujuanK] = useState('');
  const [jumlah, setJumlah] = useState('600');
  const [satuan, setSatuan] = useState('zak40');
  const [urut, setUrut] = useState('sering');
  const asal = tempat.asal.find(t => t.key === asalK) || null;
  const tujuan = tempat.tujuan.find(t => t.key === tujuanK) || null;
  const ton = Math.max(0, Number(jumlah.replace(',', '.')) || 0) * (satuan === 'zak40' ? 0.04 : satuan === 'zak50' ? 0.05 : 1);

  /* ---------- rute jalan OSRM ---------- */
  type Rute = { km: number; menit: number; ferry: boolean; garis: [number, number][] } | 'gagal' | 'tidak-ada';
  const [rute, setRute] = useState<Record<string, Rute>>({});
  const kunciRute = asal && tujuan ? `${asal.lng.toFixed(4)},${asal.lat.toFixed(4)};${tujuan.lng.toFixed(4)},${tujuan.lat.toFixed(4)}` : '';
  useEffect(() => {
    if (!kunciRute || rute[kunciRute]) return;
    let hidup = true;
    fetch(`https://router.project-osrm.org/route/v1/driving/${kunciRute}?overview=full&geometries=geojson&steps=true`)
      .then(r => r.json())
      .then(j => {
        if (!hidup) return;
        if (j.code === 'NoRoute' || !j.routes?.[0]) { setRute(x => ({ ...x, [kunciRute]: 'tidak-ada' })); return; }
        const r0 = j.routes[0];
        const ferry = (r0.legs || []).some((l: any) => (l.steps || []).some((s: any) => s.mode === 'ferry'));
        setRute(x => ({ ...x, [kunciRute]: { km: r0.distance / 1000, menit: r0.duration / 60, ferry, garis: r0.geometry.coordinates.map((c: number[]) => [c[1], c[0]]) } }));
      })
      .catch(() => hidup && setRute(x => ({ ...x, [kunciRute]: 'gagal' })));
    return () => { hidup = false; };
  }, [kunciRute]); // eslint-disable-line react-hooks/exhaustive-deps
  const r = kunciRute ? rute[kunciRute] : undefined;
  const lurus = asal && tujuan ? jarakKm(asal, tujuan) : 0;

  /* ---------- vendor truk ke tujuan ---------- */
  const vendor = useMemo(() => {
    if (!tujuan || !d) return [];
    const cocokTujuan = (x: Row) => tujuan.jenis === 'kecamatan' ? norm(x.kecamatan) === tujuan.kec && (!tujuan.kab || norm(x.kabupaten) === tujuan.kab)
      : tujuan.jenis === 'zona' ? norm(x.zona) === tujuan.zona : false;
    type V = { zk?: PerKg; nama: string; dists: Set<string>; distAsal: boolean; truk: Map<string, number>; trip: number; ton: number; biaya: number; tonB: number; terakhir: string; isiTon: number; kap: number; tonEst: number; telat: number };
    const m = new Map<string, V>();
    d.angkut.filter(x => !/^\(tanpa/i.test(String(x.transporter)) && cocokTujuan(x)).forEach(x => {
      const k = namaTransporter(x.transporter);
      const v = m.get(k) || { nama: k, dists: new Set<string>(), distAsal: false, truk: new Map<string, number>(), trip: 0, ton: 0, biaya: 0, tonB: 0, terakhir: '', isiTon: 0, kap: 0, tonEst: 0, telat: 0 };
      const ds = erpDasar(x.dist_code); v.dists.add(ds); if (asal?.dist && asal.dist === ds) v.distAsal = true;
      const tr = namaTruk(x.truk); if (tr) v.truk.set(tr, (v.truk.get(tr) || 0) + n(x.trip));
      v.trip += n(x.trip); v.ton += n(x.ton_kirim); v.biaya += n(x.biaya); v.tonB += n(x.ton_berbiaya); if (tgl(x.terakhir) > v.terakhir) v.terakhir = tgl(x.terakhir);
      m.set(k, v);
    });
    // bayar truk per zak sungguhan ke tujuan ini (ongkos baris ORDB019, 40 kg dan 50 kg sendiri)
    (d.zak || []).filter(x => tujuan.jenis === 'kecamatan' ? norm(x.kecamatan) === tujuan.kec && (!tujuan.kab || norm(x.kabupaten) === tujuan.kab)
      : tujuan.jenis === 'zona' && norm(x.zona_kirim) === tujuan.zona).forEach(x => {
      const v = m.get(namaTransporter(x.transporter)); if (!v) return;
      if (!v.zk) v.zk = new Map(); tambahPerKg(v.zk, x);
    });
    d.rapor.filter(x => tgl(x.periode) >= dari).forEach(x => {
      const v = m.get(namaTransporter(x.transporter)); if (!v || !v.dists.has(erpDasar(x.dist_code))) return;
      v.isiTon += n(x.ton_isi); v.kap += n(x.kapasitas); v.tonEst += n(x.ton_est); v.telat += n(x.ton_telat);
    });
    const rows = [...m.values()].map(v => {
      const rpKg = v.tonB > 0 ? v.biaya / v.tonB / 1000 : null;
      // per zak sungguhan kalau ada; kalau tidak per kg x berat zak
      const rp40 = rpZak(v.zk, 40) ?? (rpKg == null ? null : rpKg * 40), rp50 = rpZak(v.zk, 50) ?? (rpKg == null ? null : rpKg * 50);
      const asli40 = rpZak(v.zk, 40) != null, asli50 = rpZak(v.zk, 50) != null;
      return { ...v, rpKg, rp40, rp50, asli40, asli50, perRit: v.trip > 0 ? v.ton / v.trip : null,
        isi: v.kap > 0 ? v.isiTon / v.kap : null, tepat: v.tonEst > 0 ? 1 - v.telat / v.tonEst : null };
    });
    const harga = (v: typeof rows[number]) => (satuan === 'zak50' ? v.rp50 : satuan === 'zak40' ? v.rp40 : v.rpKg);
    rows.sort((a, b) => Number(b.distAsal) - Number(a.distAsal) || (urut === 'murah' ? (harga(a) ?? 1e9) - (harga(b) ?? 1e9)
      : urut === 'baru' ? b.terakhir.localeCompare(a.terakhir) : b.trip - a.trip) || b.trip - a.trip);
    return rows;
  }, [d, tujuan, asal, urut, dari, satuan]);

  /* ---------- riwayat Sell In pabrik / terminal / pelabuhan ITP → gudang ---------- */
  const arus = useMemo(() => {
    if (!asal || !tujuan || !d || asal.jenis === 'gudang') return null;
    const kunci = asal.kunci || norm(asal.nama);
    const rs = d.arus.filter(x => kunci && norm(x.asal).includes(kunci) && (tujuan.jenis !== 'gudang' || (erpDasar(x.dist_code) === tujuan.dist && (norm(x.tujuan).includes(tujuan.kunci || '') || (tujuan.kunci || '').includes(norm(x.tujuan))))));
    if (!rs.length) return null;
    const s = rs.reduce<{ ton: number; kirim: number; truk: number; sampai: string }>((a, x) => ({ ton: a.ton + n(x.ton), kirim: a.kirim + n(x.pengiriman), truk: a.truk + n(x.truk), sampai: tgl(x.sampai) > a.sampai ? tgl(x.sampai) : a.sampai }), { ton: 0, kirim: 0, truk: 0, sampai: '' });
    return { ...s, tujuan: [...new Set(rs.map(x => judul(x.tujuan)))].slice(0, 4) };
  }, [asal, tujuan, d]);

  /* ---------- kapal ke distributor tujuan ---------- */
  const kapal = useMemo(() => {
    if (!tujuan || !d) return [];
    const dists = tujuan.jenis === 'gudang' ? new Set([tujuan.dist!]) : tujuan.dists || new Set<string>();
    const kunciAsal = asal && asal.jenis !== 'gudang' ? norm(asal.nama).replace(/^(PELABUHAN|GUDANG INDOCEMENT|TERMINAL INDOCEMENT)\s+/, '').split(' ')[0] : '';
    type K = { rute: string; dariAsal: boolean; voyage: number; ton: number; tonN: number; layar: number; layarN: number; bongkar: number; bongkarN: number; kapal: Set<string>; terakhir: string };
    const m = new Map<string, K>();
    d.kapal.filter(x => dists.has(erpDasar(x.dist_code))).forEach(x => {
      const pa = judul(String(x.port_asal || '').replace(/^PEL\.?\s*/i, '')), pt = judul(String(x.port_tujuan || '').replace(/^PEL\.?\s*/i, ''));
      const k = `${pa} → ${pt}`;
      const v = m.get(k) || { rute: k, dariAsal: !!kunciAsal && norm(pa).includes(kunciAsal), voyage: 0, ton: 0, tonN: 0, layar: 0, layarN: 0, bongkar: 0, bongkarN: 0, kapal: new Set<string>(), terakhir: '' };
      v.voyage++; if (x.ton != null) { v.ton += n(x.ton); v.tonN++; } if (x.hari_layar != null) { v.layar += n(x.hari_layar); v.layarN++; }
      if (x.hari_bongkar != null) { v.bongkar += n(x.hari_bongkar); v.bongkarN++; }
      v.kapal.add(judul(String(x.kapal || '').replace(/,\s*KM$/i, ''))); const t = tgl(x.berangkat) || tgl(x.sandar); if (t > v.terakhir) v.terakhir = t;
      m.set(k, v);
    });
    return [...m.values()].sort((a, b) => Number(b.dariAsal) - Number(a.dariAsal) || b.voyage - a.voyage);
  }, [d, tujuan, asal]);

  if (load.error) return <ErrorBox error={load.error} />;
  if (!d) return <div className="h-[300px] skel rounded-md" />;

  const top = vendor[0];
  const rit = top?.perRit ? Math.ceil(ton / top.perRit) : null;
  // perkiraan biaya: zak x tarif per zak sungguhan (kalau muatan dalam zak), kalau ton: per kg x berat
  const jumlahN = Math.max(0, Number(jumlah.replace(',', '.')) || 0);
  const biayaVendor = (v?: typeof vendor[number]) => (!v ? null : satuan === 'zak40' ? (v.rp40 == null ? null : v.rp40 * jumlahN)
    : satuan === 'zak50' ? (v.rp50 == null ? null : v.rp50 * jumlahN) : v.rpKg == null ? null : v.rpKg * ton * 1000);
  const biaya = biayaVendor(top);
  const darat = r && typeof r === 'object' ? r : null;
  const lautPerlu = r === 'tidak-ada' || (darat?.ferry ?? false);
  const opsiAsal = [
    { label: 'Pabrik & terminal Indocement', items: tempat.asal.filter(t => t.jenis === 'pabrik') },
    { label: 'Pelabuhan', items: tempat.asal.filter(t => t.jenis === 'pelabuhan') },
    { label: 'Gudang distributor', items: tempat.asal.filter(t => t.jenis === 'gudang') },
  ];
  const opsiTujuan = [
    { label: 'Kecamatan (titik tengah toko)', items: tempat.tujuan.filter(t => t.jenis === 'kecamatan') },
    { label: 'Zona kirim', items: tempat.tujuan.filter(t => t.jenis === 'zona') },
    { label: 'Gudang distributor', items: tempat.tujuan.filter(t => t.jenis === 'gudang') },
  ];

  return (
    <div className="card mb-4">
      <h2 className="text-[15px] font-semibold mb-1">Simulasi kirim</h2>
      <p className="text-[12.5px] text-soft mb-3">Pilih dari mana dan ke mana; perjalanan dan vendor disarankan dari riwayat pengiriman 12 bulan terakhir.</p>
      <div className="flex flex-wrap items-end gap-3">
        <Control label="Dari">
          <select value={asalK} onChange={e => setAsalK(e.target.value)} style={{ minWidth: 250 }}>
            <option value="">Pilih asal…</option>
            {opsiAsal.map(g => g.items.length > 0 && <optgroup key={g.label} label={g.label}>{g.items.map(t => <option key={t.key} value={t.key}>{t.nama}</option>)}</optgroup>)}
          </select>
        </Control>
        <Control label="Ke">
          <select value={tujuanK} onChange={e => setTujuanK(e.target.value)} style={{ minWidth: 250 }}>
            <option value="">Pilih tujuan…</option>
            {opsiTujuan.map(g => g.items.length > 0 && <optgroup key={g.label} label={g.label}>{g.items.map(t => <option key={t.key} value={t.key}>{t.nama}</option>)}</optgroup>)}
          </select>
        </Control>
        <Control label="Muatan">
          <div className="flex gap-1.5">
            <input type="number" min={0} value={jumlah} onChange={e => setJumlah(e.target.value)} style={{ width: 100 }} />
            <select value={satuan} onChange={e => setSatuan(e.target.value)} aria-label="Satuan muatan">{SATUAN.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          </div>
        </Control>
        <Select label="Urutkan vendor" value={urut} onChange={e => setUrut(e.target.value)} style={{ minWidth: 190 }} options={URUT} />
      </div>
      {d.wilayah == null && <p className="text-[12px] text-amber mt-2">Tujuan kecamatan / zona butuh view v_wilayah_titik: jalankan 48_pemesan_promo.sql di SSMS.</p>}

      {!asal || !tujuan ? (
        <div className="mt-4"><EmptyBox>Pilih asal dan tujuan untuk melihat perjalanan dan vendor yang disarankan.</EmptyBox></div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] max-[1100px]:grid-cols-1 gap-4 mt-4">
          <div className="grid gap-3 content-start">
            <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(160px,1fr))]">
              <div className="kartu-angka"><div className="text-[12px] text-soft">Muatan</div><div className="text-[22px] font-semibold">{fmtTon(ton)} <span className="text-[12px] font-normal text-soft">ton</span></div>
                <div className="text-[11.5px] text-faint">{fmt(Math.round(ton / 0.04))} zak 40 kg atau {fmt(Math.round(ton / 0.05))} zak 50 kg</div></div>
              <div className="kartu-angka"><div className="text-[12px] text-soft">Jarak jalan</div>
                <div className="text-[22px] font-semibold">{darat ? fmt(darat.km, 0) : r === undefined ? '…' : '–'} <span className="text-[12px] font-normal text-soft">km</span></div>
                <div className="text-[11.5px] text-faint">{darat ? `±${fmt(darat.menit / 60, 1)} jam nyetir${darat.ferry ? ' · termasuk penyeberangan' : ''}` : r === 'tidak-ada' ? 'tidak ada jalan darat' : r === 'gagal' ? 'server rute tidak bisa dihubungi' : 'menghitung rute…'} · garis lurus {fmt(lurus, 0)} km</div></div>
              <div className="kartu-angka"><div className="text-[12px] text-soft">Vendor disarankan</div><div className="text-[16px] font-semibold leading-snug mt-1">{top?.nama || '–'}</div>
                <div className="text-[11.5px] text-faint">{top ? `${fmt(top.trip)} rit ke tujuan ini${top.distAsal ? ', vendor distributor asal' : ''}` : 'belum ada riwayat truk ke tujuan ini'}</div></div>
              <div className="kartu-angka"><div className="text-[12px] text-soft">Perkiraan biaya truk</div><div className="text-[22px] font-semibold">{biaya != null ? fmtIDR(biaya) : '–'}</div>
                <div className="text-[11.5px] text-faint">{top && (top.rp40 != null || top.rp50 != null) ? `${top.rp40 == null ? '–' : fmtIDR(top.rp40)}/zak 40 · ${top.rp50 == null ? '–' : fmtIDR(top.rp50)}/zak 50` : 'tarif belum tercatat'}{rit ? ` · ±${fmt(rit)} rit @ ${fmtTon(top!.perRit!)} t` : ''}</div></div>
            </div>

            <div className="rounded-md border border-line p-3">
              <div className="text-[13px] font-semibold mb-1.5">Pilihan perjalanan</div>
              <ul className="list-none p-0 m-0 grid gap-2 text-[13px]">
                <li className={cx('rounded-md p-2.5', !lautPerlu && darat ? 'bg-[#eef6f1]' : 'bg-surface2/60')}>
                  <b>Darat (truk) langsung</b>{!lautPerlu && darat && <span className="text-green text-[12px] font-semibold"> · disarankan</span>}
                  <div className="text-soft text-[12.5px] mt-0.5">
                    {darat ? <>{fmt(darat.km, 0)} km, ±{fmt(darat.menit / 60, 1)} jam nyetir (tanpa muat-bongkar){darat.ferry && ', lewat kapal penyeberangan'}.</>
                      : r === 'tidak-ada' ? 'Tidak ada rute jalan darat antara dua titik ini (beda pulau tanpa penyeberangan).' : r === 'gagal' ? 'Rute jalan belum bisa dihitung (server rute tidak bisa dihubungi).' : 'Menghitung rute…'}
                    {' '}{vendor.length ? `${fmt(vendor.length)} vendor pernah mengirim ke tujuan ini.` : 'Belum ada riwayat truk ke tujuan ini.'}
                    {arus && <> Riwayat Sell In dari asal ini: {fmt(arus.kirim)} pengiriman, {fmtTon(arus.ton)} ton{arus.kirim ? `, rata-rata ${fmtTon(arus.ton / arus.kirim)} t per pengiriman` : ''}{arus.sampai && `, terakhir ${fmtDate(arus.sampai)}`} ({arus.tujuan.join(', ')}).</>}
                  </div>
                </li>
                {kapal.length > 0 && (
                  <li className={cx('rounded-md p-2.5', lautPerlu ? 'bg-[#eef3f8]' : 'bg-surface2/60')}>
                    <b>Laut (kapal) lalu truk</b>{lautPerlu && <span className="text-[#1D5F8A] text-[12px] font-semibold"> · disarankan</span>}
                    <div className="text-soft text-[12.5px] mt-0.5">
                      Rute kapal distributor tujuan: {kapal.slice(0, 3).map(k => `${k.rute} (${fmt(k.voyage)}x${k.layarN ? `, layar ±${fmt(k.layar / k.layarN, 1)} hari` : ''}${k.bongkarN ? `, bongkar ±${fmt(k.bongkar / k.bongkarN, 1)} hari` : ''})`).join('; ')}.
                      Setelah bongkar, truk dari pelabuhan / gudang ke tujuan memakai vendor di bawah.
                    </div>
                  </li>
                )}
              </ul>
            </div>
          </div>
          <PetaSimulasi asal={asal} tujuan={tujuan} garis={darat?.garis || null} />
        </div>
      )}

      {asal && tujuan && vendor.length > 0 && (
        <div className="overflow-x-auto mt-4">
          <table className="tbl-dense !min-w-[900px]">
            <caption className="sr-only">Vendor truk ke tujuan</caption>
            <thead><tr>
              <th>Vendor</th><th>Armada</th><th>Distributor</th><th className="num">Rit ke tujuan</th><th className="num">Ton/rit</th>
              <th className="num">Rp/zak 40</th><th className="num">Rp/zak 50</th><th className="num">Perkiraan biaya</th><th className="num">Isi truk</th><th className="num">Tepat jadwal</th><th className="num">Terakhir</th>
            </tr></thead>
            <tbody>
              {vendor.slice(0, 15).map((v, i) => (
                <tr key={v.nama} className={cx(i === 0 && 'bg-[#f3f7f5]')}>
                  <td className="font-medium">{v.nama}{i === 0 && <span className="text-green text-[11.5px] font-semibold"> · disarankan</span>}</td>
                  <td className="text-[12px] text-soft">{[...v.truk.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t]) => t).join(', ') || '–'}</td>
                  <td className="text-[12px]">{[...v.dists].map(nama).join(', ')}</td>
                  <td className="num font-mono">{fmt(v.trip)}</td>
                  <td className="num font-mono">{v.perRit == null ? '–' : fmtTon(v.perRit)}</td>
                  <td className={cx('num font-mono', !v.asli40 && 'text-faint')} title={v.asli40 ? 'Ongkos baris ORDB019 zak 40 kg' : 'Belum ada zak 40 kg ke sini: per kg x 40'}>{v.rp40 == null ? '–' : fmt(v.rp40)}</td>
                  <td className={cx('num font-mono', !v.asli50 && 'text-faint')} title={v.asli50 ? 'Ongkos baris ORDB019 zak 50 kg' : 'Belum ada zak 50 kg ke sini: per kg x 50'}>{v.rp50 == null ? '–' : fmt(v.rp50)}</td>
                  <td className="num font-mono">{biayaVendor(v) == null ? '–' : fmtIDR(biayaVendor(v)!)}</td>
                  <td className={cx('num font-mono', v.isi != null && v.isi < 0.8 && 'text-amber')}>{v.isi == null ? '–' : `${fmt(v.isi * 100, 0)}%`}</td>
                  <td className={cx('num font-mono', v.tepat != null && v.tepat < 0.9 && 'text-red')}>{v.tepat == null ? '–' : `${fmt(v.tepat * 100, 0)}%`}</td>
                  <td className="num font-mono whitespace-nowrap">{v.terakhir ? fmtDate(v.terakhir) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[12px] text-faint mt-2">
            Vendor distributor asal (gudang yang dipilih) didahulukan, lalu diurutkan menurut pilihan "Urutkan vendor". Rp/zak = ongkos baris ORDB019 untuk zak 40 / 50 kg ke tujuan ini
            (abu-abu = belum ada zak berat itu ke sini, jadi per kg x berat); perkiraan biaya = jumlah zak x Rp/zak vendor itu. Ongkos kapal belum ada di data.
          </p>
        </div>
      )}
    </div>
  );
}

function PetaSimulasi({ asal, tujuan, garis }: { asal: Tempat; tujuan: Tempat; garis: [number, number][] | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const peta = useRef<L.Map | null>(null);
  const lapis = useRef<L.LayerGroup | null>(null);
  useEffect(() => {
    if (!ref.current || peta.current) return;
    const m = L.map(ref.current, { scrollWheelZoom: false }); addBasemap(m); peta.current = m; lapis.current = L.layerGroup().addTo(m);
    return () => { m.remove(); peta.current = null; };
  }, []);
  useEffect(() => {
    const m = peta.current, g = lapis.current; if (!m || !g) return;
    g.clearLayers();
    const label = (t: Tempat, teks: string, warna: string) => L.marker([t.lat, t.lng], { icon: L.divIcon({ className: '', iconAnchor: [20, 10],
      html: `<div style="background:${warna};color:#fff;font:600 11px/1 system-ui;padding:4px 6px;border-radius:4px;white-space:nowrap">${teks}</div>` }) }).bindTooltip(escHtml(t.nama)).addTo(g);
    label(asal, 'DARI', '#151A21'); label(tujuan, 'KE', '#2E7D4F');
    L.polyline(garis || [[asal.lat, asal.lng], [tujuan.lat, tujuan.lng]], { color: '#B45309', weight: 4, opacity: 0.85, dashArray: garis ? undefined : '6 6' }).addTo(g);
    m.fitBounds(L.latLngBounds(garis || [[asal.lat, asal.lng], [tujuan.lat, tujuan.lng]]).pad(0.15));
  }, [asal, tujuan, garis]);
  return <div ref={ref} className="rounded-md border border-[var(--line,#E2E5EA)]" style={{ height: 380 }} />;
}
