import { useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { logActivity } from '../lib/api';
import { ROLE_LABEL } from '../lib/format';
import { DataStatusPanel } from './DataStatus';
import { IZIN_HALAMAN, MENU, PAGE_LABEL, menuDari, type MenuItem } from '../lib/pages';

function Icon({ d }: { d: string }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="w-[17px] h-[17px] shrink-0 opacity-85" dangerouslySetInnerHTML={{ __html: d }} />;
}

export default function Layout() {
  const { session, logout, pageAllowed } = useAuth();
  const loc = useLocation();

  // menu tampil kalau minimal satu tab-nya boleh dibuka; tautan = tab pertama yang boleh
  const tabBoleh = (m: MenuItem) => m.tabs.filter(t => (IZIN_HALAMAN[t.id] || [t.id]).some(pageAllowed));
  const groups = MENU.map(g => ({ ...g, items: g.items.filter(m => tabBoleh(m).length) })).filter(g => g.items.length);
  const mobItems = groups.flatMap(g => g.items);
  const ke = (m: MenuItem) => { const t = tabBoleh(m)[0]; return t.to || '/' + t.id; };

  // catat page_view + judul tab + scroll ke atas
  const pageId = loc.pathname.replace(/^\/+|\/+$/g, '') || 'overview';
  const menuAktif = menuDari({ 'toko-detail': 'beranda', 'transaksi-detail': 'beranda', stock: 'logistik-stok' }[pageId] || pageId);
  const tabHub = menuAktif && !menuAktif.dalam ? tabBoleh(menuAktif) : [];
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    document.title = `${PAGE_LABEL[pageId] || 'Dashboard'} · Dashboard Semen`;
    void logActivity('page_view', pageId);
  }, [pageId]);

  return (
    <>
      <nav className="hidden max-[880px]:flex fixed top-0 inset-x-0 h-14 bg-surface z-[100] items-center px-4 gap-4 overflow-x-auto border-b border-line" aria-label="Navigasi utama (mobile)">
        <img src={`${import.meta.env.BASE_URL}assets/logo.svg`} alt="" className="w-9 h-9 object-contain shrink-0" onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
        {mobItems.map(m => (
          <Link key={m.key} to={ke(m)} aria-current={menuAktif === m ? 'page' : undefined}
            className={`text-[13px] whitespace-nowrap py-[17px] no-underline border-b-2 ${menuAktif === m ? 'text-ink font-semibold border-mark' : 'text-soft border-transparent'}`}>{m.label}</Link>
        ))}
      </nav>

      <aside className="fixed top-0 left-0 bottom-0 w-sidebar bg-surface text-ink flex flex-col z-[100] border-r border-line max-[880px]:hidden">
        <div className="px-4 pt-5 pb-4 flex items-center gap-3">
          <img src={`${import.meta.env.BASE_URL}assets/logo.svg`} alt="Logo Perusahaan" className="w-[52px] h-[52px] object-contain shrink-0" onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
          <div className="font-semibold text-[19px] text-ink leading-[1.15] tracking-[-.01em]">Dashboard Semen</div>
        </div>
        <nav className="px-3 pb-3 flex flex-col flex-1 min-h-0 overflow-y-auto" aria-label="Navigasi utama">
          {groups.map(g => (
            <div key={g.items[0].key} className="mt-3">
              {g.label && <div className="text-[12px] font-medium text-faint px-3 mb-1">{g.label}</div>}
              {g.items.map(m => {
                const aktif = menuAktif === m;
                return (
                  <Link key={m.key} to={ke(m)} aria-current={aktif ? 'page' : undefined}
                    className={`relative flex items-center gap-3 px-3 py-2 rounded-sm no-underline text-[13.5px] transition-colors ${aktif ? 'bg-accent-soft text-accent-ink font-semibold before:content-[""] before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-full before:bg-mark' : 'text-soft hover:bg-surface2 hover:text-ink'}`}>
                    <Icon d={m.icon} /><span>{m.label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <DataStatusPanel />
        <div className="px-5 pt-3 pb-4 border-t border-line flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium text-ink truncate">{session?.name || '–'}</div>
            <div className="text-[12px] text-faint mt-0.5">{ROLE_LABEL[session?.role || ''] || session?.role}</div>
          </div>
          <button type="button" onClick={() => logout()} className="btn btn-sm shrink-0">Keluar</button>
        </div>
      </aside>

      <main className="ml-sidebar min-h-screen relative max-w-full max-[880px]:ml-0 max-[880px]:mt-14 max-[880px]:max-w-[100vw]">
        <div className="px-11 pt-10 pb-[90px] max-w-[1360px] max-[880px]:px-[18px] max-[880px]:pt-[26px] max-[880px]:pb-[70px]">
          {tabHub.length > 1 && (
            <nav className="tab-bar mb-5" aria-label={menuAktif!.label}>
              {tabHub.map(t => (
                <NavLink key={t.id} to={t.to || '/' + t.id} className={({ isActive }) => (isActive ? 'on' : '')}>{t.label}</NavLink>
              ))}
            </nav>
          )}
          <Outlet />
        </div>
      </main>
    </>
  );
}
export { Link };
