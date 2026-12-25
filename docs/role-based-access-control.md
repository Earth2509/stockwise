# StockWise role-based access control

The API enforces three fixed roles using the current account role and status in PostgreSQL. Apply migration 003 to existing databases before starting this version. Use `create-admin` for the initial administrator. Account management is planned for Step 31.3.

## Permission matrix

All paths are relative to `/api`. A dash means access is denied. Public endpoints also work without a session.

| Method and path | Admin | Manager | Staff |
| --- | --- | --- | --- |
| `GET /health`, `GET /ready`, `POST /auth/login` | Public | Public | Public |
| `GET /auth/me` | Own profile | Own profile | Own profile |
| `PATCH /auth/password` | Own password | Own password | Own password |
| `GET /products`, `GET /products/:id` | Full | Full | Exclude unit cost |
| `GET /categories`, `GET /categories/:id` | Read | Read | Read |
| `POST /products`, `PATCH /products/:id`, `DELETE /products/:id` | Manage | Manage | — |
| `POST /categories`, `PATCH /categories/:id`, `DELETE /categories/:id` | Manage | Manage | — |
| `GET /inventory`, `GET /inventory/:productId`, `GET /inventory/:productId/movements` | Read | Read | Read |
| `POST /inventory/:productId/stock-in` | Receive | Receive | Receive |
| `POST /inventory/:productId/stock-out` | Issue | Issue | — |
| `POST /sales` | Record | Record | Record without cost or profit fields |
| `GET /sales`, `GET /sales/:id` | All sales | All sales | Own sales without costs or profits |
| `GET /dashboard` | Full | Full | Stock summary and own sales, including daily totals and top products |
| `GET /forecasts/:productId`, `GET /forecasts/:productId/history`, `POST /forecasts/:productId` | Read and generate | Read and generate | — |
| `GET /reorder-recommendations/:productId` | Read | Read | — |
| `GET /users`, `GET /users/:id`, `POST /users`, `PATCH /users/:id` | Manage | — | — |
| `PATCH /users/:id/role`, `PATCH /users/:id/status` | Manage | — | — |

The password and user management endpoints are planned additions. All roles can sign out by clearing the client session. Product deletion archives the product. Staff can record a sale that deducts stock through the sales transaction.

## Authorization rules

- The API reads the current role and status on every protected request. It rejects missing or inactive accounts with HTTP 401 and denies operations outside the role with HTTP 403. Role changes apply to existing tokens on the next request.
- Filter Staff sales by `sales.created_by` before pagination and aggregation. Exclude unassigned demo and imported sales. Return HTTP 404 for a sale outside the user's scope.
- Omit `unitCost`, `totalCost`, `cost` and `grossProfit` from Staff responses, including sale creation, idempotent retries and dashboard summaries.
- For the planned account management endpoints, restrict account administration to Admins. Check for the last active Admin within a transaction that serializes concurrent role and status changes. Keep historical records linked to the original user IDs.
