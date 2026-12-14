# Northstar React storefront

Responsive React + Vite UI for the commerce demo.

## Features

- Customer registration and sign-in (JWT bearer token stored in browser local storage).
- Product catalogue, category filtering and text search.
- Add-to-cart and simulated checkout.
- Customer order history.
- Admin summary metrics and product price / inventory controls.

## Local setup

1. Start PostgreSQL and apply `database/schema.sql` and `database/seed.sql`.
2. Start the API from `backend/` using its environment configuration.
3. Copy `.env.example` to `.env` and set `VITE_API_BASE_URL` to the API origin.
4. Run:

   ```bash
   npm install
   npm run dev
   ```

Vite listens on port 5173. Build the static site with `npm run build`; output is written to `dist/`.

The frontend is a demo interface. The API checkout currently simulates payment and must not be used for real transactions.
