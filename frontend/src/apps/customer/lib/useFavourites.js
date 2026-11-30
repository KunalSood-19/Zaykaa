/**
 * @file useFavourites.js
 * @description React hook for managing customer favorite restaurant bookmarks in localStorage.
 */
import { useState } from 'react';

const KEY = 'zaykaa_favourites';

function read() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function useFavourites() {
  const [favourites, setFavourites] = useState(read);

  const persist = (next) => {
    setFavourites(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // storage can be unavailable
    }
  };

  return {
    favourites,
    isFavourite: (id) => favourites.includes(id),
    toggle(id) {
      const next = favourites.includes(id)
        ? favourites.filter((row) => row !== id)
        : [...favourites, id];
      persist(next);
      return next.includes(id);
    },
  };
}

// Hook: Manages customer favorite restaurants with synchronous local persistence.
