const express = require('express');
const db = require('../db');
const { HttpError, wrap, parseInput, positiveInteger, requireStaff } = require('./common');

const router = express.Router();
const sharedSchemas = import('../../../shared/schemas.js');

router.post('/orders', wrap(async (req, res) => {
  const { orderInputSchema } = await sharedSchemas;
  const order = parseInput(orderInputSchema, req.body);
  const items = order.items.map((item) => ({
    productId: item.product_id,
    quantity: item.quantity
  })).sort((a, b) => a.productId - b.productId);
  const isCustomer = req.user.role === 'Customer';
  if (isCustomer && ((order.discount_amount || 0) > 0 || (order.tax_rate || 0) > 0)) {
    throw new HttpError(403, 'Customers cannot apply discounts or custom tax rates.');
  }
  const customerId = isCustomer
    ? req.user.customer_id
    : order.customer_id ?? null;
  if (isCustomer && !customerId) throw new HttpError(403, 'Customer profile is not linked to this account.');
  const status = isCustomer ? 'Pending' : (order.status === undefined ? 'Completed' : order.status);
  if (!['Pending', 'Completed'].includes(status)) {
    throw new HttpError(400, 'New orders may be Pending or Completed.');
  }
  const paymentMethod = order.payment_method || null;
  const result = await db.execute(db.client.rpc('api_create_order_via_procedure', {
    p_customer_id: customerId,
    p_user_id: req.user.id,
    p_status: status,
    p_payment_method: paymentMethod,
    p_items: items.map((item) => ({ product_id: item.productId, quantity: item.quantity })),
    p_discount_amount: isCustomer ? 0 : (order.discount_amount ?? 0),
    p_tax_rate: isCustomer ? 0 : (order.tax_rate ?? 0)
  }));
  res.locals.auditRecordId = result.id;
  res.status(201).json(result);
}));

