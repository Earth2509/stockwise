# Security and automated testing

## Implemented controls

- User passwords are hashed with bcrypt. HS256 JWTs expire after one hour and require the expected issuer, audience, canonical user ID, valid issue time and expiration time. The API checks the current role and active status in PostgreSQL on each protected request.
- The [permission matrix](role-based-access-control.md) limits Staff sales and dashboard metrics to their own records. Product, sale and dashboard responses omit costs and profits for Staff, including sale retries.
- Admin-only account writes lock active Admin rows in a consistent order to protect the last active administrator. Password changes verify the current password and limit attempts per account.
- Login allows only the email and password fields, rejects malformed input, returns a generic error for incorrect credentials, and enforces ten requests per IP address in a fifteen-minute window.
- Protected endpoints validate input and use parameterized PostgreSQL queries. Inventory and sales updates use transactions and row locks, with regression tests for concurrent sales and rollback.
- Express uses Helmet, an explicit CORS allowlist, a 100 KB JSON body limit, and `Cache-Control: no-store` for API responses. Frontend authentication requests reject redirects.
- All local Compose ports bind to loopback. The frontend, backend, and ML containers run as non-root users with privilege escalation disabled. Their build contexts exclude environment files and private keys.

## Verification

The [CI workflow](../.github/workflows/ci.yml) runs on pull requests and pushes to main. It installs dependencies, builds and lints the frontend, starts a disposable Compose project, runs the backend and Python tests, exercises forecast generation and recovery from ML service downtime, audits JavaScript and Python dependencies, and removes the disposable containers and volumes.

To repeat the checks locally, install the project dependencies and use a dedicated PostgreSQL test database. Set `STOCKWISE_TEST_DATABASE_URL` to its connection URL in the current shell. The backend tests create and remove isolated schemas inside that database.

```sh
npm --prefix client run lint
npm --prefix client run build
npm --prefix server test
npm --prefix client audit
npm --prefix server audit
docker compose config --quiet
```

Run the Python checks from `ml-service/` with its virtual environment activated.

```sh
python -W error::DeprecationWarning -m unittest discover -s tests -v
```

Run `pip-audit` with the installed ML environment's site-packages directory as its `--path` argument. Use a separate virtual environment for the auditor.

Step 29 local verification passed 59 backend tests, 28 Python tests, frontend lint and build, and a native PostgreSQL/Express/FastAPI forecast integration check. npm audit and pip-audit (OSV) reported no known vulnerabilities in the inspected dependencies. Compose configuration validation passed. Docker Desktop could not start on the development machine, so container startup and the CI run must be verified on the GitHub runner.

## Deployment boundaries

StockWise is a local development application. Keep `.env` private and generate unique database credentials and a strong JWT secret. A browser sign-out clears the local session. The API rejects tokens for inactive or deleted accounts and uses the current role for active accounts. The login rate limiter uses in-memory state for one API instance. In the local Docker stack, NGINX clears client-supplied forwarding headers, so throttling applies to the direct proxy connection.

Use HTTPS before exposing an API over a network. Keep PostgreSQL, Adminer, and the internal ML service private. Repeat dependency audits regularly because advisory data changes.

References: [OWASP REST Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html), [Express security best practices](https://expressjs.com/en/advanced/best-practice-security/).
