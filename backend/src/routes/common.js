const { requireAuth } = require('../middleware/auth');
const { requireAdmin, requireStaff, requireStaffMember, requireCustomer, requireRoles } = require('../middleware/roles');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

function requireFields(body, fields) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'A JSON object is required.');
  }
  for (const field of fields) {
    if (body[field] === undefined || body[field] === null || body[field] === '') {
      throw new HttpError(400, `${field} is required.`);
    }
  }
}

function parseInput(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new HttpError(400, result.error.issues.map((issue) => issue.message).join(' '));
  }
  return result.data;
}

function positiveInteger(value, field, allowZero = false) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < (allowZero ? 0 : 1)) {
    throw new HttpError(400, `${field} must be a ${allowZero ? 'non-negative' : 'positive'} whole number.`);
  }
  return number;
}

function nonNegativeMoney(value, field) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || Math.round(number * 100) !== number * 100) {
    throw new HttpError(400, `${field} must be a non-negative amount with at most two decimal places.`);
  }
  return number;
}

function validDate(value, field) {
  if (value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new HttpError(400, `${field} must use YYYY-MM-DD format.`);
  }
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new HttpError(400, `${field} must be a valid calendar date.`);
  }
  return value;
}

function nullableId(value, field) {
  if (value === undefined || value === null || value === '') return null;
  return positiveInteger(value, field);
}

async function deleteUserAccountWithCleanup(db, targetUserId, fallbackAdminUserId) {
  const existing = await db.execute(db.client
    .from('user')
    .select('id:user_id, role, customer_id')
    .eq('user_id', targetUserId)
    .maybeSingle());
  if (!existing) return null;

  // Preserve historical sales orders and stock-in records by reassigning their creator to the acting admin.
  await db.execute(db.client
    .from('sales_order')
    .update({ user_id: fallbackAdminUserId })
    .eq('user_id', targetUserId));
  await db.execute(db.client
    .from('stock_in')
    .update({ user_id: fallbackAdminUserId })
    .eq('user_id', targetUserId));

  // Clear staff attendance history (which uses ON DELETE RESTRICT) before deleting the user account.
  await db.execute(db.client
    .from('staff_attendance')
    .delete()
    .eq('staff_id', targetUserId));

  const [deleted] = await db.execute(db.client
    .from('user')
    .delete()
    .eq('user_id', targetUserId)
    .select('id:user_id, role, customer_id'));

  return deleted || null;
}

module.exports = {
  HttpError,
  wrap,
  requireFields,
  parseInput,
  positiveInteger,
  nonNegativeMoney,
  validDate,
  nullableId,
  deleteUserAccountWithCleanup,
  requireAuth,
  requireAdmin,
  requireStaff,
  requireStaffMember,
  requireCustomer,
  requireRoles
};
