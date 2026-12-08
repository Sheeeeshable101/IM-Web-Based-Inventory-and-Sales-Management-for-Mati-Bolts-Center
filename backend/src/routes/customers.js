const express = require('express');
const db = require('../db');
const { HttpError, wrap, requireFields, positiveInteger, requireAdmin, requireStaff } = require('./common');

const router = express.Router();

router.get('/customers', requireStaff, wrap(async (req, res) => {
  const rows = await db.allRows(() => db.client
    .from('customer')
    .select('id:customer_id, name:customer_name, phone, email, address, created_at')
    .order('customer_name'));
  res.json(rows);
}));

router.post('/customers', requireStaff, wrap(async (req, res) => {
  requireFields(req.body, ['name']);
  const customer = await db.execute(db.client
    .from('customer')
    .insert({
      customer_name: String(req.body.name).trim(),
      phone: req.body.phone || null,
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
  const [updated] = await db.execute(db.client
    .from('customer')
    .update({
      customer_name: String(req.body.name).trim(),
      phone: req.body.phone || null,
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
  const linkedAccount = await db.execute(db.client
    .from('user')
    .select('user_id')
    .eq('customer_id', id)
    .maybeSingle());
  if (linkedAccount) throw new HttpError(409, 'This customer has a linked sign-in account and cannot be deleted.');
  const [deleted] = await db.execute(db.client
    .from('customer')
    .delete()
    .eq('customer_id', id)
    .select('id:customer_id'));
  if (!deleted) throw new HttpError(404, 'Customer not found.');
  res.status(204).end();
}));

module.exports = router;
