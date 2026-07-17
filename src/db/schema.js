const { execRaw } = require('./database');

/**
 * Creates all tables and indexes for the payout system.
 * Safe to call multiple times — uses IF NOT EXISTS.
 */
function createTables() {
  execRaw(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      withdrawable_balance REAL NOT NULL DEFAULT 0,
      last_withdrawal_at TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS brands (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sales (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      brand_id TEXT NOT NULL,
      earning REAL NOT NULL CHECK(earning > 0),
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      advance_paid REAL NOT NULL DEFAULT 0,
      advance_paid_at TEXT DEFAULT NULL,
      reconciled_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (brand_id) REFERENCES brands(id)
    );

    CREATE TABLE IF NOT EXISTS payout_transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      sale_id TEXT DEFAULT NULL,
      type TEXT NOT NULL CHECK(type IN ('advance_payout', 'final_adjustment', 'withdrawal')),
      amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'initiated' CHECK(status IN ('initiated', 'completed', 'failed', 'cancelled', 'rejected')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (sale_id) REFERENCES sales(id)
    );
  `);

  // Create indexes (separate statements since sql.js exec handles multi-statement)
  execRaw(`CREATE INDEX IF NOT EXISTS idx_sales_user_status ON sales(user_id, status);`);
  execRaw(`CREATE INDEX IF NOT EXISTS idx_sales_advance_eligible ON sales(status, advance_paid);`);
  execRaw(`CREATE INDEX IF NOT EXISTS idx_transactions_user ON payout_transactions(user_id);`);
  execRaw(`CREATE INDEX IF NOT EXISTS idx_transactions_sale ON payout_transactions(sale_id);`);
}

module.exports = { createTables };
