# AWS deployment runbook

This document describes the intended low-cost deployment. It does not create AWS resources automatically.

## Target layout

- Amazon EC2 Ubuntu: Node.js API managed by PM2; Nginx reverse proxy and static frontend.
- Amazon RDS for PostgreSQL: private database, reachable only from the EC2 security group.
- Amazon S3: future product image storage (the current UI accepts product image URLs already stored in PostgreSQL).
- Databricks Free Edition: calls the public HTTPS ETL endpoints using `x-etl-token`; it does not connect to RDS and does not use JDBC.

## 1. RDS

1. Create PostgreSQL RDS in the same AWS region as EC2.
2. Keep it private; do not enable public access.
3. Attach a security group rule allowing TCP 5432 only from the EC2 security group.
4. Connect from EC2 and apply `database/schema.sql`, then `database/seed.sql`.
5. Save the connection string securely. Set `DB_SSL=true` only after configuring the appropriate RDS CA trust chain; do not disable certificate validation in production.

## 2. EC2 API

1. Launch Ubuntu EC2 and allow inbound SSH only from your IP, plus HTTP/HTTPS from the internet.
2. Install Node.js 20+, Git, Nginx and PM2.
3. Clone this repository and enter `backend/`.
4. Install dependencies with `npm install --omit=dev`.
5. Create `.env` from `.env.example`. Set the RDS `DATABASE_URL`, a unique random `JWT_SECRET`, a separate random `ETL_API_TOKEN`, `DB_SSL`, `CORS_ORIGIN`, and `NODE_ENV=production`.
6. Start with PM2 and configure PM2 startup on reboot.
7. Put Nginx in front of the API and enable TLS with a certificate. Do not expose the Node port directly.

## 3. Frontend

1. In `frontend/`, set `VITE_API_BASE_URL` to the HTTPS API origin.
2. Run `npm install` and `npm run build`.
3. Serve the generated `dist/` directory through Nginx or upload it to an S3 static website / CloudFront setup.
4. Set backend `CORS_ORIGIN` to the exact frontend origin(s), comma-separated if necessary.

## 4. Databricks

1. Deploy the API behind HTTPS.
2. Create a Databricks secret scope and store the same ETL token under `etl-api-token`.
3. Set `API_BASE` in the notebook to the API origin.
4. Run the REST extraction starter. Use an overlap window, merge/deduplicate by each table's primary key, and persist the watermark only after the Delta write succeeds.

## Before production

- Add request schema validation and automated integration tests.
- Add checkout idempotency and order cancellation/refund workflows.
- Replace simulated payment with a compliant payment provider before accepting money.
- Add real shipping address capture, privacy/retention policies, audit logging and operational alerting.
- Implement and test S3 uploads with a least-privilege IAM role and presigned URLs.
- Rotate secrets; never commit `.env`, database passwords, JWT secrets or ETL tokens.
