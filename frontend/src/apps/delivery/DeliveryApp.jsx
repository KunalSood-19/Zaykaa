import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from '../../context/AuthContext.jsx';
import { ThemeProvider } from '../../context/ThemeContext.jsx';
import ToastViewport from '../../components/ToastViewport.jsx';
import SupportWidget, { SupportProvider } from '../../components/SupportWidget.jsx';
import { showToast } from '../../lib/toast.js';
import DeliveryLayout from './DeliveryLayout.jsx';
import { DeliveryWorkspaceProvider } from './DeliveryWorkspace.jsx';
import DeliveryAuthModal from './components/DeliveryAuthModal.jsx';
import { authTabFromUrl } from '../../lib/authDeepLink.js';
import DeliveryOverviewPage from './pages/DeliveryOverviewPage.jsx';
import DeliveryAvailablePage from './pages/DeliveryAvailablePage.jsx';
import DeliveryActivePage from './pages/DeliveryActivePage.jsx';
import DeliveryHistoryPage from './pages/DeliveryHistoryPage.jsx';
import DeliveryProfilePage from './pages/DeliveryProfilePage.jsx';

function DeliveryShell() {
  const { isAuthenticated, role, logout } = useAuth();
  const authorized = isAuthenticated && role === 'delivery';

  useEffect(() => {
    if (isAuthenticated && role && role !== 'delivery') {
      showToast('Your account role is not authorized for the delivery portal', 'error');
      logout();
    }
  }, [isAuthenticated, role, logout]);

  return (
    <DeliveryWorkspaceProvider>
      <DeliveryLayout>
        <Routes>
          <Route path="/" element={<DeliveryOverviewPage />} />
          <Route path="/available" element={<DeliveryAvailablePage />} />
          <Route path="/active" element={<DeliveryActivePage />} />
          <Route path="/history" element={<DeliveryHistoryPage />} />
          <Route path="/profile" element={<DeliveryProfilePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </DeliveryLayout>
      <DeliveryAuthModal open={!authorized} initialTab={authTabFromUrl() || 'login'} />
      <SupportWidget />
    </DeliveryWorkspaceProvider>
  );
}

export default function DeliveryApp() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <SupportProvider>
          <BrowserRouter basename="/delivery">
            <DeliveryShell />
            <ToastViewport />
          </BrowserRouter>
        </SupportProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

// End of DeliveryApp.jsx
