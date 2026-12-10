const express = require('express');
const db = require('../db');
const { HttpError, wrap, requireFields, requireCustomer, deleteUserAccountWithCleanup } = require('./common');

const router = express.Router();
const sharedSchemas = import('../../../shared/schemas.js');

router.get('/customer/profile', requireCustomer, wrap(async (req, res) => {
  if (!req.user.customer_id) throw new HttpError(403, 'Customer profile is not linked to this account.');
  const customer = await db.execute(db.client
    .from('customer')
    .select('name:customer_name, phone, email, address')
    .eq('customer_id', req.user.customer_id)
    .maybeSingle());
  if (!customer) throw new HttpError(404, 'Customer profile not found.');
  res.json({ ...customer, username: req.user.username });
}));

router.put('/customer/profile', requireCustomer, wrap(async (req, res) => {
  if (!req.user.customer_id) throw new HttpError(403, 'Customer profile is not linked to this account.');
  requireFields(req.body, ['name']);
  const { PH_PHONE_REGEX, PH_PHONE_MESSAGE } = await sharedSchemas;
  const name = String(req.body.name).trim();
  const phone = req.body.phone ? String(req.body.phone).trim() : null;
  const email = req.body.email ? String(req.body.email).trim().toLowerCase() : null;
  const address = req.body.address === undefined ? null : String(req.body.address).trim();
  if (!name || name.length > 120) throw new HttpError(400, 'name must be between 1 and 120 characters.');
  if (phone && !PH_PHONE_REGEX.test(phone)) throw new HttpError(400, PH_PHONE_MESSAGE);
  if (address && address.length > 200) throw new HttpError(400, 'address must be at most 200 characters.');
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    throw new HttpError(400, 'email must be a valid email address.');
  }
  const profile = await db.execute(db.client.rpc('api_update_customer_profile', {
    p_user_id: req.user.id,
    p_name: name,
    p_phone: phone,
    p_email: email,
    p_address: address
  }));
  res.json({ ...profile, username: req.user.username });
}));

router.delete('/customer/profile', requireCustomer, wrap(async (req, res) => {
  const admins = await db.execute(db.client
    .from('user')
    .select('user_id')
    .eq('role', 'Admin')
    .order('active', { ascending: false })
    .order('user_id', { ascending: true })
    .limit(1));
  const fallbackAdminId = admins?.[0]?.user_id;
  if (!fallbackAdminId) {
    throw new HttpError(500, 'Cannot archive order history because no administrator account exists.');
  }

  const deleted = await deleteUserAccountWithCleanup(db, req.user.id, fallbackAdminId);
  if (!deleted) throw new HttpError(404, 'Account not found.');

  const customerId = deleted.customer_id || req.user.customer_id;
  if (customerId) {
    await db.execute(db.client
      .from('customer')
      .delete()
      .eq('customer_id', customerId));
  }

  res.locals.auditRecordId = req.user.id;
  res.status(204).end();
}));

module.exports = router;
