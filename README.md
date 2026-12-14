# E-Commerce Data Engineering Platform

A full-stack demo commerce application designed as an OLTP source for incremental API-based ingestion into Databricks Free Edition.

## Architecture
- React customer and admin application (frontend scaffold planned)
- Node.js + Express REST API
- PostgreSQL on AWS RDS
- Product media on Amazon S3 (planned integration)
- Databricks extracts data through authenticated, paginated REST APIs; no JDBC or direct database connectivity
- Delta Lake medallion architecture: Bronze, Silver, Gold

## Repository status
Backend foundation and PostgreSQL schema are being built first. Payment processing is simulated; do not use real payment credentials.

## Local development
See `backend/README.md` for setup instructions. Never commit `.env`, database passwords, JWT secrets, or ETL tokens.