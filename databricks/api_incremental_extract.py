# Databricks notebook source
# Incremental extraction from the application REST API.
# No JDBC, direct RDS access, or database credentials are used.

import requests
from datetime import datetime, timezone, timedelta
from pyspark.sql import functions as F

API_BASE = "https://YOUR_API_DOMAIN/api"
ETL_TOKEN = dbutils.secrets.get(scope="ecommerce-secrets", key="etl-api-token")

ENTITY = "orders"  # Repeat for each allow-listed entity.
PAGE_SIZE = 500
OVERLAP_MINUTES = 2

# For the first run, start from an explicit UTC timestamp.
# In production, load this from a Delta control/watermark table.
last_watermark = "1970-01-01T00:00:00Z"
since = (datetime.fromisoformat(last_watermark.replace("Z", "+00:00"))
         - timedelta(minutes=OVERLAP_MINUTES)).isoformat()

headers = {"x-etl-token": ETL_TOKEN}
params = {"updated_since": since, "limit": PAGE_SIZE}
records = []
cursor = None

while True:
    if cursor:
        params = {"limit": PAGE_SIZE, "cursor": cursor}
    response = requests.get(
        f"{API_BASE}/etl/{ENTITY}",
        headers=headers,
        params=params,
        timeout=60
    )
    response.raise_for_status()
    payload = response.json()
    records.extend(payload["data"])
    cursor = payload.get("next_cursor")
    if not cursor:
        break

if records:
    df = spark.createDataFrame(records)
    (df.write
       .format("delta")
       .mode("append")
       .saveAsTable(f"bronze_ecommerce.{ENTITY}_raw"))

    # Advance the watermark only after the Bronze write succeeds.
    # Production implementation should MERGE/deduplicate by primary key
    # before updating the control table.
    max_updated = max(str(row["updated_at"]) for row in records if row.get("updated_at"))
    print(f"Extracted {len(records)} records; candidate watermark={max_updated}")
else:
    print("No new or updated records.")
