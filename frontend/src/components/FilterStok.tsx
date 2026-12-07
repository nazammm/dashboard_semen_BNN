import { useMemo } from 'react';
import { MultiSelect } from './MultiSelect';
import { useBersama } from '../lib/hooks';
import { erpDasar, useNamaDist, type SaringStok } from '../lib/distErp';
import { cocok, daftar, rapikan, semua } from '../lib/saring';

/* ============================================================================
   Saringan bersama halaman Stok (Semua stok, Gudang, Kapal, Darat): Daerah x Distributor.
   Pilihan saling menyempit: kalau daerah dipilih, distributor hanya yang ada di daerah itu, dan sebaliknya.
   Pilihan diingat selama sesi, jadi pindah halaman di bagian Stok tetap memakai saringan yang sama.
============================================================================ */

export function useSaringStok(): [SaringStok, (s: Partial<SaringStok>) => void] {
  const [daerah, setDaerah] = useBersama('stok-daerah', 'all');
  const [dist, setDist] = useBersama('stok-dist', 'all');
  return [{ daerah, dist }, (s) => { if (s.daerah !== undefined) setDaerah(s.daerah); if (s.dist !== undefined) setDist(s.dist); }];
}

/** pasangan = semua kombinasi daerah x distributor (kode ERP apa pun) yang ada di data halaman. */
export default function FilterStok({ pasangan, nilai, ubah, kanan }: {
  pasangan: { daerah: string; dist: unknown; nama?: unknown }[]; nilai: SaringStok; ubah: (s: Partial<SaringStok>) => void; kanan?: React.ReactNode;
}) {
  const namaDist = useNamaDist();
  // cadangan nama dari data halaman (mis. nama distributor TIRO) untuk kode yang tidak ada di master
  const namaData = useMemo(() => new Map(pasangan.filter(x => x.nama).map(x => [erpDasar(x.dist), String(x.nama)])), [pasangan]);
  const nama = (k: string) => { const t = namaDist(k); return t !== k ? t : namaData.get(k) || k; };
  const p = useMemo(() => {
    const seen = new Set<string>();
    return pasangan.map(x => ({ daerah: x.daerah, dist: erpDasar(x.dist) }))
      .filter(x => x.daerah && x.dist && !seen.has(`${x.daerah}|${x.dist}`) && (seen.add(`${x.daerah}|${x.dist}`), true));
  }, [pasangan]);
  const opsiDaerah = [...new Set(p.filter(x => cocok(nilai.dist, x.dist)).map(x => x.daerah))].sort();
  const opsiDist = [...new Set(p.filter(x => cocok(nilai.daerah, x.daerah)).map(x => x.dist))].sort((a, b) => nama(a).localeCompare(nama(b)));
  const ubahDaerah = (v: string) => ubah({ daerah: v, dist: rapikan(nilai.dist, [...new Set(p.filter(x => cocok(v, x.daerah)).map(x => x.dist))]) });
  const ubahDist = (v: string) => ubah({ dist: v, daerah: rapikan(nilai.daerah, [...new Set(p.filter(x => cocok(v, x.dist)).map(x => x.daerah))]) });
  const aktif = !semua(nilai.daerah) || !semua(nilai.dist);
  return (
    <div className="flex flex-wrap items-end gap-2 mb-4">
      <MultiSelect label="Daerah" tunggal value={nilai.daerah} onChange={ubahDaerah} semuaLabel="Semua daerah" minWidth={150}
        options={opsiDaerah.map(d => ({ value: d, label: d }))} />
      <MultiSelect label="Distributor" tunggal value={nilai.dist} onChange={ubahDist} semuaLabel="Semua distributor" minWidth={240}
        options={opsiDist.map(d => ({ value: d, label: nama(d) }))} />
      {aktif && <button type="button" className="btn btn-sm" onClick={() => ubah({ daerah: 'all', dist: 'all' })}>Reset filter</button>}
      {aktif && <span className="text-[12px] text-soft self-center">{[!semua(nilai.daerah) && daftar(nilai.daerah).join(', '), !semua(nilai.dist) && daftar(nilai.dist).map(nama).join(', ')].filter(Boolean).join(' · ')}</span>}
      {kanan && <div className="ml-auto">{kanan}</div>}
    </div>
  );
}