router.get('/orders', wrap(async (req, res) => {
  const page = req.query.page === undefined ? 1 : positiveInteger(req.query.page, 'page');
  const pageSize = req.query.page_size === undefined ? 25 : positiveInteger(req.query.page_size, 'page_size');
  if (page > 100000 || pageSize > 100) {
    throw new HttpError(400, 'page must be at most 100000 and page_size must be at most 100.');
  }
  const statusFilter = req.query.status ? String(req.query.status).trim() : null;
  if (statusFilter && !['Pending', 'Completed', 'Cancelled'].includes(statusFilter)) {
    throw new HttpError(400, 'status filter must be Pending, Completed, or Cancelled.');
  }
  let ordersQuery = db.client
    .from('sales_order')
    .select(
      'id:order_id, subtotal_amount, discount_amount, tax_rate, tax_amount, total_amount, status, created_at:order_date, payment_method, user_id, customer_id',
      { count: 'exact' }
    )
    .order('order_date', { ascending: false })
    .order('order_id', { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (statusFilter) ordersQuery = ordersQuery.eq('status', statusFilter);
  if (req.user.role === 'Customer') {
    if (!req.user.customer_id) throw new HttpError(403, 'Customer profile is not linked to this account.');
    ordersQuery = ordersQuery.eq('customer_id', req.user.customer_id);
  }
  const { data: orders, error, count } = await ordersQuery;
  if (error) throw error;
  const orderIds = orders.map((order) => order.id);
  const employeeView = req.user.role !== 'Customer';
  const userIds = employeeView ? [...new Set(orders.map((order) => order.user_id))] : [];
  const customerIds = employeeView ? [...new Set(orders.map((order) => order.customer_id).filter(Boolean))] : [];
  const [users, customers, items] = await Promise.all([
    userIds.length ? db.allRows(() => db.client.from('user').select('id:user_id, name:full_name').in('user_id', userIds)) : [],
    customerIds.length ? db.allRows(() => db.client.from('customer').select('id:customer_id, name:customer_name').in('customer_id', customerIds)) : [],
    orderIds.length ? db.allRows(() => db.client.from('order_item').select('sales_order_id:order_id, quantity').in('order_id', orderIds)) : []
  ]);
  const userNames = new Map(users.map((user) => [String(user.id), user.name]));
  const customerNames = new Map(customers.map((customer) => [String(customer.id), customer.name]));
  const itemCounts = new Map();
  for (const item of items) {
    const key = String(item.sales_order_id);
    itemCounts.set(key, (itemCounts.get(key) || 0) + Number(item.quantity));
  }
  res.json({
    items: orders.map((order) => {
      const summary = {
        id: order.id,
        subtotal_amount: order.subtotal_amount,
        discount_amount: order.discount_amount,
        tax_rate: order.tax_rate,
        tax_amount: order.tax_amount,
        total_amount: order.total_amount,
        payment_method: order.payment_method || null,
        status: order.status,
        created_at: order.created_at,
        item_count: itemCounts.get(String(order.id)) || 0
      };
      if (req.user.role !== 'Customer') {
        summary.staff_name = userNames.get(String(order.user_id));
        summary.customer_name = customerNames.get(String(order.customer_id)) || null;
      }
      return summary;
    }),
    page,
    page_size: pageSize,
    total: count || 0
  });
}));

router.get('/orders/:id', wrap(async (req, res) => {
  const id = positiveInteger(req.params.id, 'id');
  const order = await db.execute(db.client.from('sales_order')
    .select(
      'id:order_id, customer_id, user_id, created_at:order_date, subtotal_amount, discount_amount, tax_rate, tax_amount, total_amount, payment_method, status'
    )
    .eq('order_id', id)
    .maybeSingle());
  if (!order) throw new HttpError(404, 'Order not found.');
  if (req.user.role === 'Customer' && String(order.customer_id) !== String(req.user.customer_id)) {
    throw new HttpError(404, 'Order not found.');
  }
  if (req.user.role === 'Customer' && !req.user.customer_id) {
    throw new HttpError(404, 'Order not found.');
  }
  const [users, customers, items] = await Promise.all([
    req.user.role !== 'Customer'
      ? db.execute(db.client.from('user').select('id:user_id, name:full_name').eq('user_id', order.user_id))
      : [],
    req.user.role !== 'Customer' && order.customer_id
      ? db.execute(db.client.from('customer').select('id:customer_id, name:customer_name').eq('customer_id', order.customer_id))
      : [],
    db.allRows(() => db.client.from('order_item')
      .select('product_id, quantity, unit_price, line_total:subtotal')
      .eq('order_id', id))
  ]);
  const productIds = [...new Set(items.map((item) => item.product_id))];
  const products = productIds.length
    ? await db.allRows(() => db.client.from('product').select('id:product_id, sku, name:product_name').in('product_id', productIds))
    : [];
  const productDetails = new Map(products.map((product) => [String(product.id), product]));
  const response = {
    ...order,
    items: items.map((item) => ({
      ...item,
      sku: productDetails.get(String(item.product_id))?.sku,
      name: productDetails.get(String(item.product_id))?.name
    }))
  };
  if (req.user.role !== 'Customer') {
    response.staff_name = users[0]?.name;
    response.customer_name = customers[0]?.name || null;
  } else {
    delete response.user_id;
    delete response.customer_id;
  }
  res.json(response);
}));

router.patch('/orders/:id/status', requireStaff, wrap(async (req, res) => {
  const status = req.body?.status;
  if (!['Pending', 'Completed', 'Cancelled'].includes(status)) {
    throw new HttpError(400, 'status must be Pending, Completed, or Cancelled.');
  }
  const orderId = positiveInteger(req.params.id, 'id');
  const result = status === 'Cancelled'
    ? await db.execute(db.client.rpc('api_cancel_order_via_procedure', {
      p_order_id: orderId,
      p_actor_user_id: req.user.id
    }))
    : await db.execute(db.client.rpc('api_update_order_status_via_procedure', {
      p_order_id: orderId,
      p_status: status,
      p_actor_user_id: req.user.id
    }));
  res.json(result);
}));

module.exports = router;
