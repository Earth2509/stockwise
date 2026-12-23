import { config } from './config.js';

// The containerized full stack requires authentication and database credentials
// at startup. Native development can still use the existing health-check workflow.
if (!config.jwtSecret) {
  throw new Error('Set JWT_SECRET to at least 32 bytes before starting the backend container.');
}

if (!config.postgres.password) {
  throw new Error('Set POSTGRES_PASSWORD before starting the backend container.');
}

await import('./server.js');
