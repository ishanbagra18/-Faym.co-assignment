const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const TEST_DB_PATH = path.join(__dirname, '..', 'test_reconciliation.db');
let testDb, userId, brandId;

before(async () => {
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);

  const SQL = await initSqlJs();
  testDb = new SQL.Database();
  testDb.run('PRAGMA foreign_keys = ON');

  // Clear module caches
  [
    '../src/db/database', '../src/db/schema',
    '../src/models/User', '../src/models/Sale', '../src/models/PayoutTransaction',
    '../src/services/reconciliationService',
  ].forEach(m => delete require.cache[require.resolve(m)]);

  // Inject mock DB module
  require.cache[require.resolve('../src/db/database')] = {
    id: require.resolve('../src/db/database'),
    filename: require.resolve('../src/db/database'),
    loaded: true,
    exports: {
      getDb: async () => testDb,
      getDbSync: () => testDb,
      saveDb: () => {},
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
      execute: (sql, params = []) => { testDb.run(sql, params); },
      execRaw: (sql) => { testDb.exec(sql); },
      DB_PATH: TEST_DB_PATH,
    },
  };

  // Re-require dependent modules
  ['../src/db/schema', '../src/models/User', '../src/models/Sale',
   '../src/models/PayoutTransaction', '../src/services/reconciliationService',
  ].forEach(m => delete require.cache[require.resolve(m)]);

  const { createTables } = require('../src/db/schema');
  createTables();

  const { execute } = require.cache[require.resolve('../src/db/database')].exports;
  userId = crypto.randomUUID();
  brandId = crypto.randomUUID();
  execute('INSERT INTO users (id, name, withdrawable_balance) VALUES (?, ?, 0)', [userId, 'Recon User']);
  execute('INSERT INTO brands (id, name) VALUES (?, ?)', [brandId, 'Recon Brand']);
});

after(() => {
  if (testDb) testDb.close();
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
});

describe('ReconciliationService', () => {
  it('should credit (earning - advance_paid) when approved', () => {
    const { execute } = require.cache[require.resolve('../src/db/database')].exports;
    const User = require('../src/models/User');
    const ReconciliationService = require('../src/services/reconciliationService');

    const saleId = crypto.randomUUID();
    execute(
      "INSERT INTO sales (id, user_id, brand_id, earning, status, advance_paid, created_at) VALUES (?, ?, ?, 1000, 'pending', 100, datetime('now'))",
      [saleId, userId, brandId]
    );

    const result = ReconciliationService.reconcile(saleId, 'approved');

    assert.strictEqual(result.success, true);
    assert.strictEqual(result.sale.status, 'approved');
    assert.notStrictEqual(result.sale.reconciled_at, null);

    const user = User.findById(userId);
    assert.strictEqual(user.withdrawable_balance, 900);

    assert.strictEqual(result.transaction.type, 'final_adjustment');
    assert.strictEqual(result.transaction.amount, 900);
  });

  it('should claw back advance_paid when rejected', () => {
    const { execute } = require.cache[require.resolve('../src/db/database')].exports;
    const User = require('../src/models/User');
    const ReconciliationService = require('../src/services/reconciliationService');

    const saleId = crypto.randomUUID();
    execute(
      "INSERT INTO sales (id, user_id, brand_id, earning, status, advance_paid, created_at) VALUES (?, ?, ?, 500, 'pending', 50, datetime('now'))",
      [saleId, userId, brandId]
    );

    execute('UPDATE users SET withdrawable_balance = 100 WHERE id = ?', [userId]);

    const result = ReconciliationService.reconcile(saleId, 'rejected');

    assert.strictEqual(result.success, true);
    assert.strictEqual(result.sale.status, 'rejected');

    const user = User.findById(userId);
    assert.strictEqual(user.withdrawable_balance, 50);

    assert.strictEqual(result.transaction.amount, -50);
  });

  it('should block re-reconciliation with 409', () => {
    const { queryOne } = require.cache[require.resolve('../src/db/database')].exports;
    const ReconciliationService = require('../src/services/reconciliationService');

    const sale = queryOne(
      "SELECT id FROM sales WHERE user_id = ? AND reconciled_at IS NOT NULL LIMIT 1",
      [userId]
    );

    const result = ReconciliationService.reconcile(sale.id, 'rejected');

    assert.strictEqual(result.success, false);
    assert.strictEqual(result.statusCode, 409);
    assert.ok(result.error.includes('already been reconciled'));
  });

  it('should handle sale with no prior advance (advance_paid=0) correctly', () => {
    const { execute } = require.cache[require.resolve('../src/db/database')].exports;
    const User = require('../src/models/User');
    const ReconciliationService = require('../src/services/reconciliationService');

    const saleId = crypto.randomUUID();
    execute(
      "INSERT INTO sales (id, user_id, brand_id, earning, status, advance_paid, created_at) VALUES (?, ?, ?, 800, 'pending', 0, datetime('now'))",
      [saleId, userId, brandId]
    );

    execute('UPDATE users SET withdrawable_balance = 0 WHERE id = ?', [userId]);

    const result = ReconciliationService.reconcile(saleId, 'approved');

    assert.strictEqual(result.success, true);
    assert.strictEqual(result.transaction.amount, 800);

    const user = User.findById(userId);
    assert.strictEqual(user.withdrawable_balance, 800);
  });
});
