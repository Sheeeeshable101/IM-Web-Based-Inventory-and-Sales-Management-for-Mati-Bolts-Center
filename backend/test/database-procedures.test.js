const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const sql = fs.readFileSync(path.join(root, 'database', 'data-api-functions.sql'), 'utf8');
const schema = fs.readFileSync(path.join(root, 'database', 'schema.sql'), 'utf8');
const activityMigration = fs.readFileSync(path.join(root, 'database', 'add-activity-log.sql'), 'utf8');
const supportTicketMigration = fs.readFileSync(path.join(root, 'database', 'support-tickets.sql'), 'utf8');

const transactionRoutes = [
  {
    file: 'backend/src/routes/orders.js',
    rpc: 'api_create_order_via_procedure',
    procedure: 'txn_process_sale'
  },
  {
    file: 'backend/src/routes/stock-in.js',
    rpc: 'api_record_stock_in_via_procedure',
    procedure: 'txn_receive_stock'
  },
  {
    file: 'backend/src/routes/orders.js',
    rpc: 'api_cancel_order_via_procedure',
    procedure: 'txn_cancel_sale'
  }
];

const storedProcedureRoutes = [
  {
    file: 'backend/src/routes/orders.js',
    rpc: 'api_update_order_status_via_procedure',
    procedure: 'sp_update_order_status'
  },
  {
    file: 'backend/src/routes/stock-movements.js',
    rpc: 'api_adjust_stock_via_procedure',
    procedure: 'sp_adjust_stock'
  },
  {
    file: 'backend/src/routes/auth.js',
    rpc: 'api_register_customer_via_procedure',
    procedure: 'sp_register_customer'
  }
];

