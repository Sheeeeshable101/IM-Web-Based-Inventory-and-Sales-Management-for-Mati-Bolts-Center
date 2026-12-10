const express = require('express');
const db = require('../db');
const { HttpError, wrap, requireFields, positiveInteger, requireAdmin, requireStaff, deleteUserAccountWithCleanup } = require('./common');

const router = express.Router();
const sharedSchemas = import('../../../shared/schemas.js');

router.get('/customers', requireStaff, wrap(async (req, res) => {
  const [rows, linkedUsers] = await Promise.all([
    db.allRows(() => db.client
      .from('customer')
      .select('id:customer_id, name:customer_name, phone, email, address, created_at')
      .order('customer_name')),
    db.allRows(() => db.client
      .from('user')
      .select('user_id, username, customer_id')
      .not('customer_id', 'is', null))
  ]);
  const linkedByCustomer = new Map(linkedUsers.map((entry) => [String(entry.customer_id), entry]));
  res.json(rows.map((customer) => {
    const account = linkedByCustomer.get(String(customer.id));
    return {
      ...customer,
      has_account: Boolean(account),
      linked_username: account?.username || null
    };
  }));
}));

router.post('/customers', requireStaff, wrap(async (req, res) => {
  requireFields(req.body, ['name']);
  const { PH_PHONE_REGEX, PH_PHONE_MESSAGE } = await sharedSchemas;
  const phone = req.body.phone ? String(req.body.phone).trim() : null;
  if (phone && !PH_PHONE_REGEX.test(phone)) throw new HttpError(400, PH_PHONE_MESSAGE);
  const customer = await db.execute(db.client
    .from('customer')
    .insert({
      customer_name: String(req.body.name).trim(),
      phone,
      email: req.body.email || null,
      address: req.body.address || null
    })
    .select('id:customer_id')
    .single());
  res.locals.auditRecordId = customer.id;
  res.status(201).json({ id: customer.id });
}));

router.put('/customers/:id', requireStaff, wrap(async (req, res) => {
  requireFields(req.body, ['name']);
  const { PH_PHONE_REGEX, PH_PHONE_MESSAGE } = await sharedSchemas;
  const phone = req.body.phone ? String(req.body.phone).trim() : null;
  if (phone && !PH_PHONE_REGEX.test(phone)) throw new HttpError(400, PH_PHONE_MESSAGE);
  const [updated] = await db.execute(db.client
    .from('customer')
    .update({
      customer_name: String(req.body.name).trim(),
      phone,
      email: req.body.email || null,
      address: req.body.address || null
    })
    .eq('customer_id', positiveInteger(req.params.id, 'id'))
    .select('id:customer_id'));
  if (!updated) throw new HttpError(404, 'Customer not found.');
  res.json({ message: 'Customer updated.' });
}));

router.delete('/customers/:id', requireAdmin, wrap(async (req, res) => {
  const id = positiveInteger(req.params.id, 'id');
  const existing = await db.execute(db.client
    .from('customer')
    .select('id:customer_id')
    .eq('customer_id', id)
    .maybeSingle());
  if (!existing) throw new HttpError(404, 'Customer not found.');

  const linkedAccount = await db.execute(db.client
    .from('user')
    .select('user_id')
    .eq('customer_id', id)
    .maybeSingle());
  if (linkedAccount) {
    if (Number(linkedAccount.user_id) === Number(req.user.id)) {
      throw new HttpError(400, 'You cannot delete the customer linked to your own account.');
    }
    await deleteUserAccountWithCleanup(db, linkedAccount.user_id, req.user.id);
  }

  const [deleted] = await db.execute(db.client
    .from('customer')
    .delete()
    .eq('customer_id', id)
    .select('id:customer_id'));
  if (!deleted) throw new HttpError(404, 'Customer not found.');
  res.status(204).end();
}));

module.exports = router;
