import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/variables.css';
import '../styles/common.css';
import '../styles/landing.css';
import LandingApp from '../apps/landing/LandingApp.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <LandingApp />
  </StrictMode>
);

// End of landing.jsx
