const pendingWrites = new Set();

function createActivityAuditMiddleware(writeActivity) {
  return (req, res, next) => {
    if (!req.user?.id) return next();

    res.once('finish', () => {
      const route = req.route?.path || req.path;
      const activity = {
        actor_user_id: req.user.id,
        method: req.method,
        route: `${req.baseUrl || ''}${route}`,
        status_code: res.statusCode
      };

      const pendingWrite = Promise.resolve().then(() => writeActivity(activity)).catch((error) => {
        console.error('Failed to write activity audit record:', error);
      }).finally(() => {
        pendingWrites.delete(pendingWrite);
      });
      pendingWrites.add(pendingWrite);
    });

    return next();
  };
}

const activityAudit = createActivityAuditMiddleware((activity) => {
  const db = require('../db');
  return db.execute(db.client.from('activity_log').insert(activity));
});

async function drainActivityLogs() {
  await Promise.all(pendingWrites);
}

module.exports = { activityAudit, createActivityAuditMiddleware, drainActivityLogs };
