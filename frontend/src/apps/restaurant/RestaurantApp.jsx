import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from '../../context/AuthContext.jsx';
import { ThemeProvider } from '../../context/ThemeContext.jsx';
import ToastViewport from '../../components/ToastViewport.jsx';
import SupportWidget, { SupportProvider } from '../../components/SupportWidget.jsx';
import { showToast } from '../../lib/toast.js';
import RestaurantLayout from './RestaurantLayout.jsx';
import { RestaurantWorkspaceProvider } from './RestaurantWorkspace.jsx';
import RestaurantAuthModal from './components/RestaurantAuthModal.jsx';
import { authTabFromUrl } from '../../lib/authDeepLink.js';
import RestaurantOverviewPage from './pages/RestaurantOverviewPage.jsx';
import RestaurantOrdersPage from './pages/RestaurantOrdersPage.jsx';
import RestaurantMenuPage from './pages/RestaurantMenuPage.jsx';
import RestaurantReviewsPage from './pages/RestaurantReviewsPage.jsx';
import RestaurantProfilePage from './pages/RestaurantProfilePage.jsx';
import RestaurantRescuePage from './pages/RestaurantRescuePage.jsx';

function RestaurantShell() {
  const { isAuthenticated, role, logout } = useAuth();
  const authorized = isAuthenticated && role === 'restaurant';

  useEffect(() => {
    if (isAuthenticated && role && role !== 'restaurant') {
      showToast('Your account role is not authorized for the restaurant portal', 'error');
      logout();
    }
  }, [isAuthenticated, role, logout]);

  return (
    <RestaurantWorkspaceProvider>
      <RestaurantLayout>
        <Routes>
          <Route path="/" element={<RestaurantOverviewPage />} />
          <Route path="/orders" element={<RestaurantOrdersPage />} />
          <Route path="/menu" element={<RestaurantMenuPage />} />
          <Route path="/reviews" element={<RestaurantReviewsPage />} />
          <Route path="/rescue" element={<RestaurantRescuePage />} />
          <Route path="/profile" element={<RestaurantProfilePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </RestaurantLayout>
      <RestaurantAuthModal open={!authorized} initialTab={authTabFromUrl() || 'login'} />
      <SupportWidget />
    </RestaurantWorkspaceProvider>
  );
}

export default function RestaurantApp() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <SupportProvider>
          <BrowserRouter basename="/restaurant">
            <RestaurantShell />
            <ToastViewport />
          </BrowserRouter>
        </SupportProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

// End of RestaurantApp.jsx
