import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { cx } from './ui';

/**
 * Pilihan ganda untuk saringan. Nilai = teks dipisah koma ('' atau 'all' = semua), supaya mudah disimpan dan
 * dibandingkan (lihat pilih / cocok di lib/saring.ts). Pilihan yang tidak ada di daftar (mis. karena saringan lain
 * berubah) diabaikan saat ditampilkan.
 */
export function MultiSelect({ label, value, onChange, options, semuaLabel = 'Semua', className, minWidth = 150, tunggal = false }: {
  label: string; value: string; onChange: (v: string) => void;
  options: { value: string; label: string; ket?: string }[];
  semuaLabel?: string; className?: string; minWidth?: number;
  /** Pilih satu saja (distributor / region di halaman stok, sell in / out, logistik, harga, promo). Nilai tetap 'all' atau satu kode. */
  tunggal?: boolean;
}) {
  const [buka, setBuka] = useState(false);
  const [cari, setCari] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const tombol = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [posisi, setPosisi] = useState<CSSProperties>({});
  const id = useId();
  const pilih = useMemo(() => new Set(value && value !== 'all' ? value.split(',') : []), [value]);
  const ada = options.filter(o => pilih.has(o.value));
  const ringkas = !ada.length ? semuaLabel : ada.length <= 2 ? ada.map(o => o.label).join(', ') : `${ada.length} dipilih`;

  useEffect(() => {
    if (!buka) return;
    const luar = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current && !ref.current.contains(t) && !(panel.current && panel.current.contains(t))) setBuka(false);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setBuka(false); };
    // panel memakai position:fixed supaya tidak terpotong kartu (overflow hidden); tutup kalau halaman di-scroll
    const gulir = (e: Event) => { if (!panel.current || !panel.current.contains(e.target as Node)) setBuka(false); };
    document.addEventListener('mousedown', luar); document.addEventListener('keydown', esc);
    window.addEventListener('scroll', gulir, true); window.addEventListener('resize', gulir);
    return () => {
      document.removeEventListener('mousedown', luar); document.removeEventListener('keydown', esc);
      window.removeEventListener('scroll', gulir, true); window.removeEventListener('resize', gulir);
    };
  }, [buka]);

  const ubah = (v: string) => {
    if (tunggal) { onChange(pilih.has(v) && pilih.size === 1 ? 'all' : v); setBuka(false); setCari(''); return; }
    const s = new Set([...pilih].filter(x => options.some(o => o.value === x)));
    if (s.has(v)) s.delete(v); else s.add(v);
    onChange(s.size === 0 || s.size === options.length ? 'all' : [...s].join(','));
  };
  const tampil = cari ? options.filter(o => (o.label + ' ' + o.value + ' ' + (o.ket || '')).toLowerCase().includes(cari.toLowerCase())) : options;

  return (
    <div className={cx('control relative', className)} ref={ref}>
      <label id={id + 'l'}>{label}</label>
      <button type="button" className="ms-tombol" style={{ minWidth }} aria-haspopup="listbox" aria-expanded={buka} aria-labelledby={id + 'l ' + id + 'v'}
        ref={tombol} onClick={() => {
          if (!buka && tombol.current) {
            const r = tombol.current.getBoundingClientRect(), tinggi = 380;
            const left = Math.max(8, Math.min(r.left, window.innerWidth - 330));
            setPosisi(window.innerHeight - r.bottom < tinggi && r.top > tinggi
              ? { position: 'fixed', left, bottom: window.innerHeight - r.top + 4, top: 'auto', marginTop: 0 }
              : { position: 'fixed', left, top: r.bottom + 4, marginTop: 0 });
          }
          setBuka(b => !b);
        }}>
        <span id={id + 'v'} className="truncate">{ringkas}</span><span aria-hidden="true" className="text-faint">▾</span>
      </button>
      {/* panel dirender di <body>: bar filter memakai backdrop-filter, yang membuat position:fixed di dalamnya ikut bergeser */}
      {buka && createPortal(
        <div className="ms-panel" ref={panel} style={posisi} role="listbox" aria-multiselectable={!tunggal} aria-labelledby={id + 'l'}>
          {options.length > 8 && (
            <input type="search" className="!w-full !text-[13px] mb-1.5" placeholder="Cari…" value={cari} onChange={e => setCari(e.target.value)} autoFocus aria-label={`Cari ${label}`} />
          )}
          <label className="ms-opsi font-medium">
            <input type={tunggal ? 'radio' : 'checkbox'} name={tunggal ? id + 'r' : undefined} checked={!ada.length} onChange={() => { onChange('all'); if (tunggal) setBuka(false); }} />{semuaLabel}
          </label>
          <div className="max-h-[280px] overflow-y-auto">
            {tampil.map(o => (
              <label key={o.value} className="ms-opsi">
                <input type={tunggal ? 'radio' : 'checkbox'} name={tunggal ? id + 'r' : undefined} checked={pilih.has(o.value)} onChange={() => ubah(o.value)}
                  onClick={tunggal && pilih.has(o.value) ? () => ubah(o.value) : undefined} />
                <span className="truncate">{o.label}</span>{o.ket && <span className="ml-auto text-faint text-[11.5px] pl-2">{o.ket}</span>}
              </label>
            ))}
            {!tampil.length && <div className="text-faint text-[12.5px] px-2 py-1.5">Tidak ada yang cocok.</div>}
          </div>
        </div>, document.body,
      )}
    </div>
  );
}
