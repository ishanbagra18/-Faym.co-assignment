const { queryAll, queryOne, execute } = require('../db/database');
const User = require('./User');

/**
 * PayoutTransaction model — immutable ledger entry for every money movement.
 * Types: advance_payout, final_adjustment, withdrawal
 */
class PayoutTransaction {
  constructor(row) {
    this.id = row.id;
    this.user_id = row.user_id;
    this.sale_id = row.sale_id;
    this.type = row.type;
    this.amount = row.amount;
    this.status = row.status;
    this.created_at = row.created_at;
  }

  /**
   * Find a transaction by ID.
   * @param {string} id
   * @returns {PayoutTransaction|null}
   */
  static findById(id) {
    const row = queryOne('SELECT * FROM payout_transactions WHERE id = ?', [id]);
    return row ? new PayoutTransaction(row) : null;
  }

  /**
   * Find all transactions for a user, ordered by most recent first.
   * @param {string} userId
   * @returns {PayoutTransaction[]}
   */
  static findByUserId(userId) {
    const rows = queryAll(
      'SELECT * FROM payout_transactions WHERE user_id = ? ORDER BY created_at DESC',
      [userId]
    );
    return rows.map(r => new PayoutTransaction(r));
  }

  /**
   * Create a new transaction.
   * @param {{ id: string, user_id: string, sale_id?: string, type: string, amount: number, status: string }} data
   * @returns {PayoutTransaction}
   */
  static create(data) {
    execute(`
      INSERT INTO payout_transactions (id, user_id, sale_id, type, amount, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
    `, [data.id, data.user_id, data.sale_id || null, data.type, data.amount, data.status]);
    return PayoutTransaction.findById(data.id);
  }

  /**
   * Mark transaction as completed.
   */
  markCompleted() {
    execute('UPDATE payout_transactions SET status = ? WHERE id = ?', ['completed', this.id]);
    this.status = 'completed';
  }

  /**
   * Mark transaction as failed/cancelled/rejected and trigger balance recovery.
   * Only valid for withdrawal transactions with status 'initiated'.
   * @param {string} terminalStatus - 'failed', 'cancelled', or 'rejected'
   * @returns {{ success: boolean, error?: string }}
   */
  markFailed(terminalStatus) {
    if (!['failed', 'cancelled', 'rejected'].includes(terminalStatus)) {
      return { success: false, error: 'Terminal status must be "failed", "cancelled", or "rejected"' };
    }
    if (this.type !== 'withdrawal') {
      return { success: false, error: 'Only withdrawal transactions can be marked as failed' };
    }
    if (this.status !== 'initiated') {
      return { success: false, error: `Transaction is already in terminal state: ${this.status}` };
    }

    // Update status
    execute('UPDATE payout_transactions SET status = ? WHERE id = ?', [terminalStatus, this.id]);
    this.status = terminalStatus;

    // Trigger balance recovery
    this.reverse();

    return { success: true };
  }

  /**
   * Reverse this transaction — re-credit the amount back to the user's balance
   * and reset their last_withdrawal_at so they can retry immediately.
   */
  reverse() {
    const user = User.findById(this.user_id);
    if (!user) throw new Error(`User ${this.user_id} not found for reversal`);

    // The withdrawal amount is stored as a negative number (debit),
    // so we credit back the absolute value
    const creditAmount = Math.abs(this.amount);
    user.creditBalance(creditAmount);

    // Reset last_withdrawal_at so user isn't penalized for a system failure
    user.updateLastWithdrawalAt(null);
  }

  /**
   * Serialize to plain object.
   */
  toJSON() {
    return {
      id: this.id,
      user_id: this.user_id,
      sale_id: this.sale_id,
      type: this.type,
      amount: this.amount,
      status: this.status,
      created_at: this.created_at,
    };
  }
}

module.exports = PayoutTransaction;
