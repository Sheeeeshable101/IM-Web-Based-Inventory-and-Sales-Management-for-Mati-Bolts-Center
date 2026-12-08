const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { HttpError, wrap, parseInput } = require('./common');

const router = express.Router();
const sharedSchemas = import('../../../shared/schemas.js');

router.post('/auth/login', wrap(async (req, res) => {
  const { loginInputSchema } = await sharedSchemas;
  const { username, password } = parseInput(loginInputSchema, req.body);
  const user = await db.execute(
    db.client.from('user')
      .select('id:user_id, name:full_name, username, password_hash, role, active, customer_id')
      .eq('username', username)
      .maybeSingle()
  );
  if (!user || !user.active || !(await bcrypt.compare(password, user.password_hash))) {
    throw new HttpError(401, 'Incorrect username or password.');
  }
  const token = jwt.sign(
    { id: user.id, name: user.name, username: user.username, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '8h' }
  );
  res.json({ token, user: { id: user.id, name: user.name, username: user.username, role: user.role } });
}));

router.post('/auth/register', wrap(async (req, res) => {
  const { customerRegistrationInputSchema } = await sharedSchemas;
  const {
    name,
    username,
    password,
    phone,
    email: rawEmail,
    address
  } = parseInput(customerRegistrationInputSchema, req.body);
  const email = rawEmail?.toLowerCase() || null;
  const passwordHash = await bcrypt.hash(password, 12);
  const created = await db.execute(db.client.rpc('api_register_customer_via_procedure', {
    p_name: name,
    p_username: username,
    p_password_hash: passwordHash,
    p_phone: phone,
    p_email: email,
    p_address: address
  }));
  const user = { id: created.id, name, username, role: 'Customer' };
  const token = jwt.sign(
    { id: user.id, name: user.name, username: user.username, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '8h' }
  );
  res.status(201).json({ token, user });
}));

module.exports = router;
