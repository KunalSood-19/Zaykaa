# Data Integrity Notes

The audit now reads the configured **MongoDB** database. References below to
JSON files and file rollback describe the pre-migration implementation and
original seed corrections. For current storage semantics, see
[the storage contract](storage-contract.md). Perform future ownership changes
on both MongoDB documents together in a transaction.

Run the read-only audit at any time:

```bash
cd backend
npm run audit:data
```

The audit never mutates data. It exits non-zero only for hard referential
errors (for example an order pointing at a delivery partner that does not
exist). Ownerless demo restaurants are reported as warnings.

## Account ↔ profile linkage

| Link | Source of truth | Back-reference |
| --- | --- | --- |
| Restaurant owner | `restaurants[].ownerId` | `users[].restaurantId` |
| Delivery partner | `delivery_partners[].userId` | `users[].partnerId` |
| Customer | `users[].id` (same ID as the customer profile) | n/a |

Restaurant and delivery profile creation is now atomic across both
collections when they share the same `JsonStore`. If the second write fails,
the first write is rolled back; if rollback itself fails the API returns
`ROLLBACK_FAILED` with the affected profile ID instead of reporting success.

## Seeded data corrections

### `ord_102938475`

The seeded order was in status `Placed` but referenced `deliveryPartnerId:
"deliv_402"`, a partner ID that never existed. A `Placed` order also cannot be
claimed by a courier before the restaurant accepts it. The assignment was
changed to `null`; the order, items and pricing are otherwise untouched.

### Six ownerless restaurants (`rest_002` … `rest_007`)

These are demo/seed restaurants with no owner account. Ownership was **not**
invented. They are explicitly marked `"unmanaged": true` in
`backend/data/restaurants.json` and reported as warnings by the audit:

- they remain visible in customer discovery;
- they are read-only from the restaurant portal because there is no owner to
  authenticate as;
- an ownerless restaurant cannot process incoming orders until an operator
  deliberately assigns a real owner account.

To make one manageable later, create a real `restaurant`-role user and set
both sides of the link together (never one side only):

```json
// restaurants.json
{ "id": "rest_002", "ownerId": "<real-user-id>", ... }

// users.json
{ "id": "<real-user-id>", "role": "restaurant", "restaurantId": "rest_002", ... }
```

Then remove the `unmanaged` flag and re-run `npm run audit:data`.

## Seed account naming

`rest_user_01` is the owner of `rest_001` ("Spice Symphony"), so its display
name was aligned to "Spice Symphony Admin". The login email
(`punjabgrill@restaurant.com`) is unchanged for demo continuity.
