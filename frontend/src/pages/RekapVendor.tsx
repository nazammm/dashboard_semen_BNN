import { useMemo, useState } from 'react';
import { DataSource } from '../lib/data';
import { useAsync } from '../lib/hooks';
import { fmt, fmtIDR } from '../lib/format';
import { fmtDate } from '../lib/dates';
import type { Row } from '../lib/types';
import { MultiSelect } from '../components/MultiSelect';
import { cocok, daftar, rapikan, semua } from '../lib/saring';
import { erpDasar, useNamaDist } from '../lib/distErp';
import { rpZak, tambahPerKg, type PerKg } from '../lib/ongkosZak';
import { EmptyBox, ErrorBox, FilterBar, Kpi, Select, TableWrap, cx } from '../components/ui';

/* ============================================================================
   Vendor → Rekap vendor. Vendor darat (transporter ORDB019 + J082) dan kapal (riwayat voyage).
   Fitur utama: pilih kecamatan / zona → vendor apa saja yang pernah melayani wilayah itu, armadanya, ongkosnya per zak,
   dan kapan terakhir kirim ke sana. Semua angka dari riwayat perjalanan; tidak ada tebakan.
   - Bayar truk per zak = ongkos baris ORDB019 zak itu ÷ qty (v_ongkos_zak); cadangan: per kg x berat zak.
   - Isi truk, tepat jadwal, DO → kirim: dari rapor vendor (v_vendor_rapor, per distributor x bulan, tanpa rincian wilayah).
============================================================================ */

