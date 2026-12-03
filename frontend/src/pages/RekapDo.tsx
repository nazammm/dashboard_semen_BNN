import { useMemo, useState } from 'react';
import { DataSource } from '../lib/data';
import { useAsync, useSort } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { fmt, MONTHS_ID } from '../lib/format';
import { fmtDate } from '../lib/dates';
import type { Row } from '../lib/types';
import { MultiSelect } from '../components/MultiSelect';
import { cocok, daftar, rapikan } from '../lib/saring';
import { EmptyBox, ErrorBox, FileIcon, TableWrap, Th, cx } from '../components/ui';
import { exportRowsToExcel } from '../lib/xlsx';

/* ============================================================================
   Logistik → Pabrik & gudang → Rekap DO (42_rekap_do.sql, v_rekap_do).
   Proses 1: order ke pabrik ITP lewat admin BNN (file Rekap DO Harian, sheet KAPAL / DARAT / DO TERMINAL DAERAH),
   dibaca otomatis Nazam Auto Task dari folder korin. Tiap baris dicocokkan per no. order ke TIRO (status verifikasi,
   ditolak, terkirim) dan ke PO ERP (kapal / SDO yang sebenarnya). Warna baris di file = status dari admin (legenda file).
============================================================================ */

const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);
const fmtTon = (t: number) => fmt(t, Math.abs(t) < 10 && t % 1 ? 1 : 0);
const tgl = (v: unknown) => (v ? String(v).slice(0, 10) : '');
const JENIS: Record<string, string> = { kapal: 'Kapal', darat: 'Darat', terminal: 'Terminal daerah' };
const NADA: Record<string, string> = {
  'Terkirim': 'good', 'Terkirim sebagian': 'neutral', 'Belum dikirim': 'neutral', 'Belum verifikasi ITP': 'warn',
  'Ditolak ITP': 'bad', 'Belum ada di TIRO': 'warn', 'Menunggu data TIRO': 'neutral', 'Tanpa no. order': 'neutral', 'Batal': 'neutral',
};
const URUT_STATUS = ['Belum verifikasi ITP', 'Belum ada di TIRO', 'Menunggu data TIRO', 'Ditolak ITP', 'Belum dikirim', 'Terkirim sebagian', 'Terkirim', 'Tanpa no. order', 'Belum dicocokkan', 'Batal'];
type R = Row & { _m: string[] };
/** Masih berjalan = belum selesai terkirim dan tidak batal. */
const DALAM_PROSES = URUT_STATUS.filter(x => x !== 'Terkirim' && x !== 'Batal').join(',');
const warnaCss = (w: unknown) => (typeof w === 'string' && /^FF[0-9A-F]{6}$/i.test(w) ? '#' + w.slice(2) : null);

/** Catatan admin di file Rekap (warna baris) masih relevan: order belum terkirim penuh. */
const adminAktif = (r: Row) => !!r.status_admin && r.status_tiro !== 'Terkirim';

/** Kenapa baris ini perlu dilihat (kosong = aman). Selisih ton <= 5% dianggap wajar (pembulatan kelipatan truk / kontainer ITP). */
function masalah(r: Row): string[] {
  const m: string[] = [];
  if (r.status === 'CANCEL') return m;
  if (adminAktif(r)) m.push(String(r.status_admin));
  if (r.status_tiro === 'Belum ada di TIRO') m.push('No. order tidak ada di TIRO' + (r.saran_order ? `, mungkin maksudnya ${r.saran_order}` : ''));
  if (n(r.dobel) === 1) m.push('Baris dobel: order & ton yang sama sudah ada di baris lain');
  if (n(r.akun_lain) === 1) m.push(`Order ada di akun TIRO ${r.tiro_kode}, bukan ${r.kode_wilayah}`);
  if (r.status_tiro === 'Ditolak ITP') m.push('Ditolak ITP' + (r.alasan_tolak ? `: ${r.alasan_tolak}` : ''));
  else if (n(r.tiro_tolak) > 0) m.push(`${fmtTon(n(r.tiro_tolak))} t ditolak ITP` + (r.alasan_tolak ? `: ${r.alasan_tolak}` : ''));
  const sel = n(r.selisih_ton), dasar = n(r.tiro_ton);
  if (r.selisih_ton != null && r.status_tiro !== 'Ditolak ITP' && Math.abs(sel) > Math.max(1, 0.05 * dasar)) {
    const t = `Ton Rekap ${fmtTon(n(r.ton_order_rekap))} vs TIRO ${fmtTon(dasar)}`;
    m.push(sel < 0 && r.status_tiro !== 'Terkirim' ? `${t}: sisa order belum dibatalkan di TIRO?` : t);
  }
  if (n(r.kapal_beda) === 1) m.push(`Kapal di ERP: ${r.erp_kapal}`);
  return m;
}

