import assert from 'node:assert/strict';
import test from 'node:test';
import {
  customerRegistrationInputSchema,
  orderInputSchema,
  productInputSchema,
  productSearchInputSchema,
  stockInInputSchema
} from '../schemas.js';

test('order schema accepts quantities but rejects client-supplied prices', () => {
  const valid = orderInputSchema.safeParse({
    items: [{ product_id: '12', quantity: '2' }]
  });
  assert.equal(valid.success, true);
  assert.deepEqual(valid.data.items, [{ product_id: 12, quantity: 2 }]);
  assert.equal(orderInputSchema.safeParse({
    items: [{ product_id: 12, quantity: 2, price: 1 }]
  }).success, false);
});

test('product and stock-in schemas normalize form strings and reject invalid amounts', () => {
  const product = productInputSchema.parse({
    sku: ' BOLT-1 ',
    name: 'Bolt',
    category_id: '2',
    supplier_id: '',
    size: 'M8',
    material: 'Steel',
    thread_type: 'Metric',
    grade_type: '8.8',
    price: '12.50'
  });
  assert.equal(product.supplier_id, null);
  assert.equal(product.price, 12.5);
  assert.equal(stockInInputSchema.safeParse({
    product_id: '1',
    quantity: '0',
    cost_per_unit: '5'
  }).success, false);
});

test('registration enforces password and username rules; product search bounds pages', () => {
  assert.equal(customerRegistrationInputSchema.safeParse({
    name: 'Staff',
    username: 'valid.user',
    password: 'a-secure-password',
    email: ''
  }).success, true);
  assert.equal(customerRegistrationInputSchema.safeParse({
    name: 'Staff',
    username: 'bad name',
    password: 'short',
    email: ''
  }).success, false);
  assert.equal(productSearchInputSchema.safeParse({ page: '0' }).success, false);
  assert.equal(productSearchInputSchema.parse({ page: '2' }).page_size, 25);
});
