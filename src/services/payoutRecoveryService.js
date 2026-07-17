const { beginTransaction, commitTransaction, rollbackTransaction } = require('../db/database');
const User = require('../models/User');
const PayoutTransaction = require('../models/PayoutTransaction');

/**
 * PayoutRecoveryService — handles Q2: failed payout recovery.
 *
 * Business Logic:
 * 1. A withdrawal transaction can move to failed/cancelled/rejected.
 * 2. When this status change happens:
 *    a. Update the transaction's status to the terminal state.
 *    b. Re-credit the transaction's amount back to users.withdrawable_balance.
 *    c. Reset last_withdrawal_at to null (so user can retry immediately).
 * 3. The transaction is kept for audit trail — never deleted.
 *
 * Design Decision: We reset last_withdrawal_at on failure because the user
 * shouldn't be penalized for a bank/system failure that wasn't their fault.
 *
 * Future Consideration: Partial failures (withdrawal split across payment rails)
 * are out of scope but should be handled in production by tracking partial amounts.
 */
class PayoutRecoveryService {
  /**
   * Mark a withdrawal as failed and trigger balance recovery.
   * @param {string} transactionId
   * @param {string} terminalStatus - 'failed', 'cancelled', or 'rejected'
   * @returns {{ success: boolean, transaction?: object, error?: string, statusCode?: number, user_balance?: number }}
   */
  static markFailed(transactionId, terminalStatus) {
    // Validate terminal status
    if (!['failed', 'cancelled', 'rejected'].includes(terminalStatus)) {
      return {
        success: false,
        error: 'Status must be "failed", "cancelled", or "rejected"',
        statusCode: 400,
      };
    }

    let result;

    try {
      beginTransaction();

      // Find the transaction
      const transaction = PayoutTransaction.findById(transactionId);
      if (!transaction) {
        rollbackTransaction();
        return { success: false, error: 'Transaction not found', statusCode: 404 };
      }

      // Validate it's a withdrawal
      if (transaction.type !== 'withdrawal') {
        rollbackTransaction();
        return {
          success: false,
          error: `Only withdrawal transactions can be marked as failed. This is a "${transaction.type}" transaction.`,
          statusCode: 400,
        };
      }

      // Validate current status is 'initiated' (can only fail from initiated state)
      if (transaction.status !== 'initiated') {
        rollbackTransaction();
        return {
          success: false,
          error: `Transaction is already in terminal state: "${transaction.status}". Cannot change status again.`,
          statusCode: 409,
        };
      }

      // Mark as failed — this triggers reverse() internally which:
      //   1. Re-credits the amount to user's balance
      //   2. Resets last_withdrawal_at to null
      const markResult = transaction.markFailed(terminalStatus);
      if (!markResult.success) {
        rollbackTransaction();
        return { success: false, error: markResult.error, statusCode: 400 };
      }

      // Re-fetch updated state
      const updatedTransaction = PayoutTransaction.findById(transactionId);
      const user = User.findById(transaction.user_id);

      result = {
        success: true,
        transaction: updatedTransaction.toJSON(),
        user_balance: user.withdrawable_balance,
        message: `Withdrawal marked as "${terminalStatus}". Amount re-credited to user balance. Withdrawal cooldown reset.`,
      };

      commitTransaction();
    } catch (err) {
      rollbackTransaction();
      throw err;
    }

    return result;
  }
}

module.exports = PayoutRecoveryService;
