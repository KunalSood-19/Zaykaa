# Verified Ratings & Reviews

Zaykaa ratings are tied to real delivered orders. There is no free-form review box
that anyone can post to, and no endpoint that deletes a review or a reply.

## Who can rate what

| Reviewer | Subject | Visibility |
| :--- | :--- | :--- |
| Customer | Restaurant | Public, shown on the restaurant page |
| Customer | Delivery partner | Internal, used for courier quality and shown anonymously to the courier |
| Restaurant | Customer | Private, admin/trust only |
| Delivery partner | Customer | Private, admin/trust only |

A participant may leave **one review per subject per order**. A customer can rate
the restaurant and the courier separately, but never the same subject twice. The
uniqueness check runs inside the storage write lock, so two simultaneous
submissions cannot both succeed.

## Rules enforced by the backend

- **Delivered orders only.** `POST /api/reviews` refuses any order whose status is
  not `Delivered`.
- **Participants only.** The reviewer must be the customer who placed the order,
  the owner of the restaurant, or the courier assigned to it. Everyone else gets
  `403 FORBIDDEN`.
- **Verified flag.** Every stored review has `verified: true`; there is no path to
  create an unverified review.
- **Edit window.** Reviews can be corrected for 48 hours. Every edit appends the
  previous rating, comment and tags to `editHistory`; nothing is overwritten
  silently.
- **No deletion.** The router exposes no `DELETE` route and the frontend exposes no
  delete action.
- **One public reply.** The restaurant owner may reply once to a review about
  their restaurant, within 30 days. Replies are permanent.
- **Fake-review checks.** Comments reject links, email addresses, phone numbers
  and character spam. Tags are restricted to a fixed vocabulary.
- **Retaliation prevention.** Feedback about customers is private. A courier can
  see the content of feedback about themselves but never who wrote it, so a low
  rating cannot be traced back to a customer for revenge.

## Rating aggregates

Restaurant ratings are recomputed after every rating change from published public
reviews. Existing rating history is captured once as `ratingBaseline` and blended
with verified reviews, so seed or imported ratings are never lost:

```
rating = (baseline.rating * baseline.ratingCount + sum(verified ratings))
         / (baseline.ratingCount + verified count)
```

The raw verified figures are also stored as `verifiedRating` and
`verifiedRatingCount`. Courier aggregates follow the same pattern from internal
reviews. Customer trust ratings come from private feedback and are never public.

## Endpoints

| Method | Path | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/reviews/restaurant/:restaurantId` | Public | Paginated public reviews with summary |
| `GET` | `/api/reviews/eligibility/:orderId` | Participant | What the caller may still rate |
| `GET` | `/api/reviews/order/:orderId` | Participant | Reviews on an order the caller may see |
| `GET` | `/api/reviews/me` | Authenticated | Reviews written by the caller |
| `POST` | `/api/reviews` | Participant | Create a verified review |
| `PATCH` | `/api/reviews/:id` | Author | Edit inside the 48-hour window |
| `POST` | `/api/reviews/:id/reply` | Restaurant owner | Add the single public reply |

## UI surfaces

- Customer order list and order details: **Rate** action on delivered orders.
- Customer review modal: star rating, comment, fixed tags, edit state and reply.
- Restaurant detail modal: verified reviews and restaurant replies.
- Restaurant portal: **Guest Reviews** inbox with rating summary, sorting and
  one-time public replies.

<!-- Reference: Outlines verified order review rules and aggregate rating calculations -->
