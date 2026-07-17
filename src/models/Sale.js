const { queryAll, queryOne, execute } = require('../db/database');

/**
 * Sale model — represents an affiliate sale with advance payout tracking and reconciliation.
 */
class Sale {
  constructor(row) {
    this.id = row.id;
    this.user_id = row.user_id;
    this.brand_id = row.brand_id;
    this.earning = row.earning;
    this.status = row.status;
    this.advance_paid = row.advance_paid;
    this.advance_paid_at = row.advance_paid_at;
    this.reconciled_at = row.reconciled_at;
    this.created_at = row.created_at;
    // Joined fields (may be undefined if not joined)
    this.user_name = row.user_name;
    this.brand_name = row.brand_name;
  }

  /**
   * Find a sale by ID.
   * @param {string} id
   * @returns {Sale|null}
   */
  static findById(id) {
    const row = queryOne(`
      SELECT s.*, u.name AS user_name, b.name AS brand_name
      FROM sales s
      JOIN users u ON s.user_id = u.id
      JOIN brands b ON s.brand_id = b.id
      WHERE s.id = ?
    `, [id]);
    return row ? new Sale(row) : null;
  }

  /**
   * Find all sales, optionally filtered by user.
   * @param {string|null} userId
   * @returns {Sale[]}
   */
  static findByUserId(userId) {
    let query = `
      SELECT s.*, u.name AS user_name, b.name AS brand_name
      FROM sales s
      JOIN users u ON s.user_id = u.id
      JOIN brands b ON s.brand_id = b.id
    `;
    const params = [];
    if (userId) {
      query += ' WHERE s.user_id = ?';
      params.push(userId);
    }
    query += ' ORDER BY s.created_at DESC';
    return queryAll(query, params).map(r => new Sale(r));
  }

  /**
   * Find all sales eligible for advance payout:
   *   status = 'pending' AND advance_paid = 0
   * @returns {Sale[]}
   */
  static findEligibleForAdvance() {
    const rows = queryAll(`
      SELECT s.*, u.name AS user_name, b.name AS brand_name
      FROM sales s
      JOIN users u ON s.user_id = u.id
      JOIN brands b ON s.brand_id = b.id
      WHERE s.status = 'pending' AND s.advance_paid = 0
    `);
    return rows.map(r => new Sale(r));
  }

  /**
   * Create a new sale.
   * @param {{ id: string, user_id: string, brand_id: string, earning: number }} data
   * @returns {Sale}
   */
  static create(data) {
    execute(`
      INSERT INTO sales (id, user_id, brand_id, earning, status, created_at)
      VALUES (?, ?, ?, ?, 'pending', datetime('now'))
    `, [data.id, data.user_id, data.brand_id, data.earning]);
    return Sale.findById(data.id);
  }

  /**
   * Check if this sale is eligible for advance payout.
   * @returns {boolean}
   */
  isEligibleForAdvance() {
    return this.status === 'pending' && this.advance_paid === 0;
  }

  /**
   * Mark the advance as paid for this sale.
   * @param {number} amount - The advance amount (10% of earning)
   */
  markAdvancePaid(amount) {
    execute(`
      UPDATE sales SET advance_paid = ?, advance_paid_at = datetime('now')
      WHERE id = ? AND advance_paid = 0 AND status = 'pending'
    `, [amount, this.id]);
    this.advance_paid = amount;
    this.advance_paid_at = new Date().toISOString();
  }

  /**
   * Reconcile the sale — set status to approved or rejected.
   * Guards against re-reconciliation.
   * @param {string} newStatus - 'approved' or 'rejected'
   * @returns {{ success: boolean, error?: string }}
   */
  reconcile(newStatus) {
    if (!['approved', 'rejected'].includes(newStatus)) {
      return { success: false, error: 'Status must be "approved" or "rejected"' };
    }
    if (this.reconciled_at !== null) {
      return { success: false, error: 'Sale has already been reconciled' };
    }
    if (this.status !== 'pending') {
      return { success: false, error: 'Only pending sales can be reconciled' };
    }

    execute(`
      UPDATE sales SET status = ?, reconciled_at = datetime('now')
      WHERE id = ? AND reconciled_at IS NULL
    `, [newStatus, this.id]);

    this.status = newStatus;
    this.reconciled_at = new Date().toISOString();
    return { success: true };
  }

  /**
   * Serialize to plain object.
   */
  toJSON() {
    return {
      id: this.id,
      user_id: this.user_id,
      brand_id: this.brand_id,
      user_name: this.user_name,
      brand_name: this.brand_name,
      earning: this.earning,
      status: this.status,
      advance_paid: this.advance_paid,
      advance_paid_at: this.advance_paid_at,
      reconciled_at: this.reconciled_at,
      created_at: this.created_at,
    };
  }
}

module.exports = Sale;
