import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import { DataSource, latestPeriod } from '../lib/data';
import { useAsync } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { addBasemap } from '../lib/basemap';
import { fmt } from '../lib/format';
import { fmtDate } from '../lib/dates';
import { todayWIB } from './DataStatus';
import type { Row } from '../lib/types';
import { ErrorBox, cx } from './ui';

/* ============================================================================
   Peta alur barang: pabrik / terminal Indocement → truk → pelabuhan / gudang distributor → kapal → gudang → toko.
   - Titik pabrik, terminal, gudang Indocement, pelabuhan: sementrack.titik_peta (31_peta_alur.sql), dicocokkan dengan
     kata kunci terpanjang yang ada di nama (asal / tujuan TIRO, pelabuhan kapal ERP).
   - Gudang distributor + stok: v_stock_peta (titik dari gudang_lokasi). Arus truk: v_arus_kirim (TIRO 30 hari).
   - Kapal: v_kapal; posisi berlayar = perkiraan menurut waktu (berangkat → perkiraan tiba), bukan GPS.
   - Toko: dashboard_toko_monthly_v2 bulan terakhir, dimuat hanya saat lapisan Toko dinyalakan.
============================================================================ */

/** Kode distributor dashboard (transaksi J028) → kode ERP. */
const KODE_ERP: Record<string, string> = {
  BMM: '6984', PM: '6981', PTK: '1001P', KTP: '1001K', CBS: '4708', NSA: '6987', PKB: '9575', INSA: '4094', 'INSA-E': '4094E',
  JMB: '9757', BKP: '6980', GMD: '6983', NC: '4403', NCB: '4403B',
};
const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);
const fmtTon = (t: number) => fmt(t, Math.abs(t) < 10 && t % 1 ? 1 : 0);
const norm = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const esc = (x: unknown) => String(x ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
type LL = [number, number];

const IKON: Record<string, { warna: string; svg: string; label: string }> = {
  pabrik: { warna: '#6B4FA0', label: 'Pabrik / terminal Indocement',
    svg: '<path d="M3 20V10l5 3V10l5 3V6h3v14z"/><path d="M17 20V4h3v16"/><path d="M2 20h20"/>' },
  pelabuhan: { warna: '#2E6FA0', label: 'Pelabuhan',
    svg: '<circle cx="12" cy="5" r="2"/><path d="M12 7v13"/><path d="M5 13a7 7 0 0 0 14 0"/><path d="M8 10h8"/>' },
  gudang: { warna: '#2E7D4F', label: 'Gudang distributor',
    svg: '<path d="M3 10 12 5l9 5v10H3z"/><path d="M7 20v-6h10v6M7 17h10"/>' },
  kapal: { warna: '#1D5F8A', label: 'Kapal',
    svg: '<path d="M3 15h18l-2.5 4.5h-13z"/><path d="M6 15V9h9l3 6"/><path d="M9 9V5h3v4"/>' },
  laut: { warna: '#3A8FB7', label: 'Kiriman laut pabrik (30 hari)',
    svg: '<path d="M3 15h18l-2.5 4.5h-13z"/><path d="M6 15V9h9l3 6"/><path d="M9 9V5h3v4"/>' },
  truk: { warna: '#C07A12', label: 'Truk dari pabrik (30 hari)',
    svg: '<path d="M2 7h11v9H2z"/><path d="M13 10h4l3 3v3h-7"/><circle cx="6" cy="17.5" r="1.6"/><circle cx="16.5" cy="17.5" r="1.6"/>' },
  langsung: { warna: '#D9480F', label: 'Pabrik / terminal langsung ke toko (30 hari)',
    svg: '<path d="M2 7h11v9H2z"/><path d="M13 10h4l3 3v3h-7"/><circle cx="6" cy="17.5" r="1.6"/><circle cx="16.5" cy="17.5" r="1.6"/>' },
  antar: { warna: '#2F8F83', label: 'Kirim gudang ke toko (30 hari)',
    svg: '<path d="M2 7h11v9H2z"/><path d="M13 10h4l3 3v3h-7"/><circle cx="6" cy="17.5" r="1.6"/><circle cx="16.5" cy="17.5" r="1.6"/>' },
  toko: { warna: '#B23A48', label: 'Toko (bulan terakhir)',
    svg: '<path d="M4 9h16l-1-4H5z"/><path d="M5 9v11h14V9"/><path d="M9 20v-5h6v5"/>' },
};

function ikon(jenis: keyof typeof IKON, ukuran = 26, kelas = '', redup = false) {
  const k = IKON[jenis];
  return L.divIcon({
    className: cx('pa-ikon', kelas, redup && 'pa-redup'),
    iconSize: [ukuran, ukuran], iconAnchor: [ukuran / 2, ukuran / 2],
    html: `<span style="background:${k.warna};width:${ukuran}px;height:${ukuran}px"><svg viewBox="0 0 24 24" width="${Math.round(ukuran * 0.62)}" height="${Math.round(ukuran * 0.62)}" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${k.svg}</svg></span>`,
  });
}

/** Titik dengan kata kunci terpanjang yang ada di nama. */
function cocokTitik(nama: unknown, titik: Row[], jenis?: string[]): Row | null {
  const t = norm(nama);
  if (!t) return null;
  let best: Row | null = null, panjang = 0;
  titik.forEach(p => {
    if (jenis && !jenis.includes(String(p.jenis))) return;
    const k = norm(p.kata_kunci);
    if (k && t.includes(k) && k.length > panjang) { best = p; panjang = k.length; }
  });
  return best;
}
const ll = (r: Row | null | undefined): LL | null => (r && r.lat != null && r.lng != null ? [Number(r.lat), Number(r.lng)] : null);

/* ---------- jalur laut perkiraan dari Teluk Jakarta, supaya garis kapal tidak memotong daratan ---------- */
function jalurLaut(dari: LL, ke: LL): LL[] {
  const dariJakarta = dari[1] > 105.9 && dari[1] < 107.6 && dari[0] < -5.4;
  if (!dariJakarta) return [dari, ke];
  const [la, lo] = ke;
  let w: LL[] = [];
  if (la < -5) w = [];                                                                  // Lampung
  else if (lo < 103.2 && la < 0.6) {                                                    // pantai barat Sumatra
    w = [[-5.95, 105.85], [-5.8, 104.9], [-4.7, 102.9]];
    if (la > -3.5) w.push([-2.3, 100.6]);
  } else if (lo >= 105.8 && la < 0.6) w = [[-5.6, 106.9]];                               // Bangka, Belitung, Kalimantan Barat
  else if (la < -1.2) w = [[-5.6, 106.4], [-3.3, 106.0], [-2.35, 105.05]];               // Palembang (Musi)
  else if (la < -0.6 && lo < 104.6) w = [[-5.6, 106.4], [-3.3, 106.0], [-1.6, 105.2], [-1.0, 104.45]];   // Jambi (Batanghari)
  else if (la < 0.2) w = [[-5.6, 106.6], [-3.0, 106.6], [-1.5, 105.9], [0.0, 104.9], [-0.35, 103.75]];   // Indragiri
  else {                                                                                // Kepri, Selat Malaka
    w = [[-5.6, 106.6], [-3.0, 106.6], [-1.5, 105.9], [0.0, 104.9], [1.05, 104.35]];
    if (lo < 103.9) w.push([1.2, 103.55]);
    if (lo < 102.8) w.push([1.55, 102.5]);
    if (la > 2.0) w.push([2.55, 100.95]);
  }
  const keLaut: LL[] = dari[0] < -6.2 ? [[-6.1, 106.88]] : [];          // dari pabrik di darat: lewat pelabuhan Jakarta dulu
  return [dari, ...keLaut, ...w, ke];
}
function panjang(j: LL[]) { let d = 0; for (let i = 1; i < j.length; i++) d += Math.hypot(j[i][0] - j[i - 1][0], j[i][1] - j[i - 1][1]); return d; }
function titikDi(j: LL[], f: number): LL {
  const total = panjang(j) * f;
  let d = 0;
  for (let i = 1; i < j.length; i++) {
    const s = Math.hypot(j[i][0] - j[i - 1][0], j[i][1] - j[i - 1][1]);
    if (d + s >= total) { const t = s ? (total - d) / s : 0; return [j[i - 1][0] + (j[i][0] - j[i - 1][0]) * t, j[i - 1][1] + (j[i][1] - j[i - 1][1]) * t]; }
    d += s;
  }
  return j[j.length - 1];
}

type Lapisan = 'pabrik' | 'pelabuhan' | 'gudang' | 'kapal' | 'laut' | 'truk' | 'langsung' | 'antar' | 'toko';
const SEMUA: Lapisan[] = ['pabrik', 'truk', 'laut', 'pelabuhan', 'kapal', 'gudang', 'langsung', 'antar', 'toko'];
/** Gudang virtual / transit hanya catatan ERP (stok masih di pabrik, terminal, atau pelabuhan): tidak digambar sebagai gudang. */
const virtual = (nama: unknown) => /VIRTUAL|TRANSIT/i.test(String(nama ?? ''));
const tokoTiro = (tipe: unknown) => /^(TOKO|PROJECT)/i.test(String(tipe ?? '').trim());

/** Tampilan siap pakai: satu klik per pertanyaan, lapisan rinci tetap bisa diatur. */
const TAMPILAN: { id: string; label: string; ket: string; lapisan: Lapisan[] }[] = [
  { id: 'pabrik', label: 'Pabrik → Gudang', ket: 'Kiriman Indocement 30 hari: truk lewat darat dan kiriman laut ke pelabuhan', lapisan: ['pabrik', 'truk', 'laut', 'pelabuhan', 'gudang'] },
  { id: 'langsung', label: 'Pabrik → Toko', ket: 'Kiriman langsung dari pabrik / terminal / pelabuhan ke toko 30 hari: pesanan TIRO tipe Toko / Project dan DO dari gudang virtual (gudang virtual dilewati, tidak digambar). Titik = toko penerima', lapisan: ['pabrik', 'langsung'] },
  { id: 'kapal', label: 'Kapal', ket: 'Kapal terjadwal, muat, berlayar, dan bongkar menuju gudang distributor', lapisan: ['pelabuhan', 'kapal', 'gudang'] },
  { id: 'toko', label: 'Gudang → Toko', ket: 'Kiriman gudang distributor ke toko 30 hari (J073) dan toko yang bertransaksi', lapisan: ['gudang', 'antar', 'toko'] },
  { id: 'semua', label: 'Semua', ket: 'Seluruh alur dari pabrik sampai toko', lapisan: ['pabrik', 'truk', 'laut', 'pelabuhan', 'kapal', 'gudang', 'langsung', 'antar'] },
];

interface Gudang { kunci: string; nama: string; dist: string; daerah: string | null; region: string | null; ton: number; jenis: Record<string, number>; pos: LL | null }

export default function PetaAlur({ awal = ['pabrik', 'truk', 'laut', 'pelabuhan', 'gudang'], tanggal, jenisSemen = 'all', regionAwal = 'all', tinggi = 520 }: {
  awal?: Lapisan[]; tanggal?: string; jenisSemen?: string; regionAwal?: string; tinggi?: number;
}) {
  const { pageAllowed } = useAuth();
  const dasar = useAsync(async () => {
    const [titik, gudangTitik, arus, kapal, stok] = await Promise.all([
      DataSource.titikPeta(), DataSource.gudangTitik(), DataSource.arusKirim(), DataSource.kapal(),
      tanggal ? DataSource.stockPeta([tanggal]) : DataSource.stockPetaTerakhir(),
    ]);
    return { titik, gudangTitik, arus, kapal, stok };
  }, [tanggal]);
  const [lapisan, setLapisan] = useState<Set<Lapisan>>(new Set(awal));
  const [atur, setAtur] = useState(false);
  const tampilan = TAMPILAN.find(t => t.lapisan.length === lapisan.size && t.lapisan.every(l => lapisan.has(l)));
  const [region, setRegion] = useState(regionAwal);
  const [dist, setDist] = useState('all');
  useEffect(() => setRegion(regionAwal), [regionAwal]);
  const tokoOn = lapisan.has('toko'), antarOn = lapisan.has('antar');
  const perluToko = tokoOn || antarOn || lapisan.has('langsung');
  const toko = useAsync(async () => {
    if (!perluToko) return null;
    const [monthly, kirim] = await Promise.all([DataSource.monthlyTotals(), DataSource.kirimToko()]);
    const { year, month } = latestPeriod(monthly);
    return { rows: await DataSource.tokoMonthly(year, month), year, month, kirim };
  }, [perluToko]);

  /* ---------- susun objek peta ---------- */
  const isi = useMemo(() => {
    if (!dasar.data) return null;
    const { titik, gudangTitik, arus, kapal, stok } = dasar.data;
    const today = todayWIB();
    const cocokDist = (d: unknown) => dist === 'all' || String(d ?? '').toUpperCase().startsWith(dist);
    // gudang + stok
    const per = new Map<string, Gudang>();
    stok.forEach(r => {
      if (jenisSemen !== 'all' && r.jenis !== jenisSemen) return;
      const k = `${r.dist_code}|${r.gudang_kode}`;
      const g = per.get(k) || { kunci: k, nama: String(r.gudang), dist: String(r.dist_code), daerah: r.daerah ? String(r.daerah) : null,
        region: r.region ? String(r.region) : null, ton: 0, jenis: {}, pos: r.lat != null && r.lng != null ? [Number(r.lat), Number(r.lng)] as LL : null };
      g.ton += n(r.ton); g.jenis[String(r.jenis)] = (g.jenis[String(r.jenis)] || 0) + n(r.ton);
      per.set(k, g);
    });
    const semuaGudang = [...per.values()].filter(g => g.ton > 0.05 && !virtual(g.nama));
    const regionDist = new Map<string, string>();
    semuaGudang.forEach(g => { if (g.region) regionDist.set(g.dist.replace(/[A-Z]$/, ''), g.region); });
    const cocokRegion = (reg: unknown, d: unknown) => region === 'all' || reg === region || (!reg && regionDist.get(String(d ?? '').replace(/[A-Z]$/, '')) === region);
    const gudang = semuaGudang.filter(g => cocokDist(g.dist) && cocokRegion(g.region, g.dist));
    // gudang utama per distributor (dihitung, stok terbanyak) = tujuan cadangan
    const utama = new Map<string, LL>();
    [...semuaGudang].sort((a, b) => b.ton - a.ton).forEach(g => {
      const d = g.dist.replace(/[A-Z]$/, '');
      if (g.pos && g.daerah && !utama.has(d)) utama.set(d, g.pos);
    });
    const gudangNyata = gudangTitik.filter(g => !virtual(g.gudang));
    gudangNyata.forEach(g => {
      const d = String(g.dist_code).replace(/[A-Z]$/, '');
      if (!utama.has(d)) utama.set(d, [Number(g.lat), Number(g.lng)]);
    });
    // titik fisik terdekat (pabrik / terminal / gudang Indocement / pelabuhan) = asal sebenarnya kiriman dari gudang virtual
    const terdekat = (p: LL): Row | null => {
      let best: Row | null = null, jarak = Infinity;
      titik.forEach(t => { const d = Math.hypot(Number(t.lat) - p[0], Number(t.lng) - p[1]); if (d < jarak) { jarak = d; best = t; } });
      return best;
    };
    // kiriman TIRO tipe Toko / Project: langsung dari pabrik / terminal ke toko, tidak lewat gudang distributor
    const langsungTiro: { asal: Row | null; asalTeks: string; dist: string; kode: string; tujuan: string; kota: string; ton: number; kirim: number; truk: number }[] = [];
    // arus truk
    const rute = new Map<string, { dari: LL; ke: LL; asal: string; tujuan: string; ton: number; truk: number; kirim: number; dist: Set<string>; kePelabuhan: boolean }>();
    let tonTanpaTitik = 0;
    arus.filter(a => cocokDist(a.dist_code) && cocokRegion(null, a.dist_code)).forEach(a => {
      const asal = cocokTitik(a.asal, titik, ['pabrik', 'terminal', 'gudang_itp']);
      const tujuanTeks = String(a.tujuan ?? '');
      if (tokoTiro(a.tipe_pesanan)) {
        langsungTiro.push({ asal, asalTeks: String(a.asal ?? ''), dist: String(a.dist_code ?? ''), kode: String(a.kode_tujuan ?? ''), tujuan: tujuanTeks,
          kota: String(a.kota ?? ''), ton: n(a.ton), kirim: n(a.pengiriman), truk: n(a.truk) });
        return;
      }
      if (/LOCO/i.test(tujuanTeks) && asal?.jenis === 'terminal') return;     // diambil sendiri di terminal
      let ke: LL | null = null, kePelabuhan = false;
      if (/PELABUHAN/i.test(tujuanTeks)) { ke = ll(cocokTitik(tujuanTeks, titik, ['pelabuhan'])); kePelabuhan = !!ke; }
      if (!ke) {
        const t = norm(tujuanTeks), d = String(a.dist_code ?? '');
        const g = gudangNyata.filter(x => String(x.dist_code).startsWith(d) && norm(x.gudang).length >= 3 && t.includes(norm(x.gudang)))
          .sort((x, y) => norm(y.gudang).length - norm(x.gudang).length)[0];
        ke = g ? [Number(g.lat), Number(g.lng)] : utama.get(d) || null;
      }
      const dari = ll(asal);
      if (!dari || !ke) { tonTanpaTitik += n(a.ton); return; }
      if (Math.abs(dari[0] - ke[0]) + Math.abs(dari[1] - ke[1]) < 0.02) return;
      const k = `${dari.join()}>${ke.join()}`;
      const r = rute.get(k) || { dari, ke, asal: String(asal?.nama ?? a.asal), tujuan: tujuanTeks, ton: 0, truk: 0, kirim: 0, dist: new Set<string>(), kePelabuhan };
      r.ton += n(a.ton); r.truk += n(a.truk); r.kirim += n(a.pengiriman); r.dist.add(String(a.dist_code));
      rute.set(k, r);
    });
    // kapal
    const kapalAktif = kapal.filter(k => ['b_terjadwal', 'c_muat', 'd_berlayar', 'e_bongkar'].includes(String(k.tahap)) && cocokDist(k.dist_code) && cocokRegion(k.region, k.dist_code))
      .map(k => {
        const dari = ll(cocokTitik(k.port_asal, titik, ['pelabuhan'])) || ll(cocokTitik('PRIOK', titik, ['pelabuhan']));
        const ke = ll(cocokTitik(k.port_tujuan, titik, ['pelabuhan'])) || utama.get(String(k.dist_code).replace(/[A-Z]$/, '')) || null;
        let f = 0;
        if (k.tahap === 'e_bongkar') f = 1;
        else if (k.tahap === 'd_berlayar') {
          const a = Date.parse(String(k.berangkat || k.sandar || '').slice(0, 10)), b = Date.parse(String(k.perkiraan_tiba || '').slice(0, 10)), t = Date.parse(today);
          f = a && b && b > a ? Math.min(0.92, Math.max(0.08, (t - a) / (b - a))) : 0.5;
        }
        const telat = k.tahap === 'd_berlayar' && k.perkiraan_tiba && String(k.perkiraan_tiba).slice(0, 10) < today;
        return { k, dari, ke, f, telat };
      }).filter(x => x.dari && x.ke);
    const regions = [...new Set([...semuaGudang.map(g => g.region), ...kapal.map(k => k.region)].filter(Boolean) as string[])].sort();
    const dists = [...new Set([...semuaGudang.map(g => g.dist.replace(/[A-Z]$/, '')), ...arus.map(a => String(a.dist_code)), ...kapal.map(k => String(k.dist_code))].filter(Boolean))].sort();
    const ruteArr = [...rute.values()].sort((a, b) => b.ton - a.ton);
    const pelabuhanDipakai = new Set<string>();
    ruteArr.forEach(r => r.kePelabuhan && pelabuhanDipakai.add(r.ke.join()));
    kapalAktif.forEach(x => { pelabuhanDipakai.add(x.dari!.join()); pelabuhanDipakai.add(x.ke!.join()); });
    return {
      titik, gudang, rute: ruteArr, kapal: kapalAktif, regions, dists, tonTanpaTitik, pelabuhanDipakai, cocokDist, cocokRegion, gudangTitik, utama, langsungTiro, terdekat,
      tanpaTitik: gudang.filter(g => !g.pos && g.daerah),
      tanggalStok: stok[0] ? String(stok[0].tanggal).slice(0, 10) : null,
    };
  }, [dasar.data, region, dist, jenisSemen]);

  /* ---------- peta ---------- */
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const grup = useRef<Record<string, L.LayerGroup>>({});
  const truk = useRef<{ m: L.Marker; jalur: LL[]; dur: number; off: number }[]>([]);
  const sudahPas = useRef('');
  const [statAntar, setStatAntar] = useState<{ dikirim: number; tergambar: number; ambil: number; langsung: number; langsungGambar: number } | null>(null);

  useEffect(() => {
    if (!el.current || mapRef.current) return;
    const map = L.map(el.current, { scrollWheelZoom: false, preferCanvas: true, zoomControl: false, zoomSnap: 0.25 }).setView([-2.5, 104.5], 5);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    addBasemap(map);
    map.on('focus click', () => map.scrollWheelZoom.enable());
    map.on('blur mouseout', () => map.scrollWheelZoom.disable());
    SEMUA.forEach(k => { grup.current[k] = L.layerGroup().addTo(map); });
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; grup.current = {}; sudahPas.current = ''; };
  }, [isi === null]);

  // gambar ulang saat data / filter berubah
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isi) return;
    Object.values(grup.current).forEach(g => g.clearLayers());
    truk.current = [];
    const G = grup.current;
    // pabrik / terminal / gudang Indocement
    isi.titik.filter(t => t.jenis !== 'pelabuhan').forEach(t => {
      L.marker([Number(t.lat), Number(t.lng)], { icon: ikon('pabrik', t.jenis === 'pabrik' ? 32 : 24), zIndexOffset: 500 })
        .bindTooltip(esc(t.nama), { direction: 'top', offset: [0, -14] }).addTo(G.pabrik);
    });
    // pelabuhan yang dipakai (kirim pabrik / kapal)
    isi.titik.filter(t => t.jenis === 'pelabuhan' && isi.pelabuhanDipakai.has(`${Number(t.lat)},${Number(t.lng)}`)).forEach(t => {
      L.marker([Number(t.lat), Number(t.lng)], { icon: ikon('pelabuhan', 22), zIndexOffset: 300 })
        .bindTooltip(`${esc(t.nama)}${Number(t.perkiraan) ? ' <span style="color:#8a94a3">(titik perkiraan)</span>' : ''}`, { direction: 'top', offset: [0, -12] }).addTo(G.pelabuhan);
    });
    // arus dari pabrik: ke pelabuhan tujuan = kiriman laut (FAS, diangkut Indocement); selain itu truk lewat darat
    const maks = Math.max(1, ...isi.rute.map(r => r.ton));
    const bergerak = { truk: 0, laut: 0 };
    isi.rute.forEach(r => {
      const jenis: 'truk' | 'laut' = r.kePelabuhan ? 'laut' : 'truk';
      const jalur = jenis === 'laut' ? jalurLaut(r.dari, r.ke) : [r.dari, r.ke];
      L.polyline(jalur, { color: IKON[jenis].warna, weight: 1.5 + 6 * Math.sqrt(r.ton / maks), opacity: jenis === 'laut' ? 0.35 : 0.45,
        lineCap: 'round', dashArray: jenis === 'laut' ? '2 8' : undefined })
        .bindTooltip(`<b>${esc(r.asal)}</b> → ${esc(r.tujuan)}<br>${fmtTon(r.ton)} ton · ${fmt(r.kirim)} pengiriman${jenis === 'truk' ? ` · ${fmt(r.truk)} truk` : ''} (30 hari)<br>distributor ${esc([...r.dist].join(', '))}`, { sticky: true })
        .addTo(G[jenis]);
      // ikon bergerak hanya untuk rute terbesar, supaya peta tidak penuh
      if (bergerak[jenis] >= (jenis === 'truk' ? 10 : 8) || r.ton < maks * 0.03) return;
      bergerak[jenis]++;
      const km = map.distance(r.dari, r.ke) / 1000;
      const m = L.marker(r.dari, { icon: ikon(jenis, jenis === 'truk' ? 20 : 18, 'pa-gerak'), interactive: false, keyboard: false }).addTo(G[jenis]);
      truk.current.push({ m, jalur, dur: Math.min(30, Math.max(8, km / (jenis === 'truk' ? 40 : 60))) * 1000, off: Math.random() });
    });
    // kapal
    isi.kapal.forEach(({ k, dari, ke, f, telat }) => {
      const jalur = jalurLaut(dari!, ke!);
      L.polyline(jalur, { color: IKON.kapal.warna, weight: 2, opacity: 0.55, dashArray: '6 6' }).addTo(G.kapal);
      const pos = titikDi(jalur, f);
      const tahap = { b_terjadwal: 'Terjadwal', c_muat: 'Sedang muat', d_berlayar: 'Berlayar', e_bongkar: 'Bongkar' }[String(k.tahap)] || '';
      L.marker(pos, { icon: ikon('kapal', 28, cx('pa-kapal', telat && 'pa-telat'), k.tahap === 'b_terjadwal'), zIndexOffset: 800 })
        .bindPopup(`<b>${esc(k.kapal || k.schedule_code)}</b><br>${esc(k.kode)} · ${esc(tahap)}${telat ? ' <span style="color:#b42318">· lewat perkiraan tiba</span>' : ''}<br>${esc(k.port_asal)} → ${esc(k.port_tujuan)}<br>`
          + `${k.ton_os != null ? `${fmtTon(n(k.ton_os))} ton belum diterima gudang<br>` : ''}`
          + `${k.berangkat ? `berangkat ${fmtDate(String(k.berangkat).slice(0, 10))} · ` : k.est_muat ? `rencana muat ${fmtDate(String(k.est_muat).slice(0, 10))} · ` : ''}${k.perkiraan_tiba ? `perkiraan tiba ${fmtDate(String(k.perkiraan_tiba).slice(0, 10))}` : ''}`
          + (k.tahap === 'd_berlayar' ? '<br><i style="color:#8a94a3">posisi diperkirakan dari waktu, bukan GPS</i>' : ''))
        .bindTooltip(`${esc(k.kapal || k.schedule_code)} · ${esc(tahap)}`, { direction: 'top', offset: [0, -14] })
        .addTo(G.kapal);
    });
    // gudang
    isi.gudang.filter(g => g.pos).forEach(g => {
      const rinci = Object.entries(g.jenis).filter(([, t]) => t > 0.05).map(([j, t]) => `${esc(j)}: ${fmtTon(t)} ton`).join('<br>');
      L.marker(g.pos!, { icon: ikon('gudang', g.daerah ? 24 : 18, '', !g.daerah), zIndexOffset: 400 })
        .bindPopup(`<b>${esc(g.nama)}</b> <span style="color:#6b7280">· ${esc(g.dist)}</span><br>${g.daerah ? `Daerah ${esc(g.daerah)}` : '<i>Tidak dihitung ke stok daerah (transit / virtual)</i>'}<br><b>${fmtTon(g.ton)}</b> ton<br>${rinci}`)
        .addTo(G.gudang);
      if (g.daerah) L.marker(g.pos!, { interactive: false, keyboard: false, icon: L.divIcon({ className: 'peta-label', iconSize: [0, 0], iconAnchor: [-16, 9], html: `<span>${esc(g.daerah)}</span><b>${fmtTon(g.ton)} t</b>` }) }).addTo(G.gudang);
    });
    // toko dan kiriman gudang → toko (J073 30 hari, selain ambil sendiri di gudang)
    if (toko.data) {
      const erpDari = (t: Row) => KODE_ERP[String(t.dist_code).toUpperCase()] || String(t.dist_code);
      const rows = toko.data.rows.filter(t => Number(t.latitude) && Number(t.longitude) && isi.cocokDist(erpDari(t)) && isi.cocokRegion(null, erpDari(t)));
      rows.filter(t => n(t.total_qty) > 0).forEach(t => {
        L.circleMarker([Number(t.latitude), Number(t.longitude)], { radius: 3, weight: 0, fillColor: IKON.toko.warna, fillOpacity: 0.55 })
          .bindTooltip(`${esc(t.cust_name)} · ${esc(t.dist_name || t.dist_code)}`, { direction: 'top' }).addTo(G.toko);
      });
      const posToko = new Map<string, LL>();
      toko.data.rows.forEach(t => { if (Number(t.latitude) && Number(t.longitude)) posToko.set(`${erpDari(t)}|${String(t.cust_code).replace(/^0+/, '')}`, [Number(t.latitude), Number(t.longitude)]); });
      const cocokNama = (x: Row, k: string) => { const g = norm(x.gudang); return g === k || (k.length > 3 && g.includes(k)) || (g.length > 3 && k.includes(g)); };
      const posGudang = (d: string, nama: string): LL | null => {
        const k = norm(nama);
        const g = isi.gudangTitik.filter(x => String(x.dist_code) === d && !virtual(x.gudang) && cocokNama(x, k))[0];
        return g ? [Number(g.lat), Number(g.lng)] : isi.utama.get(d.replace(/[A-Z]$/, '')) || null;
      };
      // gudang virtual: asal sebenarnya = titik fisik (nama pabrik di nama gudang, atau titik terdekat dari koordinat gudang virtual)
      const asalVirtual = (d: string, nama: string): Row | null => {
        const t = cocokTitik(nama, isi.titik, ['pabrik', 'terminal', 'gudang_itp']);
        if (t) return t;
        const k = norm(nama);
        const g = isi.gudangTitik.filter(x => String(x.dist_code) === d && cocokNama(x, k))[0];
        return g ? isi.terdekat([Number(g.lat), Number(g.lng)]) : null;
      };
      const kunciToko = (d: string, kode: string) => posToko.get(`${d}|${kode.replace(/^0+/, '')}`) || null;
      const pilih = (k: Row) => isi.cocokDist(k.dist_code) && isi.cocokRegion(null, k.dist_code);
      const semuaKirim = toko.data.kirim.filter(k => Number(k.dikirim) === 1 && pilih(k));
      const antar = semuaKirim.filter(k => !virtual(k.gudang));
      const garis = antar.map(k => ({ k, dari: posGudang(String(k.dist_code), String(k.gudang)), ke: kunciToko(String(k.dist_code), String(k.customer_code)) }))
        .filter(x => x.dari && x.ke).slice(0, 2500);
      const maksA = Math.max(1, ...garis.map(x => n(x.k.ton)));
      garis.forEach((x, i) => {
        L.polyline([x.dari!, x.ke!], { color: IKON.antar.warna, weight: 0.8 + 2.5 * Math.sqrt(n(x.k.ton) / maksA), opacity: 0.4 })
          .bindTooltip(`${esc(x.k.gudang)} → ${esc(x.k.customer_name)}<br>${fmtTon(n(x.k.ton))} ton · ${fmt(n(x.k.jumlah_do))} DO (30 hari)`, { sticky: true })
          .addTo(G.antar);
        if (i < 12) {
          const jalur: LL[] = [x.dari!, x.ke!];
          const m = L.marker(x.dari!, { icon: ikon('antar', 18, 'pa-gerak'), interactive: false, keyboard: false }).addTo(G.antar);
          truk.current.push({ m, jalur, dur: Math.min(14, Math.max(5, map.distance(x.dari!, x.ke!) / 1000 / 8)) * 1000, off: Math.random() });
        }
      });
      // langsung ke toko: TIRO Toko / Project + DO J073 dari gudang virtual, digabung per asal fisik x toko
      type Langsung = { dari: LL; ke: LL; asal: string; asalPelabuhan: boolean; tujuan: string; ton: number; kirim: number; sumber: Set<string> };
      const langsung = new Map<string, Langsung>();
      let tonLangsung = 0, tonLangsungGambar = 0;
      const tambah = (asal: Row | null, ke: LL | null, tujuan: string, ton: number, kirim: number, sumber: string) => {
        tonLangsung += ton;
        const dari = ll(asal);
        if (!dari || !ke) return;
        tonLangsungGambar += ton;
        const kunci = `${dari.join()}>${ke.join()}`;
        const r = langsung.get(kunci) || { dari, ke, asal: String(asal!.nama), asalPelabuhan: asal!.jenis === 'pelabuhan', tujuan, ton: 0, kirim: 0, sumber: new Set<string>() };
        r.ton += ton; r.kirim += kirim; r.sumber.add(sumber);
        langsung.set(kunci, r);
      };
      isi.langsungTiro.forEach(l => {
        const ke = /^30\d{8}$/.test(l.kode) ? kunciToko(l.dist, l.kode.slice(-8)) : null;
        tambah(l.asal, ke, l.tujuan, l.ton, l.kirim, 'pesanan TIRO');
      });
      semuaKirim.filter(k => virtual(k.gudang)).forEach(k => {
        tambah(asalVirtual(String(k.dist_code), String(k.gudang)), kunciToko(String(k.dist_code), String(k.customer_code)),
          String(k.customer_name ?? ''), n(k.ton), n(k.jumlah_do), 'DO gudang virtual');
      });
      const lArr = [...langsung.values()].sort((a, b) => b.ton - a.ton);
      const maksL = Math.max(1, ...lArr.map(x => x.ton));
      const pelabuhanAsal = new Map<string, { pos: LL; nama: string }>();
      lArr.forEach((x, i) => {
        L.polyline([x.dari, x.ke], { color: IKON.langsung.warna, weight: 1 + 3 * Math.sqrt(x.ton / maksL), opacity: 0.5 })
          .bindTooltip(`<b>${esc(x.asal)}</b> → ${esc(x.tujuan)}<br>${fmtTon(x.ton)} ton · ${fmt(x.kirim)} kiriman (30 hari)<br><span style="color:#6b7280">${esc([...x.sumber].join(' + '))}</span>`, { sticky: true })
          .addTo(G.langsung);
        L.circleMarker(x.ke, { radius: 3.5, weight: 1, color: '#fff', fillColor: IKON.toko.warna, fillOpacity: 0.9 })
          .bindTooltip(`${esc(x.tujuan)}<br>${fmtTon(x.ton)} ton dari ${esc(x.asal)}`, { direction: 'top' }).addTo(G.langsung);
        if (x.asalPelabuhan) pelabuhanAsal.set(x.dari.join(), { pos: x.dari, nama: x.asal });
        if (i < 10) {
          const m = L.marker(x.dari, { icon: ikon('langsung', 18, 'pa-gerak'), interactive: false, keyboard: false }).addTo(G.langsung);
          truk.current.push({ m, jalur: [x.dari, x.ke], dur: Math.min(20, Math.max(6, map.distance(x.dari, x.ke) / 1000 / 12)) * 1000, off: Math.random() });
        }
      });
      pelabuhanAsal.forEach(p => {
        L.marker(p.pos, { icon: ikon('pelabuhan', 22), zIndexOffset: 300 }).bindTooltip(esc(p.nama), { direction: 'top', offset: [0, -12] }).addTo(G.langsung);
      });
      setStatAntar({
        dikirim: antar.reduce((a, k) => a + n(k.ton), 0),
        tergambar: garis.reduce((a, x) => a + n(x.k.ton), 0),
        ambil: toko.data.kirim.filter(k => Number(k.dikirim) === 0 && pilih(k)).reduce((a, k) => a + n(k.ton), 0),
        langsung: tonLangsung, langsungGambar: tonLangsungGambar,
      });
    }
    SEMUA.forEach(k => { if (lapisan.has(k)) G[k].addTo(map); else G[k].remove(); });
    // pas ke isi peta hanya sekali; ganti region / distributor tidak mengubah zoom (supaya alurnya tidak terpotong)
    const perluPas = !sudahPas.current;
    sudahPas.current = 'ya';
    setTimeout(() => {
      map.invalidateSize();
      if (!perluPas) return;
      const titik: LL[] = [...isi.gudang.filter(g => g.pos && g.daerah).map(g => g.pos!), ...isi.kapal.map(x => x.ke!), ...isi.rute.map(r => r.ke)];
      if (titik.length) map.fitBounds(L.latLngBounds(titik), { padding: [40, 40], maxZoom: 9 });
    }, 60);
  }, [isi, toko.data]); // eslint-disable-line react-hooks/exhaustive-deps

  // nyala / matikan lapisan tanpa menggambar ulang
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    SEMUA.forEach(k => { const g = grup.current[k]; if (!g) return; if (lapisan.has(k)) g.addTo(map); else g.remove(); });
  }, [lapisan]);

  // truk bergerak (berhenti kalau tab tidak terlihat atau pengguna minta gerak dikurangi)
  useEffect(() => {
    if (!lapisan.has('truk') && !lapisan.has('laut') && !lapisan.has('antar') && !lapisan.has('langsung')) return;
    const diam = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let id = 0;
    const jalan = (t: number) => {
      truk.current.forEach(x => {
        const p = diam ? 0.5 : ((t / x.dur) + x.off) % 1;
        x.m.setLatLng(titikDi(x.jalur, p));
      });
      if (!diam && !document.hidden) id = requestAnimationFrame(jalan);
      else if (!diam) id = window.setTimeout(() => (id = requestAnimationFrame(jalan)), 1000) as unknown as number;
    };
    id = requestAnimationFrame(jalan);
    return () => { cancelAnimationFrame(id); clearTimeout(id); };
  }, [isi, lapisan]);

  /** Perbesar ke semua titik yang tampil (asal sampai tujuan), atas permintaan; ganti saringan tidak mengubah zoom. */
  const pas = () => {
    const map = mapRef.current;
    if (!map) return;
    const t: LL[] = [];
    Object.entries(grup.current).forEach(([k, g]) => {
      if (!lapisan.has(k as Lapisan)) return;
      g.eachLayer(l => {
        if (l instanceof L.Polyline) (l.getLatLngs() as L.LatLng[]).forEach(p => t.push([p.lat, p.lng]));
        else if (l instanceof L.Marker || l instanceof L.CircleMarker) { const p = l.getLatLng(); t.push([p.lat, p.lng]); }
      });
    });
    if (t.length) map.fitBounds(L.latLngBounds(t), { padding: [30, 30], maxZoom: 11 });
  };
  const ubahLapisan = (k: Lapisan) => setLapisan(s => { const b = new Set(s); if (b.has(k)) b.delete(k); else b.add(k); return b; });
  const ringkas = isi && {
    berlayar: isi.kapal.filter(x => x.k.tahap === 'd_berlayar').length,
    telat: isi.kapal.filter(x => x.telat).length,
    tonTruk: isi.rute.filter(r => !r.kePelabuhan).reduce((a, r) => a + r.ton, 0),
    tonLaut: isi.rute.filter(r => r.kePelabuhan).reduce((a, r) => a + r.ton, 0),
    stok: isi.gudang.filter(g => g.daerah).reduce((a, g) => a + g.ton, 0),
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-2">
        <div className="pa-seg" role="group" aria-label="Tampilan peta">
          {TAMPILAN.map(t => (
            <button key={t.id} type="button" aria-pressed={tampilan?.id === t.id} title={t.ket}
              className={cx(tampilan?.id === t.id && 'on')} onClick={() => setLapisan(new Set(t.lapisan))}>{t.label}</button>
          ))}
          <button type="button" aria-expanded={atur} className={cx(!tampilan && 'on')} onClick={() => setAtur(x => !x)}>{tampilan ? 'Atur sendiri' : 'Diatur sendiri'} ▾</button>
        </div>
        <button type="button" className="btn btn-sm" title="Perbesar ke semua titik yang tampil, dari asal sampai tujuan"
          onClick={pas}>⤢ Pas ke pilihan</button>
        <div className="flex gap-2 ml-auto">
          {isi && isi.regions.length > 1 && (
            <select aria-label="Region" value={region} onChange={e => setRegion(e.target.value)} className="!min-w-0">
              <option value="all">Semua region</option>
              {isi.regions.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
          )}
          {isi && isi.dists.length > 1 && (
            <select aria-label="Distributor" value={dist} onChange={e => setDist(e.target.value)} className="!min-w-0">
              <option value="all">Semua distributor</option>
              {isi.dists.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          )}
        </div>
      </div>
      {atur && (
        <div className="flex flex-wrap gap-1.5 mb-2" role="group" aria-label="Lapisan peta">
          {SEMUA.map(k => (
            <button key={k} type="button" onClick={() => ubahLapisan(k)} aria-pressed={lapisan.has(k)}
              className={cx('pa-chip', lapisan.has(k) && 'pa-chip-on')} style={{ ['--c' as string]: IKON[k].warna }}>
              <span className="pa-chip-titik" aria-hidden="true" />{IKON[k].label}
            </button>
          ))}
        </div>
      )}
      {tampilan && <div className="text-[12.5px] text-faint mb-1">{tampilan.ket}</div>}
      {ringkas && (
        <div className="text-[12.5px] text-soft mb-2">
          {[
            lapisan.has('gudang') && <span key="g">Stok gudang {fmtTon(ringkas.stok)} ton{isi?.tanggalStok ? ` (${fmtDate(isi.tanggalStok)})` : ''}</span>,
            (lapisan.has('truk') || lapisan.has('laut')) && <span key="p">dari pabrik 30 hari: truk {fmtTon(ringkas.tonTruk)} ton, laut {fmtTon(ringkas.tonLaut)} ton</span>,
            lapisan.has('kapal') && <span key="k">{fmt(ringkas.berlayar)} kapal berlayar{ringkas.telat ? <span className="text-red"> ({fmt(ringkas.telat)} lewat perkiraan tiba)</span> : ''}</span>,
            tokoOn && toko.data && <span key="t">{fmt(toko.data.rows.filter(t => n(t.total_qty) > 0).length)} toko bertransaksi</span>,
            lapisan.has('langsung') && toko.data && statAntar && <span key="l">langsung ke toko 30 hari: {fmtTon(statAntar.langsung)} ton ({fmt(statAntar.langsung ? (statAntar.langsungGambar / statAntar.langsung) * 100 : 0, 0)}% tergambar)</span>,
            antarOn && toko.data && statAntar && <span key="a">ke toko 30 hari: dikirim {fmtTon(statAntar.dikirim)} ton ({fmt(statAntar.dikirim ? (statAntar.tergambar / statAntar.dikirim) * 100 : 0, 0)}% tergambar), diambil sendiri {fmtTon(statAntar.ambil)} ton</span>,
          ].filter(Boolean).flatMap((x, i) => (i ? [' · ', x] : [x]))}
          {perluToko && toko.loading && <> · memuat toko…</>}
        </div>
      )}
      {dasar.error && <ErrorBox error={dasar.error} />}
      {!isi && !dasar.error && <div className="skel rounded-md" style={{ height: tinggi }} />}
      {isi && <div ref={el} className="rounded-md overflow-hidden border border-line max-[700px]:!h-[380px]" style={{ height: tinggi }} role="region" aria-label="Peta alur barang" />}
      {isi && (isi.tanpaTitik.length > 0 || isi.tonTanpaTitik > 1) && (
        <p className="text-[12px] text-faint mt-2">
          {isi.tanpaTitik.length > 0 && <>Gudang tanpa titik: {isi.tanpaTitik.map(g => `${g.nama} (${g.dist})`).join('; ')}. </>}
          {isi.tonTanpaTitik > 1 && <>{fmtTon(isi.tonTanpaTitik)} ton kiriman pabrik belum tergambar karena asal / tujuannya belum punya titik. </>}
          {pageAllowed('kelola-data') && <>Lengkapi di <Link to="/kelola-data?data=tabel">Kelola Data → Tabel</Link> (Lokasi gudang, Titik peta).</>}
        </p>
      )}
    </div>
  );
}
