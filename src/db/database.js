const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', '..', 'payout.db');

let db = null;
let inTransaction = false;

/**
 * Initialize the SQLite database using sql.js (pure JS, no native compilation).
 * Loads existing DB file if present, otherwise creates a new in-memory DB.
 * @returns {Promise<import('sql.js').Database>}
 */
async function getDb() {
  if (db) return db;

  const SQL = await initSqlJs();

  // Load existing DB file if it exists
  if (fs.existsSync(DB_PATH)) {
    const buffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(buffer);
  } else {
    db = new SQL.Database();
  }

  // Enable foreign keys
  db.run('PRAGMA foreign_keys = ON');

  return db;
}

/**
 * Save the current in-memory database to disk.
 */
function saveDb() {
  if (!db) return;
  if (inTransaction) {
    // Skip exporting while inside a transaction to prevent sql.js error
    return;
  }
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(DB_PATH, buffer);
}

/**
 * Get the DB instance synchronously (must call getDb() first to initialize).
 * @returns {import('sql.js').Database}
 */
function getDbSync() {
  if (!db) throw new Error('Database not initialized. Call getDb() first.');
  return db;
}

/**
 * Close the database connection.
 */
function closeDb() {
  if (db) {
    saveDb();
    db.close();
    db = null;
  }
}

/**
 * Begin a database transaction.
 */
function beginTransaction() {
  const d = getDbSync();
  d.run('BEGIN IMMEDIATE');
  inTransaction = true;
}

/**
 * Commit the active database transaction and save DB.
 */
function commitTransaction() {
  const d = getDbSync();
  d.run('COMMIT');
  inTransaction = false;
  saveDb();
}

/**
 * Rollback the active database transaction.
 */
function rollbackTransaction() {
  const d = getDbSync();
  try {
    d.run('ROLLBACK');
  } catch (err) {
    // Ignore error if transaction has already rolled back or was never active
  }
  inTransaction = false;
}

/**
 * Helper: Run a query and return all results as an array of objects.
 * @param {string} sql
 * @param {any[]} params
 * @returns {object[]}
 */
function queryAll(sql, params = []) {
  const d = getDbSync();
  const stmt = d.prepare(sql);
  stmt.bind(params);
  const results = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject());
  }
  stmt.free();
  return results;
}

/**
 * Helper: Run a query and return the first result as an object or null.
 * @param {string} sql
 * @param {any[]} params
 * @returns {object|null}
 */
function queryOne(sql, params = []) {
  const results = queryAll(sql, params);
  return results.length > 0 ? results[0] : null;
}

/**
 * Helper: Execute a statement (INSERT, UPDATE, DELETE) without returning rows.
 * @param {string} sql
 * @param {any[]} params
 */
function execute(sql, params = []) {
  const d = getDbSync();
  d.run(sql, params);
  saveDb(); // Persist after every write (will be skipped if inTransaction is true)
}

/**
 * Helper: Execute raw SQL (for multi-statement like CREATE TABLE).
 * @param {string} sql
 */
function execRaw(sql) {
  const d = getDbSync();
  d.exec(sql);
  saveDb();
}

module.exports = {
  getDb,
  getDbSync,
  saveDb,
  closeDb,
  beginTransaction,
  commitTransaction,
  rollbackTransaction,
  queryAll,
  queryOne,
  execute,
  execRaw,
  DB_PATH
};
