# StockWise frontend

React, TypeScript, and Vite provide the client application. Tailwind CSS supplies the styling system, React Router manages navigation, Lucide provides interface icons, and Recharts renders the dashboard charts.

## Development

From the repository root, run the API and the frontend in separate terminals.

```sh
npm --prefix server run dev
npm --prefix client run dev
```

Start PostgreSQL, configure the root `.env` with a valid JWT secret, and create an Admin using the [Admin authentication guide](../README.md#admin-authentication). Open [StockWise](http://127.0.0.1:5173/). The frontend proxies `/api` requests to `http://127.0.0.1:4000` and checks `GET /api/health` to display the connection status. Start the backend using its normal local configuration. If the API listens on another port, set `STOCKWISE_API_TARGET` in the frontend terminal to its URL before starting Vite.

| Route | Purpose |
| --- | --- |
| `/login` | Sign in with an active account |
| `/` | Sales analytics, date-range filtering, current inventory, top products, and low-stock preview |
| `/products` | Product catalog, category filtering, pagination, creation, editing and archiving |
| `/categories` | Category creation, editing and deletion |
| `/inventory` | Inventory balances, stock status, stock in and stock out |
| `/inventory/:productId/movements` | Paginated stock movement history |
| `/sales` | Record multi-product sales and browse paginated sales history |
| `/sales/:saleId` | Transaction items and recorded monetary totals |
| `/forecasting` | Product-level seven-day forecasts, recent actual demand and reorder recommendations |
| `/users` | Admin account management, including profile, role and status changes |
| `/change-password` | Change the current account password |

The sidebar and dashboard use the same [role permissions](../docs/role-based-access-control.md). Admins and Managers can manage products, categories and stock withdrawals, and access forecasting. Staff can browse the catalog, filter by category, receive stock and record sales. The app redirects restricted routes to the dashboard.

Admins can create, edit, enable and disable accounts and change their roles on the User management page. The API prevents deactivation or demotion of the last active Admin. All roles can change their own password by entering the current password and confirming the replacement.

## Authentication

The login form uses `POST /api/auth/login`. The frontend sends the returned JWT in the `Authorization: Bearer <token>` header to `GET /api/auth/me` to verify the session and display the user's email and role. Successful sign-in returns the user to the requested workspace route if permitted.

The token and its expiration time are stored in tab-scoped `sessionStorage`. Reloading the page revalidates the token with the API before displaying protected content. An invalid or expired session returns to login; a temporarily unavailable API offers retry or sign-out. Sign-out removes the local session and returns to the login page. The backend issues one-hour tokens and continues to enforce authorization on protected API requests. Passwords are never persisted in browser storage.

## Catalog management

The Products and Categories pages use the protected catalog API. The product list requests 20 visible records at a time and one additional record to determine whether a next page is available. Products can be filtered by category. Refreshing the list clears a filter whose category has been removed. Forms send monetary values as decimal strings and whole-number thresholds and lead times as integers. Product updates send only changed fields in a PATCH request.

Product archiving removes the item from active lists while retaining its SKU, inventory, and history. Category deletion is allowed only when no product references the category. Both actions require confirmation. The UI displays API validation and conflict messages, provides retry for list failures, and returns to sign-in when the backend rejects a session.

## Inventory management

The Inventory page displays current active-product balances and low-stock thresholds using the protected Inventory API. It supports stock status filtering and pagination. Stock in and stock out fetch a current balance before accepting a positive integer quantity and an optional note of up to 500 characters. The API verifies the latest stock range and records each movement atomically. When a conflict occurs, the frontend refreshes the balance. If a write cannot be confirmed, a tab-scoped marker prevents another movement for that product even after navigating away or refreshing. The user can review the latest movement history and confirm it has been checked before recording another movement.

Movement history includes manual stock changes and sales, with timestamps in Asia/Bangkok, quantities and balances before and after each transaction. Use product IDs to open history for archived products. The frontend refreshes the inventory list after confirmed stock movements.

## Sales management

The Sales page uses the protected Sales API and loads active products and their current stock balances. Users can add up to 100 different products to a sale, edit positive whole-number quantities, remove items, and review estimated totals in THB. The frontend calculates estimates using integer cents and submits only product IDs and quantities. The backend verifies availability and pricing, creates the sale and deducts inventory within one transaction. Conflicts refresh the available products and balances while retaining the draft. When a sale outcome is uncertain, the frontend requires the user to review the latest sales history before submitting another sale.

Sales history displays paginated transactions, newest first, with timestamps in Asia/Bangkok. Sale details use the stored unit prices, costs, quantities and totals returned by the API. After a confirmed sale, the history refreshes and the user can open the new transaction directly.

## Dashboard

The Dashboard uses the protected `GET /api/dashboard` endpoint. Its default period covers the latest seven Bangkok calendar days, including today. Users can apply a custom inclusive date range of up to 366 days, return to the default period, and refresh the current view. Staff see only their own sales in the dashboard and sales history. The product catalog, sales views and dashboard omit costs and profits for Staff. Admins and Managers see all sales and financial metrics. Recharts displays daily financial trends and the top five products ranked by units sold. The daily data table, chart tooltips and ranking list preserve the exact decimal amounts and aggregate unit counts returned by the API. Chart coordinates use numeric values for plotting.

Current inventory metrics and the low-stock preview remain independent of the selected sales period. Low-stock totals include out-of-stock products, and at most ten products appear in the preview. The dashboard provides loading, retry, and empty-sales states.

## Forecasting

The Forecasting page uses the authenticated product catalog, Forecast API, and Reorder Recommendation API. Select an active product to view up to 14 completed daily demand observations, its latest saved seven-day forecast, model name, MAE and RMSE, current stock, reorder point, safety stock, target stock and suggested order quantity.

Start FastAPI using the [forecast service guide](../ml-service/README.md#fastapi-forecast-service) before generating forecasts. Generation is explicit and reads the resulting forecast and recommendation again after saving. The refresh control reloads current demand and inventory using saved forecasts. Recommendations are displayed only when the separately fetched forecast run and business date agree. A product with fewer than seven completed history days cannot generate a forecast. The page handles missing, stale, incomplete, or unavailable data and displays service errors with retry and refresh controls.

The chart plots recent actual demand and saved forecast quantities. Its daily data table and model/reorder metrics preserve the exact decimal and integer strings provided by the backend. The Forecasting page is accessible from the protected workspace navigation.

## File structure

- `src/layouts/` contains the application shell and navigation definitions.
- `src/pages/` contains the login page, dashboard workspace, routed page foundations, and not-found page.
- `src/auth/` contains authentication API calls, session storage, context, and access guards.
- `src/components/` contains shared UI components.
- `src/catalog/` contains catalog types, forms, and shared catalog controls.
- `src/inventory/` contains inventory types, formatting, pagination, status badges and stock movement forms.
- `src/sales/` contains sale types, the multi-product sale form, exact monetary formatting and the pending-sale marker.
- `src/dashboard/` contains analytics types, date-range validation, metric views, and Recharts visualizations.
- `src/forecasting/` contains forecast types, product views, model metrics, reorder guidance, and demand charts.
- `src/lib/` contains client API functions, request hooks, and catalog pagination.
- `src/index.css` imports Tailwind CSS and defines the base design tokens.

## Checks

```sh
npm --prefix client run lint
npm --prefix client run build
npm --prefix client run preview
```

For a browser smoke test, open a protected route while signed out and verify that it redirects to login. Check invalid credentials, successful sign-in, email and role display, refresh, navigation, and sign-out. Open a protected route again and confirm that the session is cleared.

For catalog smoke tests, create, rename and delete an unused category. Create and edit a product, verify category filtering and pagination, check duplicate SKU and referenced-category errors, and archive the product. Confirm that a rejected session redirects to login.

For inventory smoke tests, filter and paginate the inventory list. Record stock in and stock out, check balances and movement history, and attempt an insufficient-stock operation. Verify that a conflict refreshes the balance and does not create a movement. Open movement history for an archived product by ID.

For sales smoke tests, add multiple products to a sale, edit quantities and verify the estimated total. Record the sale and confirm it appears in the history with the correct item quantities, line totals and gross profit. Open Inventory to verify that the balances decreased and the corresponding `SALE` movements were recorded. Try a quantity above the available stock and verify that submission is blocked. If stock changes after the form loads, verify that a rejected sale refreshes the balance and leaves the draft available for correction.

For dashboard smoke tests, open the Dashboard and verify the default seven-day period. With the seed data, apply November 1–6, 2026 and check four sales, 15 units, THB 23,270.00 revenue, THB 16,880.00 cost, THB 6,390.00 gross profit, five active products and two low-stock products. Check the daily chart, daily data table and top-product ranking. Apply an empty historical range and verify zero sales metrics and the current inventory counts. Try reversed dates and a range longer than 366 days, reset to the latest seven days, and use the refresh button. Check the page at desktop and mobile widths.

For forecasting smoke tests, sign in and navigate to Forecasting. Select a product with at least seven completed history days, generate a forecast, verify seven forecast dates and the reorder recommendation, and open the daily demand table. Switch products to verify product-specific data, check a newly created product with insufficient history, and refresh a saved forecast with the ML service stopped. Check both desktop and mobile widths.

Production deployments should serve the built SPA and forward `/api` to the backend. Configure the web server to serve `index.html` for client routes.

See [Tailwind CSS with Vite](https://tailwindcss.com/docs/installation/using-vite) and [React Router installation](https://reactrouter.com/start/declarative/installation).
