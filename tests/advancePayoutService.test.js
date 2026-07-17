const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// --- Test setup: override the database module to use a test DB ---
const TEST_DB_PATH = path.join(__dirname, '..', 'test_advance.db');
if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);

// Override DB_PATH before importing anything
const dbModule = require('../src/db/database');
// We need to hack the DB_PATH — but since sql.js is in-memory + file-backed,
// we'll just initialize the DB and replace the module cache

// Clear all cached modules
const modulesToClear = [
  '../src/db/database', '../src/db/schema',
  '../src/models/User', '../src/models/Sale', '../src/models/PayoutTransaction',
  '../src/services/advancePayoutService',
];
modulesToClear.forEach(m => delete require.cache[require.resolve(m)]);

// Mock the database module to use test DB path
const initSqlJs = require('sql.js');
let testDb;

before(async () => {
  const SQL = await initSqlJs();
  testDb = new SQL.Database();
  testDb.run('PRAGMA foreign_keys = ON');

  // Inject the test DB into the database module
  const dbMod = require('../src/db/database');
  // Override the internal functions
  const origGetDbSync = dbMod.getDbSync;

  // We need to replace the module's internal db reference
  // Since we can't easily do that, let's re-require after setting up
  // Instead, let's just use a simpler approach: initialize via getDb and override

  // Actually, let's use a cleaner approach: override the module exports
  delete require.cache[require.resolve('../src/db/database')];

  // Create a mock database module
  require.cache[require.resolve('../src/db/database')] = {
    id: require.resolve('../src/db/database'),
    filename: require.resolve('../src/db/database'),
    loaded: true,
    exports: {
      getDb: async () => testDb,
      getDbSync: () => testDb,
      saveDb: () => {}, // No-op for tests
      closeDb: () => {},
      queryAll: (sql, params = []) => {
        const stmt = testDb.prepare(sql);
        stmt.bind(params);
        const results = [];
        while (stmt.step()) results.push(stmt.getAsObject());
        stmt.free();
        return results;
      },
      queryOne: (sql, params = []) => {
        const stmt = testDb.prepare(sql);
        stmt.bind(params);
        const result = stmt.step() ? stmt.getAsObject() : null;
        stmt.free();
        return result;
      },
      beginTransaction: () => { testDb.run('BEGIN IMMEDIATE'); },
      commitTransaction: () => { testDb.run('COMMIT'); },
      rollbackTransaction: () => {
        try { testDb.run('ROLLBACK'); } catch (_) {}
      },
      execute: (sql, params = []) => {
        testDb.run(sql, params);
      },
      execRaw: (sql) => {
        testDb.exec(sql);
      },
      DB_PATH: TEST_DB_PATH,
    },
  };

  // Now clear and re-require dependent modules
  ['../src/db/schema', '../src/models/User', '../src/models/Sale',
   '../src/models/PayoutTransaction', '../src/services/advancePayoutService',
  ].forEach(m => delete require.cache[require.resolve(m)]);

  const { createTables } = require('../src/db/schema');
  createTables();

  // Create test data
  const { execute } = require.cache[require.resolve('../src/db/database')].exports;
  userId = crypto.randomUUID();
  brandId = crypto.randomUUID();
  execute('INSERT INTO users (id, name, withdrawable_balance) VALUES (?, ?, 0)', [userId, 'Test User']);
  execute('INSERT INTO brands (id, name) VALUES (?, ?)', [brandId, 'Test Brand']);
});

after(() => {
  if (testDb) testDb.close();
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
});

let userId, brandId;

describe('AdvancePayoutService', () => {
  it('should pay 10% advance on eligible pending sales', () => {
    const { execute } = require.cache[require.resolve('../src/db/database')].exports;
    const Sale = require('../src/models/Sale');
    const User = require('../src/models/User');
    const PayoutTransaction = require('../src/models/PayoutTransaction');
    const AdvancePayoutService = require('../src/services/advancePayoutService');

    // Create a pending sale with earning 1000
    const saleId = crypto.randomUUID();
    execute(
      "INSERT INTO sales (id, user_id, brand_id, earning, status, created_at) VALUES (?, ?, ?, 1000, 'pending', datetime('now'))",
      [saleId, userId, brandId]
    );

    const result = AdvancePayoutService.run();

    assert.strictEqual(result.processedCount, 1);
    assert.strictEqual(result.totalAdvancePaid, 100); // 10% of 1000

    // Verify sale was updated
    const sale = Sale.findById(saleId);
    assert.strictEqual(sale.advance_paid, 100);
    assert.notStrictEqual(sale.advance_paid_at, null);

    // Verify user balance was credited
    const user = User.findById(userId);
    assert.strictEqual(user.withdrawable_balance, 100);

    // Verify transaction was created
    const txns = PayoutTransaction.findByUserId(userId);
    const advanceTxn = txns.find(t => t.sale_id === saleId && t.type === 'advance_payout');
    assert.ok(advanceTxn);
    assert.strictEqual(advanceTxn.amount, 100);
    assert.strictEqual(advanceTxn.status, 'completed');
  });

  it('should skip already-advanced sales (idempotency)', () => {
    const User = require('../src/models/User');
    const AdvancePayoutService = require('../src/services/advancePayoutService');

    const userBefore = User.findById(userId);
    const balanceBefore = userBefore.withdrawable_balance;

    const result = AdvancePayoutService.run();

    assert.strictEqual(result.processedCount, 0);
    assert.strictEqual(result.totalAdvancePaid, 0);

    const userAfter = User.findById(userId);
    assert.strictEqual(userAfter.withdrawable_balance, balanceBefore);
  });

  it('should process multiple eligible sales in one batch', () => {
    const { execute } = require.cache[require.resolve('../src/db/database')].exports;
    const AdvancePayoutService = require('../src/services/advancePayoutService');

    const sale1 = crypto.randomUUID();
    const sale2 = crypto.randomUUID();
    execute(
      "INSERT INTO sales (id, user_id, brand_id, earning, status, created_at) VALUES (?, ?, ?, 500, 'pending', datetime('now'))",
      [sale1, userId, brandId]
    );
    execute(
      "INSERT INTO sales (id, user_id, brand_id, earning, status, created_at) VALUES (?, ?, ?, 2000, 'pending', datetime('now'))",
      [sale2, userId, brandId]
    );

    const result = AdvancePayoutService.run();

    assert.strictEqual(result.processedCount, 2);
    assert.strictEqual(result.totalAdvancePaid, 250); // 50 + 200
  });
});
