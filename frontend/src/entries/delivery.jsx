import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/variables.css';
import '../styles/base.css';
import '../styles/common.css';
import '../styles/delivery.css';
import '../styles/support.css';
import DeliveryApp from '../apps/delivery/DeliveryApp.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <DeliveryApp />
  </StrictMode>
);

// End of delivery.jsx
