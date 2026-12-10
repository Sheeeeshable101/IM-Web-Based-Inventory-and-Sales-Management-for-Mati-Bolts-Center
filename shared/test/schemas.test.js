import assert from 'node:assert/strict';
import test from 'node:test';
import {
  customerRegistrationInputSchema,
  orderInputSchema,
  productInputSchema,
  productSearchInputSchema,
  stockAdjustmentInputSchema,
  stockInInputSchema,
  supportTicketInputSchema,
  supportTicketMessageInputSchema,
  supportTicketUpdateSchema
} from '../schemas.js';

test('order schema accepts quantities, discounts, and tax rates while rejecting client-supplied prices or totals', () => {
  const valid = orderInputSchema.safeParse({
    discount_amount: '15.50',
    tax_rate: '12',
    items: [{ product_id: '12', quantity: '2' }]
  });
  assert.equal(valid.success, true);
  assert.deepEqual(valid.data.items, [{ product_id: 12, quantity: 2 }]);
  assert.equal(valid.data.discount_amount, 15.5);
  assert.equal(valid.data.tax_rate, 12);

  assert.equal(orderInputSchema.safeParse({
    items: [{ product_id: 12, quantity: 2, price: 1 }]
  }).success, false);
  assert.equal(orderInputSchema.safeParse({
    total_amount: 100,
    items: [{ product_id: 12, quantity: 2 }]
  }).success, false);
  assert.equal(orderInputSchema.safeParse({
    tax_rate: '101',
    items: [{ product_id: 12, quantity: 2 }]
  }).success, false);
  assert.equal(orderInputSchema.safeParse({
    discount_amount: '-5',
    items: [{ product_id: 12, quantity: 2 }]
  }).success, false);
});

test('product and stock-in schemas normalize form strings, support live schema fields, and reject invalid amounts', () => {
  const product = productInputSchema.parse({
    sku: ' BOLT-1 ',
    name: 'Bolt',
    description: ' Galvanized hex bolt ',
    category_id: '2',
    supplier_id: '',
    size: 'M8',
    material: 'Steel',
    thread_type: 'Metric',
    grade_type: '8.8',
    purchase_price: '8.25',
    price: '12.50',
    reorder_level: '20',
    active: 'false'
  });
  assert.equal(product.supplier_id, null);
  assert.equal(product.description, 'Galvanized hex bolt');
  assert.equal(product.purchase_price, 8.25);
  assert.equal(product.price, 12.5);
  assert.equal(product.reorder_level, 20);
  assert.equal(product.active, false);

  const stockIn = stockInInputSchema.parse({
    product_id: '1',
    supplier_id: '3',
    quantity: '25',
    cost_per_unit: '7.50',
    date_received: '2026-12-09T14:30',
    notes: 'Batch A'
  });
  assert.equal(stockIn.date_received, '2026-12-09 14:30');

  assert.equal(stockInInputSchema.safeParse({
    product_id: '1',
    quantity: '0',
    cost_per_unit: '5'
  }).success, false);
  assert.equal(stockInInputSchema.safeParse({
    product_id: '1',
    quantity: '5',
    cost_per_unit: '5',
    date_received: '2026-02-31'
  }).success, false);
});

test('stock adjustment schema requires non-zero integer delta and non-empty reason', () => {
  const valid = stockAdjustmentInputSchema.parse({
    product_id: '4',
    quantity_delta: '-3',
    reason: ' Damaged threads during bin audit '
  });
  assert.deepEqual(valid, {
    product_id: 4,
    quantity_delta: -3,
    reason: 'Damaged threads during bin audit'
  });
  assert.equal(stockAdjustmentInputSchema.safeParse({
    product_id: '4',
    quantity_delta: '0',
    reason: 'No change'
  }).success, false);
  assert.equal(stockAdjustmentInputSchema.safeParse({
    product_id: '4',
    quantity_delta: '5',
    reason: '   '
  }).success, false);
});

test('registration enforces password, username, and +63 9XX-XXX-XXXX phone rules; product search bounds pages and include_inactive', () => {
  assert.equal(customerRegistrationInputSchema.safeParse({
    name: 'Staff',
    username: 'valid.user',
    password: 'a-secure-password',
    phone: '+63 912-345-6789',
    email: 'staff@example.com',
    address: 'Mati City'
  }).success, true);
  assert.equal(customerRegistrationInputSchema.safeParse({
    name: 'Staff',
    username: 'bad name',
    password: 'short',
    phone: '+63 912-345-6789',
    email: 'staff@example.com',
    address: 'Mati City'
  }).success, false);
  const completeRegistration = {
    name: 'Staff',
    username: 'valid.user',
    password: 'a-secure-password',
    phone: '+63 912-345-6789',
    email: 'staff@example.com',
    address: 'Mati City'
  };
  for (const field of ['name', 'phone', 'email', 'address', 'username', 'password']) {
    const incomplete = { ...completeRegistration };
    delete incomplete[field];
    assert.equal(customerRegistrationInputSchema.safeParse(incomplete).success, false, `${field} is required`);
  }
  for (const invalidPhone of ['   ', '09123456789', '+639123456789', '+63 812-345-6789', '+63 912 345 6789', '+63 912-345-678']) {
    assert.equal(customerRegistrationInputSchema.safeParse({
      ...completeRegistration,
      phone: invalidPhone
    }).success, false, `${invalidPhone} must be rejected`);
  }
  assert.equal(customerRegistrationInputSchema.safeParse({
    ...completeRegistration,
    email: ''
  }).success, false);
  assert.equal(productSearchInputSchema.safeParse({ page: '0' }).success, false);
  assert.equal(productSearchInputSchema.parse({ page: '2', include_inactive: '1' }).include_inactive, '1');
});

test('support ticket schemas validate concerns, 2-way messages, and Miro workflow statuses', () => {
  assert.deepEqual(supportTicketInputSchema.parse({
    subject: '  Order question ',
    concern: '  I need help with my order. '
  }), {
    subject: 'Order question',
    concern: 'I need help with my order.'
  });
  assert.equal(supportTicketInputSchema.safeParse({ subject: ' ', concern: 'Question' }).success, false);
  assert.equal(supportTicketInputSchema.safeParse({
    subject: 'Question',
    concern: 'x'.repeat(4001)
  }).success, false);

  for (const status of ['Unprocessed', 'Pending', 'Finished', 'Stashed']) {
    assert.deepEqual(supportTicketUpdateSchema.parse({ status }), { status });
  }
  assert.equal(supportTicketUpdateSchema.safeParse({ status: 'Open' }).success, false);
  assert.equal(supportTicketUpdateSchema.safeParse({ status: 'Invalid' }).success, false);

  assert.deepEqual(supportTicketMessageInputSchema.parse({
    body: '  We are checking this for you. '
  }), {
    body: 'We are checking this for you.'
  });
  assert.equal(supportTicketMessageInputSchema.safeParse({ body: '   ' }).success, false);
  assert.equal(supportTicketMessageInputSchema.safeParse({ body: 'x'.repeat(4001) }).success, false);
});
