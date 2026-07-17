const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const TEST_DB_PATH = path.join(__dirname, '..', 'test_withdrawal.db');
let testDb, userId;

before(async () => {
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);

  const SQL = await initSqlJs();
  testDb = new SQL.Database();
  testDb.run('PRAGMA foreign_keys = ON');

  // Clear module caches
  [
    '../src/db/database', '../src/db/schema',
    '../src/models/User', '../src/models/Sale', '../src/models/PayoutTransaction',
    '../src/services/withdrawalService',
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
   '../src/models/PayoutTransaction', '../src/services/withdrawalService',
  ].forEach(m => delete require.cache[require.resolve(m)]);

  const { createTables } = require('../src/db/schema');
  createTables();

  const { execute } = require.cache[require.resolve('../src/db/database')].exports;
  userId = crypto.randomUUID();
  const brandId = crypto.randomUUID();
  execute('INSERT INTO users (id, name, withdrawable_balance) VALUES (?, ?, 500)', [userId, 'Withdrawal User']);
  execute('INSERT INTO brands (id, name) VALUES (?, ?)', [brandId, 'W Brand']);
});

after(() => {
  if (testDb) testDb.close();
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
});

describe('WithdrawalService', () => {
  it('should successfully debit balance on withdrawal', () => {
    const WithdrawalService = require('../src/services/withdrawalService');

    const result = WithdrawalService.requestWithdrawal(userId, 200, null);

    assert.strictEqual(result.success, true);
    assert.ok(result.transaction);
    assert.strictEqual(result.transaction.type, 'withdrawal');
    assert.strictEqual(result.transaction.amount, -200);
    assert.strictEqual(result.transaction.status, 'initiated');
    assert.strictEqual(result.remaining_balance, 300);
  });

  it('should enforce 24hr cooldown', () => {
    const WithdrawalService = require('../src/services/withdrawalService');

    const result = WithdrawalService.requestWithdrawal(userId, 100, null);

    assert.strictEqual(result.success, false);
    assert.strictEqual(result.statusCode, 429);
    assert.ok(result.error.includes('cooldown'));
    assert.ok(result.retryAfterMs > 0);
  });

  it('should reject insufficient balance', () => {
    const { execute } = require.cache[require.resolve('../src/db/database')].exports;
    const WithdrawalService = require('../src/services/withdrawalService');

    // Reset cooldown so we can test balance
    execute('UPDATE users SET last_withdrawal_at = NULL WHERE id = ?', [userId]);

    const result = WithdrawalService.requestWithdrawal(userId, 999999, null);

    assert.strictEqual(result.success, false);
    assert.strictEqual(result.statusCode, 400);
    assert.ok(result.error.includes('Insufficient'));
  });

  it('should reject withdrawal with 0 or negative amount', () => {
    const WithdrawalService = require('../src/services/withdrawalService');

    const result1 = WithdrawalService.requestWithdrawal(userId, 0, null);
    assert.strictEqual(result1.success, false);

    const result2 = WithdrawalService.requestWithdrawal(userId, -50, null);
    assert.strictEqual(result2.success, false);
  });

  it('should return existing transaction for duplicate idempotency key', () => {
    const { execute } = require.cache[require.resolve('../src/db/database')].exports;
    const WithdrawalService = require('../src/services/withdrawalService');

    execute('UPDATE users SET last_withdrawal_at = NULL WHERE id = ?', [userId]);
    const key = 'test-idempotency-key-123';

    const result1 = WithdrawalService.requestWithdrawal(userId, 50, key);
    assert.strictEqual(result1.success, true);

    const result2 = WithdrawalService.requestWithdrawal(userId, 50, key);
    assert.strictEqual(result2.success, true);
    assert.strictEqual(result2.transaction.id, result1.transaction.id);
    assert.ok(result2.message.includes('Duplicate'));
  });
});
