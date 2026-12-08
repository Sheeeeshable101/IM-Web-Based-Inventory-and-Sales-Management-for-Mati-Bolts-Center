const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const {
  HttpError,
  wrap,
  requireFields,
  requireStaff,
  requireStaffMember
} = require('./common');
const { isAttendancePin } = require('../utils/attendance-pin');

const router = express.Router();
const pinRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attendance PIN attempts. Please try again later.' }
});

function requirePin(value, field) {
  if (!isAttendancePin(value)) {
    throw new HttpError(400, `${field} must be a six-digit PIN.`);
  }
}

async function verifyAttendancePin(staffId, pin) {
  requirePin(pin, 'pin');
  const record = await db.execute(db.client
    .from('staff_attendance_pin')
    .select('pin_id, pin_hash')
    .eq('staff_id', staffId)
    .maybeSingle());
  if (!record) throw new HttpError(409, 'Set an attendance PIN before clocking in or out.');
  if (!(await bcrypt.compare(pin, record.pin_hash))) {
    throw new HttpError(403, 'Incorrect attendance PIN.');
  }
  return record;
}

router.get('/attendance', requireStaff, wrap(async (req, res) => {
  const isAdmin = req.user.role === 'Admin';
  let attendanceQuery = db.client
    .from('staff_attendance')
    .select('attendance_id, staff_id, pin_id, time_in, time_out, role')
    .order('time_in', { ascending: false })
    .limit(300);
  if (!isAdmin) attendanceQuery = attendanceQuery.eq('staff_id', req.user.id);

  const records = await db.execute(attendanceQuery);
  const [staff, pin] = await Promise.all([
    isAdmin && records.length
      ? db.allRows(() => db.client
        .from('user')
        .select('user_id, full_name, username')
        .in('user_id', [...new Set(records.map((record) => record.staff_id))]))
      : [],
    !isAdmin
      ? db.execute(db.client
        .from('staff_attendance_pin')
        .select('pin_id')
        .eq('staff_id', req.user.id)
        .maybeSingle())
      : null
  ]);
  const staffById = new Map(staff.map((user) => [String(user.user_id), user]));
  const responseRecords = records.map((record) => ({
    ...record,
    ...(isAdmin
      ? {
        staff_name: staffById.get(String(record.staff_id))?.full_name,
        username: staffById.get(String(record.staff_id))?.username
      }
      : {})
  }));
  res.json({
    records: responseRecords,
    has_pin: isAdmin ? null : Boolean(pin),
    current_record: isAdmin ? null : records.find((record) => !record.time_out) || null
  });
}));

router.put('/attendance/pin', requireStaffMember, pinRateLimit, wrap(async (req, res) => {
  requireFields(req.body, ['new_pin']);
  requirePin(req.body.new_pin, 'new_pin');
  const existing = await db.execute(db.client
    .from('staff_attendance_pin')
    .select('pin_hash')
    .eq('staff_id', req.user.id)
    .maybeSingle());
  if (existing) {
    requirePin(req.body.current_pin, 'current_pin');
    if (!(await bcrypt.compare(req.body.current_pin, existing.pin_hash))) {
      throw new HttpError(403, 'Current attendance PIN is incorrect.');
    }
  }

  const pinHash = await bcrypt.hash(req.body.new_pin, 12);
  const saved = await db.execute(db.client
    .from('staff_attendance_pin')
    .upsert({ staff_id: req.user.id, pin_hash: pinHash }, { onConflict: 'staff_id' })
    .select('pin_id')
    .single());
  res.locals.auditRecordId = saved.pin_id;
  res.json({ message: 'Attendance PIN saved.', pin_id: saved.pin_id });
}));

router.post('/attendance/clock-in', requireStaffMember, pinRateLimit, wrap(async (req, res) => {
  requireFields(req.body, ['pin']);
  await verifyAttendancePin(req.user.id, req.body.pin);
  const result = await db.execute(db.client.rpc('api_staff_clock_in', {
    p_staff_id: req.user.id
  }));
  res.locals.auditRecordId = result.attendance_id;
  res.status(201).json(result);
}));

router.post('/attendance/clock-out', requireStaffMember, pinRateLimit, wrap(async (req, res) => {
  requireFields(req.body, ['pin']);
  await verifyAttendancePin(req.user.id, req.body.pin);
  const result = await db.execute(db.client.rpc('api_staff_clock_out', {
    p_staff_id: req.user.id
  }));
  res.locals.auditRecordId = result.attendance_id;
  res.json(result);
}));

module.exports = router;
