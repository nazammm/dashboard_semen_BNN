/* ============================================================================
   Kelola Data · Stock · Stok gudang dibaca langsung dari ERP oleh Nazam Auto Task
   (Antrian Gudang → Inquiry Stock by Distributor Warehouse, 27_stok_erp_kapal.sql).
   Upload file Stock Semen manual sudah tidak dipakai. Halaman ini menampilkan
   gudang ERP mana yang dihitung ke daerah stok, dan gudang berstok yang belum dipetakan.
============================================================================ */
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiGet } from '../../lib/api';
import { fmt } from '../../lib/format';
import { fmtDate } from '../../lib/dates';
import type { Row } from '../../lib/types';
import { Note } from './shared';

export function StockErpInfo() {
  const [gudang, setGudang] = useState<Row[] | null>(null);
  const [gagal, setGagal] = useState(false);
  useEffect(() => {
    apiGet<Row[]>('v_stock_gudang?select=*&order=dist_code.asc,gudang_kode.asc').then(setGudang).catch(() => setGagal(true));
  }, []);
  const v = useMemo(() => {
    const g = gudang || [];
    return {
      dipakai: g.filter(r => r.daerah),
      belum: g.filter(r => !r.daerah && Number(r.zak || 0) > 0).sort((a, b) => Number(b.zak) - Number(a.zak)),
      tanggal: g.reduce<string | null>((m, r) => (r.tanggal && (!m || String(r.tanggal) > m) ? String(r.tanggal).slice(0, 10) : m), null),
    };
  }, [gudang]);
  return (
    <div className="max-w-[860px]">
      <Note tone="info">
        Stok gudang dibaca langsung dari ERP setiap kali Nazam Auto Task menjalankan bagian <b>Stock</b> (stok kemarin dan hari ini,
        barang bagus, per distributor × gudang × produk). File Stock Semen di folder bersama tidak dipakai lagi.
        Gudang ERP yang dihitung ke tiap daerah diatur di <Link to="/kelola-data?data=tabel">Kelola Data → Tabel → Gudang ERP stok</Link>.
      </Note>
      {gagal && <p className="text-soft text-[13px] mt-3">Daftar gudang belum tersedia: jalankan 27_stok_erp_kapal.sql di SSMS.</p>}
      {gudang && (
        <>
          <h3 className="section-title mt-5">Gudang berstok yang belum dihitung <span className="n">{v.tanggal ? fmtDate(v.tanggal) : ''}</span></h3>
          {v.belum.length === 0 ? <p className="text-soft text-[13px]">Tidak ada: semua gudang berstok sudah punya daerah.</p> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Distributor</th><th>Gudang ERP</th><th className="num">Stok (zak)</th></tr></thead>
                <tbody>
                  {v.belum.map(r => (
                    <tr key={`${r.dist_code}|${r.gudang_kode}`}>
                      <td>{String(r.dist_code)}</td>
                      <td>{String(r.gudang || '')} <span className="text-faint">({String(r.gudang_kode)})</span></td>
                      <td className="num font-mono">{fmt(Number(r.zak))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-faint text-[12px] mt-2">Gudang transit, virtual, dan gudang tutup memang sengaja tidak dihitung. Isi daerahnya di tabel kalau gudang itu perlu masuk stok.</p>
          <h3 className="section-title mt-5">Gudang yang dihitung <span className="n">{fmt(v.dipakai.length)} gudang</span></h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Distributor</th><th>Gudang ERP</th><th>Daerah stok</th><th className="num">Stok (zak)</th></tr></thead>
              <tbody>
                {v.dipakai.map(r => (
                  <tr key={`${r.dist_code}|${r.gudang_kode}`}>
                    <td>{String(r.dist_code)}</td>
                    <td>{String(r.gudang || '')} <span className="text-faint">({String(r.gudang_kode)})</span></td>
                    <td>{String(r.daerah)}</td>
                    <td className="num font-mono">{r.zak == null ? '–' : fmt(Number(r.zak))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
