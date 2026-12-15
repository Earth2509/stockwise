import express from 'express';

const app = express();
const host = '127.0.0.1';
const port = 4000;

app.get('/api/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.listen(port, host, (error) => {
  if (error) {
    console.error('Failed to start the StockWise API:', error.message);
    process.exitCode = 1;
    return;
  }

  console.log(`StockWise API listening at http://${host}:${port}`);
});
