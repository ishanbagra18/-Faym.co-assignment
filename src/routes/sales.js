const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const Sale = require('../models/Sale');
const User = require('../models/User');
const ReconciliationService = require('../services/reconciliationService');
const { queryOne } = require('../db/database');

/**
 * POST /api/sales
 * Create a new sale (for seeding/testing).
 * Body: { user_id, brand_id, earning }
 */
router.post('/', (req, res) => {
  try {
    const { user_id, brand_id, earning } = req.body;

    // Validate required fields
    if (!user_id || !brand_id || !earning) {
      return res.status(400).json({
        error: 'Missing required fields: user_id, brand_id, earning',
      });
    }

    // Validate earning is positive
    if (typeof earning !== 'number' || earning <= 0) {
      return res.status(400).json({
        error: 'Earning must be a positive number',
      });
    }

    // Validate user exists
    const user = User.findById(user_id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Validate brand exists
    const brand = queryOne('SELECT * FROM brands WHERE id = ?', [brand_id]);
    if (!brand) {
      return res.status(404).json({ error: 'Brand not found' });
    }

    const sale = Sale.create({
      id: crypto.randomUUID(),
      user_id,
      brand_id,
      earning,
    });

    res.status(201).json({ success: true, sale: sale.toJSON() });
  } catch (err) {
    console.error('POST /api/sales error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /api/sales
 * List all sales, optionally filtered by userId.
 * Query: ?userId=<uuid>
 */
router.get('/', (req, res) => {
  try {
    const { userId } = req.query;
    const sales = Sale.findByUserId(userId || null);
    res.json({ sales: sales.map(s => s.toJSON()) });
  } catch (err) {
    console.error('GET /api/sales error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /api/sales/:id/reconcile
 * Admin reconciles a sale — approve or reject.
 * Body: { status: 'approved' | 'rejected' }
 */
router.post('/:id/reconcile', (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!status) {
      return res.status(400).json({ error: 'Missing required field: status' });
    }

    const result = ReconciliationService.reconcile(id, status);

    if (!result.success) {
      return res.status(result.statusCode || 400).json({ error: result.error });
    }

    res.json(result);
  } catch (err) {
    console.error('POST /api/sales/:id/reconcile error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
