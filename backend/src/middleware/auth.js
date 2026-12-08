const jwt = require('jsonwebtoken');
const db = require('../db');
const { requireAdmin, requireStaff, requireCustomer, requireRoles } = require('./roles');

function requireAuth(req, res, next) {
  const header = req.get('authorization') || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  try {
    const claims = jwt.verify(token, process.env.JWT_SECRET);
    db.execute(
      db.client.from('user').select('id:user_id, name:full_name, username, role, active, customer_id').eq('user_id', claims.id).maybeSingle()
    ).then((user) => {
      if (!user || !user.active) {
        return res.status(401).json({ error: 'Your account is inactive or no longer exists.' });
      }
      req.user = {
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        customer_id: user.customer_id
      };
      return next();
    }).catch(next);
    return undefined;
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.TokenExpiredError) {
      return res.status(401).json({ error: 'Your session is invalid or has expired. Please sign in again.' });
    }
    return next(error);
  }
}

module.exports = { requireAuth, requireAdmin, requireStaff, requireCustomer, requireRoles };
