import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/variables.css';
import '../styles/common.css';
import '../styles/customer.css';
import '../styles/support.css';
import CustomerApp from '../apps/customer/CustomerApp.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <CustomerApp />
  </StrictMode>
);

// End of customer.jsx
