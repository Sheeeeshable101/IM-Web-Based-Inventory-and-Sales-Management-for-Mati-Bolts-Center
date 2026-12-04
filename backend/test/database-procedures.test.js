const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const sql = fs.readFileSync(path.join(root, 'database', 'data-api-functions.sql'), 'utf8');
const schema = fs.readFileSync(path.join(root, 'database', 'schema.sql'), 'utf8');
const activityMigration = fs.readFileSync(path.join(root, 'database', 'add-activity-log.sql'), 'utf8');

const routes = [
  {
    file: 'backend/src/routes/orders.js',
    rpc: 'api_create_order_via_procedure',
    procedure: 'sp_create_order'
  },
  {
    file: 'backend/src/routes/orders.js',
    rpc: 'api_update_order_status_via_procedure',
    procedure: 'sp_update_order_status'
  },
  {
    file: 'backend/src/routes/orders.js',
    rpc: 'api_cancel_order_via_procedure',
    procedure: 'sp_cancel_order'
  },
  {
    file: 'backend/src/routes/stock-in.js',
    rpc: 'api_record_stock_in_via_procedure',
    procedure: 'sp_record_stock_in'
  }
];

test('transaction routes call RPC functions that invoke their stored procedures', () => {
  for (const route of routes) {
    const source = fs.readFileSync(path.join(root, route.file), 'utf8');
    assert.ok(source.includes(`rpc('${route.rpc}'`), `${route.file} should call ${route.rpc}`);
    assert.ok(sql.includes(`CREATE PROCEDURE public.${route.procedure}(`), `${route.procedure} should be defined`);
    assert.ok(sql.includes(`CALL public.${route.procedure}(`), `${route.rpc} should call ${route.procedure}`);
  }
});

test('assignment sample data does not insert user accounts', () => {
  const sampleData = fs.readFileSync(path.join(root, 'database', 'for demo', 'assignment-sample-data.sql'), 'utf8');
  assert.doesNotMatch(sampleData, /INSERT\s+INTO\s+public\."?user"?/i);
  assert.match(sampleData, /role IN \('Admin', 'Staff'\)/);
  assert.match(sampleData, /Sample Supplier 10/);
  assert.match(sampleData, /Sample Customer 10/);
  assert.match(sampleData, /SAMPLE-BOLT-002/);
  assert.match(sampleData, /COUNT\(\*\) >= 10/);
});

test('activity audit storage is indexed and restricted to the backend service role', () => {
  assert.match(schema, /CREATE TABLE IF NOT EXISTS public\.activity_log/);
  assert.match(schema, /ALTER TABLE public\.activity_log ENABLE ROW LEVEL SECURITY/);
  assert.match(schema, /REVOKE ALL ON TABLE[\s\S]*public\.activity_log[\s\S]*FROM PUBLIC, anon, authenticated/);
  assert.match(schema, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE[\s\S]*public\.activity_log[\s\S]*TO service_role/);
  assert.match(activityMigration, /GRANT USAGE, SELECT ON SEQUENCE public\.activity_log_activity_id_seq TO service_role/);
  assert.doesNotMatch(activityMigration, /request_body|password|pin_hash/i);
});
