import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/variables.css';
import '../styles/base.css';
import '../styles/common.css';
// Reuse the partner workspace shell (sidebar, header, page-view, empty-state)
// so the internal console matches the rest of the platform.
import '../styles/restaurant.css';
import '../styles/admin.css';
import '../styles/support.css';
import AdminApp from '../apps/admin/AdminApp.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AdminApp />
  </StrictMode>
);

// End of admin.jsx
