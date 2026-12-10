const pendingWrites = new Set();

function parseRecordId(value) {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function deriveAction(method, route) {
  const normalizedMethod = String(method || 'GET').toUpperCase();
  const normalizedRoute = String(route || '').replace(/^\/api/, '') || '/';
  const exactMap = {
    'GET /products': 'LIST_PRODUCTS',
    'POST /products': 'CREATE_PRODUCT',
    'PUT /products/:id': 'UPDATE_PRODUCT',
    'DELETE /products/:id': 'DELETE_PRODUCT',
    'GET /categories': 'LIST_CATEGORIES',
    'POST /categories': 'CREATE_CATEGORY',
    'PUT /categories/:id': 'UPDATE_CATEGORY',
    'DELETE /categories/:id': 'DELETE_CATEGORY',
    'GET /suppliers': 'LIST_SUPPLIERS',
    'POST /suppliers': 'CREATE_SUPPLIER',
    'PUT /suppliers/:id': 'UPDATE_SUPPLIER',
    'DELETE /suppliers/:id': 'DELETE_SUPPLIER',
    'GET /customers': 'LIST_CUSTOMERS',
    'POST /customers': 'CREATE_CUSTOMER',
    'PUT /customers/:id': 'UPDATE_CUSTOMER',
    'DELETE /customers/:id': 'DELETE_CUSTOMER',
    'GET /orders': 'LIST_ORDERS',
    'GET /orders/:id': 'VIEW_ORDER',
    'POST /orders': 'CREATE_ORDER',
    'PATCH /orders/:id/status': 'UPDATE_ORDER_STATUS',
    'GET /stock-in': 'LIST_STOCK_IN',
    'POST /stock-in': 'RECORD_STOCK_IN',
    'GET /stock-movements': 'LIST_STOCK_MOVEMENTS',
    'POST /stock-movements/adjust': 'ADJUST_STOCK',
    'GET /reports/dashboard': 'VIEW_DASHBOARD',
    'GET /reports/low-stock': 'VIEW_LOW_STOCK_REPORT',
    'GET /reports/sales': 'VIEW_SALES_REPORT',
    'GET /reports/orders': 'VIEW_ORDERS_REPORT',
    'GET /reports/procurement': 'VIEW_PROCUREMENT_REPORT',
    'GET /users': 'LIST_USERS',
    'POST /users': 'CREATE_USER',
    'PUT /users/:id': 'UPDATE_USER',
    'DELETE /users/:id': 'DELETE_USER',
    'GET /activity': 'VIEW_ACTIVITY_LOG',
    'GET /attendance': 'VIEW_ATTENDANCE',
    'PUT /attendance/pin': 'UPDATE_ATTENDANCE_PIN',
    'POST /attendance/clock-in': 'ATTENDANCE_CLOCK_IN',
    'POST /attendance/clock-out': 'ATTENDANCE_CLOCK_OUT',
    'GET /customer/profile': 'VIEW_CUSTOMER_PROFILE',
    'PUT /customer/profile': 'UPDATE_CUSTOMER_PROFILE',
    'DELETE /customer/profile': 'DELETE_CUSTOMER_ACCOUNT',
    'GET /support/tickets': 'LIST_SUPPORT_TICKETS',
    'GET /support/tickets/:id': 'VIEW_SUPPORT_TICKET',
    'POST /support/tickets': 'CREATE_SUPPORT_TICKET',
    'PATCH /support/tickets/:id': 'UPDATE_SUPPORT_TICKET',
    'POST /support/tickets/:id/messages': 'SEND_SUPPORT_MESSAGE'
  };
  const key = `${normalizedMethod} ${normalizedRoute}`;
  if (exactMap[key]) return exactMap[key];
  const segment = normalizedRoute
    .split('/')
    .filter((part) => part && !part.startsWith(':'))
    .join('_')
    .replace(/[^A-Za-z0-9_]/g, '_')
    .toUpperCase();
  return segment ? `${normalizedMethod}_${segment}` : `${normalizedMethod}_API`;
}

function buildDescription(action, method, fullRoute, recordId, statusCode) {
  const target = recordId ? ` #${recordId}` : '';
  return `${action} (${method} ${fullRoute}${target}) — HTTP ${statusCode}`;
}

function createActivityAuditMiddleware(writeActivity) {
  return (req, res, next) => {
    if (!req.user?.id) return next();

    res.once('finish', () => {
      const route = req.route?.path || req.path;
      const fullRoute = `${req.baseUrl || ''}${route}`;
      const recordId = parseRecordId(res.locals?.auditRecordId) ?? parseRecordId(req.params?.id);
      const action = deriveAction(req.method, fullRoute);
      const activity = {
        actor_user_id: req.user.id,
        actor_username: req.user.username || null,
        method: req.method,
        route: fullRoute,
        action,
        description: buildDescription(action, req.method, fullRoute, recordId, res.statusCode),
        related_record_id: recordId,
        status_code: res.statusCode
      };

      const pendingWrite = Promise.resolve().then(() => writeActivity(activity)).catch((error) => {
        console.error('Failed to write activity audit record:', error);
      }).finally(() => {
        pendingWrites.delete(pendingWrite);
      });
      pendingWrites.add(pendingWrite);
    });

    return next();
  };
}

const activityAudit = createActivityAuditMiddleware((activity) => {
  const db = require('../db');
  return db.execute(db.client.from('activity_log').insert(activity));
});

async function drainActivityLogs() {
  await Promise.all(pendingWrites);
}

module.exports = { activityAudit, createActivityAuditMiddleware, drainActivityLogs, deriveAction };
