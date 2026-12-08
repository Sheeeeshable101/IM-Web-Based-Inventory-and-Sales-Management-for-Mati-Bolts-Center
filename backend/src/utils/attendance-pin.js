function isAttendancePin(value) {
  return typeof value === 'string' && /^\d{6}$/.test(value);
}

module.exports = { isAttendancePin };
