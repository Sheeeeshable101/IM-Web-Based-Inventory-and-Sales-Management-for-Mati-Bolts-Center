const test = require('node:test');
const assert = require('node:assert/strict');
const { requireAdmin, requireStaff, requireStaffMember, requireCustomer } = require('../src/middleware/roles');
const { isAttendancePin } = require('../src/utils/attendance-pin');

function runGuard(guard, role) {
  let statusCode = null;
  let responseBody = null;
  let nextCalled = false;
  const response = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    }
  };
  guard({ user: { role } }, response, () => { nextCalled = true; });
  return { statusCode, responseBody, nextCalled };
}

test('staff can access daily operations but not administrator actions', () => {
  assert.equal(runGuard(requireStaff, 'Staff').nextCalled, true);
  assert.equal(runGuard(requireAdmin, 'Staff').statusCode, 403);
});

test('customer accounts are isolated from employee and admin actions', () => {
  assert.equal(runGuard(requireCustomer, 'Customer').nextCalled, true);
  assert.equal(runGuard(requireStaff, 'Customer').statusCode, 403);
  assert.equal(runGuard(requireAdmin, 'Customer').statusCode, 403);
});

test('administrator can access staff and admin actions', () => {
  assert.equal(runGuard(requireStaff, 'Admin').nextCalled, true);
  assert.equal(runGuard(requireAdmin, 'Admin').nextCalled, true);
});

test('only staff can use PIN attendance clock actions', () => {
  assert.equal(runGuard(requireStaffMember, 'Staff').nextCalled, true);
  assert.equal(runGuard(requireStaffMember, 'Admin').statusCode, 403);
  assert.equal(runGuard(requireStaffMember, 'Customer').statusCode, 403);
});

test('attendance PINs must be six digit strings', () => {
  assert.equal(isAttendancePin('001234'), true);
  assert.equal(isAttendancePin('12345'), false);
  assert.equal(isAttendancePin('1234567'), false);
  assert.equal(isAttendancePin('12a456'), false);
  assert.equal(isAttendancePin(123456), false);
});
