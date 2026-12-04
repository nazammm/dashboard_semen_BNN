import { useMemo, useState } from 'react';
import type { ChartConfiguration } from 'chart.js';
import { DataSource } from '../lib/data';
import { useAsync } from '../lib/hooks';
import { COLORS, MONTHS_ID, fmt, fmtCompact, fmtIDR, fmtIDRCompact } from '../lib/format';
import { fmtDate } from '../lib/dates';
import type { Row } from '../lib/types';
import { MultiSelect } from '../components/MultiSelect';
import { cocok, rapikan, semua } from '../lib/saring';
import { erpDasar, useNamaDist } from '../lib/distErp';
import { Card, ChartBox, EmptyBox, ErrorBox, FilterBar, Kpi, Select, TableWrap, cx } from '../components/ui';

/* ============================================================================
   Harga & promo → Promo. Program promo ke toko dari J073 (Promo ID per baris DO), 48_pemesan_promo.sql.
   - Potongan per baris = nilai terbesar antara |Promo Amount| dan |Bonus| + |Discount| + |Cash Back| (tidak dobel kalau
     Promo Amount ternyata total dari ketiganya). Keempat kolom asli tetap ditampilkan per program.
   - Efek: toko yang sama, zak per bulan-beli saat memakai promo vs bulan-beli tanpa promo apa pun (3 bulan sebelum s.d. 3 bulan
     sesudah program). Penilaian sama dengan halaman Efektivitas (J078): >= 5 toko pembanding, naik >= 10% = efektif.
============================================================================ */

const n = (v: unknown) => (v == null || v === '' ? 0 : Number(v) || 0);
const tgl = (v: unknown) => (v ? String(v).slice(0, 10) : '');
const SEMEN = [{ value: 'STR', label: 'Tiga Roda' }, { value: 'RJW', label: 'Rajawali' }, { value: 'CWC', label: 'White Cement' }];
const SEGMEN = [{ value: 'all', label: 'Retail + proyek' }, { value: 'RETAIL', label: 'Retail' }, { value: 'PROYEK', label: 'Proyek' }];
const PERIODE = [{ value: '6', label: '6 bulan terakhir' }, { value: '12', label: '12 bulan terakhir' }, { value: 'all', label: 'Semua data' }];
const VONIS: Record<string, { label: string; cls: string }> = {
  efektif: { label: 'Efektif', cls: 'text-green' },
  lemah: { label: 'Lemah (naik < 10%)', cls: 'text-amber' },
  kurangi: { label: 'Tidak menambah volume', cls: 'text-red' },
  kurang: { label: 'Data belum cukup', cls: 'text-faint' },
};
const WARNA_PROMO = '#C9822B';

