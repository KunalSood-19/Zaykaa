import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/variables.css';
import '../styles/base.css';
import '../styles/common.css';
import '../styles/restaurant.css';
import '../styles/support.css';
import RestaurantApp from '../apps/restaurant/RestaurantApp.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <RestaurantApp />
  </StrictMode>
);

// End of restaurant.jsx
