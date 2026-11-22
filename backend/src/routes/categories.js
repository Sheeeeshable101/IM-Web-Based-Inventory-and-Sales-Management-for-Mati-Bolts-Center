const express = require('express');
const db = require('../db');
const { wrap, requireFields } = require('./common');
const { requireAdmin } = require('../middleware/auth');

const router = express.Router();

router.get('/categories', wrap(async (req, res) => {
  const [rows, productCounts] = await Promise.all([
    db.allRows(() => db.client
      .from('category')
      .select('id:category_id, name:category_name, description')
      .order('category_name')),
    db.execute(db.client.rpc('api_category_product_counts'))
  ]);
  const counts = new Map(productCounts.map((row) => [String(row.category_id), Number(row.product_count)]));
  res.json(rows.map((category) => ({
    ...category,
    product_count: counts.get(String(category.id)) || 0
  })));
}));

router.post('/categories', requireAdmin, wrap(async (req, res) => {
  requireFields(req.body, ['name']);
  const category = await db.execute(db.client
    .from('category')
    .insert({ category_name: String(req.body.name).trim(), description: req.body.description || null })
    .select('id:category_id')
    .single());
  res.status(201).json({ id: category.id });
}));

module.exports = router;
