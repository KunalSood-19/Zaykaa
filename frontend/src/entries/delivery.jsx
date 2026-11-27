import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../shared/css/variables.css';
import '../../shared/css/base.css';
import '../../delivery/delivery.css';
import DeliveryApp from '../apps/delivery/DeliveryApp.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <DeliveryApp />
  </StrictMode>
);
