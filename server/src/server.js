import { app } from './app.js';
import { config } from './config.js';
import { pool } from './db/pool.js';

const server = app.listen(config.apiPort, config.apiHost, (error) => {
  if (error) {
    console.error('Failed to start the StockWise API:', error.message);
    process.exitCode = 1;
    return;
  }

  console.log(`StockWise API listening at http://${config.apiHost}:${config.apiPort}`);
});

function shutdown() {
  if (!server.listening) return;

  server.close(async (error) => {
    if (error) {
      console.error('Failed to close the HTTP server:', error.message);
      process.exitCode = 1;
    }

    try {
      await pool.end();
    } catch (poolError) {
      console.error('Failed to close the PostgreSQL pool:', poolError.code ?? poolError.name);
      process.exitCode = 1;
    }
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
