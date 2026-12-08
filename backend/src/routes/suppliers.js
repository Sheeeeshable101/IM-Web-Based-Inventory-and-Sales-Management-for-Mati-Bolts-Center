const express = require('express');
const db = require('../db');
const { HttpError, wrap, requireFields, positiveInteger, requireAdmin, requireStaff } = require('./common');

const router = express.Router();

router.get('/suppliers', requireStaff, wrap(async (req, res) => {
  const rows = await db.allRows(() => db.client
    .from('supplier')
    .select('id:supplier_id, name:supplier_name, contact_person, phone, email, address')
    .order('supplier_name'));
  res.json(rows);
}));

router.post('/suppliers', requireStaff, wrap(async (req, res) => {
  requireFields(req.body, ['name']);
  const supplier = await db.execute(db.client
    .from('supplier')
    .insert({
      supplier_name: String(req.body.name).trim(),
      contact_person: req.body.contact_person || null,
      phone: req.body.phone || null,
      email: req.body.email || null,
      address: req.body.address || null
    })
    .select('id:supplier_id')
    .single());
  res.locals.auditRecordId = supplier.id;
  res.status(201).json({ id: supplier.id });
}));

router.put('/suppliers/:id', requireStaff, wrap(async (req, res) => {
  requireFields(req.body, ['name']);
  const [updated] = await db.execute(db.client
    .from('supplier')
    .update({
      supplier_name: String(req.body.name).trim(),
      contact_person: req.body.contact_person || null,
      phone: req.body.phone || null,
      email: req.body.email || null,
      address: req.body.address || null
    })
    .eq('supplier_id', positiveInteger(req.params.id, 'id'))
    .select('id:supplier_id'));
  if (!updated) throw new HttpError(404, 'Supplier not found.');
  res.json({ message: 'Supplier updated.' });
}));

router.delete('/suppliers/:id', requireAdmin, wrap(async (req, res) => {
  const [deleted] = await db.execute(db.client
    .from('supplier')
    .delete()
    .eq('supplier_id', positiveInteger(req.params.id, 'id'))
    .select('id:supplier_id'));
  if (!deleted) throw new HttpError(404, 'Supplier not found.');
  res.status(204).end();
}));

module.exports = router;
