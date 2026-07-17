const express = require('express');
const router = express.Router();
const WithdrawalService = require('../services/withdrawalService');
const PayoutRecoveryService = require('../services/payoutRecoveryService');

/**
 * POST /api/withdrawals
 * User requests a withdrawal.
 * Body: { userId, amount }
 * Header: X-Idempotency-Key (optional, recommended)
 */
router.post('/', (req, res) => {
  try {
    const { userId, amount } = req.body;
    const idempotencyKey = req.headers['x-idempotency-key'] || null;

    const result = WithdrawalService.requestWithdrawal(userId, amount, idempotencyKey);

    if (!result.success) {
      const statusCode = result.statusCode || 400;
      const response = { error: result.error };
      if (result.retryAfterMs) {
        response.retry_after_ms = result.retryAfterMs;
        response.retry_after_date = result.retryAfterDate;
      }
      return res.status(statusCode).json(response);
    }

    res.status(201).json(result);
  } catch (err) {
    console.error('POST /api/withdrawals error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /api/withdrawals/:id/fail
 * Mark a withdrawal as failed/cancelled/rejected — triggers recovery.
 * Body: { status: 'failed' | 'cancelled' | 'rejected' }
 */
router.post('/:id/fail', (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!status) {
      return res.status(400).json({ error: 'Missing required field: status' });
    }

    const result = PayoutRecoveryService.markFailed(id, status);

    if (!result.success) {
      return res.status(result.statusCode || 400).json({ error: result.error });
    }

    res.json(result);
  } catch (err) {
    console.error('POST /api/withdrawals/:id/fail error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
