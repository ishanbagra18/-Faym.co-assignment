const express = require('express');
const cors = require('cors');
const path = require('path');
const { getDb, queryAll } = require('./db/database');
const { createTables } = require('./db/schema');

async function startServer() {
  // Initialize database (async for sql.js)
  await getDb();
  createTables();

  const app = express();
  const PORT = process.env.PORT || 3000;

  // --- Middleware ---
  app.use(cors());
  app.use(express.json());

  // Serve static frontend files
  app.use(express.static(path.join(__dirname, '..', 'frontend-react', 'dist')));

  // --- API Routes ---
  app.use('/api/users', require('./routes/users'));
  app.use('/api/sales', require('./routes/sales'));
  app.use('/api/payouts', require('./routes/payouts'));
  app.use('/api/withdrawals', require('./routes/withdrawals'));

  // --- Health Check ---
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // --- API Brands endpoint (for the frontend dropdown) ---
  app.get('/api/brands', (req, res) => {
    try {
      const brands = queryAll('SELECT * FROM brands ORDER BY name');
      res.json({ brands });
    } catch (err) {
      console.error('GET /api/brands error:', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // --- Catch-all: serve frontend for non-API routes ---
  app.get('*', (req, res) => {
    if (!req.path.startsWith('/api')) {
      res.sendFile(path.join(__dirname, '..', 'frontend-react', 'dist', 'index.html'));
    } else {
      res.status(404).json({ error: 'API endpoint not found' });
    }
  });

  // --- Global Error Handler ---
  app.use((err, req, res, next) => {
    console.error('Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  // --- Start Server ---
  app.listen(PORT, () => {
    console.log('');
    console.log('╔══════════════════════════════════════════════════╗');
    console.log('║     💰 Payout Management System                 ║');
    console.log('╠══════════════════════════════════════════════════╣');
    console.log(`║  Server:    http://localhost:${PORT}               ║`);
    console.log(`║  Dashboard: http://localhost:${PORT}               ║`);
    console.log(`║  API Base:  http://localhost:${PORT}/api            ║`);
    console.log('╚══════════════════════════════════════════════════╝');
    console.log('');
  });

  return app;
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
