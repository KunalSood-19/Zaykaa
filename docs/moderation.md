# Trust, Complaints, Suspensions & Appeals

Zaykaa moderation is evidence-first. A low rating alone never suspends anyone. Every
restriction is an explicit admin decision with a written reason, a duration, the
admin's identity, a snapshot of the evidence and an append-only audit trail. Every
suspended account keeps a live appeal path.

## Admin access

There is **no public admin registration**. The public `POST /api/auth/register`
endpoint only accepts `customer`, `restaurant` and `delivery`. Admin accounts are
provisioned from a trusted shell:

```bash
cd backend
npm run admin:create -- --email=ops@example.com --password='a-strong-password' --name='Ops Lead'
```

Every `/api/admin/*` route is guarded at the router level by
`authenticateToken` + `authorizeRoles('admin')`, so authorization is checked on
every request, not only in the UI. Provisioning is itself written to the audit log.

## Complaints

Complaints are tied to a real order and can only be filed by a participant:

| Complainant | May complain about |
| :--- | :--- |
| Customer | Restaurant, delivery partner |
| Restaurant | Customer |
| Delivery partner | Customer, restaurant |

Rules enforced by `complaint.service.js`:

- The caller must be the customer, restaurant owner or assigned courier on the order.
- The subject must actually exist on the order.
- Self-complaints are rejected.
- The same open complaint category against the same subject cannot be filed twice.
- A complaint records the order status, whether the order was delivered, and a
  history of every status change.
- Closing a complaint (`resolved` / `rejected`) requires a resolution note and is
  irreversible. There is no delete route.

## Suspension policy

A suspension is created only by `POST /api/admin/suspensions` with:

- `subjectType`: `customer`, `restaurant` or `delivery`
- `subjectId`
- `reason` (10–500 characters, shown to the account)
- `durationDays` (1–365)
- optional internal `notes`

Before the record is written, the service resolves the owning user, refuses a second
active suspension, and snapshots the current evidence — ratings, complaint counts,
performance and the capture time — into the suspension. Later evidence changes do
not rewrite that history.

`GET /api/admin/dossier/:subjectType/:subjectId` returns the evidence an admin must
review: blended and verified ratings, complaint totals by category, order performance,
revenue, suspension history and an advisory risk band. The dossier always returns
`automaticAction: false` and `requiresAdminReview: true`.

The account's `suspension` field is updated so the middleware can enforce the block
on every authenticated endpoint. Suspended accounts may still use:

- `GET /api/auth/me`
- `/api/appeals/*`
- `/api/complaints/*`

Everything else returns `403 ACCOUNT_SUSPENDED` with the reason, end time and appeal
path.

## Appeals

- A suspended account may file exactly one appeal per suspension.
- The appeal message must be at least 20 characters.
- `GET /api/admin/appeals` lists appeals for review.
- `POST /api/admin/appeals/:appealId/decision` accepts `upheld` or `overturned` plus a
  reason.
- Overturning an appeal lifts the suspension immediately and restores access.
- Appeals cannot be decided twice.

## Audit trail

`audit_logs` is append-only. The repository exposes `append` and read methods but no
update or delete. Recorded actions include:

- `suspension.created`
- `suspension.lifted`
- `appeal.submitted`
- `appeal.upheld`
- `appeal.overturned`
- `complaint.status_changed`
- `admin.provisioned`

Each entry stores the actor id, name and role, the target type and id, a reason,
metadata (including the evidence snapshot for suspensions) and a timestamp.
`GET /api/admin/audit-logs` supports filtering by target, action and pagination.

## Admin console

The React admin portal is a fourth Vite entry served at `/admin`:

- **Trust Overview** — live counters and recent administrative actions.
- **Complaint Queue** — filter, open and resolve complaints with a written note.
- **Accounts & Dossiers** — evidence panels and the suspension form.
- **Suspensions** — register of every suspension with reason, duration and issuer.
- **Appeals** — uphold or overturn, with immediate effect.
- **Audit History** — immutable timeline with metadata.

`npm run test:admin:memory` drives the console end to end: sign-in, complaint
resolution, dossier review, suspension, appeal overturn and audit verification.

<!-- Reference: Documents suspension workflows, appeals lifecycle, and audit trail guarantees -->
