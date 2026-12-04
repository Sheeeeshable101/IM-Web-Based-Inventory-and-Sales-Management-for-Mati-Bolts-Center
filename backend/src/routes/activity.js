const express = require('express');
const db = require('../db');
const { HttpError, positiveInteger, requireAdmin, wrap } = require('./common');

const router = express.Router();
const pageSize = 25;

router.get('/activity', requireAdmin, wrap(async (req, res) => {
  const page = req.query.page === undefined ? 1 : positiveInteger(req.query.page, 'page');
  if (page > 100000) throw new HttpError(400, 'page must not be greater than 100000.');

  const { data: records, error, count } = await db.client
    .from('activity_log')
    .select('activity_id, actor_user_id, method, route, status_code, created_at', { count: 'exact' })
    .order('created_at', { ascending: false })
    .order('activity_id', { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (error) throw error;

  const actorIds = [...new Set(records.map((record) => record.actor_user_id).filter(Boolean))];
  const actors = actorIds.length
    ? await db.allRows(() => db.client
      .from('user')
      .select('id:user_id, name:full_name')
      .in('user_id', actorIds))
    : [];
  const actorNames = new Map(actors.map((actor) => [String(actor.id), actor.name]));

  res.json({
    items: records.map((record) => ({
      ...record,
      actor_name: actorNames.get(String(record.actor_user_id)) || 'Deleted account'
    })),
    page,
    page_size: pageSize,
    total: count || 0
  });
}));

module.exports = router;
