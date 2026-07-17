const crypto = require('crypto');
const { beginTransaction, commitTransaction, rollbackTransaction } = require('../db/database');
const User = require('../models/User');
const PayoutTransaction = require('../models/PayoutTransaction');

/**
 * In-memory store for idempotency keys.
 * Maps idempotencyKey → transactionId to prevent duplicate withdrawals.
 * In production, this would be a DB table or Redis.
 */
const idempotencyStore = new Map();

/**
 * WithdrawalService — handles Rule 3: withdrawal with 24hr restriction.
 *
 * Business Logic:
 * 1. Validate user exists, amount > 0, and amount ≤ withdrawable_balance.
 * 2. Check 24hr cooldown: if now() - last_withdrawal_at < 24hrs, reject with 429.
 * 3. Check idempotency key to prevent duplicate requests.
 * 4. Inside a transaction:
 *    a. Debit user's balance.
 *    b. Create payout_transactions row (type=withdrawal, status=initiated).
 *    c. Update last_withdrawal_at = now().
 * 5. Return the transaction.
 */
class WithdrawalService {
  /**
   * Process a withdrawal request.
   * @param {string} userId
   * @param {number} amount
   * @param {string|null} idempotencyKey
   * @returns {{ success: boolean, transaction?: object, error?: string, statusCode?: number, retryAfterMs?: number, retryAfterDate?: string }}
   */
  static requestWithdrawal(userId, amount, idempotencyKey) {
    // Step 1: Validate inputs
    if (!userId) {
      return { success: false, error: 'userId is required', statusCode: 400 };
    }
    if (!amount || amount <= 0) {
      return { success: false, error: 'Amount must be greater than 0', statusCode: 400 };
    }

    // Check idempotency key (if provided)
    if (idempotencyKey && idempotencyStore.has(idempotencyKey)) {
      const existingTxnId = idempotencyStore.get(idempotencyKey);
      const existingTxn = PayoutTransaction.findById(existingTxnId);
      return {
        success: true,
        transaction: existingTxn.toJSON(),
        message: 'Duplicate request — returning existing transaction',
      };
    }

    let result;

    try {
      beginTransaction();

      const user = User.findById(userId);
      if (!user) {
        rollbackTransaction();
        return { success: false, error: 'User not found', statusCode: 404 };
      }

      // Step 1 (cont): Check sufficient balance
      if (user.withdrawable_balance <= 0) {
        rollbackTransaction();
        return {
          success: false,
          error: 'Insufficient balance — withdrawable balance is zero or negative',
          statusCode: 400,
        };
      }
      if (amount > user.withdrawable_balance) {
        rollbackTransaction();
        return {
          success: false,
          error: `Insufficient balance. Available: ${user.withdrawable_balance.toFixed(2)}, Requested: ${amount.toFixed(2)}`,
          statusCode: 400,
        };
      }

      // Step 2: Check 24hr cooldown
      const withdrawStatus = user.canWithdraw();
      if (!withdrawStatus.allowed) {
        rollbackTransaction();
        return {
          success: false,
          error: 'Withdrawal cooldown active — you can only withdraw once every 24 hours',
          statusCode: 429,
          retryAfterMs: withdrawStatus.retryAfterMs,
          retryAfterDate: withdrawStatus.retryAfterDate,
        };
      }

      // Step 4a: Debit user's balance
      user.debitBalance(amount);

      // Step 4b: Create withdrawal transaction (status=initiated, amount stored as negative for debit)
      const txnId = crypto.randomUUID();
      const transaction = PayoutTransaction.create({
        id: txnId,
        user_id: userId,
        sale_id: null,
        type: 'withdrawal',
        amount: -amount, // Negative because it's a debit
        status: 'initiated',
      });

      // Step 4c: Update last_withdrawal_at
      user.updateLastWithdrawalAt(new Date().toISOString());

      // Store idempotency key
      if (idempotencyKey) {
        idempotencyStore.set(idempotencyKey, txnId);
      }

      const updatedUser = User.findById(userId);

      result = {
        success: true,
        transaction: transaction.toJSON(),
        remaining_balance: updatedUser.withdrawable_balance,
      };

      commitTransaction();
    } catch (err) {
      rollbackTransaction();
      throw err;
    }

    return result;
  }
}

module.exports = WithdrawalService;