const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);
const tgl = (v: unknown) => (v ? String(v).slice(0, 10) : '');
const fmtTon = (t: number) => fmt(t, Math.abs(t) < 10 && t % 1 ? 1 : 0);
const judul = (s: unknown) => String(s ?? '').toLowerCase().replace(/(^|[\s(/.-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
/** "ISA065 - PT GLOBAL TRANSPORTINDO PRIMA" → "Global Transportindo Prima" */
export const namaTransporter = (s: unknown) => judul(String(s ?? '').replace(/^[A-Z0-9]+\s*-\s*/i, '').replace(/^(PT|CV|UD|PD)\.?\s+/i, '')) || 'Tanpa nama';
export const namaTruk = (s: unknown) => judul(String(s ?? '').replace(/\s*\(([^)]*)\)/, ' $1').replace(/ TON\b/i, ' t').replace('FIT', 'ft')) || '';
const kosong = (s: unknown) => !s || /^\(tanpa/i.test(String(s));
const wil = (s: unknown, ganti: string) => (kosong(s) ? ganti : judul(s));
const wil_ = wil;
const awalBulan = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
const bulanLalu = (k: number) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - k); return awalBulan(d); };
const PERIODE = [{ value: '3', label: '3 bulan terakhir' }, { value: '6', label: '6 bulan terakhir' }, { value: '12', label: '12 bulan terakhir' }];
const JENIS = [{ value: 'semua', label: 'Darat + kapal' }, { value: 'darat', label: 'Darat (truk)' }, { value: 'kapal', label: 'Kapal' }];
const TANPA_KEC = 'Tanpa kecamatan', TANPA_KAB = 'Tanpa kabupaten', TANPA_ZONA = 'Tanpa zona';

type Angkut = { dist: string; kab: string; kec: string; zona: string; tipe: string; vendor: string; truk: string; trip: number; ton: number; biaya: number; tonB: number; toko: number; doN: number; terakhir: string };

export default function RekapVendor() {
  const [per, setPer] = useState('6');
  const dari = bulanLalu(Number(per) - 1), sampai = bulanLalu(0);
  const load = useAsync(async () => {
    const [angkut, rapor, kapal, zak] = await Promise.all([
      DataSource.angkutLokasi(dari, sampai), DataSource.vendorRapor().catch(() => [] as Row[]), DataSource.kapalRiwayat().catch(() => [] as Row[]),
      DataSource.ongkosZak(null, dari, sampai).catch(() => null),   // null = 50_ongkos_zak.sql belum dijalankan
    ]);
    return { angkut, rapor, kapal, zak };
  }, [dari, sampai]);
  const nama = useNamaDist();

  const [jenis, setJenis] = useState('semua');
  const [dist, setDist] = useState('all');
  const [kab, setKab] = useState('all');
  const [kec, setKec] = useState('all');
  const [zona, setZona] = useState('all');
  const [lihatWil, setLihatWil] = useState<'kec' | 'zona'>('kec');

  const rows: Angkut[] = useMemo(() => (load.data?.angkut || []).filter(r => !kosong(r.transporter)).map(r => ({
    dist: erpDasar(r.dist_code), kab: wil(r.kabupaten, TANPA_KAB), kec: wil(r.kecamatan, TANPA_KEC), zona: kosong(r.zona) ? TANPA_ZONA : String(r.zona).toUpperCase(),
    tipe: String(r.tipe_kirim || ''), vendor: namaTransporter(r.transporter), truk: namaTruk(r.truk), trip: n(r.trip), ton: n(r.ton_kirim), biaya: n(r.biaya), tonB: n(r.ton_berbiaya),
    toko: n(r.toko), doN: n(r.jumlah_do), terakhir: tgl(r.terakhir),
  })), [load.data]);

  /* ---------- filter saling menyempit: tiap pilihan hanya menampilkan yang ada bersama pilihan lain ---------- */
  const lolos = (r: Angkut, kecuali: string) => (kecuali === 'dist' || cocok(dist, r.dist)) && (kecuali === 'kab' || cocok(kab, r.kab))
    && (kecuali === 'kec' || cocok(kec, r.kec)) && (kecuali === 'zona' || cocok(zona, r.zona));
  const opsi = (kunci: 'dist' | 'kab' | 'kec' | 'zona', label: (v: string) => string = v => v) => {
    const m = new Map<string, number>();
    rows.filter(r => lolos(r, kunci)).forEach(r => m.set(r[kunci], (m.get(r[kunci]) || 0) + r.trip));
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([v, t]) => ({ value: v, label: label(v), ket: `${fmt(t)} rit` }));
  };
  const ubah = (kunci: 'dist' | 'kab' | 'kec' | 'zona', v: string) => {
    const baru = { dist, kab, kec, zona, [kunci]: v };
    const sisa = rows.filter(r => cocok(baru.dist, r.dist) && cocok(baru.kab, r.kab) && cocok(baru.kec, r.kec) && cocok(baru.zona, r.zona));
    setDist(kunci === 'dist' ? v : rapikan(baru.dist, sisa.map(r => r.dist)));
    setKab(kunci === 'kab' ? v : rapikan(baru.kab, sisa.map(r => r.kab)));
    setKec(kunci === 'kec' ? v : rapikan(baru.kec, sisa.map(r => r.kec)));
    setZona(kunci === 'zona' ? v : rapikan(baru.zona, sisa.map(r => r.zona)));
  };
  const aktif = !semua(dist) || !semua(kab) || !semua(kec) || !semua(zona) || jenis !== 'semua';
  const reset = () => { setDist('all'); setKab('all'); setKec('all'); setZona('all'); setJenis('semua'); };
  const adaWilayah = !semua(kab) || !semua(kec) || !semua(zona);
  const pilihWil = (k: 'kec' | 'zona', v: string) => { if (k === 'kec') { setZona('all'); ubah('kec', v); } else { setKec('all'); ubah('zona', v); } };

  const dipilih = useMemo(() => rows.filter(r => lolos(r, '')), [rows, dist, kab, kec, zona]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- bayar truk per zak sungguhan (v_ongkos_zak), dengan pilihan distributor / wilayah yang sama ---------- */
  const zakPer = useMemo(() => {
    const total: PerKg = new Map(), vendor = new Map<string, PerKg>(), wil = new Map<string, PerKg>();
    const ke = (m: Map<string, PerKg>, k: string, r: Row) => { if (!m.has(k)) m.set(k, new Map()); tambahPerKg(m.get(k)!, r); };
    (load.data?.zak || []).forEach(r => {
      const x = { dist: erpDasar(r.dist_code), kab: wil_(r.kabupaten, TANPA_KAB), kec: wil_(r.kecamatan, TANPA_KEC),
        zona: kosong(r.zona_kirim) ? TANPA_ZONA : String(r.zona_kirim).toUpperCase() };
      if (!(cocok(dist, x.dist) && cocok(kab, x.kab) && cocok(kec, x.kec) && cocok(zona, x.zona))) return;
      tambahPerKg(total, r); ke(vendor, namaTransporter(r.transporter), r); ke(wil, lihatWil === 'kec' ? x.kec : x.zona, r);
    });
    return { ada: !!load.data?.zak, total, vendor, wil };
  }, [load.data, dist, kab, kec, zona, lihatWil]);
  // Rp per zak: sungguhan kalau ada, kalau tidak per kg x berat zak
  const rz = (m: PerKg | undefined, kg: number, rpKg: number | null) => rpZak(m, kg) ?? (rpKg == null ? null : rpKg * kg);

  /* ---------- vendor darat ---------- */
  const darat = useMemo(() => {
    type V = { nama: string; dists: Set<string>; truk: Map<string, number>; kec: Set<string>; zona: Set<string>; trip: number; ton: number; biaya: number; tonB: number; toko: number; terakhir: string;
      isiTon: number; kap: number; kurang: number; tripIsi: number; tonEst: number; telat: number; hxt: number; tonW: number };
    const m = new Map<string, V>();
    dipilih.forEach(r => {
      const x = m.get(r.vendor) || { nama: r.vendor, dists: new Set<string>(), truk: new Map<string, number>(), kec: new Set<string>(), zona: new Set<string>(), trip: 0, ton: 0, biaya: 0, tonB: 0, toko: 0, terakhir: '',
        isiTon: 0, kap: 0, kurang: 0, tripIsi: 0, tonEst: 0, telat: 0, hxt: 0, tonW: 0 };
      x.dists.add(r.dist); if (r.truk) x.truk.set(r.truk, (x.truk.get(r.truk) || 0) + r.trip);
      if (r.kec !== TANPA_KEC) x.kec.add(r.kec); if (r.zona !== TANPA_ZONA) x.zona.add(r.zona);
      x.trip += r.trip; x.ton += r.ton; x.biaya += r.biaya; x.tonB += r.tonB; x.toko += r.toko; if (r.terakhir > x.terakhir) x.terakhir = r.terakhir;
      m.set(r.vendor, x);
    });
    // rapor vendor (isi truk, tepat jadwal): per distributor x bulan, cocokkan nama transporter dan distributor yang terpilih
    const distDipilih = new Set(dipilih.map(r => r.dist));
    (load.data?.rapor || []).filter(r => tgl(r.periode) >= dari && tgl(r.periode) <= sampai && distDipilih.has(erpDasar(r.dist_code))).forEach(r => {
      const x = m.get(namaTransporter(r.transporter)); if (!x) return;
      x.isiTon += n(r.ton_isi); x.kap += n(r.kapasitas); x.kurang += n(r.trip_kurang_isi); x.tripIsi += n(r.kapasitas) > 0 ? n(r.trip) : 0;
      x.tonEst += n(r.ton_est); x.telat += n(r.ton_telat); x.hxt += n(r.hari_x_ton); x.tonW += n(r.ton_waktu);
    });
    return [...m.values()].map(x => ({ ...x, rpKg: x.tonB > 0 ? x.biaya / x.tonB / 1000 : null })).sort((a, b) => b.trip - a.trip);
  }, [dipilih, load.data, dari, sampai]);

  /* ---------- per wilayah: apa saja yang tersedia ---------- */
  const perWil = useMemo(() => {
    type W = { nama: string; kab: string; vendor: Map<string, number>; truk: Set<string>; trip: number; ton: number; biaya: number; tonB: number; terakhir: string };
    const m = new Map<string, W>();
    dipilih.forEach(r => {
      const k = lihatWil === 'kec' ? r.kec : r.zona;
      const x = m.get(k) || { nama: k, kab: lihatWil === 'kec' ? r.kab : '', vendor: new Map<string, number>(), truk: new Set<string>(), trip: 0, ton: 0, biaya: 0, tonB: 0, terakhir: '' };
      x.vendor.set(r.vendor, (x.vendor.get(r.vendor) || 0) + r.trip); if (r.truk) x.truk.add(r.truk);
      x.trip += r.trip; x.ton += r.ton; x.biaya += r.biaya; x.tonB += r.tonB; if (r.terakhir > x.terakhir) x.terakhir = r.terakhir;
      m.set(k, x);
    });
    return [...m.values()].sort((a, b) => Number(a.nama.startsWith('Tanpa')) - Number(b.nama.startsWith('Tanpa')) || b.trip - a.trip);
  }, [dipilih, lihatWil]);

  /* ---------- kapal ---------- */
  const kapal = useMemo(() => {
    const distDarat = new Set(dipilih.map(r => r.dist));
    type K = { nama: string; muatan: string; rute: Set<string>; dists: Set<string>; voyage: number; ton: number; tonN: number; layar: number; layarN: number; bongkar: number; bongkarN: number; telat: number; telatN: number; terakhir: string };
    const m = new Map<string, K>();
    (load.data?.kapal || []).filter(r => {
      const t = tgl(r.berangkat) || tgl(r.sandar);
      if (!t || t < dari) return false;
      // wilayah dipilih: kapal milik distributor yang melayani wilayah itu
      return adaWilayah ? distDarat.has(erpDasar(r.dist_code)) : cocok(dist, erpDasar(r.dist_code));
    }).forEach(r => {
      const k = judul(String(r.kapal || '').replace(/,\s*KM$/i, '')) || String(r.schedule_code);
      const x = m.get(k) || { nama: k, muatan: String(r.muatan || ''), rute: new Set<string>(), dists: new Set<string>(), voyage: 0, ton: 0, tonN: 0, layar: 0, layarN: 0, bongkar: 0, bongkarN: 0, telat: 0, telatN: 0, terakhir: '' };
      x.voyage++; x.dists.add(erpDasar(r.dist_code));
      x.rute.add(`${judul(String(r.port_asal || '').replace(/^PEL\.?\s*/i, ''))} → ${judul(String(r.port_tujuan || '').replace(/^PEL\.?\s*/i, ''))}`);
      if (r.ton != null) { x.ton += n(r.ton); x.tonN++; }
      if (r.hari_layar != null) { x.layar += n(r.hari_layar); x.layarN++; }
      if (r.hari_bongkar != null) { x.bongkar += n(r.hari_bongkar); x.bongkarN++; }
      if (r.telat_hari != null) { x.telat += n(r.telat_hari); x.telatN++; }
      const t = tgl(r.berangkat) || tgl(r.sandar); if (t > x.terakhir) x.terakhir = t;
      m.set(k, x);
    });
    return [...m.values()].sort((a, b) => b.voyage - a.voyage || b.ton - a.ton);
  }, [load.data, dipilih, dist, adaWilayah, dari]);

  if (load.error) return <ErrorBox error={load.error} />;
  if (!load.data) return <div className="h-[300px] skel rounded-md" />;

  const tot = darat.reduce((a, v) => ({ trip: a.trip + v.trip, ton: a.ton + v.ton, biaya: a.biaya + v.biaya, tonB: a.tonB + v.tonB }), { trip: 0, ton: 0, biaya: 0, tonB: 0 });
  const rpKg = tot.tonB > 0 ? tot.biaya / tot.tonB / 1000 : null;
  const judulWil = [!semua(kec) && daftar(kec).join(', '), !semua(zona) && `zona ${daftar(zona).join(', ')}`, !semua(kab) && semua(kec) && daftar(kab).join(', ')].filter(Boolean).join(' · ');
  const tampilDarat = jenis !== 'kapal', tampilKapal = jenis !== 'darat';
  const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);

  return (
    <>
      <FilterBar label="Filter vendor" stickyMobile={false} className="max-[880px]:grid max-[880px]:grid-cols-2 max-[880px]:gap-2 max-[880px]:[&_select]:w-full max-[880px]:[&_select]:min-w-0">
        <Select label="Periode" value={per} onChange={e => setPer(e.target.value)} style={{ minWidth: 150 }} options={PERIODE} />
        <Select label="Jenis" value={jenis} onChange={e => setJenis(e.target.value)} style={{ minWidth: 140 }} options={JENIS} />
        <MultiSelect label="Distributor" tunggal value={dist} onChange={v => ubah('dist', v)} semuaLabel="Semua distributor" minWidth={200} options={opsi('dist', nama)} />
        <MultiSelect label="Kabupaten" value={kab} onChange={v => ubah('kab', v)} semuaLabel="Semua kabupaten" minWidth={170} options={opsi('kab')} />
        <MultiSelect label="Kecamatan" value={kec} onChange={v => ubah('kec', v)} semuaLabel="Semua kecamatan" minWidth={170} options={opsi('kec')} />
        <MultiSelect label="Zona kirim" value={zona} onChange={v => ubah('zona', v)} semuaLabel="Semua zona" minWidth={150} options={opsi('zona')} />
        {aktif && <button type="button" className="btn btn-sm self-end max-[880px]:col-span-2 max-[880px]:justify-center" onClick={reset}>Reset filter</button>}
      </FilterBar>

      {adaWilayah && (
        <div className="card mb-4 border-l-4" style={{ borderLeftColor: '#2E7D4F' }}>
          <div className="text-[12px] text-soft">Tersedia di {judulWil}</div>
          <div className="text-[15px] mt-1 leading-relaxed">
            <b>{fmt(darat.length)}</b> vendor darat pernah mengirim ke sini ({fmt(tot.trip)} perjalanan, {fmtTon(tot.ton)} ton dalam {per} bulan)
            {darat[0] && <>; paling sering <b>{darat[0].nama}</b>{darat[0].terakhir && <> (terakhir {fmtDate(darat[0].terakhir)})</>}</>}.
            {(rz(zakPer.total, 40, rpKg) != null || rz(zakPer.total, 50, rpKg) != null) && <> Rata-rata bayar truk{rz(zakPer.total, 40, rpKg) != null && <> <b>{fmtIDR(rz(zakPer.total, 40, rpKg)!)}</b>/zak 40 kg</>}{rz(zakPer.total, 50, rpKg) != null && <> <b>{fmtIDR(rz(zakPer.total, 50, rpKg)!)}</b>/zak 50 kg</>}.</>}
            {tampilKapal && kapal.length > 0 && <> Kapal ke daerah distributornya: {kapal.slice(0, 3).map(k => k.nama).join(', ')}{kapal.length > 3 && ` dan ${kapal.length - 3} lainnya`}.</>}
          </div>
        </div>
      )}

      <div className="grid-kpi">
        <Kpi title="Vendor darat" value={fmt(darat.length)} delta={`${fmt(tot.trip)} perjalanan · ${fmtTon(tot.ton)} ton`} />
        <Kpi title="Bayar truk per zak 40 kg" value={rz(zakPer.total, 40, rpKg) == null ? '–' : fmtIDR(rz(zakPer.total, 40, rpKg)!)}
          delta={rpZak(zakPer.total, 40) != null ? `ongkos baris ORDB019 untuk ${fmt(zakPer.total.get(40)!.zak)} zak 40 kg` : zakPer.ada ? 'belum ada zak 40 kg berbiaya' : 'per kg x 40 (jalankan 50_ongkos_zak.sql)'} />
        <Kpi title="Bayar truk per zak 50 kg" value={rz(zakPer.total, 50, rpKg) == null ? '–' : fmtIDR(rz(zakPer.total, 50, rpKg)!)}
          delta={rpZak(zakPer.total, 50) != null ? `ongkos baris ORDB019 untuk ${fmt(zakPer.total.get(50)!.zak)} zak 50 kg` : zakPer.ada ? 'belum ada zak 50 kg berbiaya' : 'per kg x 50 (jalankan 50_ongkos_zak.sql)'} />
        <Kpi title="Kapal" value={fmt(kapal.length)} delta={`${fmt(kapal.reduce((a, k) => a + k.voyage, 0))} pelayaran sejak ${fmtDate(dari)}`} />
      </div>

      {tampilDarat && (
        <>
          <div className="flex items-baseline justify-between flex-wrap gap-2 mt-8 mb-3">
            <h2 className="section-title !m-0">Apa yang tersedia per {lihatWil === 'kec' ? 'kecamatan' : 'zona kirim'} <span className="n">klik wilayah untuk melihat vendornya</span></h2>
            <div className="flex gap-1" role="group" aria-label="Kelompokkan wilayah">
              <button type="button" className={cx('btn btn-sm', lihatWil === 'kec' && 'btn-primary')} aria-pressed={lihatWil === 'kec'} onClick={() => setLihatWil('kec')}>Kecamatan</button>
              <button type="button" className={cx('btn btn-sm', lihatWil === 'zona' && 'btn-primary')} aria-pressed={lihatWil === 'zona'} onClick={() => setLihatWil('zona')}>Zona kirim</button>
            </div>
          </div>
          {!perWil.length ? <EmptyBox>Belum ada perjalanan (ORDB019 + J073) pada pilihan ini.</EmptyBox> : (
            <TableWrap>
              <table className="tbl-dense !min-w-[880px]">
                <caption className="sr-only">Vendor yang tersedia per wilayah</caption>
                <thead><tr>
                  <th>{lihatWil === 'kec' ? 'Kecamatan' : 'Zona kirim'}</th>{lihatWil === 'kec' && <th>Kabupaten</th>}
                  <th>Vendor tersedia</th><th>Armada</th><th className="num">Perjalanan</th><th className="num">Ton</th>
                  <th className="num">Rp/zak 40 kg</th><th className="num">Rp/zak 50 kg</th><th className="num">Terakhir kirim</th>
                </tr></thead>
                <tbody>
                  {perWil.slice(0, 200).map(w => {
                    const v = [...w.vendor.entries()].sort((a, b) => b[1] - a[1]);
                    const rk = w.tonB > 0 ? w.biaya / w.tonB / 1000 : null;
                    const bisaKlik = !w.nama.startsWith('Tanpa');
                    return (
                      <tr key={w.nama + w.kab}>
                        <td>{bisaKlik ? <button type="button" className="link-btn !no-underline font-medium text-left" onClick={() => pilihWil(lihatWil, w.nama)}>{w.nama}</button> : <span className="text-soft">{w.nama}</span>}</td>
                        {lihatWil === 'kec' && <td className="text-soft">{w.kab}</td>}
                        <td className="text-[12.5px]"><b>{fmt(v.length)}</b> · {v.slice(0, 3).map(([nm]) => nm).join(', ')}{v.length > 3 && <span className="text-faint"> +{v.length - 3}</span>}</td>
                        <td className="text-[12px] text-soft">{[...w.truk].slice(0, 3).join(', ') || '–'}</td>
                        <td className="num font-mono">{fmt(w.trip)}</td>
                        <td className="num font-mono">{fmtTon(w.ton)}</td>
                        <td className="num font-mono">{rz(zakPer.wil.get(w.nama), 40, rk) == null ? '–' : fmt(rz(zakPer.wil.get(w.nama), 40, rk)!)}</td>
                        <td className="num font-mono">{rz(zakPer.wil.get(w.nama), 50, rk) == null ? '–' : fmt(rz(zakPer.wil.get(w.nama), 50, rk)!)}</td>
                        <td className="num font-mono whitespace-nowrap">{w.terakhir ? fmtDate(w.terakhir) : '–'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableWrap>
          )}
          {rows.length > 0 && rows.every(r => r.kec === TANPA_KEC) && (
            <p className="text-faint text-[12px] mt-2">Kecamatan belum terisi untuk perjalanan ini (toko belum punya kecamatan di master toko); pakai pilihan Zona kirim.</p>
          )}

          <h2 className="section-title mt-8">Rekap vendor darat {judulWil && <span className="n">{judulWil}</span>}</h2>
          {!darat.length ? <EmptyBox>Belum ada vendor darat pada pilihan ini.</EmptyBox> : (
            <TableWrap>
              <table className="tbl-dense !min-w-[1080px]">
                <caption className="sr-only">Rekap vendor angkutan darat</caption>
                <thead><tr>
                  <th>Vendor</th><th>Armada (perjalanan)</th><th>Distributor</th><th>Wilayah dilayani</th>
                  <th className="num">Perjalanan</th><th className="num">Ton</th>
                  <th className="num">Rp/zak 40 kg</th><th className="num">Rp/zak 50 kg</th>
                  <th className="num" title="Muatan dibanding kapasitas truk (J082), semua wilayah distributor itu">Isi truk</th>
                  <th className="num" title="Ton yang dikirim pada / sebelum Est. Delv. Date DO">Tepat jadwal</th>
                  <th className="num" title="Rata-rata hari dari tanggal DO sampai dikirim">DO → kirim</th>
                  <th className="num">Terakhir</th>
                </tr></thead>
                <tbody>
                  {darat.map(v => {
                    const isi = pct(v.isiTon, v.kap), tepat = v.tonEst > 0 ? 100 - (v.telat / v.tonEst) * 100 : null, hari = v.tonW > 0 ? v.hxt / v.tonW : null;
                    return (
                      <tr key={v.nama}>
                        <td className="font-medium">{v.nama}</td>
                        <td className="text-[12px] text-soft">{[...v.truk.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t, k]) => `${t} (${fmt(k)})`).join(', ') || '–'}</td>
                        <td className="text-[12px]">{[...v.dists].map(nama).join(', ')}</td>
                        <td className="text-[12px] text-soft">{v.kec.size ? `${fmt(v.kec.size)} kecamatan` : ''}{v.kec.size && v.zona.size ? ' · ' : ''}{v.zona.size ? `${fmt(v.zona.size)} zona` : ''}{!v.kec.size && !v.zona.size && '–'}</td>
                        <td className="num font-mono">{fmt(v.trip)}</td>
                        <td className="num font-mono font-semibold">{fmtTon(v.ton)}</td>
                        <td className="num font-mono">{rz(zakPer.vendor.get(v.nama), 40, v.rpKg) == null ? '–' : fmt(rz(zakPer.vendor.get(v.nama), 40, v.rpKg)!)}</td>
                        <td className="num font-mono">{rz(zakPer.vendor.get(v.nama), 50, v.rpKg) == null ? '–' : fmt(rz(zakPer.vendor.get(v.nama), 50, v.rpKg)!)}</td>
                        <td className={cx('num font-mono', isi != null && isi < 80 && 'text-amber')}>{isi == null ? '–' : `${fmt(isi, 0)}%`}</td>
                        <td className={cx('num font-mono', tepat != null && tepat < 90 && 'text-red')}>{tepat == null ? '–' : `${fmt(tepat, 0)}%`}</td>
                        <td className="num font-mono">{hari == null ? '–' : `${fmt(hari, 1)} hari`}</td>
                        <td className="num font-mono whitespace-nowrap">{v.terakhir ? fmtDate(v.terakhir) : '–'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableWrap>
          )}
          <p className="text-faint text-[12px] mt-2">
            Perjalanan, ton, ongkos, dan wilayah dari ORDB019 dicocokkan ke DO J073 (kecamatan dari master toko, zona dari J073). Rp/zak = ongkos baris ORDB019 untuk zak itu ÷ jumlah zaknya (40 kg dan 50 kg sendiri-sendiri);
            kalau belum ada, bayar truk per kg x berat zak. Isi truk, tepat jadwal, dan DO → kirim dari rapor vendor per distributor (tidak dirinci per wilayah).
          </p>
        </>
      )}

      {tampilKapal && (
        <>
          <h2 className="section-title mt-8">Rekap kapal <span className="n">pelayaran sejak {fmtDate(dari)}{adaWilayah ? ' · distributor yang melayani wilayah terpilih' : ''}</span></h2>
          {!kapal.length ? <EmptyBox>Belum ada pelayaran pada pilihan ini.</EmptyBox> : (
            <TableWrap>
              <table className="tbl-dense !min-w-[960px]">
                <caption className="sr-only">Rekap kapal</caption>
                <thead><tr>
                  <th>Kapal</th><th>Muatan</th><th>Rute</th><th>Distributor</th><th className="num">Pelayaran</th><th className="num">Ton rata-rata</th>
                  <th className="num">Lama layar</th><th className="num">Lama bongkar</th><th className="num" title="Hari tiba dibanding rencana tiba di jadwal">Telat rata-rata</th><th className="num">Terakhir berangkat</th>
                </tr></thead>
                <tbody>
                  {kapal.map(k => (
                    <tr key={k.nama}>
                      <td className="font-medium">{k.nama}</td>
                      <td className="text-[12px] text-soft">{judul(k.muatan) || '–'}</td>
                      <td className="text-[12px]">{[...k.rute].slice(0, 2).join('; ')}{k.rute.size > 2 && <span className="text-faint"> +{k.rute.size - 2}</span>}</td>
                      <td className="text-[12px]">{[...k.dists].map(nama).join(', ')}</td>
                      <td className="num font-mono">{fmt(k.voyage)}</td>
                      <td className="num font-mono">{k.tonN ? fmtTon(k.ton / k.tonN) : '–'}</td>
                      <td className="num font-mono">{k.layarN ? `${fmt(k.layar / k.layarN, 1)} hari` : '–'}</td>
                      <td className="num font-mono">{k.bongkarN ? `${fmt(k.bongkar / k.bongkarN, 1)} hari` : '–'}</td>
                      <td className={cx('num font-mono', k.telatN > 0 && k.telat / k.telatN > 2 && 'text-red')}>{k.telatN ? `${fmt(k.telat / k.telatN, 1)} hari` : '–'}</td>
                      <td className="num font-mono whitespace-nowrap">{k.terakhir ? fmtDate(k.terakhir) : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
          <p className="text-faint text-[12px] mt-2">Dari jadwal dan voyage kapal di ERP. Lama layar = berangkat → tiba; lama bongkar = tiba → selesai bongkar; kosong kalau tanggalnya belum tercatat. Ongkos kapal belum ada di data, jadi tidak ditampilkan.</p>
        </>
      )}
    </>
  );
}
