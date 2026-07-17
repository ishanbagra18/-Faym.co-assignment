const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const TEST_DB_PATH = path.join(__dirname, '..', 'test_recovery.db');
let testDb, userId, withdrawalTxnId;

before(async () => {
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);

  const SQL = await initSqlJs();
  testDb = new SQL.Database();
  testDb.run('PRAGMA foreign_keys = ON');

  // Clear module caches
  [
    '../src/db/database', '../src/db/schema',
    '../src/models/User', '../src/models/Sale', '../src/models/PayoutTransaction',
    '../src/services/payoutRecoveryService', '../src/services/withdrawalService',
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

  ['../src/db/schema', '../src/models/User', '../src/models/Sale',
   '../src/models/PayoutTransaction', '../src/services/payoutRecoveryService',
  ].forEach(m => delete require.cache[require.resolve(m)]);

  const { createTables } = require('../src/db/schema');
  createTables();

  const { execute } = require.cache[require.resolve('../src/db/database')].exports;
  userId = crypto.randomUUID();
  execute('INSERT INTO users (id, name, withdrawable_balance) VALUES (?, ?, 0)', [userId, 'Recovery User']);
  execute('INSERT INTO brands (id, name) VALUES (?, ?)', [crypto.randomUUID(), 'R Brand']);

  // Simulate a withdrawal that was already debited
  withdrawalTxnId = crypto.randomUUID();
  execute(
    "INSERT INTO payout_transactions (id, user_id, sale_id, type, amount, status, created_at) VALUES (?, ?, NULL, 'withdrawal', -300, 'initiated', datetime('now'))",
    [withdrawalTxnId, userId]
  );

  execute("UPDATE users SET last_withdrawal_at = datetime('now') WHERE id = ?", [userId]);
});

after(() => {
  if (testDb) testDb.close();
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
});

describe('PayoutRecoveryService', () => {
  it('should re-credit balance when withdrawal fails', () => {
    const User = require('../src/models/User');
    const PayoutRecoveryService = require('../src/services/payoutRecoveryService');

    const result = PayoutRecoveryService.markFailed(withdrawalTxnId, 'failed');

    assert.strictEqual(result.success, true);
    assert.strictEqual(result.transaction.status, 'failed');
    assert.strictEqual(result.user_balance, 300);

    const user = User.findById(userId);
    assert.strictEqual(user.withdrawable_balance, 300);
  });

  it('should reset last_withdrawal_at on failure', () => {
    const User = require('../src/models/User');

    const user = User.findById(userId);
    assert.strictEqual(user.last_withdrawal_at, null);
  });

  it('should reject marking a non-withdrawal transaction as failed', () => {
    const { execute } = require.cache[require.resolve('../src/db/database')].exports;
    const PayoutRecoveryService = require('../src/services/payoutRecoveryService');

    const txnId = crypto.randomUUID();
    execute(
      "INSERT INTO payout_transactions (id, user_id, sale_id, type, amount, status, created_at) VALUES (?, ?, NULL, 'advance_payout', 50, 'completed', datetime('now'))",
      [txnId, userId]
    );

    const result = PayoutRecoveryService.markFailed(txnId, 'failed');

    assert.strictEqual(result.success, false);
    assert.ok(result.error.includes('Only withdrawal'));
  });

  it('should reject marking an already-terminal transaction', () => {
    const PayoutRecoveryService = require('../src/services/payoutRecoveryService');

    const result = PayoutRecoveryService.markFailed(withdrawalTxnId, 'cancelled');

    assert.strictEqual(result.success, false);
    assert.strictEqual(result.statusCode, 409);
    assert.ok(result.error.includes('terminal state'));
  });
});
