const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createActivityAuditMiddleware } = require('../src/middleware/activity-audit');

test('activity audit records the authenticated actor, route template, and response status', async () => {
  let recorded;
  const middleware = createActivityAuditMiddleware(async (activity) => {
    recorded = activity;
  });
  const response = new EventEmitter();
  response.statusCode = 403;
  let nextCalled = false;

  middleware({
    user: { id: 17 },
    method: 'DELETE',
    baseUrl: '/api',
    path: '/products/42',
    route: { path: '/products/:id' }
  }, response, () => { nextCalled = true; });
  response.emit('finish');
  await new Promise(setImmediate);

  assert.equal(nextCalled, true);
  assert.deepEqual(recorded, {
    actor_user_id: 17,
    method: 'DELETE',
    route: '/api/products/:id',
    status_code: 403
  });
});

test('activity audit does not write an event when no authenticated user is attached', () => {
  let writes = 0;
  const middleware = createActivityAuditMiddleware(() => { writes += 1; });
  const response = new EventEmitter();

  middleware({ method: 'GET', path: '/api/products' }, response, () => {});
  response.emit('finish');

  assert.equal(writes, 0);
});
