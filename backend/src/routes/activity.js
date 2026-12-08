const express = require('express');
const db = require('../db');
const { HttpError, positiveInteger, requireAdmin, wrap } = require('./common');

const router = express.Router();
const pageSize = 25;

router.get('/activity', requireAdmin, wrap(async (req, res) => {
  const page = req.query.page === undefined ? 1 : positiveInteger(req.query.page, 'page');
  if (page > 100000) throw new HttpError(400, 'page must not be greater than 100000.');
  const method = req.query.method ? String(req.query.method).trim().toUpperCase() : null;
  if (method && !['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    throw new HttpError(400, 'method must be GET, POST, PUT, PATCH, or DELETE.');
  }

  let query = db.client
    .from('activity_log')
    .select(
      'activity_id, actor_user_id, actor_username, method, route, action, description, related_record_id, status_code, created_at',
      { count: 'exact' }
    )
    .order('created_at', { ascending: false })
    .order('activity_id', { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (method) query = query.eq('method', method);

  const { data: records, error, count } = await query;
  if (error) throw error;

  const actorIds = [...new Set(records.map((record) => record.actor_user_id).filter(Boolean))];
  const actors = actorIds.length
    ? await db.allRows(() => db.client
      .from('user')
      .select('id:user_id, name:full_name, username')
      .in('user_id', actorIds))
    : [];
  const actorById = new Map(actors.map((actor) => [String(actor.id), actor]));

  res.json({
    items: records.map((record) => {
      const actor = actorById.get(String(record.actor_user_id));
      return {
        ...record,
        actor_name: actor?.name || record.actor_username || 'Deleted account',
        actor_username: record.actor_username || actor?.username || null
      };
    }),
    page,
    page_size: pageSize,
    total: count || 0
  });
}));

module.exports = router;
