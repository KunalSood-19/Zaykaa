import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../shared/css/variables.css';
import '../../shared/css/base.css';
import '../../restaurant/restaurant.css';
import RestaurantApp from '../apps/restaurant/RestaurantApp.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <RestaurantApp />
  </StrictMode>
);
