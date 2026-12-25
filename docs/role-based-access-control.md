# StockWise role-based access control

The approved design uses three fixed roles. The database stores the role and account status. API enforcement is planned for Step 31.2 and account management for Step 31.3. Until enforcement is in place, provision only administrators with `create-admin` because the current API grants administrator access to every authenticated account.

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
| `GET /dashboard` | Full | Full | Stock summary and own sales |
| `GET /forecasts/:productId`, `GET /forecasts/:productId/history`, `POST /forecasts/:productId` | Read and generate | Read and generate | — |
| `GET /reorder-recommendations/:productId` | Read | Read | — |
| `GET /users`, `GET /users/:id`, `POST /users`, `PATCH /users/:id` | Manage | — | — |
| `PATCH /users/:id/role`, `PATCH /users/:id/status` | Manage | — | — |

The password and user management endpoints are planned additions. All roles can sign out by clearing the client session. Product deletion archives the product. Staff can record a sale that deducts stock through the sales transaction.

## Authorization rules

- Load the current role and status from the database for each protected request. Reject missing or inactive accounts with HTTP 401 and deny operations outside the role with HTTP 403.
- Filter Staff sales by `sales.created_by` before pagination and aggregation. Exclude unassigned demo and imported sales. Return HTTP 404 for a sale outside the user's scope.
- Omit `unitCost`, `totalCost`, `cost` and `grossProfit` from Staff responses, including sale creation, idempotent retries and dashboard summaries.
- Restrict account administration to Admins. Check for the last active Admin within a transaction that serializes concurrent role and status changes. Keep historical records linked to the original user IDs.
