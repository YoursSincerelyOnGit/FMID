import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Layout } from './components/Layout';
import { Loading } from './components/ui';
import { homeForRole } from './lib/roles';
import { routes } from './routes';
import Login from './pages/shared/Login';
import AuthCallback from './pages/shared/AuthCallback';
import SetPassword from './pages/shared/SetPassword';
import Unauthorized from './pages/shared/Unauthorized';
import About from './pages/shared/About';

const lazyRoutes = routes.map((r) => ({ ...r, Page: lazy(r.load) }));

function RoleHome() {
  const { profile, user, loading } = useAuth();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={homeForRole(profile?.role)} replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/about" element={<About />} />
            <Route path="/auth/callback" element={<AuthCallback />} />
            <Route path="/unauthorized" element={<Unauthorized />} />
            <Route path="/" element={<RoleHome />} />
            <Route path="/admin/locations" element={<Navigate to="/locations" replace />} />
            {/* old bookmarks keep working */}
            <Route path="/facilitator/schedule" element={<Navigate to="/facilitator?tab=schedule" replace />} />
            <Route path="/manager/signoff" element={<Navigate to="/register" replace />} />
            <Route element={<ProtectedRoute />}>
              <Route element={<Layout />}>
                <Route path="/account/password" element={<SetPassword />} />
              </Route>
            </Route>
            {lazyRoutes.map(({ path, roles, Page }) => (
              <Route key={path} element={<ProtectedRoute allowedRoles={roles} />}>
                <Route element={<Layout />}><Route path={path} element={<Page />} /></Route>
              </Route>
            ))}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  );
}
