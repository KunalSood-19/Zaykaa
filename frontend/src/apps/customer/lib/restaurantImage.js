/**
 * @file restaurantImage.js
 * @description Fallback image resolution and cuisine-based placeholder matching.
 */
export function resolveRestaurantImage(restaurant) {
  if (restaurant?.bannerImage) return restaurant.bannerImage;
  const name = (restaurant?.name || '').toLowerCase();
  if (name.includes('khazana') || restaurant?.id === 'rest_005' || restaurant?.id === 'rest_001') {
    return '/images/khazana-palace.jpg';
  }
  if (name.includes('spice garden') || restaurant?.id === 'rest_006' || restaurant?.id === 'rest_003') {
    return '/images/spice-garden.jpg';
  }
  if (name.includes('biryani') || restaurant?.id === 'rest_007') {
    return '/images/biryani-house.jpg';
  }
  return '/images/khazana-palace.jpg';
}

// Media: Resolves restaurant banner visuals with automatic local fallback image assignment.
