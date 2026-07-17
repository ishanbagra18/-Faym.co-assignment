const crypto = require('crypto');
const { beginTransaction, commitTransaction, rollbackTransaction } = require('../db/database');
const Sale = require('../models/Sale');
const User = require('../models/User');
const PayoutTransaction = require('../models/PayoutTransaction');

/**
 * ReconciliationService — handles Rule 2: admin reconciliation of sales.
 *
 * Business Logic (line by line):
 * 1. Admin calls API to update sale status: pending → approved or pending → rejected.
 * 2. If Approved:
 *    - final_payout = earning - advance_paid
 *    - Credit final_payout to user's balance
 *    - Log a final_adjustment transaction with positive amount
 * 3. If Rejected:
 *    - adjustment = -advance_paid (clawback the advance)
 *    - Debit this amount from user's balance
 *    - Log a final_adjustment transaction with negative amount
 * 4. Update sale: status = newStatus, reconciled_at = now()
 *
 * Edge Cases:
 * - Sale never got advance (advance_paid=0):
 *   → approved: full earning is paid. rejected: 0 adjustment.
 * - Already reconciled: blocked via reconciled_at IS NULL check (409 Conflict).
 * - Negative balance after clawback: allowed (user has "debt").
 */
class ReconciliationService {
  /**
   * Reconcile a sale — approve or reject it.
   * @param {string} saleId
   * @param {string} newStatus - 'approved' or 'rejected'
   * @returns {{ success: boolean, sale?: object, transaction?: object, error?: string, statusCode?: number }}
   */
  static reconcile(saleId, newStatus) {
    // Validate status input
    if (!['approved', 'rejected'].includes(newStatus)) {
      return {
        success: false,
        error: 'Status must be "approved" or "rejected"',
        statusCode: 400,
      };
    }

    let result;

    try {
      beginTransaction();

      // Find the sale
      const sale = Sale.findById(saleId);
      if (!sale) {
        rollbackTransaction();
        return { success: false, error: 'Sale not found', statusCode: 404 };
      }

      // Guard: already reconciled
      if (sale.reconciled_at !== null) {
        rollbackTransaction();
        return {
          success: false,
          error: 'Sale has already been reconciled',
          statusCode: 409,
        };
      }

      // Guard: must be pending
      if (sale.status !== 'pending') {
        rollbackTransaction();
        return {
          success: false,
          error: `Sale status is "${sale.status}", only pending sales can be reconciled`,
          statusCode: 400,
        };
      }

      const user = User.findById(sale.user_id);
      let adjustmentAmount;

      if (newStatus === 'approved') {
        // Approved: pay the remaining amount (earning minus advance already paid)
        adjustmentAmount = parseFloat((sale.earning - sale.advance_paid).toFixed(2));
        if (adjustmentAmount > 0) {
          user.creditBalance(adjustmentAmount);
        }
      } else {
        // Rejected: claw back the advance that was wrongly paid
        adjustmentAmount = parseFloat((-sale.advance_paid).toFixed(2));
        if (sale.advance_paid > 0) {
          user.debitBalance(sale.advance_paid);
        }
      }

      // Log the adjustment transaction
      const txnId = crypto.randomUUID();
      const transaction = PayoutTransaction.create({
        id: txnId,
        user_id: sale.user_id,
        sale_id: sale.id,
        type: 'final_adjustment',
        amount: adjustmentAmount,
        status: 'completed',
      });

      // Update the sale status and reconciled_at
      sale.reconcile(newStatus);

      // Re-fetch to get latest state
      const updatedSale = Sale.findById(saleId);
      const updatedUser = User.findById(sale.user_id);

      result = {
        success: true,
        sale: updatedSale.toJSON(),
        transaction: transaction.toJSON(),
        user_balance: updatedUser.withdrawable_balance,
      };

      commitTransaction();
    } catch (err) {
      rollbackTransaction();
      throw err;
    }

    return result;
  }
}

module.exports = ReconciliationService;