function hitungAdmin(rows: Row[]) {
  const m = new Map<string, number>();
  rows.forEach(r => { if (adminAktif(r)) m.set(String(r.status_admin), (m.get(String(r.status_admin)) || 0) + 1); });
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

export default function RekapDo() {
  const { canDownload } = useAuth();
  const tahunKini = new Date().getFullYear();
  const [tahun, setTahun] = useState(tahunKini);
  const load = useAsync(() => DataSource.rekapDo(tahun), [tahun]);
  const [bulan, setBulan] = useState('all');
  const [jenis, setJenis] = useState('all');
  const [wilayah, setWilayah] = useState('all');
  const [status, setStatus] = useState(DALAM_PROSES);   // bawaan: semua yang masih berjalan, semua bulan
  const [perhatian, setPerhatian] = useState(false);
  const [semuaBaris, setSemuaBaris] = useState(false);

  const rows = load.data || [];
  const bulanOpsi = useMemo(() => [...new Set(rows.map(r => Number(tgl(r.tgl_do).slice(5, 7))))].filter(Boolean).sort((a, b) => b - a)
    .map(b => ({ value: String(b), label: MONTHS_ID[b] })), [rows]);
  const lolosBulan = rows.filter(r => cocok(bulan, Number(tgl(r.tgl_do).slice(5, 7))));
  const lolosJenis = lolosBulan.filter(r => cocok(jenis, r.jenis));
  // saling menyempit: jalur hanya yang punya wilayah terpilih
  const jalurAda = new Set(lolosBulan.filter(r => cocok(wilayah, r.wilayah)).map(r => String(r.jenis)));
  const wilayahOpsi = useMemo(() => [...new Set(lolosJenis.map(r => String(r.wilayah ?? '')))].filter(Boolean).sort().map(w => ({ value: w, label: w })), [lolosJenis]);
  const dasar = lolosJenis.filter(r => cocok(wilayah, r.wilayah));
  const pilih = dasar.filter(r => cocok(status, r.status_tiro)).map(r => Object.assign({}, r, { _m: masalah(r) }) as R).filter(r => !perhatian || r._m.length);
  const s = useSort(pilih, 'tgl', 'desc', (r, k) => (k === 'tgl' ? tgl(r.tgl_do) + String(r.baris).padStart(5, '0') : k === 'ton' ? n(r.ton) : k === 'wil' ? String(r.wilayah ?? '')
    : k === 'status' ? URUT_STATUS.indexOf(String(r.status_tiro)) : k === 'kirim' ? n(r.tiro_kirim) : null));

  const ringkas = useMemo(() => {
    const fix = dasar.filter(r => r.status !== 'CANCEL');
    const per = (st: string) => fix.filter(r => r.status_tiro === st).reduce((a, r) => a + n(r.ton), 0);
    return {
      ton: fix.reduce((a, r) => a + n(r.ton), 0), n: fix.length, batal: dasar.length - fix.length,
      kirim: fix.reduce((a, r) => a + Math.min(n(r.ton), n(r.tiro_kirim) || 0), 0),
      belumVer: per('Belum verifikasi ITP') + per('Belum ada di TIRO'), tolak: fix.reduce((a, r) => a + n(r.tiro_tolak), 0),
      perhatian: fix.filter(r => masalah(r).length).length,
      admin: hitungAdmin(fix),
    };
  }, [dasar]);

  if (load.error) return <ErrorBox error={/v_rekap_do|Invalid object/i.test(String(load.error)) ? new Error('View Rekap DO belum dibuat: jalankan 42_rekap_do.sql di SSMS.') : load.error} />;
  if (!load.data) return <div className="h-[420px] skel rounded-md" />;
  if (!rows.length) return <EmptyBox>Rekap DO Harian {tahun} belum masuk. Datanya dibaca otomatis oleh Nazam Auto Task (bagian DO FAS) dari file Rekap DO Harian di folder korin.</EmptyBox>;
  const diunggah = rows.reduce((a, r) => (String(r.diunggah) > a ? String(r.diunggah) : a), '');
  const posisiTiro = rows.reduce((a, r) => (tgl(r.tiro_posisi) > a ? tgl(r.tiro_posisi) : a), '');

  const unduh = () => exportRowsToExcel([{
    name: 'Rekap DO', header: ['Tgl DO', 'Jenis', 'Daerah', 'Wilayah / tujuan', 'Kapal', 'Semen', 'Ton', 'No. order', 'Status Rekap', 'Status admin', 'Status TIRO',
      'Kode TIRO', 'Ton order TIRO', 'Ton terkirim TIRO', 'Ton ditolak', 'Alasan tolak', 'Kirim terakhir', 'BNN', 'PR', 'PO', 'SDO awal (TIRO)', 'SDO akhir (TIRO)', 'Jumlah SDO', 'Truk', 'Kirim pertama', 'Kapal ERP', 'Schedule ERP', 'Perlu dilihat', 'Ket'],
    rows: s.sorted.map(r => [tgl(r.tgl_do), JENIS[String(r.jenis)] || String(r.jenis), r.daerah as string, r.wilayah as string, r.kapal as string, r.semen as string, n(r.ton),
      r.no_order as string, r.status as string, r.status_admin as string, r.status_tiro as string, r.tiro_kode as string, r.tiro_ton == null ? null : n(r.tiro_ton),
      r.tiro_kirim == null ? null : n(r.tiro_kirim), r.tiro_tolak == null ? null : n(r.tiro_tolak), r.alasan_tolak as string, tgl(r.kirim_terakhir), r.bnn as string,
      r.pr as string, r.po as string, r.sdo_awal as string, r.sdo_akhir as string, r.sdo_jumlah == null ? null : n(r.sdo_jumlah),
      r.truk_jumlah == null ? null : n(r.truk_jumlah), tgl(r.kirim_pertama), r.erp_kapal as string, r.erp_sdo as string, r._m.join('; '), r.ket as string]),
    widths: [11, 10, 12, 26, 24, 7, 8, 13, 9, 30, 18, 8, 10, 10, 9, 30, 11, 20, 10, 10, 12, 12, 8, 6, 11, 24, 11, 40, 20],
  }], `Rekap_DO_${tahun}.xlsx`, 'outstanding-do');

  return (
    <div className="grid gap-4">
      <div className="card">
        <div className="flex flex-wrap items-end gap-3">
          <div className="control"><label>Tahun</label>
            <select value={tahun} onChange={e => setTahun(Number(e.target.value))}>{[tahunKini, tahunKini - 1].map(t => <option key={t} value={t}>{t}</option>)}</select></div>
          <MultiSelect label="Bulan DO" value={bulan} onChange={setBulan} options={bulanOpsi} semuaLabel="Semua bulan" minWidth={140} />
          <MultiSelect label="Jalur" value={jenis} onChange={v => { setJenis(v); setWilayah(x => rapikan(x, lolosBulan.filter(r => cocok(v, r.jenis)).map(r => String(r.wilayah ?? '')))); }}
            options={Object.entries(JENIS).filter(([value]) => jalurAda.has(value) || daftar(jenis).includes(value)).map(([value, label]) => ({ value, label }))} semuaLabel="Kapal, darat, terminal" minWidth={170} />
          <MultiSelect label="Wilayah / tujuan" value={wilayah} onChange={v => { setWilayah(v); setJenis(x => rapikan(x, lolosBulan.filter(r => cocok(v, r.wilayah)).map(r => String(r.jenis)))); }} options={wilayahOpsi} semuaLabel="Semua" minWidth={170} />
          <MultiSelect label="Status TIRO" value={status} onChange={setStatus} options={URUT_STATUS.map(x => ({ value: x, label: x }))} semuaLabel="Semua status" minWidth={160} />
          <div className="flex gap-1.5 pb-1">
            <button type="button" className={cx('btn btn-sm', status === DALAM_PROSES && 'btn-primary')} onClick={() => setStatus(DALAM_PROSES)}>Masih berjalan</button>
            <button type="button" className={cx('btn btn-sm', status === 'all' && 'btn-primary')} onClick={() => setStatus('all')}>Semua</button>
          </div>
          <label className="flex items-center gap-2 text-[13px] pb-2"><input type="checkbox" checked={perhatian} onChange={e => setPerhatian(e.target.checked)} />Hanya yang perlu dilihat</label>
          {canDownload('outstanding-do') && <button type="button" className="btn ml-auto" onClick={unduh}><FileIcon />Download Excel</button>}
        </div>
        <p className="text-[12px] text-faint mt-2">
          Rekap DO Harian dibaca otomatis {diunggah ? `(terakhir ${fmtDate(diunggah.slice(0, 10))} ${diunggah.slice(11, 16)})` : ''} · status TIRO dari OS DO TIRO posisi {posisiTiro ? fmtDate(posisiTiro) : '–'}.
          Hanya PCC 50/40, Rajawali 50/40 dan semen putih (mortar, OPC, bigbag tidak dibaca). Satu no. order TIRO bisa beberapa baris Rekap; ton dibandingkan per order.
        </p>
      </div>

      <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">
        <div className="kartu-angka"><div className="text-[12px] text-soft">DO diajukan (Fix)</div><div className="text-[22px] font-semibold">{fmtTon(ringkas.ton)} <span className="text-[12px] font-normal text-soft">ton</span></div>
          <div className="text-[11.5px] text-faint">{fmt(ringkas.n)} baris · {fmt(ringkas.batal)} batal</div></div>
        <div className="kartu-angka"><div className="text-[12px] text-soft">Sudah dikirim pabrik</div><div className="text-[22px] font-semibold">{fmtTon(ringkas.kirim)} <span className="text-[12px] font-normal text-soft">ton</span></div>
          <div className="text-[11.5px] text-faint">{ringkas.ton > 0 ? fmt((ringkas.kirim / ringkas.ton) * 100) : 0}% dari DO (TIRO)</div></div>
        <div className="kartu-angka"><div className="text-[12px] text-soft">Belum verifikasi / belum di TIRO</div><div className="text-[22px] font-semibold">{fmtTon(ringkas.belumVer)} <span className="text-[12px] font-normal text-soft">ton</span></div></div>
        <div className="kartu-angka"><div className="text-[12px] text-soft">Ditolak ITP</div><div className={cx('text-[22px] font-semibold', ringkas.tolak > 0 && 'text-red')}>{fmtTon(ringkas.tolak)} <span className="text-[12px] font-normal text-soft">ton</span></div></div>
        <button type="button" className="kartu-angka text-left" onClick={() => setPerhatian(true)}><div className="text-[12px] text-soft">Perlu dilihat</div><div className="text-[22px] font-semibold">{fmt(ringkas.perhatian)} <span className="text-[12px] font-normal text-soft">baris</span></div>
          <div className="text-[11.5px] text-faint">status admin, tidak ada di TIRO, ditolak, ton / kapal beda</div></button>
      </div>
      {ringkas.admin.length > 0 && (
        <div className="flex flex-wrap gap-1.5 -mt-1">{ringkas.admin.map(([t, k]) => <span key={t} className="badge warn !text-[12px]">{t}: {fmt(k)}</span>)}</div>
      )}

      <TableWrap>
        <table className="tbl-dense !min-w-[1100px]">
          <thead><tr>
            <Th sortable ariaSort={s.ariaSort('tgl')} onSort={() => s.toggle('tgl')}>Tgl DO</Th><Th>Jalur</Th>
            <Th sortable ariaSort={s.ariaSort('wil')} onSort={() => s.toggle('wil')}>Wilayah / tujuan</Th><Th>Kapal / ket</Th><Th>Semen</Th>
            <Th num sortable ariaSort={s.ariaSort('ton')} onSort={() => s.toggle('ton')}>Ton</Th><Th>No. order</Th>
            <Th sortable ariaSort={s.ariaSort('status')} onSort={() => s.toggle('status')}>Status TIRO</Th>
            <Th num sortable ariaSort={s.ariaSort('kirim')} onSort={() => s.toggle('kirim')}>Terkirim / order TIRO</Th><Th title="SDO dari Sell In TIRO (barang sudah keluar pabrik); kolom SDO di file Rekap tidak dipakai">SDO (TIRO)</Th><Th>PR / PO</Th><Th className="min-w-[230px]">Perlu dilihat</Th>
          </tr></thead>
          <tbody>{(semuaBaris ? s.sorted : s.sorted.slice(0, 200)).map(r => {
            const w = warnaCss(r.warna);
            return (
              <tr key={`${r.jenis}|${r.baris}`} className={cx(r.status === 'CANCEL' && 'opacity-50')}>
                <td className="whitespace-nowrap" style={w ? { boxShadow: `inset 4px 0 0 ${w}` } : r.warna ? { boxShadow: 'inset 4px 0 0 #A86300' } : undefined}>{fmtDate(tgl(r.tgl_do))}</td>
                <td className="text-[12px]">{JENIS[String(r.jenis)] || String(r.jenis)}{r.pel ? ` · ${r.pel}` : ''}</td>
                <td className="text-[12.5px]">{String(r.wilayah ?? '–')}{r.daerah && <span className="text-faint"> · {String(r.daerah)}</span>}</td>
                <td className="text-[12px] max-w-[190px]">{String(r.kapal ?? r.ket_do ?? '')}{r.ket && <span className="text-faint"> · {String(r.ket)}</span>}</td>
                <td className="text-[12px]">{String(r.semen ?? r.tipe ?? '')}</td>
                <td className="num font-mono">{fmtTon(n(r.ton))}</td>
                <td className="font-mono text-[12px]">{String(r.no_order ?? '–')}{r.status === 'CANCEL' && <span className="text-red"> batal</span>}</td>
                <td><span className={cx('badge !text-[11.5px]', NADA[String(r.status_tiro)] || 'neutral')}>{String(r.status_tiro)}</span></td>
                <td className="num font-mono text-[12px] whitespace-nowrap">{r.tiro_ton == null ? '–' : `${fmtTon(n(r.tiro_kirim))} / ${fmtTon(n(r.tiro_ton))}`}</td>
                <td className="text-[11.5px] whitespace-nowrap font-mono">{r.sdo_awal
                  ? <>{String(r.sdo_awal)}{n(r.sdo_jumlah) > 1 && <> – {String(r.sdo_akhir).slice(-5)}</>}<div className="text-faint font-sans">{fmt(n(r.sdo_jumlah))} SDO · {fmt(n(r.truk_jumlah))} truk · mulai {fmtDate(tgl(r.kirim_pertama))}</div></>
                  : <span className="text-faint font-sans">{r.status_tiro === 'Terkirim' ? 'tidak tercatat' : 'belum keluar'}</span>}</td>
                <td className="text-[11.5px] text-soft whitespace-nowrap">{[r.pr, r.po].filter(Boolean).join(' · ') || '–'}</td>
                <td className="text-[12px]">{r._m.length ? r._m.map((x, i) => <div key={i} className={cx(i === 0 && adminAktif(r) ? 'text-amber' : 'text-red')}>{x}</div>) : <span className="text-faint">–</span>}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </TableWrap>
      {s.sorted.length > 200 && <button type="button" className="btn" onClick={() => setSemuaBaris(v => !v)}>{semuaBaris ? 'Tampilkan 200 saja' : `Tampilkan semua ${fmt(s.sorted.length)} baris`}</button>}
      <p className="text-[12px] text-faint">
        Garis warna di kiri = warna baris di file Rekap DO (status dari admin). Status TIRO: Belum verifikasi ITP → Belum dikirim (verified) → Terkirim sebagian → Terkirim.
        "No. order tidak ada di TIRO": order belum diinput di TIRO, nomor salah ketik, atau wilayahnya belum dipetakan (Kelola Data → Tabel → Wilayah Rekap DO).
        Proses 2 (order distributor ke terminal daerah) ada di jalur Terminal daerah.
      </p>
    </div>
  );
}
