# Backend API

## Requirements
- Node.js 20+
- PostgreSQL 15+
- npm

## Local setup
1. Create a database: `createdb commerce_db`.
2. Apply schema: `psql -d commerce_db -f ../database/schema.sql`.
3. Copy `.env.example` to `.env` and set strong, unique secrets.
4. Install and run:

```bash
npm install
npm run dev
```

API runs at `http://localhost:4000`; health check: `GET /health`.

## Main endpoints
- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET /api/products`, `GET /api/categories`
- `GET /api/cart`, `POST /api/cart/items`
- `POST /api/orders`, `GET /api/orders`, `GET /api/orders/:id`
- Admin: `GET /api/admin/summary`, `GET /api/admin/orders`, `GET /api/admin/shipments`, `PATCH /api/admin/inventory/:productId`, `PATCH /api/admin/shipments/:id`, `PATCH /api/admin/products/:id/price`
- ETL: `GET /api/etl/:entity`

## ETL extraction contract
Send `x-etl-token: <ETL_API_TOKEN>`. Supported entities:
`users,categories,products,inventory,carts,cart_items,orders,order_items,payments,shipments,shipment_events,price_history,event_outbox`.

Example:
```http
GET /api/etl/orders?updated_since=2026-01-01T00:00:00Z&limit=500
x-etl-token: <ETL_API_TOKEN>
```

For subsequent pages, pass `next_cursor` back as `cursor`. The API returns at most 1,000 rows per page. Persist the extraction watermark only after the Databricks write/merge succeeds. Use a small overlap window and deduplicate/merge by primary key to handle retries and timestamp ties.

The `users` extraction projection deliberately excludes password hashes. Keep the ETL token in Databricks secrets, never in a notebook literal.

## Security and production notes
- Create the first admin by controlled SQL after registering a user: `UPDATE users SET role='admin' WHERE email='...';`
- The checkout payment is simulated. Integrate a real payment provider before accepting money.
- Configure RDS in private subnets; allow PostgreSQL ingress only from the EC2 security group and any explicitly approved extraction path. Databricks Free should call the HTTPS API, not RDS.
- Use TLS at the reverse proxy, strong secrets, backups, and restricted IAM roles.
- This is a learning/demo foundation; add automated tests, idempotency keys, address capture, refunds, and robust checkout retries before production use.
