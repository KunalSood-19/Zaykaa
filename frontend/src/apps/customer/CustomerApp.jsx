import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../../context/AuthContext.jsx';
import { CartProvider } from '../../context/CartContext.jsx';
import { ThemeProvider } from '../../context/ThemeContext.jsx';
import ToastViewport from '../../components/ToastViewport.jsx';
import SupportWidget, { SupportProvider } from '../../components/SupportWidget.jsx';
import CustomerLayout from './CustomerLayout.jsx';
import { CustomerUIProvider } from './CustomerUI.jsx';
import HomePage from './pages/HomePage.jsx';
import OrdersPage from './pages/OrdersPage.jsx';
import PaymentCallbackPage from './pages/PaymentCallbackPage.jsx';
import FavouritesPage from './pages/FavouritesPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import WalletPage from './pages/WalletPage.jsx';
import RescuePage from './pages/RescuePage.jsx';

function CustomerRoutes() {
  return (
    <CustomerLayout>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/browse" element={<HomePage />} />
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/payment-callback" element={<PaymentCallbackPage />} />
        <Route path="/favourites" element={<FavouritesPage />} />
        <Route path="/wallet" element={<WalletPage />} />
        <Route path="/rescue" element={<RescuePage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </CustomerLayout>
  );
}

export default function CustomerApp() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <SupportProvider>
          <CartProvider>
            <BrowserRouter basename="/customer">
              <CustomerUIProvider>
                <CustomerRoutes />
                <SupportWidget />
                <ToastViewport />
              </CustomerUIProvider>
            </BrowserRouter>
          </CartProvider>
        </SupportProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

// End of CustomerApp.jsx