export default function Promo() {
  const load = useAsync(async () => {
    const [bulanan, efek] = await Promise.all([DataSource.promoJ073Bulanan(), DataSource.promoJ073Efek()]);
    return { bulanan, efek };
  }, []);
  const nama = useNamaDist();
  const [per, setPer] = useState('12');
  const [dist, setDist] = useState('all');
  const [promo, setPromo] = useState('all');
  const [semen, setSemen] = useState('all');
  const [segmen, setSegmen] = useState('all');

  const terakhir = useMemo(() => (load.data?.bulanan || []).reduce((a, r) => (tgl(r.periode) > a ? tgl(r.periode) : a), ''), [load.data]);
  const batas = useMemo(() => {
    if (per === 'all' || !terakhir) return '';
    const d = new Date(terakhir + 'T00:00:00'); d.setMonth(d.getMonth() - Number(per) + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  }, [per, terakhir]);
  const rows = useMemo(() => (load.data?.bulanan || []).filter(r => tgl(r.periode) >= batas && cocok(semen, r.semen) && (segmen === 'all' || r.segmen === segmen))
    .map(r => ({ ...r, _d: erpDasar(r.dist_code), _p: r.promo_id ? String(r.promo_id) : '' }) as Row & { _d: string; _p: string }), [load.data, batas, semen, segmen]);

  // distributor <-> program promo saling menyempit
  const opsiDist = useMemo(() => {
    const m = new Map<string, number>();
    rows.filter(r => r._p && cocok(promo, r._p)).forEach(r => m.set(r._d, (m.get(r._d) || 0) + n(r.zak)));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => ({ value: v, label: nama(v) }));
  }, [rows, promo, nama]);
  const opsiPromo = useMemo(() => {
    const m = new Map<string, number>();
    rows.filter(r => r._p && cocok(dist, r._d)).forEach(r => m.set(r._p, (m.get(r._p) || 0) + n(r.zak)));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([v, z]) => ({ value: v, label: v, ket: `${fmt(z)} zak` }));
  }, [rows, dist]);
  const ubahDist = (v: string) => { setDist(v); setPromo(x => rapikan(x, rows.filter(r => r._p && cocok(v, r._d)).map(r => r._p))); };
  const ubahPromo = (v: string) => { setPromo(v); setDist(x => rapikan(x, rows.filter(r => r._p && cocok(v, r._p)).map(r => r._d))); };

  const v = useMemo(() => {
    const pakai = rows.filter(r => cocok(dist, r._d));
    const dgn = pakai.filter(r => r._p && cocok(promo, r._p));
    const zakSemua = pakai.reduce((a, r) => a + n(r.zak), 0), zakPromo = dgn.reduce((a, r) => a + n(r.zak), 0);
    const pot = dgn.reduce((a, r) => a + n(r.potongan), 0), bonus = dgn.reduce((a, r) => a + n(r.zak_bonus), 0);
    const bulan = new Map<string, { promo: number; tanpa: number; pot: number }>();
    pakai.forEach(r => {
      const k = tgl(r.periode).slice(0, 7), x = bulan.get(k) || { promo: 0, tanpa: 0, pot: 0 };
      if (r._p && cocok(promo, r._p)) { x.promo += n(r.zak); x.pot += n(r.potongan); } else if (!r._p) x.tanpa += n(r.zak);
      bulan.set(k, x);
    });
    const kemasan = new Map<number, { zak: number; pot: number; bonus: number }>();
    dgn.forEach(r => { const kg = n(r.kg), x = kemasan.get(kg) || { zak: 0, pot: 0, bonus: 0 }; x.zak += n(r.zak); x.pot += n(r.potongan); x.bonus += n(r.zak_bonus); kemasan.set(kg, x); });
    const produk = new Map<string, { nama: string; kg: number; zak: number; pot: number; bonus: number; toko: number }>();
    dgn.forEach(r => { const k = String(r.product_code), x = produk.get(k) || { nama: String(r.product_name || k), kg: n(r.kg), zak: 0, pot: 0, bonus: 0, toko: 0 };
      x.zak += n(r.zak); x.pot += n(r.potongan); x.bonus += n(r.zak_bonus); x.toko = Math.max(x.toko, n(r.toko)); produk.set(k, x); });
    return { zakSemua, zakPromo, pot, bonus, bulan: [...bulan.entries()].sort((a, b) => a[0].localeCompare(b[0])), kemasan: [...kemasan.entries()].sort((a, b) => a[0] - b[0]),
      produk: [...produk.values()].sort((a, b) => b.zak - a.zak), program: new Set(dgn.map(r => r._p)).size };
  }, [rows, dist, promo]);

  const program = useMemo(() => {
    // program yang aktif di periode terpilih; angka efek dihitung untuk seluruh masa program
    const aktif = new Set(rows.filter(r => r._p).map(r => `${r._d}|${r._p}`));
    return (load.data?.efek || []).filter(r => aktif.has(`${erpDasar(r.dist_code)}|${r.promo_id}`) && cocok(dist, erpDasar(r.dist_code)) && cocok(promo, String(r.promo_id))).map(r => {
      const saat = r.zak_per_bulan_saat == null ? null : n(r.zak_per_bulan_saat), tanpa = r.zak_per_bulan_tanpa == null ? null : n(r.zak_per_bulan_tanpa);
      const lift = saat != null && tanpa ? saat / tanpa - 1 : null;
      const tambahan = saat != null && tanpa != null ? (saat - tanpa) * n(r.bulan_saat) : null;
      const banding = n(r.toko_banding);
      const vonis = banding < 5 || lift == null ? 'kurang' : lift <= 0 ? 'kurangi' : lift < 0.1 ? 'lemah' : 'efektif';
      return { r, saat, tanpa, lift, banding, vonis, potZak: n(r.zak) > 0 ? n(r.potongan) / n(r.zak) : null,
        potTambahan: tambahan && tambahan > 0 ? n(r.potongan) / tambahan : null };
    }).sort((a, b) => n(b.r.potongan) - n(a.r.potongan) || n(b.r.zak) - n(a.r.zak));
  }, [load.data, rows, dist, promo]);

  if (load.error) return <ErrorBox error={/v_promo_j073|Invalid object|does not exist/i.test(String(load.error)) ? new Error('View promo belum dibuat: jalankan 48_pemesan_promo.sql di SSMS.') : load.error} />;
  if (!load.data) return <div className="h-[300px] skel rounded-md" />;

  const adaPromo = (load.data.bulanan || []).some(r => r.promo_id);
  const filterAktif = !semua(dist) || !semua(promo) || !semua(semen) || segmen !== 'all' || per !== '12';
  const labels = v.bulan.map(([k]) => `${MONTHS_ID[Number(k.slice(5))]} ${k.slice(2, 4)}`);

  return (
    <>
      <FilterBar label="Filter promo" stickyMobile={false} className="max-[880px]:grid max-[880px]:grid-cols-2 max-[880px]:gap-2 max-[880px]:[&_select]:w-full max-[880px]:[&_select]:min-w-0">
        <Select label="Periode DO" value={per} onChange={e => setPer(e.target.value)} style={{ minWidth: 150 }} options={PERIODE} />
        <MultiSelect label="Distributor" value={dist} onChange={ubahDist} semuaLabel="Semua distributor" minWidth={200} options={opsiDist} />
        <MultiSelect label="Program promo" value={promo} onChange={ubahPromo} semuaLabel="Semua program" minWidth={180} options={opsiPromo} />
        <MultiSelect label="Semen" value={semen} onChange={setSemen} semuaLabel="Semua semen" minWidth={140} options={SEMEN} />
        <Select label="Segmen" value={segmen} onChange={e => setSegmen(e.target.value)} style={{ minWidth: 140 }} options={SEGMEN} />
        {filterAktif && <button type="button" className="btn btn-sm self-end max-[880px]:col-span-2 max-[880px]:justify-center"
          onClick={() => { setDist('all'); setPromo('all'); setSemen('all'); setSegmen('all'); setPer('12'); }}>Reset filter</button>}
      </FilterBar>

      {!adaPromo ? (
        <EmptyBox>Belum ada baris J073 dengan Promo ID. Datanya masuk otomatis dari J073 (Nazam Auto Task); pastikan file J073 memuat kolom Promo ID, Bonus / Discount / Cash Back / Promo Amount.</EmptyBox>
      ) : (
        <>
          <div className="grid-kpi min-[1180px]:grid-cols-5">
            <Kpi title="Zak terjual dengan promo" value={fmt(v.zakPromo)} unit="zak" delta={v.zakSemua > 0 ? `${fmt(v.zakPromo / v.zakSemua * 100, 1)}% dari ${fmt(v.zakSemua)} zak semen` : '–'} />
            <Kpi title="Potongan promo" value={fmtIDRCompact(v.pot)} delta={`${fmt(v.program)} program`} />
            <Kpi title="Potongan per zak" value={v.zakPromo > 0 ? fmtIDR(v.pot / v.zakPromo) : '–'} delta="rata-rata zak yang dapat promo" />
            <Kpi title="Zak bonus" value={fmt(v.bonus)} unit="zak" delta="zak gratis (Bonus Qty)" />
            <Kpi title="Efektif / tidak menambah" value={`${fmt(program.filter(p => p.vonis === 'efektif').length)} / ${fmt(program.filter(p => p.vonis === 'kurangi').length)}`}
              delta={`dari ${fmt(program.length)} program · ${fmt(program.filter(p => p.vonis === 'kurang').length)} datanya belum cukup`} />
          </div>

          <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] max-[1100px]:grid-cols-1 gap-4 mt-5">
            <Card title="Zak per bulan: dengan promo vs tanpa promo">
              <div className="legend">
                <span><i style={{ background: WARNA_PROMO }} aria-hidden="true" />Dengan promo</span>
                <span><i style={{ background: COLORS.sub }} aria-hidden="true" />Tanpa promo</span>
              </div>
              <ChartBox label={`Zak dengan promo per bulan: ${v.bulan.map(([k, x]) => `${k} ${fmt(x.promo)}`).join('; ')}`} deps={[v.bulan.map(([k, x]) => `${k}${x.promo}${x.tanpa}`).join('|')]}
                build={() => ({
                  type: 'bar',
                  data: { labels, datasets: [
                    { label: 'Dengan promo', data: v.bulan.map(([, x]) => x.promo), backgroundColor: WARNA_PROMO, maxBarThickness: 26, stack: 's' },
                    { label: 'Tanpa promo', data: v.bulan.map(([, x]) => x.tanpa), backgroundColor: COLORS.sub, maxBarThickness: 26, stack: 's' },
                  ] },
                  options: {
                    responsive: true, maintainAspectRatio: false,
                    scales: { y: { stacked: true, beginAtZero: true, grid: { color: COLORS.line }, border: { display: false }, ticks: { callback: (x: any) => fmtCompact(x) } }, x: { stacked: true, grid: { display: false } } },
                    plugins: { legend: { display: false }, tooltip: { callbacks: {
                      label: (c: any) => ` ${c.dataset.label}: ${fmt(c.parsed.y)} zak`,
                      footer: (it: any[]) => { const x = v.bulan[it[0].dataIndex][1]; return x.promo > 0 ? `Potongan ${fmtIDR(x.pot)} · ${fmtIDR(x.pot / x.promo)}/zak` : ''; },
                    } } },
                  },
                } as ChartConfiguration)} />
            </Card>
            <Card title="Per kemasan dan produk">
              <table className="tbl-dense !min-w-0">
                <thead><tr><th>Produk</th><th className="num">Zak promo</th><th className="num">Potongan /zak</th><th className="num">Zak bonus</th></tr></thead>
                <tbody>
                  {v.kemasan.map(([kg, x]) => (
                    <tr key={'k' + kg} className="bg-[#f3f7f5]">
                      <td className="font-semibold">Zak {kg} kg</td><td className="num font-mono font-semibold">{fmt(x.zak)}</td>
                      <td className="num font-mono font-semibold">{x.zak > 0 ? fmt(x.pot / x.zak) : '–'}</td><td className="num font-mono">{fmt(x.bonus)}</td>
                    </tr>
                  ))}
                  {v.produk.map(p => (
                    <tr key={p.nama}>
                      <td className="!pl-6 text-[12.5px] text-soft">{p.nama}</td><td className="num font-mono">{fmt(p.zak)}</td>
                      <td className="num font-mono">{p.zak > 0 ? fmt(p.pot / p.zak) : '–'}</td><td className="num font-mono">{fmt(p.bonus)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-faint text-[12px] mt-2">Potongan per zak sungguhan per produk (zak 40 kg dan 50 kg dihitung terpisah).</p>
            </Card>
          </div>

          <h2 className="section-title mt-8">Hasil per program promo <span className="n">toko yang sama: saat dapat promo vs bulan beli tanpa promo</span></h2>
          {!program.length ? <EmptyBox>Tidak ada program pada pilihan ini.</EmptyBox> : (
            <TableWrap>
              <table className="tbl-dense !min-w-[1180px]">
                <caption className="sr-only">Hasil program promo</caption>
                <thead><tr>
                  <th>Program</th><th>Distributor</th><th>Masa</th><th className="num">Toko</th><th className="num">Zak</th><th className="num">Zak bonus</th>
                  <th className="num" title="Bonus / Discount / Cash Back / Promo Amount, lihat catatan di bawah">Potongan</th><th className="num">Per zak</th>
                  <th className="num" title="Toko yang punya bulan beli saat promo dan bulan beli tanpa promo">Toko pembanding</th>
                  <th className="num">Zak/bulan saat promo</th><th className="num">Zak/bulan tanpa promo</th><th className="num">Kenaikan</th>
                  <th className="num" title="Potongan dibagi zak tambahan (selisih zak per bulan x bulan promo)">Potongan per zak tambahan</th><th>Penilaian</th>
                </tr></thead>
                <tbody>
                  {program.map(p => (
                    <tr key={`${p.r.dist_code}|${p.r.promo_id}`}>
                      <td className="font-medium font-mono text-[12.5px]">{String(p.r.promo_id)}</td>
                      <td className="text-[12px]">{nama(p.r.dist_code)}</td>
                      <td className="text-[12px] whitespace-nowrap">{fmtDate(tgl(p.r.bulan_awal)).replace(/^\d+\s/, '')}{tgl(p.r.bulan_akhir) !== tgl(p.r.bulan_awal) && ` – ${fmtDate(tgl(p.r.bulan_akhir)).replace(/^\d+\s/, '')}`}</td>
                      <td className="num font-mono">{fmt(n(p.r.toko))}</td>
                      <td className="num font-mono font-semibold">{fmt(n(p.r.zak))}</td>
                      <td className="num font-mono">{fmt(n(p.r.zak_bonus))}</td>
                      <td className="num font-mono" title={`Bonus ${fmtIDR(n(p.r.bonus_amount))} · Discount ${fmtIDR(n(p.r.discount_amount))} · Cash back ${fmtIDR(n(p.r.cash_back_amount))} · Promo amount ${fmtIDR(n(p.r.promo_amount))}`}>{fmtIDRCompact(n(p.r.potongan))}</td>
                      <td className="num font-mono">{p.potZak == null ? '–' : fmt(p.potZak)}</td>
                      <td className="num font-mono">{fmt(p.banding)}</td>
                      <td className="num font-mono">{p.saat == null ? '–' : fmt(p.saat)}</td>
                      <td className="num font-mono">{p.tanpa == null ? '–' : fmt(p.tanpa)}</td>
                      <td className={cx('num font-mono', p.lift != null && (p.lift > 0 ? 'text-green' : 'text-red'))}>{p.lift == null ? '–' : `${p.lift > 0 ? '+' : ''}${fmt(p.lift * 100, 0)}%`}</td>
                      <td className="num font-mono">{p.potTambahan == null ? '–' : fmt(p.potTambahan)}</td>
                      <td className={cx('text-[12px]', VONIS[p.vonis].cls)}>{VONIS[p.vonis].label}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
          <div className="text-faint text-[12px] mt-2 leading-relaxed max-w-[980px]">
            <p>Sumber: J073 (Promo ID, Bonus Qty, Bonus / Discount / Cash Back / Promo Amount per baris DO), semen saja. Potongan per baris = yang terbesar antara Promo Amount dan
              Bonus + Discount + Cash Back, supaya tidak terhitung dua kali kalau Promo Amount adalah totalnya; arahkan kursor ke angka potongan untuk melihat keempat kolom aslinya.</p>
            <p className="mt-1">Kenaikan = zak per bulan-beli saat promo dibanding bulan-beli tanpa promo apa pun (3 bulan sebelum s.d. 3 bulan sesudah program), toko yang sama.
              Penilaian sama dengan halaman Efektivitas: perlu minimal 5 toko pembanding; naik 10% atau lebih = efektif. Filter semen dan segmen tidak berlaku untuk tabel ini.</p>
          </div>
        </>
      )}
    </>
  );
}
