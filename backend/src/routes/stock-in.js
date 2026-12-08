const express = require('express');
const db = require('../db');
const { wrap, parseInput, nullableId, validDate, HttpError, requireStaff } = require('./common');

const router = express.Router();
const sharedSchemas = import('../../../shared/schemas.js');

function nextDate(value) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

router.get('/stock-in', requireStaff, wrap(async (req, res) => {
  const supplierId = nullableId(req.query.supplier_id, 'supplier_id');
  const from = validDate(req.query.from, 'from');
  const to = validDate(req.query.to, 'to');
  if (from && to && from > to) throw new HttpError(400, 'from must not be later than to.');

  let query = db.client
    .from('stock_in')
    .select('id:stock_in_id, product_id, supplier_id, user_id, quantity:quantity_added, received_at:date_received, cost_per_unit, notes')
    .order('date_received', { ascending: false })
    .order('stock_in_id', { ascending: false })
    .limit(200);
  if (supplierId) query = query.eq('supplier_id', supplierId);
  if (from) query = query.gte('date_received', from);
  if (to) query = query.lt('date_received', nextDate(to));

  const rows = await db.execute(query);
  const productIds = [...new Set(rows.map((row) => row.product_id))];
  const supplierIds = [...new Set(rows.map((row) => row.supplier_id).filter(Boolean))];
  const userIds = [...new Set(rows.map((row) => row.user_id))];
  const [products, suppliers, users] = await Promise.all([
    productIds.length ? db.allRows(() => db.client.from('product').select('id:product_id, sku, name:product_name').in('product_id', productIds)) : [],
    supplierIds.length ? db.allRows(() => db.client.from('supplier').select('id:supplier_id, name:supplier_name').in('supplier_id', supplierIds)) : [],
    userIds.length ? db.allRows(() => db.client.from('user').select('id:user_id, name:full_name').in('user_id', userIds)) : []
  ]);
  const productById = new Map(products.map((product) => [String(product.id), product]));
  const supplierNames = new Map(suppliers.map((supplier) => [String(supplier.id), supplier.name]));
  const userNames = new Map(users.map((user) => [String(user.id), user.name]));
  res.json(rows.map((row) => ({
    ...row,
    sku: productById.get(String(row.product_id))?.sku,
    product_name: productById.get(String(row.product_id))?.name,
    supplier_name: supplierNames.get(String(row.supplier_id)) || null,
    staff_name: userNames.get(String(row.user_id))
  })));
}));

router.post('/stock-in', requireStaff, wrap(async (req, res) => {
  const { stockInInputSchema } = await sharedSchemas;
  const {
    product_id: productId,
    quantity,
    cost_per_unit: costPerUnit,
    supplier_id: supplierId,
    date_received: dateReceived,
    notes
  } = parseInput(stockInInputSchema, req.body);
  const result = await db.execute(db.client.rpc('api_record_stock_in_via_procedure', {
    p_product_id: productId,
    p_supplier_id: supplierId,
    p_user_id: req.user.id,
    p_quantity: quantity,
    p_cost_per_unit: costPerUnit,
    p_notes: notes || null,
    p_date_received: dateReceived || null
  }));
  res.locals.auditRecordId = result.id;
  res.status(201).json(result);
}));

module.exports = router;
