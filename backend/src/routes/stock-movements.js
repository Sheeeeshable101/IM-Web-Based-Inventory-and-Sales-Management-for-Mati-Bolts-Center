const express = require('express');
const db = require('../db');
const {
  HttpError,
  wrap,
  parseInput,
  positiveInteger,
  nullableId,
  validDate,
  requireStaff
} = require('./common');

const router = express.Router();
const sharedSchemas = import('../../../shared/schemas.js');
const allowedTypes = new Set([
  'Stock-in',
  'Sale',
  'Order Cancelled',
  'Adjustment',
  'Order Adjustment',
  'Order Reversal'
]);

function nextDate(value) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

router.get('/stock-movements', requireStaff, wrap(async (req, res) => {
  const page = req.query.page === undefined ? 1 : positiveInteger(req.query.page, 'page');
  const pageSize = req.query.page_size === undefined ? 25 : positiveInteger(req.query.page_size, 'page_size');
  if (page > 100000 || pageSize > 100) {
    throw new HttpError(400, 'page must be at most 100000 and page_size must be at most 100.');
  }
  const productId = nullableId(req.query.product_id, 'product_id');
  const movementType = req.query.movement_type ? String(req.query.movement_type).trim() : null;
  if (movementType && !allowedTypes.has(movementType)) {
    throw new HttpError(400, 'Invalid movement_type filter.');
  }
  const from = validDate(req.query.from, 'from');
  const to = validDate(req.query.to, 'to');
  if (from && to && from > to) throw new HttpError(400, 'from must not be later than to.');

  let query = db.client
    .from('stock_movement')
    .select(
      'movement_id, product_id, product_sku, product_name, movement_type, quantity_delta, previous_stock, new_stock, actor_user_id, actor_username, reference_type, reference_id, reason, created_at',
      { count: 'exact' }
    )
    .order('created_at', { ascending: false })
    .order('movement_id', { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (productId) query = query.eq('product_id', productId);
  if (movementType) query = query.eq('movement_type', movementType);
  if (from) query = query.gte('created_at', `${from}T00:00:00.000Z`);
  if (to) query = query.lt('created_at', `${nextDate(to)}T00:00:00.000Z`);

  const { data: records, error, count } = await query;
  if (error) throw error;

  const actorIds = [...new Set(records.map((record) => record.actor_user_id).filter(Boolean))];
  const actors = actorIds.length
    ? await db.allRows(() => db.client
      .from('user')
      .select('id:user_id, name:full_name, username')
      .in('user_id', actorIds))
    : [];
  const actorById = new Map(actors.map((actor) => [String(actor.id), actor]));

  res.json({
    items: records.map((record) => {
      const actor = actorById.get(String(record.actor_user_id));
      return {
        ...record,
        actor_name: actor?.name || record.actor_username || 'System'
      };
    }),
    page,
    page_size: pageSize,
    total: count || 0
  });
}));

router.post('/stock-movements/adjust', requireStaff, wrap(async (req, res) => {
  const { stockAdjustmentInputSchema } = await sharedSchemas;
  const {
    product_id: productId,
    quantity_delta: quantityDelta,
    reason
  } = parseInput(stockAdjustmentInputSchema, req.body);
  const result = await db.execute(db.client.rpc('api_adjust_stock_via_procedure', {
    p_product_id: productId,
    p_user_id: req.user.id,
    p_quantity_delta: quantityDelta,
    p_reason: reason
  }));
  res.locals.auditRecordId = productId;
  res.status(201).json(result);
}));

module.exports = router;
