function requireRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to access this resource.' });
    }
    return next();
  };
}

const requireAdmin = requireRoles('Admin');
const requireStaff = requireRoles('Admin', 'Staff');
const requireStaffMember = requireRoles('Staff');
const requireCustomer = requireRoles('Customer');

module.exports = { requireAdmin, requireStaff, requireStaffMember, requireCustomer, requireRoles };
