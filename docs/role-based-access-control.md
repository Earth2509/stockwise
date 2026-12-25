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

## Web access

The sidebar and dashboard show links for the signed-in role. The app checks the role returned by `GET /api/auth/me` at sign-in and when restoring a session. Direct visits to a restricted page redirect to Dashboard. The API checks permissions independently for every request.

- **Admin** can manage accounts at `/users`.
- **Admin and Manager** can use `/categories` and `/forecasting`, change products and issue stock.
- **Staff** can browse products, filter by category, receive stock and review stock movements. **My sales** and the dashboard show only their own sales.
- **All roles** can change their own password at `/change-password`.

The app signs out on HTTP 401 and refreshes the profile on HTTP 403 from a restricted operation. An incorrect current password displays a form error. After an external role change, reload the page to refresh the navigation. [Try the demo](demo.md#role-based-walkthrough)

## Authorization rules

- The API reads the current role and status on every protected request. It rejects missing or inactive accounts with HTTP 401 and denies operations outside the role with HTTP 403. Role changes apply to existing tokens on the next request.
- The API filters Staff sales by `sales.created_by` before pagination and aggregation. Unassigned demo and imported sales are excluded. A sale outside the user’s scope returns HTTP 404. Stock movement history is shared across roles and includes movement quantities, notes and reference IDs.
- Staff responses omit `unitCost`, `totalCost`, `cost` and `grossProfit`, including on sale creation, idempotent retries and dashboard summaries. A retry uses the current role even if the original sale was recorded under a different role.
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
