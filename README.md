<!-- Zaykaa Multi-Role Food Ordering Platform -->
# zaykaa.

> **Cravings, Delivered.**  
> *A modern three-sided food delivery and live order tracking marketplace.*

---

## 1. Project Overview

**Zaykaa** is a full-stack, three-sided food delivery platform inspired by services such as Swiggy and Zomato. The platform orchestrates the complete food delivery lifecycle by connecting three distinct user groups within a single cohesive system:

- **Customer Portal:** Restaurant discovery, menu browsing, cart management, checkout, order placement, and live order tracking.
- **Restaurant Portal:** Restaurant profile management, real-time menu item CRUD operations, inventory availability toggling, and incoming order fulfillment.
- **Delivery Partner Portal:** Order dispatch acceptance, route details, pickup confirmations, transit status updates, and delivery completion.

---

## 2. Technology Stack

### Current Phase (CE-1)
- **Backend:** Node.js (v24+), Express.js (v5+), ES Modules (`"type": "module"`), MongoDB Atlas (native Node.js driver, transactions), dotenv
- **Frontend:** React 19, React Router 7, Vite, plain JavaScript, reused portal stylesheets, Fetch API
- **Architecture:** Modular Monolithic architecture with 4-tier layer pattern (Routes -> Controllers -> Services -> Repositories), plus three independent React entry points
- **Tooling:** npm, nodemon, Git

### Planned Future Phases
- **Final Evaluation:** Socket.io real-time websockets, Leaflet/Mapbox live delivery tracking, geospatial discovery, payment gateway

---

## 3. Team Responsibilities:

| Role | Developer | Key Domains & Deliverables |
| :--- | :--- | :--- |
| **Member 1 (M1)** | Customer & Ordering Lead | Customer portal UI, restaurant & menu browsing, customer cart & checkout, customer profile APIs, order creation endpoint (`POST /api/orders`), order history view. |
| **Member 2 (M2)** | Restaurant & Delivery Lead | Restaurant dashboard UI, menu management CRUD APIs, incoming order queue, order status transitions (`PATCH /api/orders/:id/status`), delivery partner dashboard & APIs. |
| **Shared** | M1 & M2 | Core Express architecture, authentication (JWT/RBAC), canonical order state machine, integration testing, API contracts, deployment. |

