# StockWise role-based access control

The API enforces three fixed roles using the current account role and status in PostgreSQL. Apply migration 003 to existing databases before starting this version. Use `create-admin` for the initial administrator. Admin accounts can create and manage users through the API.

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

All roles can sign out by clearing the client session. Product deletion archives the product. Staff can record a sale that deducts stock through the sales transaction.

## Authorization rules

- The API reads the current role and status on every protected request. It rejects missing or inactive accounts with HTTP 401 and denies operations outside the role with HTTP 403. Role changes apply to existing tokens on the next request.
- Filter Staff sales by `sales.created_by` before pagination and aggregation. Exclude unassigned demo and imported sales. Return HTTP 404 for a sale outside the user's scope.
- Omit `unitCost`, `totalCost`, `cost` and `grossProfit` from Staff responses, including sale creation, idempotent retries and dashboard summaries.
- Account writes lock active Admin rows in ID order and recheck the acting Admin inside the transaction. Disabling or demoting the last active Admin returns HTTP 409. Disabled accounts keep their historical records.

## Account management

Send `Authorization: Bearer <token>` for every request. Admins can use all user endpoints. Every active account can change its own password. All write requests accept JSON and reject unexpected fields.

| Method and path | Input | Success |
| --- | --- | --- |
| `GET /api/users` | Optional `limit` (1–100, default 50) and `offset` (default 0) | `200` with `{ users }` in ID order, including inactive accounts |
| `GET /api/users/:id` | Positive user ID | `200` with `{ user }` |
| `POST /api/users` | `email`, `password`, optional `name` and `role` | `201` with `{ user }` and `Location` |
| `PATCH /api/users/:id` | `email`, `name` or both | `200` with `{ user }` |
| `PATCH /api/users/:id/role` | `role` only | `200` with `{ user }` |
| `PATCH /api/users/:id/status` | Boolean `isActive` only | `200` with `{ user }` |
| `PATCH /api/auth/password` | `currentPassword` and `newPassword` | `204` with an empty body |

User responses contain `id`, `email`, `name`, `role`, `isActive` and `createdAt`. New accounts are active and default to `staff`. Emails are trimmed and lowercased. Names are trimmed and limited to 120 characters. Use `null` to clear a display name.

New passwords must have at least 15 characters, fit within 72 UTF-8 bytes and contain a non-whitespace character. A password change verifies the current password and requires a different replacement. Concurrent changes based on the same old password can succeed only once. Issued tokens retain their original expiry and remain subject to account status and role checks.

Invalid fields return `400`, incorrect current passwords return `403`, and unknown user IDs return `404`. Duplicate emails, conflicts with a concurrent password update and attempts to remove the last active Admin return `409`. Password changes are limited to ten attempts per account per fifteen minutes, with `429` for additional attempts.
