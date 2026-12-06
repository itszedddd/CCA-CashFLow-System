import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { ToastProvider } from './components/Toast';
import { ErrorBoundary } from './components/ErrorBoundary';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import Login from './pages/Login';
import api from './api';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Income = lazy(() => import('./pages/Income'));
const StudentProfile = lazy(() => import('./pages/StudentProfile'));
const Notifications = lazy(() => import('./pages/Notifications'));
const ParentPortal = lazy(() => import('./pages/ParentPortal'));
const Reports = lazy(() => import('./pages/Reports'));
const AuditLog = lazy(() => import('./pages/AuditLog'));
const AnomalyDetection = lazy(() => import('./pages/AnomalyDetection'));
const AdminStudents = lazy(() => import('./pages/AdminStudents'));
const AdminUsers = lazy(() => import('./pages/AdminUsers'));
const ArchivedStudents = lazy(() => import('./pages/ArchivedStudents'));

function RouteFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <div className="w-7 h-7 border-3 border-brand-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-semibold text-slate-400 font-cinzel">Loading page...</p>
      </div>
    </div>
  );
}

function AppLayout({ user, onLogout, isDarkMode, setIsDarkMode, isAccessibleMode, setIsAccessibleMode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pendingNotifs, setPendingNotifs] = useState([]);
  const location = useLocation();

  const role = (user?.role || '').toLowerCase();
  const isParent = role === 'parent';
  const isSuperAdmin = role === 'superadmin';
  const isAdmin = role === 'admin';
  const isRegistrar = role === 'registrar';

  const getPageTitle = (pathname) => {
    if (pathname.startsWith('/collections/')) return 'Student Profile & Payment Records';
    switch (pathname) {
      case '/':
        return isParent ? 'Child Payment Account' : isAdmin ? 'School Revenue & Owner Overview' : 'Collections & Financial Overview';
      case '/income':
      case '/collections':
        return 'Student Collections & Profiles';
      case '/archive':
        return 'Archived Students';
      case '/notifications':
        return 'Payment Notices & Fee Announcements';
      case '/parent':
        return 'Child Payment Account & Receipts';
      case '/anomaly':
        return 'ML Anomaly Detection';
      case '/admin/users':
        return 'SuperAdmin Account & Password Management';
      case '/admin/students':
        return 'SuperAdmin Student Accounts & LRN Registry';
      case '/registrar/students':
        return 'Registrar Student Roster & CSV Import';
      case '/reports':
        return 'Financial Statements & Revenue Reports';
      case '/audit-log':
        return 'System Audit Trail';
      default:
        return 'CCA FlowSys';
    }
  };

  const fetchPendingNotifications = async () => {
    if (!isParent) {
      setPendingNotifs([]);
      return;
    }
    try {
      const res = await api.get('/notifications/');
      if (Array.isArray(res.data)) {
        setPendingNotifs(res.data.filter((n) => !n.is_read));
      }
    } catch {
    }
  };

  useEffect(() => {
    fetchPendingNotifications();
    const interval = setInterval(fetchPendingNotifications, 45000);
    return () => clearInterval(interval);
  }, [location.pathname, isParent]);

  const pendingCount = isParent ? pendingNotifs.length : 0;

  const activeTitle = getPageTitle(location.pathname);

  return (
    <div className="flex min-h-screen print:block bg-slate-50 dark:bg-slate-900 font-sans transition-colors duration-300">
      <a href="#main-content" className="skip-link print:hidden">Skip to main content</a>
      <Sidebar
        user={user}
        onLogout={onLogout}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        pendingCount={pendingCount}
      />

      <div className="flex-1 flex flex-col min-w-0 lg:pl-72 print:pl-0">
        <Header
          activeTitle={activeTitle}
          isDarkMode={isDarkMode}
          setIsDarkMode={setIsDarkMode}
          isAccessibleMode={isAccessibleMode}
          setIsAccessibleMode={setIsAccessibleMode}
          onMenuToggle={() => setSidebarOpen((p) => !p)}
          user={user}
          pendingCount={pendingCount}
          pendingNotifs={pendingNotifs}
          onRefreshNotifications={fetchPendingNotifications}
        />

        <main id="main-content" tabIndex={-1} className="flex-1 overflow-x-clip print:overflow-visible bg-slate-50 dark:bg-slate-900 p-3 sm:p-4 lg:p-6 transition-colors duration-300 outline-none">
          <div className="max-w-7xl mx-auto">
            <Suspense fallback={<RouteFallback />}>
              <Routes>
              {isParent ? (
                <>
                  <Route path="/" element={<ParentPortal user={user} />} />
                  <Route path="/parent" element={<ParentPortal user={user} />} />
                  <Route path="/notifications" element={<Notifications />} />
                  <Route path="*" element={<Navigate to="/parent" replace />} />
                </>
              ) : isSuperAdmin ? (
                <>
                  <Route path="/" element={<Navigate to="/admin/users" replace />} />
                  <Route path="/admin/users" element={<AdminUsers currentUser={user} />} />
                  <Route path="/admin/students" element={<AdminStudents mode="superadmin" />} />
                  <Route path="*" element={<Navigate to="/admin/users" replace />} />
                </>
              ) : isRegistrar ? (
                <>
                  <Route path="/" element={<Navigate to="/registrar/students" replace />} />
                  <Route path="/registrar/students" element={<AdminStudents mode="registrar" />} />
                  <Route path="*" element={<Navigate to="/registrar/students" replace />} />
                </>
              ) : isAdmin ? (
                <>
                  <Route path="/" element={<Dashboard />} />
                  <Route path="/reports" element={<Reports />} />
                  <Route path="/audit-log" element={<AuditLog />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </>
              ) : (
                <>
                  <Route path="/" element={<Dashboard />} />
                  <Route path="/income" element={<Income />} />
                  <Route path="/collections" element={<Income />} />
                  <Route path="/collections/:id" element={<StudentProfile />} />
                  <Route path="/archive" element={<ArchivedStudents />} />
                  <Route path="/notifications" element={<Notifications />} />
                  <Route path="/parent" element={<ParentPortal user={user} />} />
                  <Route path="/anomaly" element={<AnomalyDetection />} />
                  <Route path="/reports" element={<Reports />} />
                  <Route path="/audit-log" element={<AuditLog />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </>
              )}
              </Routes>
            </Suspense>
          </div>
        </main>
      </div>
    </div>
  );
}

function AppContent() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const [isDarkMode, setIsDarkMode] = useState(() => {
    const saved = localStorage.getItem('cca_cf_dark');
    return saved !== null ? saved === 'true' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const themeTouched = useRef(false);

  const handleSetDarkMode = (value) => {
    themeTouched.current = true;
    setIsDarkMode(value);
  };

  const [isAccessibleMode, setIsAccessibleMode] = useState(() => {
    const saved = localStorage.getItem('cca_cf_accessible');
    return saved !== null ? saved === 'true' : false;
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkMode);
    const meta = document.querySelector('meta[name="color-scheme"]');
    const saved = localStorage.getItem('cca_cf_dark');
    if (meta) meta.content = saved === null ? 'light dark' : (isDarkMode ? 'dark' : 'light');
    if (themeTouched.current) {
      if (isDarkMode === window.matchMedia('(prefers-color-scheme: dark)').matches) {
        localStorage.removeItem('cca_cf_dark');
      } else {
        localStorage.setItem('cca_cf_dark', String(isDarkMode));
      }
    }
  }, [isDarkMode]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e) => {
      if (localStorage.getItem('cca_cf_dark') === null) setIsDarkMode(e.matches);
    };
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('accessible-mode', isAccessibleMode);
    localStorage.setItem('cca_cf_accessible', isAccessibleMode);
  }, [isAccessibleMode]);

  useEffect(() => {
    const savedUser = localStorage.getItem('cca_cf_user');
    const token = localStorage.getItem('cca_cf_token');
    if (savedUser && token) {
      try {
        setUser(JSON.parse(savedUser));
      } catch {
        localStorage.removeItem('cca_cf_user');
      }
    }
    setLoading(false);
  }, []);

  const handleLogin = (userData) => {
    setUser(userData);
  };

  const handleLogout = () => {
    localStorage.removeItem('cca_cf_token');
    localStorage.removeItem('cca_cf_user');
    setUser(null);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-900">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-3 border-brand-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-semibold text-slate-400 font-cinzel">Initializing CCA FlowSys...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route
          path="/login"
          element={
            <Login
              onLogin={handleLogin}
              isDarkMode={isDarkMode}
              setIsDarkMode={handleSetDarkMode}
            />
          }
        />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <AppLayout
      user={user}
      onLogout={handleLogout}
      isDarkMode={isDarkMode}
      setIsDarkMode={handleSetDarkMode}
      isAccessibleMode={isAccessibleMode}
      setIsAccessibleMode={setIsAccessibleMode}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <ToastProvider>
          <AppContent />
        </ToastProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
