import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { DataSource } from '../lib/data';
import { useAsync, useDocTitle } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { fmt } from '../lib/format';
import { fmtDate } from '../lib/dates';
import type { Row } from '../lib/types';
import { DataBadge } from '../components/DataStatus';
import { EmptyBox, ErrorBox, PageHeader, cx } from '../components/ui';
import PetaAlur from '../components/PetaAlur';
import Stock, { KapalBagian } from './Stock';

/* ============================================================================
   Lacak Pesanan (30_lacak.sql)
   1. Alur barang sekarang: berapa ton ada di tiap tahap, dari pesanan ke pabrik sampai terjual ke toko.
      Titik yang bergerak di garis = arah barang; angka "bulan ini" adalah aliran, angka lain posisi saat ini.
   2. Cari satu dokumen (order TIRO, SDO, plat truk, PO distributor, jadwal / kapal / voyage, DO toko, SJ, kode toko):
      semua kejadian yang tersambung dikelompokkan per rantai dan ditampilkan sebagai urutan tahap.
   Order TIRO dan PO distributor (kapal) tidak punya nomor bersama di data, jadi tampil sebagai rantai terpisah.
============================================================================ */

const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);
const fmtTon = (t: number) => fmt(t, Math.abs(t) < 10 && t % 1 ? 1 : 0);
const tgl = (v: unknown) => (v ? String(v).slice(0, 10) : '');
const dasarOrder = (s: unknown) => String(s ?? '').split(' - ')[0].trim();

/* ---------- 1. alur barang ---------- */
interface Simpul { kunci: string; judul: string; ton: number; sub: string; peringatan?: string; ke: string; aliran?: boolean; rincian?: { label: string; ton: number; warna: string }[] }

const TAHAP_KAPAL: Record<string, [string, string]> = {
  b_terjadwal: ['Terjadwal', '#B9C1CC'], c_muat: ['Muat', '#E0B84C'], d_berlayar: ['Berlayar', '#2E7D9F'], e_bongkar: ['Bongkar', '#2E7D4F'],
};

function susunAlur(rows: Row[]): Simpul[] {
  const per = (t: string) => rows.filter(r => r.tahap === t);
  const sum = (rs: Row[], k = 'ton') => rs.reduce((a, r) => a + n(r[k]), 0);
  const pesan = per('pesan'), kirim = per('kirim_pabrik'), kapal = per('kapal'), stok = per('stok'), doToko = per('do_toko'), jual = per('jual_toko');
  const lewat = sum(pesan, 'ton_lewat'), kapalTelat = sum(kapal, 'ton_lewat'), doLama = sum(doToko, 'ton_lewat');
  const bulan = (rs: Row[]) => { const t = rs.map(r => tgl(r.tanggal)).sort().pop(); return t ? fmtDate(t).replace(/^\d+\s/, '') : ''; };
  return [
    { kunci: 'pesan', judul: 'Pesanan ke pabrik', ton: sum(pesan), sub: `${fmt(sum(pesan, 'jumlah'))} baris order belum terkirim`, ke: 'outstanding-do',
      peringatan: lewat > 0.5 ? `${fmtTon(lewat)} ton lewat estimasi kirim` : undefined,
      rincian: pesan.map((r, i) => ({ label: String(r.rincian), ton: n(r.ton), warna: ['#2E7D9F', '#7FB894', '#E0B84C', '#B9C1CC'][i % 4] })) },
    { kunci: 'kirim', judul: 'Dikirim pabrik', ton: sum(kirim), sub: `${fmt(sum(kirim, 'jumlah'))} pengiriman · ${bulan(kirim)}`, ke: 'sell-in-bnn', aliran: true,
      rincian: kirim.map((r, i) => ({ label: String(r.rincian), ton: n(r.ton), warna: ['#2E7D4F', '#7FB894', '#B9C1CC'][i % 3] })) },
    { kunci: 'kapal', judul: 'Di kapal', ton: sum(kapal), sub: `${fmt(sum(kapal, 'jumlah'))} jadwal kapal aktif`, ke: 'lacak?tab=kapal',
      peringatan: kapalTelat > 0.5 ? `${fmtTon(kapalTelat)} ton lewat perkiraan tiba` : undefined,
      rincian: Object.entries(TAHAP_KAPAL).map(([k, [l, w]]) => ({ label: l, ton: sum(kapal.filter(r => r.rincian === k)), warna: w })) },
    { kunci: 'stok', judul: 'Stok gudang', ton: sum(stok), sub: `posisi ${stok[0] ? fmtDate(tgl(stok[0].tanggal)) : '–'}`, ke: 'lacak?tab=stok',
      rincian: stok.map(r => ({ label: String(r.rincian), ton: n(r.ton), warna: r.rincian === 'STR' ? '#2E7D4F' : r.rincian === 'RJW' ? '#7FB894' : '#B9C1CC' })) },
    { kunci: 'do', judul: 'DO toko belum dikirim', ton: sum(doToko), sub: `${fmt(sum(doToko, 'jumlah'))} DO`, ke: 'os-do-toko',
      peringatan: doLama > 0.5 ? `${fmtTon(doLama)} ton lebih dari 7 hari` : undefined },
    { kunci: 'jual', judul: 'Terjual ke toko', ton: sum(jual), sub: bulan(jual), ke: 'sell-out-bnn', aliran: true,
      rincian: jual.map((r, i) => ({ label: String(r.rincian), ton: n(r.ton), warna: ['#2E7D4F', '#7FB894', '#2E7D9F', '#E0B84C', '#B9C1CC'][i % 5] })) },
  ];
}

