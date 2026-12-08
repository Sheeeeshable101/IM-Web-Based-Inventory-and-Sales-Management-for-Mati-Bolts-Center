const express = require('express');
const db = require('../db');
const { wrap, validDate, positiveInteger, nullableId, HttpError, requireStaff } = require('./common');

const router = express.Router();
const orderPageSize = 25;

function nextDate(value) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

router.get('/reports/dashboard', requireStaff, wrap(async (req, res) => {
  const report = await db.execute(db.client.rpc('api_dashboard'));
  res.json(report);
}));

router.get('/reports/low-stock', requireStaff, wrap(async (req, res) => {
  const rows = await db.execute(db.client.rpc('api_low_stock'));
  res.json(rows);
}));

router.get('/reports/sales', requireStaff, wrap(async (req, res) => {
  const from = validDate(req.query.from, 'from');
  const to = validDate(req.query.to, 'to');
  if (from && to && from > to) throw new HttpError(400, 'from must not be later than to.');
  const report = await db.execute(db.client.rpc('api_sales_report', {
    p_from: from,
    p_to: to
  }));
  res.json(report);
}));

router.get('/reports/procurement', requireStaff, wrap(async (req, res) => {
  const from = validDate(req.query.from, 'from');
  const to = validDate(req.query.to, 'to');
  if (from && to && from > to) throw new HttpError(400, 'from must not be later than to.');
  const supplierId = nullableId(req.query.supplier_id, 'supplier_id');
  const report = await db.execute(db.client.rpc('api_procurement_report', {
    p_from: from,
    p_to: to,
    p_supplier_id: supplierId
  }));
  res.json(report);
}));

router.get('/reports/orders', requireStaff, wrap(async (req, res) => {
  const from = validDate(req.query.from, 'from');
  const to = validDate(req.query.to, 'to');
  if (from && to && from > to) throw new HttpError(400, 'from must not be later than to.');
  const statusFilter = req.query.status ? String(req.query.status).trim() : null;
  if (statusFilter && !['Pending', 'Completed', 'Cancelled'].includes(statusFilter)) {
    throw new HttpError(400, 'status filter must be Pending, Completed, or Cancelled.');
  }
  const page = req.query.page === undefined ? 1 : positiveInteger(req.query.page, 'page');
  if (page > 100000) throw new HttpError(400, 'page must not be greater than 100000.');

  let query = db.client
    .from('sales_order')
    .select(
      'order_id, order_date, subtotal_amount, discount_amount, tax_rate, tax_amount, total_amount, status, payment_method, customer_id, user_id',
      { count: 'exact' }
    )
    .order('order_date', { ascending: false })
    .order('order_id', { ascending: false })
    .range((page - 1) * orderPageSize, page * orderPageSize - 1);
  if (from) query = query.gte('order_date', from);
  if (to) query = query.lt('order_date', nextDate(to));
  if (statusFilter) query = query.eq('status', statusFilter);

  const { data: orders, error, count } = await query;
  if (error) throw error;

  const customerIds = [...new Set(orders.map((order) => order.customer_id).filter(Boolean))];
  const userIds = [...new Set(orders.map((order) => order.user_id))];
  const [customers, users] = await Promise.all([
    customerIds.length
      ? db.allRows(() => db.client.from('customer').select('id:customer_id, name:customer_name').in('customer_id', customerIds))
      : [],
    userIds.length
      ? db.allRows(() => db.client.from('user').select('id:user_id, name:full_name').in('user_id', userIds))
      : []
  ]);
  const customerNames = new Map(customers.map((customer) => [String(customer.id), customer.name]));
  const userNames = new Map(users.map((user) => [String(user.id), user.name]));

  res.json({
    items: orders.map((order) => ({
      id: order.order_id,
      created_at: order.order_date,
      subtotal_amount: order.subtotal_amount,
      discount_amount: order.discount_amount,
      tax_rate: order.tax_rate,
      tax_amount: order.tax_amount,
      total_amount: order.total_amount,
      status: order.status,
      payment_method: order.payment_method,
      customer_name: customerNames.get(String(order.customer_id)) || 'Walk-in',
      staff_name: userNames.get(String(order.user_id))
    })),
    page,
    page_size: orderPageSize,
    total: count || 0
  });
}));

module.exports = router;