For detailed breakdown and collaboration protocols, refer to [`docs/team-responsibilities.md`](file:///Users/tarshitgupta/Coding%20&%20Projects/Projects/Zaykaa/docs/team-responsibilities.md).

---

## 4. Project Directory Structure

```text
zaykaa/
├── frontend/
│   ├── src/
│   │   ├── apps/            # Customer, restaurant and delivery React portals
│   │   ├── components/      # Shared React components
│   │   ├── context/         # Auth, cart and theme providers
│   │   ├── entries/         # One Vite entry point per portal
│   │   ├── lib/             # API client, session, formatting, toasts
│   │   └── styles/          # Ported portal stylesheets
│   ├── assets/              # Static media assets copied into the build
│   ├── customer.html        # Customer portal entry
│   ├── restaurant.html      # Restaurant portal entry
│   ├── delivery.html        # Delivery portal entry
│   └── vite.config.js       # Multi-entry build and development proxy
│
├── backend/
│   ├── src/
│   │   ├── modules/         # Feature domain modules (Routes, Controllers, Services, Repos)
│   │   │   ├── auth/
│   │   │   ├── customers/
│   │   │   ├── restaurants/
│   │   │   ├── menus/
│   │   │   ├── orders/      # Shared order core
│   │   │   └── delivery/
│   │   ├── middleware/      # Auth, error handling, validation middleware
│   │   ├── config/          # Environment and application constants
│   │   ├── utils/           # Helper functions and formatters
│   │   ├── app.js           # Express app, API routes, React build hosting
│   │   └── server.js        # Server listener and graceful shutdown
│   ├── scripts/             # Journey, claim-contention and data audit checks
│   ├── package.json         # Backend dependencies and scripts
│   └── .env.example         # Environment configuration template
│
├── docs/
│   ├── architecture.md      # Architectural design & migration strategy
│   ├── api-contracts.md     # REST endpoint specs & canonical order schema
│   └── team-responsibilities.md # M1/M2 division & Git workflow
│
├── .gitignore
└── README.md
```

---

## 5. Getting Started

### Prerequisites
- **Node.js:** v20.0.0 or higher (v24+ recommended)
- **npm:** v10.0.0 or higher

### Installation

1. Install backend dependencies:
   ```bash
   cd backend
   npm install
   ```

2. Install frontend dependencies:
   ```bash
   cd ../frontend
   npm install
   ```

3. Create the local environment file:
   ```bash
   cd ../backend
   cp -n .env.example .env
   ```

Set `MONGODB_URI`, `MONGODB_DB_NAME`, and a private `JWT_SECRET` in `backend/.env`. Use a replica set (Atlas is supported); the server verifies connectivity and indexes before listening. For a one-time legacy import, run `npm run migrate:json -- /absolute/path/to/backup` against an empty database. This checks every migrated record. Do not rerun it to seed an existing database.

### Running the Application

- **Build the React portals:**
  ```bash
  cd frontend
  npm run build
  ```
  Vite writes `frontend/dist`, which Express serves.

- **Production Mode:**
  ```bash
  cd backend
  npm start
  ```
  Runs `node src/server.js` on port `3000` (or the port defined in `.env`).

- **Development Mode (Hot Reloading):**
  ```bash
  cd backend
  npm run dev
  ```
  Runs `nodemon src/server.js`. In a second terminal:
  ```bash
  cd frontend
  npm run dev
  ```
  Vite serves the portals on port `5173` and proxies `/api` to `http://127.0.0.1:3000`.

- **Offline development database:**
  ```bash
  cd backend
  npm run dev:memory
  ```
  Starts a temporary in-memory MongoDB replica set for local UI work when Atlas is unavailable.

### Verification Endpoints

Once the server is running:
- **Customer Portal:** [http://localhost:3000/customer](http://localhost:3000/customer)
- **Restaurant Portal:** [http://localhost:3000/restaurant](http://localhost:3000/restaurant)
- **Delivery Portal:** [http://localhost:3000/delivery](http://localhost:3000/delivery)
- **API Health Check:** [http://localhost:3000/api/health](http://localhost:3000/api/health)

### Deployment

The whole platform (Express API + all three React portals) deploys as a single
free Render Web Service backed by MongoDB Atlas M0, with no card or
subscription. Step-by-step instructions, environment variables, and the
keep-alive setup are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## 6. Current Implementation Status (Prompt 1.0)

- [x] Initialized modular monolithic project directory structure.
- [x] Configured backend with Node.js ES Modules (`"type": "module"`).
- [x] Implemented Express application with JSON parsing and static frontend serving.
- [x] Implemented verified health check endpoint (`GET /api/health`).
- [x] Configured API 404 handler and centralized error middleware.
- [x] Created setup verification placeholder landing page.
- [x] Authored comprehensive architecture, API contract, and team responsibility documentation.

---

## 7. Development Roadmap

- **Prompt 1.1:** Authentication & Authorization System (JWT, Role-based middleware for Customer, Restaurant, Delivery Partner).
- **Prompt 1.2:** Restaurant & Menu Management Module (M2).
- **Prompt 1.3:** Customer Portal & Restaurant Browsing (M1).
- **Prompt 1.4:** Shared Order Processing Lifecycle (M1 & M2).
- **Prompt 1.5:** Delivery Partner Workflow (M2).
- **CE-2 Milestone:** React.js frontend migration.
- **Final Evaluation:** Real-time Socket.io updates, live map tracking, and deployment.
### Verify the three-portal journey

With Google Chrome installed, run `cd backend && npm ci && npm run test:journey`.
The test starts its own server on an ephemeral loopback port, uses a uniquely named temporary
MongoDB database (the test account must be allowed to create and drop that database), and opens separate Chrome contexts for the restaurant, courier, and
customer. It leaves the normal demo database untouched.

| Portal | Actions verified through the UI |
| --- | --- |
| Restaurant | Register, onboard, create a dish, receive the incoming order by polling, accept, prepare, mark ready |
| Customer | Register, discover the new kitchen, add a dish, check out, open tracking, see status changes through delivery |
| Delivery | Register, onboard, go online, discover and claim the order, pick up, depart, confirm handover |

The test also reads the final MongoDB records to verify a single delivered order,
the total in paise, and the courier's completed count and released assignment.
It covers the successful desktop journey; it is not a production load test or
a mobile-device compatibility certification.

### Verify courier claim contention

Run `cd backend && npm run test:claims`. It creates a throwaway MongoDB
database and races two couriers for one order, then one courier for two orders.
It asserts that exactly one claim commits each time, the winner is persisted,
and the losing courier or order is left untouched. The throwaway database is
dropped afterward; the demo database is never modified.

<!-- Zaykaa Food Delivery Platform - Comprehensive Documentation & Production Reference -->
