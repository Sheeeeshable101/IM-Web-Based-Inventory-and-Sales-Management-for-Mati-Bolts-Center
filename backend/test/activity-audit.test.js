const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createActivityAuditMiddleware } = require('../src/middleware/activity-audit');

test('activity audit records actor, username, action, description, related record id, and status', async () => {
  let recorded;
  const middleware = createActivityAuditMiddleware(async (activity) => {
    recorded = activity;
  });
  const response = new EventEmitter();
  response.statusCode = 403;
  response.locals = {};
  let nextCalled = false;

  middleware({
    user: { id: 17, username: 'staff.one' },
    method: 'DELETE',
    baseUrl: '/api',
    path: '/products/42',
    params: { id: '42' },
    route: { path: '/products/:id' }
  }, response, () => { nextCalled = true; });
  response.emit('finish');
  await new Promise(setImmediate);

  assert.equal(nextCalled, true);
  assert.deepEqual(recorded, {
    actor_user_id: 17,
    actor_username: 'staff.one',
    method: 'DELETE',
    route: '/api/products/:id',
    action: 'DELETE_PRODUCT',
    description: 'DELETE_PRODUCT (DELETE /api/products/:id #42) — HTTP 403',
    related_record_id: 42,
    status_code: 403
  });
});

test('activity audit captures res.locals.auditRecordId for newly created records', async () => {
  let recorded;
  const middleware = createActivityAuditMiddleware(async (activity) => {
    recorded = activity;
  });
  const response = new EventEmitter();
  response.statusCode = 201;
  response.locals = { auditRecordId: 99 };

  middleware({
    user: { id: 1, username: 'admin' },
    method: 'POST',
    baseUrl: '/api',
    path: '/orders',
    params: {},
    route: { path: '/orders' }
  }, response, () => {});
  response.emit('finish');
  await new Promise(setImmediate);

  assert.equal(recorded.action, 'CREATE_ORDER');
  assert.equal(recorded.related_record_id, 99);
  assert.equal(recorded.actor_username, 'admin');
  assert.match(recorded.description, /#99/);
});

test('activity audit does not write an event when no authenticated user is attached', () => {
  let writes = 0;
  const middleware = createActivityAuditMiddleware(() => { writes += 1; });
  const response = new EventEmitter();

  middleware({ method: 'GET', path: '/api/products' }, response, () => {});
  response.emit('finish');

  assert.equal(writes, 0);
});
