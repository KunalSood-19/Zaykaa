import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../shared/css/variables.css';
import '../../customer/css/customer.css';
import CustomerApp from '../apps/customer/CustomerApp.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <CustomerApp />
  </StrictMode>
);
