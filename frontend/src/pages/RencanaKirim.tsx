import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { escHtml } from '../lib/html';
import { addBasemap } from '../lib/basemap';
import { DataSource } from '../lib/data';
import { useAsync } from '../lib/hooks';
import { fmt, fmtIDR, PALETTE } from '../lib/format';
import { fmtDate } from '../lib/dates';
import type { Row } from '../lib/types';
import { MultiSelect } from '../components/MultiSelect';
import { daftar, semua } from '../lib/saring';
import { Control, EmptyBox, ErrorBox, Select, cx } from '../components/ui';

/* ============================================================================
   Logistik → Darat → Rencana kirim.
   1. Pilih distributor + zona kirim (zona J073) + ton → transporter yang paling cocok dari riwayat 6 bulan
      (Rp/ton, isi per rit, seberapa sering ke zona itu) dan jumlah truk = ton / isi per rit.
   2. Simulasi: toko dengan DO belum terkirim (OS DO toko) di zona itu, gudang asal disarankan (gudang di DO + stok + jarak),
      urutan kunjungan tetangga terdekat, dibagi per truk sesuai kapasitas. Rute jalan sungguhan dari OSRM (router.project-osrm.org,
      hanya koordinat yang dikirim, tanpa nama toko); kalau tidak bisa dihubungi, garis lurus.
   3. Kalau distributor ini pernah dikirim lewat laut: kapal dari riwayat voyage (ton rata-rata, lama layar, telat).
============================================================================ */

