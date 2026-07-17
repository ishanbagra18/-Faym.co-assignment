const { queryAll, queryOne, execute } = require('../db/database');

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

/**
 * User model — manages balance, withdrawal cooldown, and balance operations.
 */
class User {
  constructor(row) {
    this.id = row.id;
    this.name = row.name;
    this.withdrawable_balance = row.withdrawable_balance;
    this.last_withdrawal_at = row.last_withdrawal_at;
  }

  /**
   * Find a user by ID.
   * @param {string} id
   * @returns {User|null}
   */
  static findById(id) {
    const row = queryOne('SELECT * FROM users WHERE id = ?', [id]);
    return row ? new User(row) : null;
  }

  /**
   * Get all users.
   * @returns {User[]}
   */
  static getAll() {
    const rows = queryAll('SELECT * FROM users ORDER BY name');
    return rows.map(r => new User(r));
  }

  /**
   * Check if the user can withdraw (24hr cooldown rule).
   * @returns {{ allowed: boolean, retryAfterMs: number|null, retryAfterDate: string|null }}
   */
  canWithdraw() {
    if (!this.last_withdrawal_at) {
      return { allowed: true, retryAfterMs: null, retryAfterDate: null };
    }

    // Handle both SQLite datetime format (no Z) and ISO format (with Z)
    const tsStr = this.last_withdrawal_at.endsWith('Z') ? this.last_withdrawal_at : this.last_withdrawal_at + 'Z';
    const lastWithdrawal = new Date(tsStr).getTime();
    const now = Date.now();
    const elapsed = now - lastWithdrawal;

    if (elapsed < TWENTY_FOUR_HOURS_MS) {
      const retryAfterMs = TWENTY_FOUR_HOURS_MS - elapsed;
      const retryAfterDate = new Date(lastWithdrawal + TWENTY_FOUR_HOURS_MS).toISOString();
      return { allowed: false, retryAfterMs, retryAfterDate };
    }

    return { allowed: true, retryAfterMs: null, retryAfterDate: null };
  }

  /**
   * Credit (add) an amount to the user's withdrawable balance.
   * @param {number} amount - Must be positive
   */
  creditBalance(amount) {
    if (amount <= 0) throw new Error('Credit amount must be positive');
    execute('UPDATE users SET withdrawable_balance = withdrawable_balance + ? WHERE id = ?', [amount, this.id]);
    this.withdrawable_balance += amount;
  }

  /**
   * Debit (subtract) an amount from the user's withdrawable balance.
   * Allows negative balance (user has "debt" from clawbacks).
   * @param {number} amount - Must be positive
   */
  debitBalance(amount) {
    if (amount <= 0) throw new Error('Debit amount must be positive');
    execute('UPDATE users SET withdrawable_balance = withdrawable_balance - ? WHERE id = ?', [amount, this.id]);
    this.withdrawable_balance -= amount;
  }

  /**
   * Update the last_withdrawal_at timestamp.
   * @param {string|null} timestamp - ISO string or null to reset
   */
  updateLastWithdrawalAt(timestamp) {
    execute('UPDATE users SET last_withdrawal_at = ? WHERE id = ?', [timestamp, this.id]);
    this.last_withdrawal_at = timestamp;
  }

  /**
   * Serialize to plain object.
   */
  toJSON() {
    const withdrawStatus = this.canWithdraw();
    return {
      id: this.id,
      name: this.name,
      withdrawable_balance: this.withdrawable_balance,
      last_withdrawal_at: this.last_withdrawal_at,
      can_withdraw: withdrawStatus.allowed,
      retry_after_ms: withdrawStatus.retryAfterMs,
      retry_after_date: withdrawStatus.retryAfterDate,
    };
  }
}

module.exports = User;
