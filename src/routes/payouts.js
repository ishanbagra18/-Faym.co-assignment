const express = require('express');
const router = express.Router();
const AdvancePayoutService = require('../services/advancePayoutService');

/**
 * POST /api/payouts/advance/run
 * Trigger the advance payout batch job.
 * Processes all eligible pending sales (status=pending, advance_paid=0),
 * paying 10% advance for each.
 */
router.post('/advance/run', (req, res) => {
  try {
    const result = AdvancePayoutService.run();
    res.json({
      success: true,
      message: `Processed ${result.processedCount} sales, total advance paid: ₹${result.totalAdvancePaid.toFixed(2)}`,
      ...result,
    });
  } catch (err) {
    console.error('POST /api/payouts/advance/run error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