function Alur({ simpul }: { simpul: Simpul[] }) {
  const { pageAllowed } = useAuth();
  return (
    <div className="alur" role="list" aria-label="Alur barang dari pesanan ke pabrik sampai terjual ke toko">
      {simpul.map((s, i) => {
        const isi = (
          <>
            <div className="text-[12px] text-soft">{s.judul}{s.aliran && <span className="text-faint"> · bulan ini</span>}</div>
            <div className="text-[22px] font-semibold leading-tight mt-0.5">{fmtTon(s.ton)} <span className="text-[12px] font-normal text-soft">ton</span></div>
            <div className="text-[11.5px] text-faint">{s.sub}</div>
            {s.rincian && s.ton > 0 && (
              <div className="flex h-1.5 rounded-full overflow-hidden mt-2 bg-line" title={s.rincian.filter(r => r.ton > 0).map(r => `${r.label}: ${fmtTon(r.ton)} ton`).join('\n')}>
                {s.rincian.filter(r => r.ton > 0).map(r => <span key={r.label} style={{ width: `${(r.ton / s.ton) * 100}%`, background: r.warna }} />)}
              </div>
            )}
            {s.rincian && s.ton > 0 && (
              <div className="text-[11px] text-soft mt-1 leading-snug">{s.rincian.filter(r => r.ton > 0).map(r => `${r.label} ${fmtTon(r.ton)}`).join(' · ')}</div>
            )}
            {s.peringatan && <div className="text-[11.5px] text-red mt-1">{s.peringatan}</div>}
          </>
        );
        return (
          <div key={s.kunci} className="alur-item" role="listitem">
            {pageAllowed(s.ke.split('?')[0]) ? <Link to={`/${s.ke}`} className="alur-simpul">{isi}</Link> : <div className="alur-simpul">{isi}</div>}
            {i < simpul.length - 1 && (
              <div className="alur-garis" aria-hidden="true">
                <span style={{ animationDelay: '0s' }} /><span style={{ animationDelay: '-0.8s' }} /><span style={{ animationDelay: '-1.6s' }} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ---------- 2. rantai dokumen ---------- */
interface Langkah { label: string; tanggal?: string; selesai: boolean; ket?: string }
interface Rantai { kunci: string; jenis: string; judul: string; sub: string; langkah: Langkah[]; persen: number | null; baris: Row[]; kolom: [string, string][] }

function susunRantai(rows: Row[]): Rantai[] {
  const out: Rantai[] = [];
  // a. pesanan ke pabrik: per nomor order dasar
  const order = new Map<string, Row[]>();
  rows.filter(r => r.tahap === 'pesan' || r.tahap === 'kirim_pabrik').forEach(r => {
    const k = dasarOrder(r.tahap === 'pesan' ? r.dokumen : r.induk);
    order.set(k, [...(order.get(k) || []), r]);
  });
  order.forEach((rs, k) => {
    const buka = rs.filter(r => r.tahap === 'pesan'), kirim = rs.filter(r => r.tahap === 'kirim_pabrik').sort((a, b) => tgl(a.tanggal).localeCompare(tgl(b.tanggal)));
    const tonKirim = kirim.reduce((a, r) => a + n(r.ton), 0), tonSisa = buka.reduce((a, r) => a + n(r.ton2), 0);
    const tglOrder = buka.map(r => tgl(r.tanggal)).concat(kirim.map(r => (/order (\d{4}-\d{2}-\d{2})/.exec(String(r.ket)) || [])[1] || '')).filter(Boolean).sort()[0];
    const estimasi = buka.map(r => tgl(r.tgl2)).filter(Boolean).sort().pop();
    const tujuan = String((kirim[0] || buka[0])?.ke || '');
    const selesai = tonSisa < 0.05 && kirim.length > 0;
    out.push({
      kunci: `o${k}`, jenis: 'Pesanan ke pabrik (TIRO)', judul: `Order ${k}`,
      sub: `${String((kirim[0] || buka[0])?.dist_code || '')} · ke ${tujuan}${/pelabuhan/i.test(tujuan) ? ' (lanjut kapal)' : ''}`,
      persen: tonKirim + tonSisa > 0 ? (tonKirim / (tonKirim + tonSisa)) * 100 : null,
      langkah: [
        { label: 'Dipesan ke pabrik', tanggal: tglOrder, selesai: true, ket: `${fmtTon(tonKirim + tonSisa)} ton` },
        { label: 'Mulai dikirim', tanggal: tgl(kirim[0]?.tanggal), selesai: kirim.length > 0, ket: estimasi && !kirim.length ? `estimasi ${fmtDate(estimasi)}` : undefined },
        { label: selesai ? 'Semua terkirim' : 'Terkirim sebagian', tanggal: selesai ? tgl(kirim[kirim.length - 1]?.tanggal) : undefined, selesai,
          ket: `${fmtTon(tonKirim)} ton terkirim${tonSisa > 0.05 ? ` · sisa ${fmtTon(tonSisa)} ton` : ''}` },
      ],
      baris: [...kirim, ...buka],
      kolom: [['tanggal', 'Tanggal'], ['dokumen', 'SDO / baris order'], ['pihak', 'Plat truk'], ['dari', 'Asal'], ['ton', 'Ton'], ['status', 'Status']],
    });
  });
  // b. kapal: per kode jadwal
  const jadwal = new Map<string, Row[]>();
  rows.filter(r => ['po', 'jadwal', 'muat', 'berlayar', 'tiba', 'bongkar', 'selesai'].includes(String(r.tahap))).forEach(r => {
    const k = String(r.tahap === 'jadwal' ? r.dokumen : r.induk || r.dokumen);
    jadwal.set(k, [...(jadwal.get(k) || []), r]);
  });
  jadwal.forEach((rs, k) => {
    const cari = (t: string) => rs.find(r => r.tahap === t);
    const po = rs.filter(r => r.tahap === 'po'), j = cari('jadwal');
    const ton = po.reduce((a, r) => a + n(r.ton), 0), grr = po.reduce((a, r) => a + n(r.ton2), 0);
    const kapal = String(j?.pihak || cari('muat')?.pihak || po[0]?.pihak || '');
    const L = (label: string, t: string, ket?: string): Langkah => ({ label, tanggal: tgl(cari(t)?.tanggal), selesai: !!cari(t), ket });
    out.push({
      kunci: `k${k}`, jenis: 'Kapal', judul: `${kapal || 'Kapal'} · ${k}`,
      sub: `${String(rs[0]?.dist_code || '')} · ${String(j?.dari || cari('muat')?.dari || '')} → ${String(j?.ke || cari('muat')?.ke || '')}`,
      persen: ton > 0 ? (grr / ton) * 100 : null,
      langkah: [
        { label: 'PO distributor', tanggal: po.map(r => tgl(r.tanggal)).sort()[0], selesai: po.length > 0, ket: po.length ? `${po.length} PO · ${fmtTon(ton)} ton` : undefined },
        { label: 'Terjadwal', tanggal: tgl(j?.tanggal), selesai: !!j, ket: j?.tgl2 ? `perkiraan tiba ${fmtDate(tgl(j.tgl2))}` : undefined },
        L('Muat', 'muat'), L('Berlayar', 'berlayar'), L('Tiba', 'tiba'), L('Selesai bongkar', 'bongkar'),
        { label: 'Diterima gudang', selesai: ton > 0 && grr >= ton - 0.05, ket: ton > 0 ? `${fmtTon(grr)} dari ${fmtTon(ton)} ton` : undefined },
      ],
      baris: po,
      kolom: [['tanggal', 'Tanggal PO'], ['dokumen', 'No. PO'], ['dist_code', 'Distributor'], ['ton', 'Ton'], ['ton2', 'Diterima (ton)'], ['ket', 'Keterangan']],
    });
  });
  // c. ke toko: per DO
  const dos = new Map<string, Row[]>();
  rows.filter(r => ['do_toko', 'kirim_toko', 'ongkos'].includes(String(r.tahap))).forEach(r => {
    const k = `${r.dist_code}|${r.tahap === 'kirim_toko' ? r.induk : r.dokumen}`;
    dos.set(k, [...(dos.get(k) || []), r]);
  });
  dos.forEach((rs, k) => {
    const d = rs.filter(r => r.tahap === 'do_toko'), sj = rs.filter(r => r.tahap === 'kirim_toko'), ong = rs.filter(r => r.tahap === 'ongkos');
    const ton = d.reduce((a, r) => a + n(r.ton), 0), sisa = d.reduce((a, r) => a + n(r.ton2), 0);
    const terima = sj.map(r => tgl(r.tgl2)).filter(Boolean).sort().pop();
    const biaya = ong.reduce((a, r) => a + n(r.ton2), 0);
    out.push({
      kunci: `d${k}`, jenis: 'Ke toko', judul: `DO ${k.split('|')[1]}`,
      sub: `${k.split('|')[0]} · ${String(d[0]?.pihak || sj[0]?.ke || '')}`,
      persen: ton > 0 ? ((ton - sisa) / ton) * 100 : sj.length ? 100 : null,
      langkah: [
        { label: 'DO dibuat', tanggal: tgl(d[0]?.tanggal), selesai: d.length > 0 || sj.length > 0, ket: ton ? `${fmtTon(ton)} ton` : undefined },
        { label: 'Dikirim', tanggal: sj.map(r => tgl(r.tanggal)).sort()[0], selesai: sj.length > 0 || (ton > 0 && sisa < 0.05),
          ket: sj.length ? `${String(sj[0].pihak || '')}` : sisa > 0.05 ? `sisa ${fmtTon(sisa)} ton` : undefined },
        { label: 'Diterima toko', tanggal: terima, selesai: !!terima, ket: biaya ? `ongkos Rp${fmt(biaya)}` : undefined },
      ],
      baris: [...d, ...sj],
      kolom: [['tanggal', 'Tanggal'], ['dokumen', 'DO / SJ'], ['pihak', 'Toko / truk'], ['ke', 'Tujuan'], ['ton', 'Ton'], ['ket', 'Keterangan']],
    });
  });
  return out;
}

function Tahapan({ langkah }: { langkah: Langkah[] }) {
  const sekarang = langkah.reduce((a, l, i) => (l.selesai ? i : a), -1);
  return (
    <ol className="tahapan" aria-label="Urutan tahap">
      {langkah.map((l, i) => (
        <li key={l.label} className={cx(l.selesai && 'selesai', i === sekarang && 'sekarang')} aria-current={i === sekarang ? 'step' : undefined}>
          <span className="tahapan-titik" aria-hidden="true" />
          <span className="tahapan-label">{l.label}</span>
          {l.tanggal && <span className="tahapan-tgl">{fmtDate(l.tanggal)}</span>}
          {l.ket && <span className="tahapan-ket">{l.ket}</span>}
        </li>
      ))}
    </ol>
  );
}

function KartuRantai({ r }: { r: Rantai }) {
  const [buka, setBuka] = useState(false);
  const tampil = buka ? r.baris : r.baris.slice(0, 5);
  return (
    <div className="card">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <div className="text-[11.5px] uppercase tracking-wide text-faint">{r.jenis}</div>
          <h2 className="text-[15.5px] font-semibold">{r.judul}</h2>
          <div className="text-[12.5px] text-soft">{r.sub}</div>
        </div>
        {r.persen != null && (
          <div className="text-right">
            <div className="text-[20px] font-semibold">{fmt(Math.min(100, r.persen), 0)}%</div>
            <div className="text-[11.5px] text-faint">{r.jenis === 'Kapal' ? 'diterima gudang' : 'terkirim'}</div>
          </div>
        )}
      </div>
      <Tahapan langkah={r.langkah} />
      {r.baris.length > 0 && (
        <div className="overflow-x-auto mt-2">
          <table className="tbl-dense !min-w-0 text-[12.5px]">
            <thead><tr>{r.kolom.map(([k, l]) => <th key={k} className={k === 'ton' || k === 'ton2' ? 'num' : ''}>{l}</th>)}</tr></thead>
            <tbody>
              {tampil.map((b, i) => (
                <tr key={i}>{r.kolom.map(([k]) => (
                  <td key={k} className={k === 'ton' || k === 'ton2' ? 'num font-mono' : ''}>
                    {k === 'tanggal' ? (b[k] ? fmtDate(tgl(b[k])) : '–') : k === 'ton' || k === 'ton2' ? (b[k] == null ? '–' : fmtTon(n(b[k]))) : String(b[k] ?? '–')}
                  </td>
                ))}</tr>
              ))}
            </tbody>
          </table>
          {r.baris.length > 5 && <button type="button" className="btn btn-sm mt-2" onClick={() => setBuka(x => !x)}>{buka ? 'Ringkas' : `Tampilkan semua ${fmt(r.baris.length)} baris`}</button>}
        </div>
      )}
    </div>
  );
}

const CONTOH: [string, string][] = [
  ['Order TIRO', '2026xxxxxx (awal nomor cukup)'], ['SDO', '1001Axxxxx'], ['Plat truk', 'B1234ABC'], ['PO distributor', '26xxxxx'],
  ['Jadwal kapal', 'S26xxxxx'], ['Voyage', 'VY26xxxx'], ['Nama kapal', 'awal nama'], ['DO toko', '26xxxxx'], ['Surat jalan', '26Ixxxxx'], ['Kode toko', 'dari ERP'],
];

/* ============================================================================
   Halaman Logistik: satu tempat untuk alur barang. Tab: Ringkasan, Pabrik → Gudang, Kapal, Stok gudang,
   Gudang → Toko, Vendor angkutan. Kolom cari dokumen selalu di atas; hasilnya menggantikan isi tab sampai ditutup.
============================================================================ */
const TAB = [
  { id: 'ringkasan', label: 'Ringkasan' },
  { id: 'pabrik', label: 'Pabrik → Gudang' },
  { id: 'kapal', label: 'Kapal' },
  { id: 'stok', label: 'Stok gudang' },
  { id: 'toko', label: 'Gudang → Toko' },
  { id: 'vendor', label: 'Vendor angkutan' },
] as const;
type TabId = typeof TAB[number]['id'];
const kode = (s: unknown) => String(s ?? '').split(' - ')[0].trim();
const hariIniWIB = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

function KartuAngka({ judul, nilai, unit, sub, nada, ke }: { judul: string; nilai: ReactNode; unit?: string; sub?: ReactNode; nada?: 'red' | 'amber'; ke?: string }) {
  const isi = (
    <>
      <div className="text-[12px] text-soft">{judul}</div>
      <div className={cx('text-[22px] font-semibold leading-tight mt-0.5', nada === 'red' && 'text-red')}>{nilai}{unit && <span className="text-[12px] font-normal text-soft"> {unit}</span>}</div>
      {sub && <div className="text-[11.5px] text-faint leading-snug mt-0.5">{sub}</div>}
    </>
  );
  return ke ? <Link to={ke} className="kartu-angka no-underline text-ink">{isi}</Link> : <div className="kartu-angka">{isi}</div>;
}

/** Kegiatan hari data terakhir: kapal (dari tanggal sandar / berangkat / tiba / bongkar) dan darat (TIRO, J073, J082). */
function KartuHari() {
  const load = useAsync(async () => { const [hari, kapal] = await Promise.all([DataSource.logistikHari(), DataSource.kapal()]); return { hari, kapal }; }, []);
  if (load.error) return <ErrorBox error={load.error} />;
  if (!load.data) return <div className="h-[96px] skel rounded-md mb-4" />;
  const { hari, kapal } = load.data;
  const today = hariIniWIB();
  const tg = (r: Row, k: string) => String(r[k] ?? '').slice(0, 10);
  const muat = kapal.filter(r => r.tahap === 'c_muat'), layar = kapal.filter(r => r.tahap === 'd_berlayar'), bongkar = kapal.filter(r => r.tahap === 'e_bongkar');
  const berangkatHari = kapal.filter(r => tg(r, 'berangkat') === today).length, tibaHari = kapal.filter(r => tg(r, 'tiba') === today).length;
  const telat = layar.filter(r => r.perkiraan_tiba && tg(r, 'perkiraan_tiba') < today).length;
  const jadwal7 = kapal.filter(r => r.tahap === 'b_terjadwal' && tg(r, 'est_muat') >= today && tg(r, 'est_muat') <= new Date(Date.now() + 7 * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })).length;
  const h = (j: string) => hari.find(r => r.jenis === j);
  const pk = h('pabrik_kirim'), dt = h('do_toko'), kt = h('kirim_toko');
  const kapan = (r?: Row) => (r ? (tgl(r.tanggal) === today ? 'hari ini' : fmtDate(tgl(r.tanggal))) : 'belum ada data');
  const ton = (r?: Row) => (r ? fmtTon(n(r.ton)) : '–');
  return (
    <div className="grid gap-3 mb-4 grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">
      <KartuAngka judul="Kapal sandar / muat" nilai={fmt(muat.length)} unit="kapal" sub={`${fmt(jadwal7)} terjadwal muat 7 hari`} ke="/lacak?tab=kapal" />
      <KartuAngka judul="Kapal berlayar" nilai={fmt(layar.length)} unit="kapal" nada={telat ? 'red' : undefined}
        sub={<>{fmt(berangkatHari)} berangkat hari ini{telat ? <span className="text-red"> · {fmt(telat)} lewat perkiraan tiba</span> : ''}</>} ke="/lacak?tab=kapal" />
      <KartuAngka judul="Tiba / bongkar" nilai={fmt(bongkar.length)} unit="kapal" sub={`${fmt(tibaHari)} tiba hari ini`} ke="/lacak?tab=kapal" />
      <KartuAngka judul={`Kirim dari pabrik · ${kapan(pk)}`} nilai={ton(pk)} unit="ton" sub={pk ? `${fmt(n(pk.jumlah))} pengiriman · ${fmt(n(pk.armada))} truk · ${fmt(n(pk.pihak))} distributor` : 'TIRO belum diunggah'} ke="/lacak?tab=pabrik" />
      <KartuAngka judul={`DO ke toko · ${kapan(dt)}`} nilai={ton(dt)} unit="ton" sub={dt ? `${fmt(n(dt.jumlah))} DO · ${fmt(n(dt.pihak))} toko` : 'J073 belum ada'} ke="/lacak?tab=toko" />
      <KartuAngka judul={`Kirim ke toko · ${kapan(kt)}`} nilai={ton(kt)} unit="ton" sub={kt ? `${fmt(n(kt.jumlah))} surat jalan · ${fmt(n(kt.armada))} truk` : 'J082 belum ada'} ke="/lacak?tab=vendor" />
    </div>
  );
}

function TabRingkasan() {
  const alur = useAsync(() => DataSource.alurRingkas(), []);
  const simpul = useMemo(() => (alur.data ? susunAlur(alur.data) : null), [alur.data]);
  return (
    <>
      <KartuHari />
      <div className="card mb-4">
        <h2 className="text-[15px] font-semibold mb-2">Peta alur barang</h2>
        <PetaAlur />
      </div>
      <div className="card mb-4">
        <h2 className="text-[15px] font-semibold">Posisi barang sekarang</h2>
        <p className="text-[12.5px] text-soft mb-3">“Bulan ini” = yang mengalir bulan berjalan; kotak lain = posisi saat data terakhir. Klik kotak untuk rincian.</p>
        {alur.error && <ErrorBox error={alur.error} />}
        {!simpul && !alur.error && <div className="h-[120px] skel rounded-md" />}
        {simpul && <Alur simpul={simpul} />}
      </div>
    </>
  );
}

/** Pabrik → Gudang: per distributor, pesanan ke pabrik yang belum dikirim (per jalur) dan yang sudah dikirim 30 hari. */
function TabPabrik() {
  const { pageAllowed } = useAuth();
  const load = useAsync(async () => { const [os, arus] = await Promise.all([DataSource.outstandingRingkas(), DataSource.arusKirim()]); return { os, arus }; }, []);
  const v = useMemo(() => {
    if (!load.data) return null;
    type D = { kode: string; nama: string; region: string; jalur: Record<string, number>; belum: number; lewat: number; darat: number; laut: number; toko: number; truk: number };
    const per = new Map<string, D>();
    const ambil = (k: string, nama = '', region = '') => {
      const d = per.get(k) || { kode: k, nama, region, jalur: {}, belum: 0, lewat: 0, darat: 0, laut: 0, toko: 0, truk: 0 };
      if (!d.nama && nama) d.nama = nama; if (!d.region && region) d.region = region;
      per.set(k, d); return d;
    };
    load.data.os.forEach(r => {
      const d = ambil(kode(r.distributor), String(r.dist_nama ?? ''), String(r.region ?? ''));
      const t = n(r.ton); d.belum += t; d.jalur[String(r.jalur)] = (d.jalur[String(r.jalur)] || 0) + t;
      if (r.estimasi_kirim && r.posisi && tgl(r.estimasi_kirim) < tgl(r.posisi)) d.lewat += t;
    });
    load.data.arus.forEach(r => {
      const d = ambil(String(r.dist_code));
      if (/^(TOKO|PROJECT)/i.test(String(r.tipe_pesanan ?? '').trim())) d.toko += n(r.ton);
      else if (/PELABUHAN/i.test(String(r.tujuan))) d.laut += n(r.ton); else d.darat += n(r.ton);
      d.truk += n(r.truk);
    });
    const jalur = [...new Set(load.data.os.map(r => String(r.jalur)))].sort();
    const baris = [...per.values()].sort((a, b) => b.belum + b.darat + b.laut + b.toko - (a.belum + a.darat + a.laut + a.toko));
    const total = (f: (d: D) => number) => baris.reduce((a, d) => a + f(d), 0);
    return { baris, jalur, total };
  }, [load.data]);
  if (load.error) return <ErrorBox error={load.error} />;
  if (!v) return <div className="h-[300px] skel rounded-md" />;
  return (
    <>
      <div className="grid gap-3 mb-4 grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">
        <KartuAngka judul="Dipesan, belum dikirim pabrik" nilai={fmtTon(v.total(d => d.belum))} unit="ton" ke={pageAllowed('outstanding-do') ? '/outstanding-do' : undefined} />
        <KartuAngka judul="Lewat estimasi kirim" nilai={fmtTon(v.total(d => d.lewat))} unit="ton" nada={v.total(d => d.lewat) > 0.5 ? 'red' : undefined} />
        <KartuAngka judul="Dikirim 30 hari · darat ke gudang" nilai={fmtTon(v.total(d => d.darat))} unit="ton" sub={`${fmt(v.total(d => d.truk))} truk (semua tujuan)`} />
        <KartuAngka judul="Dikirim 30 hari · laut" nilai={fmtTon(v.total(d => d.laut))} unit="ton" sub="ke pelabuhan tujuan" />
        <KartuAngka judul="Dikirim 30 hari · langsung ke toko" nilai={fmtTon(v.total(d => d.toko))} unit="ton" sub="pesanan TIRO tipe Toko / Project" />
      </div>
      <div className="card mb-4 overflow-x-auto">
        <h2 className="text-[15px] font-semibold mb-2">Per distributor</h2>
        <table className="tbl-dense !min-w-[760px]">
          <thead><tr>
            <th>Distributor</th><th>Region</th>
            {v.jalur.map(j => <th key={j} className="num">Belum dikirim · {j}</th>)}
            <th className="num">Lewat estimasi</th><th className="num">Dikirim 30 hari · darat</th><th className="num">· laut</th><th className="num">· ke toko</th>
          </tr></thead>
          <tbody>
            {v.baris.map(d => (
              <tr key={d.kode}>
                <td><span className="font-mono text-[12px] text-faint">{d.kode}</span> {d.nama}</td><td>{d.region || '–'}</td>
                {v.jalur.map(j => <td key={j} className="num font-mono">{d.jalur[j] ? fmtTon(d.jalur[j]) : '–'}</td>)}
                <td className={cx('num font-mono', d.lewat > 0.5 && 'text-red')}>{d.lewat > 0.5 ? fmtTon(d.lewat) : '–'}</td>
                <td className="num font-mono">{d.darat ? fmtTon(d.darat) : '–'}</td><td className="num font-mono">{d.laut ? fmtTon(d.laut) : '–'}</td>
                <td className="num font-mono">{d.toko ? fmtTon(d.toko) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-[12px] text-faint mt-2">Belum dikirim = OS DO TIRO (per tanggal pesan) · Dikirim = pengiriman TIRO 30 hari terakhir; tujuan pelabuhan = kiriman laut; ke toko = pesanan TIRO tipe Toko / Project, langsung dari pabrik / terminal.</p>
      </div>
      <div className="card"><h2 className="text-[15px] font-semibold mb-2">Peta kiriman pabrik</h2><PetaAlur awal={['pabrik', 'truk', 'laut', 'pelabuhan', 'gudang']} tinggi={460} /><p className="text-[12px] text-faint mt-2">Pilih <b>Pabrik → Toko</b> di atas peta untuk kiriman langsung ke toko.</p></div>
    </>
  );
}

function TabKapal() {
  const alur = useAsync(() => DataSource.alurRingkas(), []);
  const totalStok = (alur.data || []).filter(r => r.tahap === 'stok').reduce((a, r) => a + n(r.ton), 0);
  return (
    <>
      <KapalBagian region="all" totalStok={totalStok} scope="Semua region" />
      <div className="card mt-4"><h2 className="text-[15px] font-semibold mb-2">Peta kapal</h2><PetaAlur awal={['pelabuhan', 'kapal', 'gudang']} tinggi={460} /></div>
    </>
  );
}

/** Gudang → Toko: per distributor, DO belum dikirim dan kiriman 30 hari (dikirim vs diambil sendiri). */
function TabToko() {
  const { pageAllowed } = useAuth();
  const load = useAsync(async () => { const [os, kirim] = await Promise.all([DataSource.osDoToko(), DataSource.kirimToko()]); return { os, kirim }; }, []);
  const v = useMemo(() => {
    if (!load.data) return null;
    type D = { kode: string; nama: string; doBelum: Set<string>; tonBelum: number; tonLama: number; dikirim: number; ambil: number; toko: Set<string> };
    const per = new Map<string, D>();
    const ambil = (k: string, nama = '') => { const d = per.get(k) || { kode: k, nama, doBelum: new Set<string>(), tonBelum: 0, tonLama: 0, dikirim: 0, ambil: 0, toko: new Set<string>() }; if (!d.nama && nama) d.nama = nama; per.set(k, d); return d; };
    load.data.os.forEach(r => { const d = ambil(String(r.dist_code), String(r.dist_nama ?? '')); d.doBelum.add(String(r.do_no)); d.tonBelum += n(r.ton_sisa); if (n(r.umur_hari) > 7) d.tonLama += n(r.ton_sisa); });
    load.data.kirim.forEach(r => { const d = ambil(String(r.dist_code)); if (Number(r.dikirim) === 1) { d.dikirim += n(r.ton); d.toko.add(String(r.customer_code)); } else d.ambil += n(r.ton); });
    const baris = [...per.values()].sort((a, b) => b.dikirim + b.ambil - (a.dikirim + a.ambil));
    const total = (f: (d: D) => number) => baris.reduce((a, d) => a + f(d), 0);
    return { baris, total };
  }, [load.data]);
  if (load.error) return <ErrorBox error={load.error} />;
  if (!v) return <div className="h-[300px] skel rounded-md" />;
  const semua = v.total(d => d.dikirim + d.ambil);
  return (
    <>
      <div className="grid gap-3 mb-4 grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">
        <KartuAngka judul="DO toko belum dikirim" nilai={fmtTon(v.total(d => d.tonBelum))} unit="ton" sub={`${fmt(v.total(d => d.doBelum.size))} DO`} ke={pageAllowed('os-do-toko') ? '/os-do-toko' : undefined} />
        <KartuAngka judul="Belum dikirim > 7 hari" nilai={fmtTon(v.total(d => d.tonLama))} unit="ton" nada={v.total(d => d.tonLama) > 0.5 ? 'red' : undefined} />
        <KartuAngka judul="Dikirim ke toko 30 hari" nilai={fmtTon(v.total(d => d.dikirim))} unit="ton" sub={`${fmt(v.total(d => d.toko.size))} toko`} />
        <KartuAngka judul="Diambil sendiri di gudang" nilai={fmtTon(v.total(d => d.ambil))} unit="ton" sub={semua ? `${fmt((v.total(d => d.ambil) / semua) * 100, 0)}% dari semua DO 30 hari` : undefined} />
      </div>
      <div className="card mb-4 overflow-x-auto">
        <h2 className="text-[15px] font-semibold mb-2">Per distributor</h2>
        <table className="tbl-dense !min-w-[700px]">
          <thead><tr><th>Distributor</th><th className="num">DO belum dikirim</th><th className="num">Ton belum dikirim</th><th className="num">&gt; 7 hari</th><th className="num">Dikirim 30 hari</th><th className="num">Toko</th><th className="num">Diambil sendiri</th></tr></thead>
          <tbody>
            {v.baris.map(d => (
              <tr key={d.kode}>
                <td><span className="font-mono text-[12px] text-faint">{d.kode}</span> {d.nama}</td>
                <td className="num font-mono">{d.doBelum.size ? fmt(d.doBelum.size) : '–'}</td><td className="num font-mono">{d.tonBelum ? fmtTon(d.tonBelum) : '–'}</td>
                <td className={cx('num font-mono', d.tonLama > 0.5 && 'text-red')}>{d.tonLama > 0.5 ? fmtTon(d.tonLama) : '–'}</td>
                <td className="num font-mono">{d.dikirim ? fmtTon(d.dikirim) : '–'}</td><td className="num font-mono">{d.toko.size ? fmt(d.toko.size) : '–'}</td>
                <td className="num font-mono">{d.ambil ? `${fmtTon(d.ambil)} (${fmt((d.ambil / Math.max(d.ambil + d.dikirim, 1e-9)) * 100, 0)}%)` : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-[12px] text-faint mt-2">Dari J073: DO belum dikirim = Qty Remains saat file diunduh; dikirim / diambil sendiri = DO 30 hari terakhir menurut tipe kirim (LG = ambil di gudang).</p>
      </div>
      <div className="card"><h2 className="text-[15px] font-semibold mb-2">Peta kiriman ke toko</h2><PetaAlur awal={['gudang', 'antar', 'toko']} tinggi={460} /></div>
    </>
  );
}

/** Vendor angkutan: rapor per transporter (ORDB019 + J082). */
function TabVendor() {
  const load = useAsync(() => DataSource.vendorRapor(), []);
  const periode = useMemo(() => [...new Set((load.data || []).map(r => tgl(r.periode).slice(0, 7)))].sort().reverse(), [load.data]);
  const [bulan, setBulan] = useState('3');
  const [dist, setDist] = useState('all');
  const v = useMemo(() => {
    if (!load.data) return null;
    const pilih = bulan === '1' || bulan === '3' ? new Set(periode.slice(0, Number(bulan))) : new Set([bulan]);
    type V = { nama: string; dist: Set<string>; status: string; trip: number; truk: number; ton: number; biaya: number; tonB: number; tonIsi: number; kap: number; kurang: number; tonEst: number; telat: number; hxt: number; tonW: number };
    const per = new Map<string, V>();
    load.data.filter(r => pilih.has(tgl(r.periode).slice(0, 7)) && (dist === 'all' || r.dist_code === dist)).forEach(r => {
      const k = String(r.transporter);
      const x = per.get(k) || { nama: k, dist: new Set<string>(), status: String(r.status_transporter ?? ''), trip: 0, truk: 0, ton: 0, biaya: 0, tonB: 0, tonIsi: 0, kap: 0, kurang: 0, tonEst: 0, telat: 0, hxt: 0, tonW: 0 };
      x.dist.add(String(r.dist_code)); x.trip += n(r.trip); x.truk = Math.max(x.truk, n(r.truk)); x.ton += n(r.ton); x.biaya += n(r.biaya); x.tonB += n(r.ton_berbiaya);
      x.tonIsi += n(r.ton_isi); x.kap += n(r.kapasitas); x.kurang += n(r.trip_kurang_isi); x.tonEst += n(r.ton_est); x.telat += n(r.ton_telat); x.hxt += n(r.hari_x_ton); x.tonW += n(r.ton_waktu);
      per.set(k, x);
    });
    return [...per.values()].sort((a, b) => b.ton - a.ton);
  }, [load.data, bulan, dist, periode]);
  const dists = useMemo(() => [...new Set((load.data || []).map(r => String(r.dist_code)))].sort(), [load.data]);
  if (load.error) return <ErrorBox error={load.error} />;
  if (!v) return <div className="h-[300px] skel rounded-md" />;
  const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);
  return (
    <div className="card overflow-x-auto">
      <div className="flex flex-wrap items-end gap-3 mb-3">
        <h2 className="text-[15px] font-semibold mr-auto">Rapor vendor angkutan</h2>
        <select aria-label="Periode" value={bulan} onChange={e => setBulan(e.target.value)} className="!min-w-0">
          <option value="1">Bulan terakhir</option><option value="3">3 bulan terakhir</option>
          {periode.map(p => <option key={p} value={p}>{fmtDate(`${p}-01`).replace(/^\d+\s/, '')}</option>)}
        </select>
        <select aria-label="Distributor" value={dist} onChange={e => setDist(e.target.value)} className="!min-w-0">
          <option value="all">Semua distributor</option>{dists.map(d => <option key={d} value={d}>{d}</option>)}
        </select>
      </div>
      {!v.length ? <EmptyBox>Belum ada data perjalanan (ORDB019 / J082) untuk pilihan ini.</EmptyBox> : (
        <table className="tbl-dense !min-w-[860px]">
          <thead><tr>
            <th>Transporter</th><th>Distributor</th><th className="num">Perjalanan</th><th className="num">Ton</th>
            <th className="num" title="Ton dibawa ÷ kapasitas truk, perjalanan yang tipe truknya diketahui">Isi truk</th>
            <th className="num" title="Perjalanan dengan isi di bawah 80% kapasitas">&lt; 80% isi</th>
            <th className="num">Ongkos / ton</th>
            <th className="num" title="Ton yang dikirim pada / sebelum Est. Delv. Date DO">Tepat jadwal</th>
            <th className="num" title="Rata-rata hari dari tanggal DO sampai dikirim">DO → kirim</th>
          </tr></thead>
          <tbody>
            {v.map(x => {
              const isi = pct(x.tonIsi, x.kap), tepat = x.tonEst > 0 ? 100 - (x.telat / x.tonEst) * 100 : null, hari = x.tonW > 0 ? x.hxt / x.tonW : null;
              return (
                <tr key={x.nama}>
                  <td>{x.nama}{x.status && !['null', 'normal', ''].includes(x.status) ? <span className="text-faint text-[11.5px]"> · {x.status.replace(/_/g, ' ')}</span> : null}</td>
                  <td className="font-mono text-[12px]">{[...x.dist].join(', ')}</td>
                  <td className="num font-mono">{fmt(x.trip)}</td><td className="num font-mono">{fmtTon(x.ton)}</td>
                  <td className={cx('num font-mono', isi != null && isi < 80 && 'text-red', isi != null && isi > 110 && 'text-faint')} title={isi != null && isi > 110 ? 'Lebih dari kapasitas: satu perjalanan ERP kemungkinan beberapa rit' : undefined}>{isi == null ? '–' : isi > 110 ? '>100%' : `${fmt(isi, 0)}%`}</td>
                  <td className={cx('num font-mono', x.kurang > 0 && 'text-red')}>{x.kurang ? fmt(x.kurang) : '–'}</td>
                  <td className="num font-mono">{x.tonB > 0 ? `Rp${fmt(x.biaya / x.tonB)}` : '–'}</td>
                  <td className={cx('num font-mono', tepat != null && tepat < 90 && 'text-red')}>{tepat == null ? '–' : `${fmt(tepat, 0)}%`}</td>
                  <td className="num font-mono">{hari == null ? '–' : `${fmt(hari, 1)} hari`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="text-[12px] text-faint mt-2">Dari ORDB019 (perjalanan, truk, ongkos) dan J082 (tipe truk, Est. Delv. Date, tanggal kirim). Isi truk di atas 100% biasanya karena satu perjalanan ERP memuat beberapa rit.</p>
    </div>
  );
}

export default function Lacak() {
  useDocTitle('Logistik');
  const [params, setParams] = useSearchParams();
  const q = (params.get('q') || '').trim();
  const tabParam = params.get('tab') as TabId | null;
  const tab: TabId = TAB.some(t => t.id === tabParam) ? tabParam! : 'ringkasan';
  const [isian, setIsian] = useState(q);
  useEffect(() => setIsian(q), [q]);
  const hasil = useAsync(() => (q.length >= 4 ? DataSource.lacak(q) : Promise.resolve(null)), [q]);
  const rantai = useMemo(() => (hasil.data ? susunRantai(hasil.data) : []), [hasil.data]);
  const pindah = (t: TabId) => setParams(t === 'ringkasan' ? {} : { tab: t });

  const cari = (e: FormEvent) => {
    e.preventDefault();
    const v = isian.trim();
    setParams(v ? { q: v, ...(tab !== 'ringkasan' ? { tab } : {}) } : tab !== 'ringkasan' ? { tab } : {});
  };

  let isiHasil: ReactNode = null;
  if (q && q.length < 4) isiHasil = <EmptyBox>Ketik minimal 4 karakter.</EmptyBox>;
  else if (hasil.error) isiHasil = <ErrorBox error={hasil.error} />;
  else if (q && hasil.loading && !hasil.data) isiHasil = <div className="text-faint text-[13px]">Mencari…</div>;
  else if (q && hasil.data && !rantai.length) isiHasil = <EmptyBox>Tidak ada yang cocok dengan “{q}”. Coba nomor lengkap, atau awal nomor order TIRO.</EmptyBox>;
  else if (rantai.length) isiHasil = (
    <div className="grid gap-3">
      <div className="text-[13px] text-soft">{fmt(rantai.length)} rantai ditemukan untuk “{q}”{rantai.length >= 30 ? ' (dibatasi)' : ''}</div>
      {rantai.slice(0, 30).map(r => <KartuRantai key={r.kunci} r={r} />)}
    </div>
  );

  return (
    <>
      <PageHeader title="Logistik" desc="Pesanan ke pabrik, pengiriman darat dan laut, kapal, stok gudang, kiriman ke toko, dan vendor angkutan">
        <DataBadge source={['outstanding', 'kapal', 'stock', 'logistik']} />
      </PageHeader>

      <form onSubmit={cari} className="card !py-3 mb-3 flex gap-2 flex-wrap items-center" role="search">
        <input type="search" className="!flex-1 !min-w-[240px] !text-[14px]" value={isian} onChange={e => setIsian(e.target.value)} aria-label="Nomor dokumen" autoComplete="off"
               placeholder="Lacak: no. order TIRO, SDO, plat truk, PO, kapal / jadwal / voyage, DO toko, SJ, kode toko" />
        <button type="submit" className="btn btn-primary">Lacak</button>
        {q && <button type="button" className="btn" onClick={() => setParams(tab !== 'ringkasan' ? { tab } : {})}>Tutup hasil</button>}
        <div className="basis-full flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-faint">
          {CONTOH.map(([l, c]) => <span key={l}>{l} <span className="font-mono">{c}</span></span>)}
        </div>
      </form>

      {q ? isiHasil : (
        <>
          <div className="tab-bar mb-4" role="tablist" aria-label="Bagian logistik">
            {TAB.map(t => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={cx(tab === t.id && 'on')} onClick={() => pindah(t.id)}>{t.label}</button>
            ))}
          </div>
          {tab === 'ringkasan' && <TabRingkasan />}
          {tab === 'pabrik' && <TabPabrik />}
          {tab === 'kapal' && <TabKapal />}
          {tab === 'stok' && <Stock tertanam />}
          {tab === 'toko' && <TabToko />}
          {tab === 'vendor' && <TabVendor />}
        </>
      )}
    </>
  );
}
