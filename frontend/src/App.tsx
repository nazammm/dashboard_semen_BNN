import { lazy, Suspense, type ComponentType } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, ROLE_HOME, useAuth } from './lib/auth';
import Layout from './components/Layout';
import { PageSkeleton, ErrorBox } from './components/ui';
import Login from './pages/Login';
import ErrorBoundary from './components/ErrorBoundary';
import { IZIN_HALAMAN } from './lib/pages';

const pages: Record<string, ComponentType> = {
  overview: lazy(() => import('./pages/Overview')),
  beranda: lazy(() => import('./pages/Beranda')),
  'rekap-harian': lazy(() => import('./pages/RekapHarian')),
  'tim-sales': lazy(() => import('./pages/TimSales')),
  'peta-toko': lazy(() => import('./pages/PetaToko')),
  'daftar-toko': lazy(() => import('./pages/DaftarToko')),
  'transaksi-detail': lazy(() => import('./pages/TransaksiDetail')),
  'toko-detail': lazy(() => import('./pages/TokoDetail')),
  'interaksi-web': lazy(() => import('./pages/InteraksiWeb')),
  'kelola-akses': lazy(() => import('./pages/KelolaAkses')),
  'sell-in-bnn': lazy(() => import('./pages/SellInBnn')),
  // Pesanan ke pabrik / toko sekarang tab di Logistik (izin halamannya tetap sendiri-sendiri)
  'outstanding-do': () => <Navigate to="/logistik-pabrik?tab=pabrik" replace />,
  // Pesanan Toko dan Efektivitas angkutan dihapus (7 Des 2026): tautan lama ke beranda akun
  'os-do-toko': () => <Navigate to="/" replace />,
  'pesanan-toko': () => <Navigate to="/" replace />,
  lacak: lazy(() => import('./pages/Lacak')),
  'logistik-pabrik': lazy(() => import('./pages/Lacak').then(m => ({ default: () => <m.default bagian="pabrik" /> }))),
  'logistik-kapal': lazy(() => import('./pages/Lacak').then(m => ({ default: () => <m.default bagian="kapal" /> }))),
  'logistik-darat': lazy(() => import('./pages/Lacak').then(m => ({ default: () => <m.default bagian="darat" /> }))),
  'logistik-stok': lazy(() => import('./pages/Lacak').then(m => ({ default: () => <m.default bagian="stok" /> }))),
  'logistik-toko': lazy(() => import('./pages/Lacak').then(m => ({ default: () => <m.default bagian="toko" /> }))),
  'logistik-biaya': () => <Navigate to="/" replace />,
  'logistik-harga': lazy(() => import('./pages/Lacak').then(m => ({ default: () => <m.default bagian="harga" /> }))),
  'logistik-promo': lazy(() => import('./pages/Lacak').then(m => ({ default: () => <m.default bagian="promo" /> }))),
  'subsidi-ongkosan': lazy(() => import('./pages/OngkosanTest')),
  'logistik-ongkosan-test': () => <Navigate to="/subsidi-ongkosan" replace />,
  'harga-produk': () => <Navigate to="/logistik-harga" replace />,
  'efektivitas': () => <Navigate to="/" replace />,
  'sell-out-bnn': lazy(() => import('./pages/SellOutBnn')),
  stock: () => <Navigate to="/logistik-stok" replace />,
  'ongkos-kirim': () => <Navigate to="/subsidi-ongkosan" replace />,
  'tanya-data': lazy(() => import('./pages/TanyaData')),
  'kelola-data': lazy(() => import('./pages/KelolaData')),
};

function Guard() {
  const { session } = useAuth();
  const loc = useLocation();
  if (!session) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return <Layout />;
}

/** Gerbang UX per halaman; penolakan data yang sebenarnya tetap dilakukan server. */
function PageGate({ id }: { id: string }) {
  const { session, pageAllowed } = useAuth();
  if (!session) return null;
  const boleh = (IZIN_HALAMAN[id] || [id]).some(pageAllowed);
  if (!boleh) {
    const home = ROLE_HOME[session.role].slice(1);
    const target = pageAllowed(home) ? home : ['overview', 'beranda'].find(p => pageAllowed(p)) ?? null;
    return target ? <Navigate to={'/' + target} replace /> : <ErrorBox error="Akun ini belum diberi akses ke halaman manapun. Hubungi admin." />;
  }
  const Page = pages[id];
  return <ErrorBoundary key={id}><Suspense fallback={<PageSkeleton />}><Page /></Suspense></ErrorBoundary>;
}

function Home() {
  const { session } = useAuth();
  return <Navigate to={session ? ROLE_HOME[session.role] : '/login'} replace />;
}

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route element={<Guard />}>
            <Route path="/" element={<Home />} />
            {Object.keys(pages).map(id => <Route key={id} path={'/' + id} element={<PageGate id={id} />} />)}
            <Route path="*" element={<Home />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
