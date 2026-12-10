const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { HttpError, wrap, requireFields, positiveInteger, requireAdmin, deleteUserAccountWithCleanup } = require('./common');

const router = express.Router();

router.get('/users', requireAdmin, wrap(async (req, res) => {
  const rows = await db.allRows(() => db.client
    .from('user')
    .select('id:user_id, name:full_name, username, role, active, customer_id, created_at')
    .order('full_name'));
  res.json(rows);
}));

router.post('/users', requireAdmin, wrap(async (req, res) => {
  requireFields(req.body, ['name', 'username', 'password', 'role']);
  if (!['Admin', 'Staff'].includes(req.body.role)) throw new HttpError(400, 'role must be Admin or Staff.');
  if (String(req.body.password).length < 12) throw new HttpError(400, 'password must contain at least 12 characters.');
  const hash = await bcrypt.hash(String(req.body.password), 12);
  const user = await db.execute(db.client
    .from('user')
    .insert({
      full_name: String(req.body.name).trim(),
      username: String(req.body.username).trim(),
      password_hash: hash,
      role: req.body.role
    })
    .select('id:user_id')
    .single());
  res.locals.auditRecordId = user.id;
  res.status(201).json({ id: user.id });
}));

router.put('/users/:id', requireAdmin, wrap(async (req, res) => {
  requireFields(req.body, ['name', 'username', 'role', 'active']);
  const id = positiveInteger(req.params.id, 'id');
  if (typeof req.body.active !== 'boolean') throw new HttpError(400, 'active must be true or false.');
  if (!['Admin', 'Staff', 'Customer'].includes(req.body.role)) {
    throw new HttpError(400, 'role must be Admin, Staff, or Customer.');
  }
  const existing = await db.execute(db.client.from('user').select('id:user_id, customer_id').eq('user_id', id).maybeSingle());
  if (!existing) throw new HttpError(404, 'User not found.');
  if (req.body.role === 'Customer' && !existing.customer_id) {
    throw new HttpError(400, 'Only a linked customer account can have the Customer role.');
  }
  if (id === req.user.id && (!req.body.active || req.body.role !== 'Admin')) {
    throw new HttpError(400, 'You cannot deactivate or demote your own account.');
  }
  const values = {
    full_name: String(req.body.name).trim(),
    username: String(req.body.username).trim(),
    role: req.body.role,
    active: req.body.active,
    customer_id: req.body.role === 'Customer' ? existing.customer_id : null
  };
  if (req.body.password) {
    if (String(req.body.password).length < 12) throw new HttpError(400, 'password must contain at least 12 characters.');
    values.password_hash = await bcrypt.hash(String(req.body.password), 12);
  }
  const [updated] = await db.execute(db.client.from('user').update(values).eq('user_id', id).select('id:user_id'));
  if (!updated) throw new HttpError(404, 'User not found.');
  res.json({ message: 'User updated.' });
}));

router.delete('/users/:id', requireAdmin, wrap(async (req, res) => {
  const id = positiveInteger(req.params.id, 'id');
  if (id === req.user.id) throw new HttpError(400, 'You cannot delete your own account.');
  const deleted = await deleteUserAccountWithCleanup(db, id, req.user.id);
  if (!deleted) throw new HttpError(404, 'User not found.');
  if (deleted.role === 'Customer' && deleted.customer_id) {
    await db.execute(db.client
      .from('customer')
      .delete()
      .eq('customer_id', deleted.customer_id));
  }
  res.status(204).end();
}));

module.exports = router;
