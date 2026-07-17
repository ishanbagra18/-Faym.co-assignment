const express = require('express');
const router = express.Router();
const User = require('../models/User');
const PayoutTransaction = require('../models/PayoutTransaction');

/**
 * GET /api/users
 * List all users with their balance and withdrawal status.
 */
router.get('/', (req, res) => {
  try {
    const users = User.getAll();
    res.json({ users: users.map(u => u.toJSON()) });
  } catch (err) {
    console.error('GET /api/users error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /api/users/:id/balance
 * Get current withdrawable balance and withdrawal status for a user.
 */
router.get('/:id/balance', (req, res) => {
  try {
    const user = User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(user.toJSON());
  } catch (err) {
    console.error('GET /api/users/:id/balance error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /api/users/:id/transactions
 * Get full transaction ledger/history for a user.
 */
router.get('/:id/transactions', (req, res) => {
  try {
    const user = User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const transactions = PayoutTransaction.findByUserId(req.params.id);
    res.json({
      user_id: user.id,
      user_name: user.name,
      transactions: transactions.map(t => t.toJSON()),
    });
  } catch (err) {
    console.error('GET /api/users/:id/transactions error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