test('all 3 transactions (txn_) and 3 distinct stored procedures (sp_) are called by app routes', () => {
  const allObjects = [...transactionRoutes, ...storedProcedureRoutes];
  const uniqueNames = new Set(allObjects.map((entry) => entry.procedure));
  assert.equal(uniqueNames.size, 6, 'The 3 txn_ transactions and 3 sp_ procedures must all be distinct');

  for (const route of allObjects) {
    const source = fs.readFileSync(path.join(root, route.file), 'utf8');
    assert.ok(source.includes(`rpc('${route.rpc}'`), `${route.file} should call ${route.rpc}`);
    assert.ok(sql.includes(`CREATE PROCEDURE public.${route.procedure}(`), `${route.procedure} should be defined`);
    assert.ok(sql.includes(`CALL public.${route.procedure}(`), `${route.rpc} should call ${route.procedure}`);
  }
  assert.match(sql, /CREATE PROCEDURE public\.sp_update_order_status[\s\S]*CALL public\.txn_cancel_sale\(/);
});

test('all triggers use the trg_ prefix across multiple trigger events and functions use fn_', () => {
  for (const trigger of [
    'trg_order_item_deduct_stock',
    'trg_order_item_refresh_sales_total',
    'trg_order_item_return_stock_on_delete',
    'trg_stock_in_increment_stock',
    'trg_sales_order_restore_on_cancel',
    'trg_sales_order_restore_on_delete',
    'trg_product_log_price_change'
  ]) {
    assert.ok(sql.includes(`CREATE TRIGGER ${trigger}`), `${trigger} should be defined`);
  }
  for (const fn of [
    'fn_daily_sales',
    'fn_stock_status',
    'fn_order_total',
    'fn_sales_report',
    'fn_procurement_report'
  ]) {
    assert.ok(sql.includes(`CREATE OR REPLACE FUNCTION public.${fn}(`), `${fn} should be defined`);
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
  assert.match(schema, /actor_username text/);
  assert.match(schema, /related_record_id bigint/);
  assert.match(schema, /ALTER TABLE public\.activity_log ENABLE ROW LEVEL SECURITY/);
  assert.match(schema, /REVOKE ALL ON TABLE[\s\S]*public\.activity_log[\s\S]*FROM PUBLIC, anon, authenticated/);
  assert.match(schema, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE[\s\S]*public\.activity_log[\s\S]*TO service_role/);
  assert.match(activityMigration, /GRANT USAGE, SELECT ON SEQUENCE public\.activity_log_activity_id_seq TO service_role/);
  assert.doesNotMatch(activityMigration, /request_body|password|pin_hash/i);
});

test('stock_movement, product extensions, sales taxes/discounts, and reporting routines exist in SQL', () => {
  assert.match(schema, /CREATE TABLE IF NOT EXISTS public\.stock_movement/);
  assert.match(schema, /ALTER TABLE public\.stock_movement ENABLE ROW LEVEL SECURITY/);
  assert.match(schema, /purchase_price numeric\(12, 2\)/);
  assert.match(schema, /active boolean NOT NULL DEFAULT true/);
  assert.match(schema, /subtotal_amount numeric\(12, 2\)/);
  assert.match(schema, /discount_amount numeric\(12, 2\)/);
  assert.match(schema, /tax_rate numeric\(5, 2\)/);
  assert.match(schema, /tax_amount numeric\(12, 2\)/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.record_stock_movement\(/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.fn_procurement_report\(/);
  assert.match(sql, /'weekly',/);
  assert.match(sql, /'monthly',/);
});

test('products route protects Admin-only purchase_price and orders route blocks customer discounts/taxes', () => {
  const productsRoute = fs.readFileSync(path.join(root, 'backend', 'src', 'routes', 'products.js'), 'utf8');
  const ordersRoute = fs.readFileSync(path.join(root, 'backend', 'src', 'routes', 'orders.js'), 'utf8');
  assert.match(productsRoute, /Only administrators can set or modify product purchase cost/);
  assert.match(productsRoute, /delete safeProduct\.purchase_price/);
  assert.match(ordersRoute, /Customers cannot apply discounts or custom tax rates/);
});

test('support tickets are customer-scoped, support 2-way chat, and enforce workflow & RLS', () => {
  const supportRoute = fs.readFileSync(path.join(root, 'backend', 'src', 'routes', 'support-tickets.js'), 'utf8');
  const apiRoutes = fs.readFileSync(path.join(root, 'backend', 'src', 'routes', 'api.js'), 'utf8');
  assert.match(apiRoutes, /router\.use\(supportTicketRoutes\)/);
  assert.match(supportRoute, /router\.get\('\/support\/tickets', requireRoles\('Admin', 'Staff', 'Customer'\)/);
  assert.match(supportRoute, /router\.get\('\/support\/tickets\/:id', requireRoles\('Admin', 'Staff', 'Customer'\)/);
  assert.match(supportRoute, /query = query\.eq\('customer_user_id', req\.user\.id\)/);
  assert.match(supportRoute, /router\.post\('\/support\/tickets', requireCustomer/);
  assert.match(supportRoute, /router\.post\('\/support\/tickets\/:id\/messages', requireRoles\('Admin', 'Staff', 'Customer'\)/);
  assert.match(supportRoute, /router\.patch\('\/support\/tickets\/:id', requireStaff/);
  assert.match(supportRoute, /Move the ticket to Finished before stashing it as a receipt/);
  assert.match(supportTicketMigration, /CREATE TABLE IF NOT EXISTS public\.support_ticket_message/);
  assert.match(supportTicketMigration, /CHECK \(status IN \('Unprocessed', 'Pending', 'Finished', 'Stashed'\)\)/);
  assert.match(supportTicketMigration, /ALTER TABLE public\.support_ticket ENABLE ROW LEVEL SECURITY/);
  assert.match(supportTicketMigration, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.support_ticket TO service_role/);
  assert.match(supportTicketMigration, /ALTER TABLE public\.support_ticket_message ENABLE ROW LEVEL SECURITY/);
  assert.match(supportTicketMigration, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.support_ticket_message TO service_role/);
});

test('admin can delete users and customers even with linked sign-ins while preserving sales history', () => {
  const usersRoute = fs.readFileSync(path.join(root, 'backend', 'src', 'routes', 'users.js'), 'utf8');
  const customersRoute = fs.readFileSync(path.join(root, 'backend', 'src', 'routes', 'customers.js'), 'utf8');
  const customerPortalRoute = fs.readFileSync(path.join(root, 'backend', 'src', 'routes', 'customer-portal.js'), 'utf8');
  const commonRoute = fs.readFileSync(path.join(root, 'backend', 'src', 'routes', 'common.js'), 'utf8');
  assert.match(usersRoute, /router\.delete\('\/users\/:id', requireAdmin/);
  assert.match(usersRoute, /deleteUserAccountWithCleanup\(db, id, req\.user\.id\)/);
  assert.match(customersRoute, /router\.delete\('\/customers\/:id', requireAdmin/);
  assert.match(customersRoute, /deleteUserAccountWithCleanup\(db, linkedAccount\.user_id, req\.user\.id\)/);
  assert.doesNotMatch(customersRoute, /cannot be deleted/);
  assert.match(customerPortalRoute, /router\.delete\('\/customer\/profile', requireCustomer/);
  assert.match(customerPortalRoute, /deleteUserAccountWithCleanup\(db, req\.user\.id, fallbackAdminId\)/);
  assert.match(commonRoute, /\.from\('sales_order'\)[\s\S]*\.update\(\{ user_id: fallbackAdminUserId \}\)/);
  assert.match(commonRoute, /\.from\('stock_in'\)[\s\S]*\.update\(\{ user_id: fallbackAdminUserId \}\)/);
  assert.match(commonRoute, /\.from\('staff_attendance'\)[\s\S]*\.delete\(\)/);
});
