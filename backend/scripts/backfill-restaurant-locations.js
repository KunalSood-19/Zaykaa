// Backfills approximate coordinates for seeded demo restaurants.
//
// The seeded Bengaluru restaurants were imported before the delivery map and
// GPS-based ETA existed, so their documents have no `location`. Without
// coordinates the customer map can only draw the courier and the drop-off, and
// every ETA is labelled as a city-level estimate.
//
// This script only fills restaurants that have no location yet. It never
// overwrites a coordinate an owner shared from their profile.
//
// Usage:
//   node scripts/backfill-restaurant-locations.js --dry-run
//   node scripts/backfill-restaurant-locations.js
import 'dotenv/config';
import store from '../src/utils/mongoStore.js';

// Approximate neighbourhood centroids for the pincodes used by the seed data.
// Good enough for a demo trip estimate; owners can replace them with their real
// pin from Restaurant Profile → Kitchen Location.
const PINCODE_COORDINATES = {
  560001: { latitude: 12.9757, longitude: 77.6055, area: 'MG Road' },
  560004: { latitude: 12.9422, longitude: 77.5738, area: 'Basavanagudi' },
  560034: { latitude: 12.9352, longitude: 77.6245, area: 'Koramangala' },
  560038: { latitude: 12.9719, longitude: 77.6412, area: 'Indiranagar' },
  560095: { latitude: 12.9345, longitude: 77.6266, area: 'Koramangala 5th Block' },
};

const dryRun = process.argv.includes('--dry-run');

async function main() {
  await store.connect();
  const restaurants = await store.findAll('restaurants');
  let updated = 0;
  let skipped = 0;

  for (const restaurant of restaurants) {
    if (restaurant.location) {
      skipped += 1;
      continue;
    }

    const pincode = String(restaurant.address?.pincode || '').trim();
    const coordinates = PINCODE_COORDINATES[pincode];
    if (!coordinates) {
      console.log(`skip   ${restaurant.id} ${restaurant.name} — no coordinate for ${pincode || 'unknown pincode'}`);
      skipped += 1;
      continue;
    }

    const location = { latitude: coordinates.latitude, longitude: coordinates.longitude };
    console.log(
      `${dryRun ? 'would set' : 'set     '} ${restaurant.id} ${restaurant.name} — ${coordinates.area} (${pincode}) → ${location.latitude}, ${location.longitude}`
    );

    if (!dryRun) {
      await store.update('restaurants', restaurant.id, { location });
    }
    updated += 1;
  }

  console.log(`\n${dryRun ? 'Would update' : 'Updated'} ${updated} restaurant(s); ${skipped} left untouched.`);
  await store.close();
}

main().catch(async (err) => {
  console.error(err.message);
  await store.close();
  process.exit(1);
});