const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);
const fmtTon = (t: number) => fmt(t, Math.abs(t) < 10 && t % 1 ? 1 : 0);
const tgl = (v: unknown) => (v ? String(v).slice(0, 10) : '');
const BUKAN_GUDANG = /VIRTUAL|TRANSIT|LULUT|AKSESORIS|CURAH/i;
type Titik = { lat: number; lng: number };
const jarakKm = (a: Titik, b: Titik) => {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
const awalBulan = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;

type Toko = Titik & { kode: string; nama: string; ton: number; tonNon: number; doN: number; umur: number; gudang: string };
const SEMEN = /^(CMT|RJW|CWC)/i;
type Henti = { toko: Toko; ton: number };
type Truk = { no: number; henti: Henti[]; ton: number; kmLurus: number; km?: number; menit?: number; garis?: [number, number][] };

export default function RencanaKirim() {
  const enamBulan = useMemo(() => { const d = new Date(); d.setMonth(d.getMonth() - 5); return awalBulan(d) < '2026-01-01' ? '2026-01-01' : awalBulan(d); }, []);
  const kini = awalBulan(new Date());
  const load = useAsync(async () => {
    const [os, angkut, gudang, stok, toko, kapal, non] = await Promise.all([
      DataSource.osDoToko(), DataSource.angkutLokasi(enamBulan, kini).catch(() => [] as Row[]), DataSource.gudangTitik(),
      DataSource.stockPetaTerakhir().catch(() => [] as Row[]), DataSource.tokoMaster(), DataSource.kapalRiwayat().catch(() => [] as Row[]),
      DataSource.osDoTokoNon().catch(() => [] as Row[]),
    ]);
    return { os, angkut, gudang, stok, toko, kapal, non };
  }, [enamBulan, kini]);

  const [dist, setDist] = useState('');
  const [zona, setZona] = useState('all');
  const [tonIsi, setTonIsi] = useState('');
  const [asal, setAsal] = useState('');
  const [kapPilih, setKapPilih] = useState('');
  const [vendor, setVendor] = useState('');
  const [ikutNon, setIkutNon] = useState(true);

  const d = load.data;
  const namaDist = useMemo(() => {
    const m = new Map<string, string>();
    (d?.os || []).forEach(r => { if (r.dist_nama) m.set(String(r.dist_code), String(r.dist_nama)); });
    return m;
  }, [d]);
  const dists = useMemo(() => [...new Set([...(d?.os || []), ...(d?.angkut || [])].map(r => String(r.dist_code)))].sort((a, b) => (namaDist.get(a) || a).localeCompare(namaDist.get(b) || b)), [d, namaDist]);
  useEffect(() => { if (!dist && dists.length) {
    // bawaan: distributor dengan OS DO toko terbanyak
    const ton = new Map<string, number>(); (d?.os || []).forEach(r => ton.set(String(r.dist_code), (ton.get(String(r.dist_code)) || 0) + n(r.ton_sisa)));
    setDist([...dists].sort((a, b) => (ton.get(b) || 0) - (ton.get(a) || 0))[0]);
  } }, [dists, dist, d]);

  const osDist = useMemo(() => (d?.os || []).filter(r => String(r.dist_code) === dist && n(r.ton_sisa) > 0), [d, dist]);
  // DO non-semen yang belum dikirim (J073, 44_muatan.sql); yang beratnya belum diketahui dihitung terpisah
  const nonDist = useMemo(() => (d?.non || []).filter(r => String(r.dist_code) === dist && n(r.qty_sisa) > 0).map(r => Object.assign({}, r, { _non: true }) as Row), [d, dist]);
  const zonaOpsi = useMemo(() => {
    const ton = new Map<string, number>();
    osDist.forEach(r => { const z = String(r.zona_kirim || '(tanpa zona)'); ton.set(z, (ton.get(z) || 0) + n(r.ton_sisa)); });
    (d?.angkut || []).filter(r => String(r.dist_code) === dist).forEach(r => { const z = String(r.zona); if (!ton.has(z)) ton.set(z, 0); });
    return [...ton.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([z, t]) => ({ value: z, label: z, ket: t > 0 ? `${fmtTon(t)} t belum kirim` : undefined }));
  }, [osDist, d, dist]);
  useEffect(() => { setZona(zonaOpsi.find(o => o.ket)?.value || 'all'); setAsal(''); setVendor(''); setKapPilih(''); setTonIsi(''); }, [dist]); // eslint-disable-line react-hooks/exhaustive-deps
  const zonaCocok = (z: unknown) => semua(zona) || daftar(zona).includes(String(z || '(tanpa zona)'));
  // setelah zonaCocok (dipakai di sini; sebelumnya dipanggil sebelum dibuat -> halaman error kalau ada DO non-semen tanpa berat)
  const nonTanpaBerat = nonDist.filter(r => r.ton_sisa == null && zonaCocok(r.zona_kirim)).length;

  /* ---------- toko yang menunggu kiriman ---------- */
  const tokoMenunggu = useMemo(() => {
    const posisi = new Map<string, Titik & { nama: string }>();
    (d?.toko || []).forEach(t => { const lat = n(t.latitude), lng = n(t.longitude); if (lat && lng) posisi.set(String(t.cust_code), { lat, lng, nama: String(t.cust_name || '') }); });
    const m = new Map<string, Toko>(); let tanpaTitik = 0, tonTanpa = 0;
    [...osDist, ...(ikutNon ? nonDist.filter(r => n(r.ton_sisa) > 0) : [])].filter(r => zonaCocok(r.zona_kirim)).forEach(r => {
      const k = String(r.customer_code), p = posisi.get(k);
      if (!p) { tanpaTitik++; tonTanpa += n(r.ton_sisa); return; }
      const x = m.get(k) || { kode: k, nama: String(r.customer_name || p.nama), lat: p.lat, lng: p.lng, ton: 0, tonNon: 0, doN: 0, umur: 0, gudang: String(r.warehouse || '') };
      x.ton += n(r.ton_sisa); if (r._non || !SEMEN.test(String(r.product_code ?? ''))) x.tonNon += n(r.ton_sisa); x.doN++; x.umur = Math.max(x.umur, n(r.umur_hari)); m.set(k, x);
    });
    return { toko: [...m.values()].sort((a, b) => b.umur - a.umur), tanpaTitik, tonTanpa };
  }, [osDist, nonDist, d, zona, ikutNon]); // eslint-disable-line react-hooks/exhaustive-deps
  const tonNonOs = tokoMenunggu.toko.reduce((a, t) => a + t.tonNon, 0);
  const tonOs = tokoMenunggu.toko.reduce((a, t) => a + t.ton, 0) + tokoMenunggu.tonTanpa;
  const tonRencana = tonIsi.trim() ? Math.max(0, Number(tonIsi.replace(',', '.')) || 0) : tonOs;

  /* ---------- rekomendasi transporter ---------- */
  const vendorRek = useMemo(() => {
    type V = { nama: string; truk: string; trip: number; ton: number; biaya: number; tonB: number; doN: number; terakhir: string; diZona: number };
    const m = new Map<string, V>();
    (d?.angkut || []).filter(r => String(r.dist_code) === dist && r.transporter !== '(tanpa nama)').forEach(r => {
      const k = String(r.transporter), diZona = zonaCocok(r.zona);
      const x = m.get(k) || { nama: k, truk: '', trip: 0, ton: 0, biaya: 0, tonB: 0, doN: 0, terakhir: '', diZona: 0 };
      if (diZona) { x.trip += n(r.trip); x.ton += n(r.ton_kirim); x.biaya += n(r.biaya); x.tonB += n(r.ton_berbiaya); x.doN += n(r.jumlah_do); x.diZona += n(r.trip); }
      if (r.truk && (!x.truk || diZona)) x.truk = String(r.truk);
      if (tgl(r.terakhir) > x.terakhir) x.terakhir = tgl(r.terakhir);
      m.set(k, x);
    });
    const rows = [...m.values()].filter(v => v.trip > 0).map(v => ({ ...v, rpTon: v.tonB > 0 ? v.biaya / v.tonB : null, perRit: v.trip > 0 ? v.ton / v.trip : 0 }));
    // skor: berpengalaman di zona (>= 3 rit) dulu, lalu Rp/ton termurah (tanpa data biaya di belakang), lalu rit terbanyak
    rows.sort((a, b) => Number(b.trip >= 3) - Number(a.trip >= 3) || (a.rpTon ?? 1e12) - (b.rpTon ?? 1e12) || b.trip - a.trip);
    return rows;
  }, [d, dist, zona]); // eslint-disable-line react-hooks/exhaustive-deps
  const vendorPakai = vendorRek.find(v => v.nama === vendor) || vendorRek[0];
  const kapTruk = kapPilih ? Math.max(1, Number(kapPilih) || 1) : Math.max(1, Math.round(vendorPakai?.perRit || 10));

  /* ---------- gudang asal ---------- */
  const gudangOpsi = useMemo(() => {
    const stok = new Map<string, number>();   // ton stok semen per gudang (posisi stok terakhir)
    (d?.stok || []).filter(r => String(r.dist_code) === dist).forEach(r => stok.set(String(r.gudang).toUpperCase(), (stok.get(String(r.gudang).toUpperCase()) || 0) + n(r.ton)));
    const ditulis = new Map<string, number>();
    tokoMenunggu.toko.forEach(t => ditulis.set(t.gudang.toUpperCase(), (ditulis.get(t.gudang.toUpperCase()) || 0) + t.ton));
    const pusat = tokoMenunggu.toko.length ? { lat: tokoMenunggu.toko.reduce((a, t) => a + t.lat, 0) / tokoMenunggu.toko.length, lng: tokoMenunggu.toko.reduce((a, t) => a + t.lng, 0) / tokoMenunggu.toko.length } : null;
    const g = (d?.gudang || []).filter(r => String(r.dist_code) === dist && n(r.lat) && n(r.lng) && !BUKAN_GUDANG.test(String(r.gudang)))
      .map(r => {
        const nama = String(r.gudang), up = nama.toUpperCase();
        const tonDo = [...ditulis.entries()].filter(([w]) => w && (up === w || up.includes(w) || w.includes(up))).reduce((a, [, t]) => a + t, 0);
        return { nama, lat: n(r.lat), lng: n(r.lng), stokTon: stok.get(up) ?? null, tonDo, km: pusat ? jarakKm(pusat, { lat: n(r.lat), lng: n(r.lng) }) : 0 };
      });
    g.sort((a, b) => b.tonDo - a.tonDo || Number((b.stokTon ?? 0) >= tonRencana) - Number((a.stokTon ?? 0) >= tonRencana) || a.km - b.km);
    return g;
  }, [d, dist, tokoMenunggu, tonRencana]);
  const gudang = gudangOpsi.find(g => g.nama === asal) || gudangOpsi[0];

  /* ---------- simulasi: urutan & pembagian truk ---------- */
  const rencana = useMemo<Truk[]>(() => {
    if (!gudang || !tokoMenunggu.toko.length || tonRencana <= 0) return [];
    // ambil toko dengan DO tertua dulu sampai ton rencana terpenuhi
    let sisa = tonRencana; const dipilih: Henti[] = [];
    for (const t of tokoMenunggu.toko) { if (sisa <= 0.0005) break; const ambil = Math.min(t.ton, sisa); dipilih.push({ toko: t, ton: ambil }); sisa -= ambil; }
    // urutan tetangga terdekat dari gudang
    const urut: Henti[] = []; const belum = [...dipilih]; let pos: Titik = gudang;
    while (belum.length) { let i = 0; belum.forEach((h, j) => { if (jarakKm(pos, h.toko) < jarakKm(pos, belum[i].toko)) i = j; }); pos = belum[i].toko; urut.push(belum.splice(i, 1)[0]); }
    // muat ke truk sepanjang urutan; toko lebih besar dari kapasitas dipecah
    const truk: Truk[] = []; let cur: Truk | null = null;
    for (const h of urut) {
      let t = h.ton;
      while (t > 0.0005) {
        if (!cur || cur.ton >= kapTruk - 0.0005) { cur = { no: truk.length + 1, henti: [], ton: 0, kmLurus: 0 }; truk.push(cur); }
        const muat = Math.min(t, kapTruk - cur.ton);
        cur.henti.push({ toko: h.toko, ton: muat }); cur.ton += muat; t -= muat;
      }
    }
    truk.forEach(k => { let p: Titik = gudang; k.henti.forEach(h => { k.kmLurus += jarakKm(p, h.toko); p = h.toko; }); });
    return truk;
  }, [gudang, tokoMenunggu, tonRencana, kapTruk]);

  /* ---------- rute jalan (OSRM) ---------- */
  const [rute, setRute] = useState<{ kunci: string; data: Record<number, { km: number; menit: number; garis: [number, number][] }>; gagal?: boolean } | null>(null);
  const kunciRute = rencana.map(k => k.henti.map(h => h.toko.kode).join(',')).join('|') + (gudang ? `@${gudang.nama}` : '');
  const ruteKini = rute?.kunci === kunciRute ? rute : null;
  const [memuatRute, setMemuatRute] = useState(false);
  const hitungRute = async () => {
    if (!gudang) return;
    setMemuatRute(true);
    const data: Record<number, { km: number; menit: number; garis: [number, number][] }> = {}; let gagal = false;
    const sudah = new Map<string, { km: number; menit: number; garis: [number, number][] }>();
    for (const k of rencana) {
      const kunci = k.henti.map(h => h.toko.kode).join(',');
      if (sudah.has(kunci)) { data[k.no] = sudah.get(kunci)!; continue; }
      if (sudah.size >= 40) break;
      const titik = [gudang, ...dedup(k.henti.map(h => h.toko))].slice(0, 25).map(p => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';');
      try {
        const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${titik}?overview=full&geometries=geojson`);
        const j = await r.json();
        if (j.code !== 'Ok' || !j.routes?.[0]) throw new Error(j.code);
        data[k.no] = { km: j.routes[0].distance / 1000, menit: j.routes[0].duration / 60, garis: j.routes[0].geometry.coordinates.map((c: number[]) => [c[1], c[0]]) };
        sudah.set(kunci, data[k.no]);
      } catch { gagal = true; break; }
    }
    setRute({ kunci: kunciRute, data, gagal }); setMemuatRute(false);
  };

  /* ---------- kapal ---------- */
  const kapalRek = useMemo(() => {
    type K = { kapal: string; rute: Set<string>; voyage: number; ton: number; layar: number[]; telat: number; terakhir: string };
    const m = new Map<string, K>();
    (d?.kapal || []).filter(r => String(r.dist_code) === dist || String(r.kode) === dist).forEach(r => {
      const k = String(r.kapal || '?');
      const x = m.get(k) || { kapal: k, rute: new Set<string>(), voyage: 0, ton: 0, layar: [], telat: 0, terakhir: '' };
      x.voyage++; x.ton += n(r.ton); if (r.hari_layar != null) x.layar.push(n(r.hari_layar)); if (n(r.telat_hari) > 0) x.telat++;
      x.rute.add(`${String(r.port_asal || '?').replace(/^PEL\.\s*/i, '')} → ${String(r.port_tujuan || '?').replace(/^PEL\.\s*/i, '')}`);
      if (tgl(r.berangkat) > x.terakhir) x.terakhir = tgl(r.berangkat);
      m.set(k, x);
    });
    return [...m.values()].map(x => ({ ...x, rata: x.voyage ? x.ton / x.voyage : 0, layarRata: x.layar.length ? x.layar.reduce((a, b) => a + b, 0) / x.layar.length : null }))
      .sort((a, b) => a.telat / a.voyage - b.telat / b.voyage || b.voyage - a.voyage);
  }, [d, dist]);

  if (load.error) return <ErrorBox error={/v_angkut_lokasi|Invalid object/i.test(String(load.error)) ? new Error('View rencana kirim belum dibuat: jalankan 39_rencana_kirim.sql di SSMS.') : load.error} />;
  if (!d) return <div className="h-[420px] skel rounded-md" />;
  const trukN = rencana.length;
  const totalKm = ruteKini && !ruteKini.gagal ? rencana.reduce((a, k) => a + (ruteKini.data[k.no]?.km ?? k.kmLurus), 0) : rencana.reduce((a, k) => a + k.kmLurus, 0);
  const biayaPerkiraan = vendorPakai?.rpTon != null ? vendorPakai.rpTon * tonRencana : null;

  return (
    <div className="grid gap-4">
      <div className="card">
        <div className="flex flex-wrap items-end gap-3">
          <Select label="Distributor" value={dist} onChange={e => setDist(e.target.value)} style={{ minWidth: 190 }}
            options={dists.map(x => ({ value: x, label: namaDist.get(x) ? `${namaDist.get(x)} (${x})` : x }))} />
          <MultiSelect label="Zona kirim" value={zona} onChange={setZona} options={zonaOpsi} semuaLabel="Semua zona" minWidth={210} />
          <Control label="Ton dikirim">
            <input type="number" min={0} step={1} value={tonIsi} onChange={e => setTonIsi(e.target.value)} placeholder={fmtTon(tonOs)} style={{ width: 110 }} />
          </Control>
          <Select label="Gudang asal" value={gudang?.nama || ''} onChange={e => setAsal(e.target.value)} style={{ minWidth: 170 }}
            options={gudangOpsi.length ? gudangOpsi.map((g, i) => ({ value: g.nama, label: `${g.nama}${g.stokTon != null ? ` · stok ${fmtTon(g.stokTon)} t` : ''}${i === 0 ? ' (disarankan)' : ''}` })) : [{ value: '', label: 'Titik gudang belum ada' }]} />
          <Control label="Isi per truk (ton)">
            <input type="number" min={1} step={1} value={kapPilih} onChange={e => setKapPilih(e.target.value)} placeholder={String(kapTruk)} style={{ width: 90 }} />
          </Control>
          <label className="flex items-center gap-2 text-[13px] pb-2"><input type="checkbox" checked={ikutNon} onChange={e => setIkutNon(e.target.checked)} />Ikut muat non-semen</label>
        </div>
        <p className="text-[12px] text-faint mt-2">
          Ton bawaan = DO toko yang belum dikirim di zona itu ({fmtTon(tonOs)} t{ikutNon && tonNonOs > 0 ? `, termasuk ${fmtTon(tonNonOs)} t non-semen` : ''}{ikutNon && nonTanpaBerat > 0 ? `, ${fmt(nonTanpaBerat)} DO non-semen beratnya belum diketahui` : ''}{tokoMenunggu.tanpaTitik ? `, ${fmt(tokoMenunggu.tanpaTitik)} DO / ${fmtTon(tokoMenunggu.tonTanpa)} t tokonya belum punya titik peta` : ''}).
          Toko dengan DO paling lama didahulukan. Berat non-semen dari nama barang ("20 KG") atau berat per unit yang dipelajari dari J082. Isi per truk bawaan = rata-rata ton per rit transporter terpilih.
        </p>
      </div>

      <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">
        <div className="kartu-angka"><div className="text-[12px] text-soft">Ton rencana</div><div className="text-[22px] font-semibold">{fmtTon(tonRencana)} <span className="text-[12px] font-normal text-soft">ton</span></div>
          <div className="text-[11.5px] text-faint">{fmt(new Set(rencana.flatMap(k => k.henti.map(h => h.toko.kode))).size)} toko</div></div>
        <div className="kartu-angka"><div className="text-[12px] text-soft">Truk dibutuhkan</div><div className="text-[22px] font-semibold">{fmt(trukN)} <span className="text-[12px] font-normal text-soft">rit</span></div>
          <div className="text-[11.5px] text-faint">@ {fmt(kapTruk)} ton{vendorPakai?.truk ? ` · ${vendorPakai.truk}` : ''}</div></div>
        <div className="kartu-angka"><div className="text-[12px] text-soft">Transporter disarankan</div><div className="text-[16px] font-semibold leading-snug mt-1">{vendorPakai?.nama || '–'}</div>
          <div className="text-[11.5px] text-faint">{vendorPakai ? `${fmt(vendorPakai.trip)} rit ke zona ini, 6 bulan` : 'belum ada riwayat ke zona ini'}</div></div>
        <div className="kartu-angka"><div className="text-[12px] text-soft">Perkiraan biaya angkut</div><div className="text-[22px] font-semibold">{biayaPerkiraan != null ? fmtIDR(biayaPerkiraan) : '–'}</div>
          <div className="text-[11.5px] text-faint">{vendorPakai?.rpTon != null ? `${fmtIDR(vendorPakai.rpTon)}/ton dari riwayat` : 'tarif belum tercatat'} · {fmt(totalKm, 0)} km{ruteKini && !ruteKini.gagal ? ' jalan' : ' garis lurus'}</div></div>
      </div>

      <div className="card overflow-x-auto">
        <h2 className="text-[15px] font-semibold mb-1">Transporter ke zona ini</h2>
        <p className="text-[12px] text-faint mb-2">Riwayat DO 6 bulan (ORDB019 + rekap logistik). Urutan: pernah ≥ 3 rit ke zona ini, Rp/ton termurah, rit terbanyak. Klik baris untuk memakai transporter itu.</p>
        {vendorRek.length ? (
          <table className="tbl-dense !min-w-[720px] text-[13px]"><thead><tr><th>#</th><th>Transporter</th><th>Truk</th><th className="num">Rit</th><th className="num">Ton</th><th className="num">Ton / rit</th><th className="num">Rp / ton</th><th className="num">Truk utk {fmtTon(tonRencana)} t</th><th>Terakhir</th></tr></thead>
            <tbody>{vendorRek.slice(0, 15).map((v, i) => (
              <tr key={v.nama} onClick={() => { setVendor(v.nama); setKapPilih(''); }} className={cx('cursor-pointer', v.nama === vendorPakai?.nama && 'bg-[var(--accent-soft,rgba(1,129,213,.08))]')}>
                <td>{i + 1}</td><td>{v.nama}{i === 0 && <span className="badge good ml-1.5">disarankan</span>}</td><td className="text-soft">{v.truk || '–'}</td>
                <td className="num">{fmt(v.trip)}</td><td className="num">{fmtTon(v.ton)}</td><td className="num">{fmt(v.perRit, 1)}</td>
                <td className="num">{v.rpTon != null ? fmtIDR(v.rpTon) : '–'}</td><td className="num">{v.perRit > 0 ? fmt(Math.ceil(tonRencana / v.perRit)) : '–'}</td>
                <td className="text-soft">{v.terakhir ? fmtDate(v.terakhir) : '–'}</td></tr>))}</tbody></table>
        ) : <EmptyBox>Belum ada riwayat angkutan ke zona ini. Isi per truk bisa diisi manual di atas.</EmptyBox>}
      </div>

      <div className="card">
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <h2 className="text-[15px] font-semibold mr-auto">Simulasi rute</h2>
          <button type="button" className="btn btn-sm btn-primary" disabled={!rencana.length || memuatRute} onClick={hitungRute}>{memuatRute ? 'Menghitung…' : ruteKini ? 'Hitung ulang rute jalan' : 'Hitung rute jalan'}</button>
        </div>
        {ruteKini?.gagal && <p className="text-[12px] text-red mb-2">Server rute (OSRM) tidak bisa dihubungi: rute ditampilkan sebagai garis lurus.</p>}
        {!gudang ? <EmptyBox>Titik gudang distributor ini belum ada (Kelola Data → Tabel → Titik gudang).</EmptyBox>
          : !rencana.length ? <EmptyBox>Tidak ada DO toko belum terkirim dengan titik peta di zona ini.</EmptyBox>
          : <PetaRute gudang={gudang} truk={rencana} rute={ruteKini && !ruteKini.gagal ? ruteKini.data : {}} />}
        {rencana.length > 0 && (
          <div className="overflow-x-auto mt-3">
            <table className="tbl-dense !min-w-[720px] text-[13px]"><thead><tr><th>Truk</th><th>Urutan toko</th><th className="num">Ton</th><th className="num">Isi</th><th className="num">Jarak</th><th className="num">Waktu jalan</th></tr></thead>
              <tbody>{kelompokTruk(rencana).map(g => { const k = g[0], r = ruteKini?.data[k.no]; return (
                <tr key={k.no}><td className="whitespace-nowrap"><span className="inline-block w-2.5 h-2.5 rounded-full mr-1.5 align-middle" style={{ background: PALETTE[(k.no - 1) % PALETTE.length] }} />{g.length > 1 ? `${k.no}–${g[g.length - 1].no}` : k.no}</td>
                  <td className="text-[12.5px]">{g.length > 1 && <span className="font-semibold">{g.length} rit penuh · </span>}{k.henti.map((h, i) => <span key={i}>{i ? ' → ' : ''}{h.toko.nama || h.toko.kode} <span className="text-faint">({fmtTon(h.ton)} t)</span></span>)}</td>
                  <td className="num">{g.length > 1 ? `${g.length} × ${fmtTon(k.ton)}` : fmtTon(k.ton)}</td><td className="num">{fmt((k.ton / kapTruk) * 100)}%</td>
                  <td className="num">{fmt(r?.km ?? k.kmLurus, 0)} km{r ? '' : '*'}</td><td className="num">{r ? `${fmt(r.menit / 60, 1)} jam` : '–'}</td></tr>); })}</tbody></table>
            <p className="text-[11.5px] text-faint mt-1">* garis lurus dari gudang lewat semua toko (tanpa kembali). Waktu jalan dari OSRM tanpa waktu bongkar.</p>
          </div>
        )}
      </div>

      {kapalRek.length > 0 && (
        <div className="card overflow-x-auto">
          <h2 className="text-[15px] font-semibold mb-1">Kalau lewat laut: kapal yang pernah dipakai</h2>
          <p className="text-[12px] text-faint mb-2">Dari riwayat voyage (Voyage Detail). Urutan: paling jarang telat, lalu paling sering dipakai.</p>
          <table className="tbl-dense !min-w-[720px] text-[13px]"><thead><tr><th>Kapal</th><th>Rute</th><th className="num">Voyage</th><th className="num">Ton / voyage</th><th className="num">Lama layar</th><th className="num">Telat</th><th>Terakhir</th><th className="num">Voyage utk {fmtTon(tonRencana)} t</th></tr></thead>
            <tbody>{kapalRek.slice(0, 10).map(k => (
              <tr key={k.kapal}><td>{k.kapal}</td><td className="text-soft text-[12px]">{[...k.rute].join(', ')}</td><td className="num">{fmt(k.voyage)}</td><td className="num">{fmtTon(k.rata)}</td>
                <td className="num">{k.layarRata != null ? `${fmt(k.layarRata, 1)} hari` : '–'}</td><td className="num">{fmt(k.telat)}</td><td className="text-soft">{k.terakhir ? fmtDate(k.terakhir) : '–'}</td>
                <td className="num">{k.rata > 0 ? fmt(Math.ceil(tonRencana / k.rata)) : '–'}</td></tr>))}</tbody></table>
        </div>
      )}
    </div>
  );
}

/** Rit berurutan yang isinya sama (satu toko, muatan sama) digabung jadi satu baris tabel. */
function kelompokTruk(t: Truk[]) {
  const g: Truk[][] = [];
  const sidik = (k: Truk) => k.henti.map(h => `${h.toko.kode}:${h.ton.toFixed(2)}`).join('|');
  t.forEach(k => { const a = g[g.length - 1]; if (a && k.henti.length === 1 && sidik(a[0]) === sidik(k)) a.push(k); else g.push([k]); });
  return g;
}

function dedup(t: Toko[]) { const s = new Set<string>(); return t.filter(x => (s.has(x.kode) ? false : (s.add(x.kode), true))); }

function PetaRute({ gudang, truk, rute }: { gudang: Titik & { nama: string }; truk: Truk[]; rute: Record<number, { garis: [number, number][] }> }) {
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
    const batas = L.latLngBounds([[gudang.lat, gudang.lng]]);
    L.marker([gudang.lat, gudang.lng], { icon: L.divIcon({ className: '', html: '<div style="background:#151A21;color:#fff;font:600 11px/1 system-ui;padding:4px 6px;border-radius:4px;white-space:nowrap">GUDANG</div>', iconAnchor: [24, 10] }) })
      .bindTooltip(escHtml(gudang.nama)).addTo(g);
    const sudah = new Map<string, number>();
    truk.forEach(k => {
      const warna = PALETTE[(k.no - 1) % PALETTE.length];
      const garis: [number, number][] = rute[k.no]?.garis || [[gudang.lat, gudang.lng], ...k.henti.map(h => [h.toko.lat, h.toko.lng] as [number, number])];
      L.polyline(garis, { color: warna, weight: 4, opacity: 0.8, dashArray: rute[k.no] ? undefined : '6 6' }).bindTooltip(`Truk ${k.no}: ${fmtTon(k.ton)} t`).addTo(g);
      k.henti.forEach(h => {
        batas.extend([h.toko.lat, h.toko.lng]);
        if (sudah.has(h.toko.kode)) return;
        const urut = sudah.size + 1; sudah.set(h.toko.kode, urut);
        L.marker([h.toko.lat, h.toko.lng], { icon: L.divIcon({ className: '', html: `<div style="background:${warna};color:#fff;font:600 11px/20px system-ui;width:20px;height:20px;text-align:center;border-radius:50%;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.4)">${urut}</div>`, iconAnchor: [10, 10] }) })
          .bindTooltip(`${urut}. ${escHtml(h.toko.nama || h.toko.kode)} · ${fmtTon(h.toko.ton)} t belum kirim · DO tertua ${fmt(h.toko.umur)} hari`).addTo(g);
      });
    });
    m.fitBounds(batas.pad(0.15));
  }, [gudang, truk, rute]);
  return <div ref={ref} className="rounded-md border border-[var(--line,#E2E5EA)]" style={{ height: 460 }} />;
}
