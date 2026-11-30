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
    { kunci: 'kapal', judul: 'Di kapal', ton: sum(kapal), sub: `${fmt(sum(kapal, 'jumlah'))} jadwal kapal aktif`, ke: 'stock',
      peringatan: kapalTelat > 0.5 ? `${fmtTon(kapalTelat)} ton lewat perkiraan tiba` : undefined,
      rincian: Object.entries(TAHAP_KAPAL).map(([k, [l, w]]) => ({ label: l, ton: sum(kapal.filter(r => r.rincian === k)), warna: w })) },
    { kunci: 'stok', judul: 'Stok gudang', ton: sum(stok), sub: `posisi ${stok[0] ? fmtDate(tgl(stok[0].tanggal)) : '–'}`, ke: 'stock',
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
            {pageAllowed(s.ke) ? <Link to={`/${s.ke}`} className="alur-simpul">{isi}</Link> : <div className="alur-simpul">{isi}</div>}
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

export default function Lacak() {
  useDocTitle('Lacak Pesanan');
  const [params, setParams] = useSearchParams();
  const q = (params.get('q') || '').trim();
  const [isian, setIsian] = useState(q);
  useEffect(() => setIsian(q), [q]);
  const alur = useAsync(() => DataSource.alurRingkas(), []);
  const hasil = useAsync(() => (q.length >= 4 ? DataSource.lacak(q) : Promise.resolve(null)), [q]);
  const simpul = useMemo(() => (alur.data ? susunAlur(alur.data) : null), [alur.data]);
  const rantai = useMemo(() => (hasil.data ? susunRantai(hasil.data) : []), [hasil.data]);

  const cari = (e: FormEvent) => {
    e.preventDefault();
    const v = isian.trim();
    setParams(v ? { q: v } : {});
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
      <PageHeader title="Lacak Pesanan" desc="Dari pesanan ke pabrik, pengiriman, kapal, gudang, sampai terkirim ke toko">
        <DataBadge source={['outstanding', 'kapal', 'stock']} />
      </PageHeader>

      <div className="card mb-4">
        <h2 className="text-[15px] font-semibold">Peta alur barang</h2>
        <p className="text-[12.5px] text-soft mb-3">Pabrik dan terminal Indocement, truk yang mengangkut (30 hari), pelabuhan, kapal, gudang distributor, dan toko. Nyalakan / matikan lapisan, atau saring per region dan distributor. Klik ikon untuk rincian.</p>
        <PetaAlur />
      </div>

      <div className="card mb-4">
        <h2 className="text-[15px] font-semibold">Posisi barang sekarang</h2>
        <p className="text-[12.5px] text-soft mb-3">Tiap kotak bisa diklik untuk rincian. “Bulan ini” = jumlah yang mengalir bulan berjalan; kotak lain = posisi saat data terakhir.</p>
        {alur.error && <ErrorBox error={alur.error} />}
        {!simpul && !alur.error && <div className="h-[120px] skel rounded-md" />}
        {simpul && <Alur simpul={simpul} />}
      </div>

      <div className="card mb-4">
        <h2 className="text-[15px] font-semibold">Cari satu pesanan</h2>
        <form onSubmit={cari} className="flex gap-2 mt-2 flex-wrap" role="search">
          <input type="search" className="!flex-1 !min-w-[240px] !text-[14px]" value={isian} onChange={e => setIsian(e.target.value)} aria-label="Nomor dokumen" autoComplete="off"
                 placeholder="No. order TIRO, SDO, plat truk, PO, kapal / jadwal / voyage, DO toko, SJ, kode toko" />
          <button type="submit" className="btn btn-primary">Lacak</button>
        </form>
        <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-[12px] text-faint">
          {CONTOH.map(([l, c]) => <span key={l}>{l} <span className="font-mono">{c}</span></span>)}
        </div>
      </div>
      {isiHasil}
    </>
  );
}
