# E-Commerce Data Engineering Platform

A demo e-commerce OLTP application designed to generate realistic orders, cart, payment, inventory, pricing and logistics data for an end-to-end data engineering project.

## Architecture

- **Frontend:** React + Vite customer storefront, authentication, shopping bag, order history and admin dashboard.
- **Backend:** Node.js + Express REST API.
- **OLTP database:** PostgreSQL locally and AWS RDS PostgreSQL when deployed.
- **Object storage:** Amazon S3 for product images (integration planned).
- **Analytics ingestion:** Databricks Free Edition calls authenticated HTTPS extraction APIs. **No JDBC and no direct RDS connectivity from Databricks.**
- **Lakehouse:** Delta Lake Bronze / Silver / Gold (Databricks implementation phase).
- **Future streaming:** Transactional outbox is included; a publisher/Kafka integration can be added later.

## Repository layout

- `database/schema.sql` — relational schema, constraints, indexes and updated_at triggers.
- `database/seed.sql` — sample categories, products and inventory.
- `frontend/` — responsive React + Vite storefront and admin dashboard.\n- `backend/` — Express API, authentication, business endpoints and ETL extraction routes.
- `databricks/api_incremental_extract.py` — starter notebook code for paginated API extraction.
- `docs/architecture.md` — architecture and incremental extraction design.

## Run locally

Requirements: Node.js 20+, PostgreSQL 15+.

### Start the frontend

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Set `VITE_API_BASE_URL` to the backend URL. Vite runs on port 5173 by default.

### Start the backend and database

1. Create a database named `commerce_db`.
2. Apply schema and sample data:

   ```bash
   psql -d commerce_db -f database/schema.sql
   psql -d commerce_db -f database/seed.sql
   ```

3. Configure backend environment:

   ```bash
   cd backend
   cp .env.example .env
   ```

   Set `DATABASE_URL`, a strong `JWT_SECRET`, and a separate strong `ETL_API_TOKEN`.

4. Install and start:

   ```bash
   npm install
   npm run dev
   ```

5. Check `GET http://localhost:4000/health`.

See [backend setup and API documentation](backend/README.md).

## API groups

- Auth: `/api/auth/register`, `/api/auth/login`, `/api/auth/me`
- Catalogue: `/api/products`, `/api/categories`
- Cart and orders: `/api/cart`, `/api/cart/items`, `/api/orders`
- Admin: `/api/admin/summary`, inventory, shipment and product price updates
- Databricks extraction: `/api/etl/:entity`

## Databricks extraction contract

Send the dedicated `x-etl-token` header. Extraction endpoints expose an allow-list of entities, use bounded pagination and support an `updated_since` watermark plus an opaque cursor. The user extraction projection excludes password hashes.

Store the token in a Databricks secret scope; do not hardcode it in notebooks. Use an overlap window, deduplicate/MERGE by primary key, and only advance the persisted watermark after the Delta write succeeds.

## Important limitations

The React storefront and initial admin controls are implemented. AWS deployment, S3 media upload, comprehensive automated tests, production-grade payment integration, and the full Databricks Bronze/Silver/Gold pipeline remain separate implementation/deployment tasks. Checkout is a simulation only; do not use it to accept real payments. Checkout payment is simulated and must not be used to accept real money.