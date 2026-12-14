# Architecture

## OLTP application
React (planned) -> Express REST API -> PostgreSQL on AWS RDS. Product media can be stored in S3. Customer and admin interfaces use the same backend with role-based authorization.

## Databricks Free ingestion
Databricks calls the backend's HTTPS extraction endpoints with a dedicated ETL token. The backend performs bounded, paginated PostgreSQL reads and returns JSON. Databricks writes raw responses to Bronze Delta, validates/deduplicates into Silver, and aggregates into Gold. No JDBC, direct RDS connection, or database credentials are required in Databricks.

## Incremental extraction
Every mutable table has an `updated_at` column and index. The API supports an initial `updated_since` timestamp and an opaque page cursor ordered by `(updated_at,id)`. The client should use an overlap window, persist watermarks only after successful Delta MERGE, and make writes idempotent.

## Future streaming
Business transactions write an event to `event_outbox` in the same PostgreSQL transaction. A separate publisher can later publish outbox records to Kafka. This keeps the OLTP commit atomic and avoids dual-write loss.
