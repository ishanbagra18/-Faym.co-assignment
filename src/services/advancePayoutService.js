const crypto = require('crypto');
const { beginTransaction, commitTransaction, rollbackTransaction } = require('../db/database');
const Sale = require('../models/Sale');
const User = require('../models/User');
const PayoutTransaction = require('../models/PayoutTransaction');

/**
 * AdvancePayoutService — handles Rule 1: 10% advance payout on pending sales.
 *
 * Business Logic (line by line):
 * 1. Find all sales where status='pending' AND advance_paid=0.
 * 2. For each eligible sale, calculate advance_amount = earning * 0.10.
 * 3. Create a payout_transactions row (type=advance_payout, status=completed).
 * 4. Update the sale: advance_paid = advance_amount, advance_paid_at = now().
 * 5. Credit advance_amount into users.withdrawable_balance.
 *
 * Idempotency: Uses BEGIN IMMEDIATE transaction. SQLite serializes all writes,
 * so even if this job runs concurrently, only one instance can execute at a time.
 * The advance_paid=0 check in the query ensures a sale never receives advance twice.
 */
class AdvancePayoutService {
  /**
   * Run the advance payout batch job for all eligible pending sales.
   * @returns {{ processedCount: number, totalAdvancePaid: number, details: object[] }}
   */
  static run() {
    const details = [];
    let processedCount = 0;
    let totalAdvancePaid = 0;

    try {
      // BEGIN IMMEDIATE ensures exclusive write lock from the start
      beginTransaction();

      // Step 1: Find all eligible sales (status=pending, advance_paid=0)
      const eligibleSales = Sale.findEligibleForAdvance();

      for (const sale of eligibleSales) {
        // Step 2: Calculate advance amount (10% of earning)
        const advanceAmount = parseFloat((sale.earning * 0.10).toFixed(2));

        // Step 3: Create ledger entry
        const txnId = crypto.randomUUID();
        PayoutTransaction.create({
          id: txnId,
          user_id: sale.user_id,
          sale_id: sale.id,
          type: 'advance_payout',
          amount: advanceAmount,
          status: 'completed',
        });

        // Step 4: Mark advance as paid on the sale
        sale.markAdvancePaid(advanceAmount);

        // Step 5: Credit user's withdrawable balance
        const user = User.findById(sale.user_id);
        user.creditBalance(advanceAmount);

        processedCount++;
        totalAdvancePaid += advanceAmount;
        details.push({
          sale_id: sale.id,
          user_id: sale.user_id,
          user_name: sale.user_name,
          earning: sale.earning,
          advance_paid: advanceAmount,
          transaction_id: txnId,
        });
      }

      commitTransaction();
    } catch (err) {
      rollbackTransaction();
      throw err;
    }

    return { processedCount, totalAdvancePaid, details };
  }
}

module.exports = AdvancePayoutService;
