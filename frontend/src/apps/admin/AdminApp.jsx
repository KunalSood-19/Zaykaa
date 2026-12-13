import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from '../../context/AuthContext.jsx';
import { ThemeProvider } from '../../context/ThemeContext.jsx';
import ToastViewport from '../../components/ToastViewport.jsx';
import SupportWidget, { SupportProvider } from '../../components/SupportWidget.jsx';
import { showToast } from '../../lib/toast.js';
import AdminLayout from './AdminLayout.jsx';
import AdminAuthModal from './AdminAuthModal.jsx';
import AdminOverviewPage from './pages/AdminOverviewPage.jsx';
import AdminComplaintsPage from './pages/AdminComplaintsPage.jsx';
import AdminSubjectsPage from './pages/AdminSubjectsPage.jsx';
import AdminSuspensionsPage from './pages/AdminSuspensionsPage.jsx';
import AdminAppealsPage from './pages/AdminAppealsPage.jsx';
import AdminAuditPage from './pages/AdminAuditPage.jsx';
import AdminPaymentsPage from './pages/AdminPaymentsPage.jsx';
import AdminDeliveryPage from './pages/AdminDeliveryPage.jsx';

function AdminShell() {
  const { isAuthenticated, role, logout } = useAuth();
  const authorized = isAuthenticated && role === 'admin';

  useEffect(() => {
    if (isAuthenticated && role && role !== 'admin') {
      showToast('This console is restricted to authorized trust and safety staff', 'error');
      logout();
    }
  }, [isAuthenticated, role, logout]);

  if (!authorized) {
    return <AdminAuthModal open />;
  }

  return (
    <>
      <AdminLayout>
        <Routes>
          <Route path="/" element={<AdminOverviewPage />} />
          <Route path="/complaints" element={<AdminComplaintsPage />} />
          <Route path="/subjects" element={<AdminSubjectsPage />} />
          <Route path="/suspensions" element={<AdminSuspensionsPage />} />
          <Route path="/appeals" element={<AdminAppealsPage />} />
          <Route path="/payments" element={<AdminPaymentsPage />} />
          <Route path="/delivery" element={<AdminDeliveryPage />} />
          <Route path="/audit" element={<AdminAuditPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AdminLayout>
      <SupportWidget />
    </>
  );
}

export default function AdminApp() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <SupportProvider>
          <BrowserRouter basename="/admin">
            <AdminShell />
            <ToastViewport />
          </BrowserRouter>
        </SupportProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

// App: Admin-only portal. Registration is never offered here.

// End of AdminApp.jsx

// App Root: Coordinates admin session authentication and multi-page navigation.
