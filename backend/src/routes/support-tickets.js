const express = require('express');
const db = require('../db');
const {
  HttpError,
  wrap,
  parseInput,
  positiveInteger,
  requireCustomer,
  requireRoles,
  requireStaff
} = require('./common');

const router = express.Router();
const sharedSchemas = import('../../../shared/schemas.js');
const ticketColumns = 'ticket_id, customer_id, customer_user_id, subject, concern, staff_response, status, created_at, updated_at, responded_at';

router.get('/support/tickets', requireRoles('Admin', 'Staff', 'Customer'), wrap(async (req, res) => {
  const page = req.query.page === undefined ? 1 : positiveInteger(req.query.page, 'page');
  const pageSize = req.query.page_size === undefined ? 25 : positiveInteger(req.query.page_size, 'page_size');
  if (page > 100000 || pageSize > 100) {
    throw new HttpError(400, 'page must be at most 100000 and page_size must be at most 100.');
  }

  let query = db.client
    .from('support_ticket')
    .select(ticketColumns, { count: 'exact' })
    .order('created_at', { ascending: false })
    .order('ticket_id', { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (req.user.role === 'Customer') {
    query = query.eq('customer_user_id', req.user.id);
  }

  const { data: tickets, error, count } = await query;
  if (error) throw error;

  let customerNames = new Map();
  if (req.user.role !== 'Customer') {
    const customerIds = [...new Set(tickets.map((ticket) => ticket.customer_id).filter(Boolean))];
    if (customerIds.length) {
      const customers = await db.allRows(() => db.client
        .from('customer')
        .select('id:customer_id, name:customer_name')
        .in('customer_id', customerIds));
      customerNames = new Map(customers.map((customer) => [String(customer.id), customer.name]));
    }
  }

  res.json({
    items: tickets.map((ticket) => {
      const item = { ...ticket };
      delete item.customer_user_id;
      if (req.user.role === 'Customer') {
        delete item.customer_id;
      } else {
        item.customer_name = customerNames.get(String(ticket.customer_id)) || 'Former customer';
      }
      return item;
    }),
    page,
    page_size: pageSize,
    total: count || 0
  });
}));

router.post('/support/tickets', requireCustomer, wrap(async (req, res) => {
  if (!req.user.customer_id) throw new HttpError(403, 'Customer profile is not linked to this account.');
  const { supportTicketInputSchema } = await sharedSchemas;
  const ticketInput = parseInput(supportTicketInputSchema, req.body);
  const ticket = await db.execute(db.client
    .from('support_ticket')
    .insert({
      customer_id: req.user.customer_id,
      customer_user_id: req.user.id,
      subject: ticketInput.subject,
      concern: ticketInput.concern
    })
    .select('ticket_id, subject, concern, status, created_at')
    .single());
  res.locals.auditRecordId = ticket.ticket_id;
  res.status(201).json(ticket);
}));

router.patch('/support/tickets/:id', requireStaff, wrap(async (req, res) => {
  const { supportTicketUpdateSchema } = await sharedSchemas;
  const update = parseInput(supportTicketUpdateSchema, req.body);
  const now = new Date().toISOString();
  const [ticket] = await db.execute(db.client
    .from('support_ticket')
    .update({
      status: update.status,
      staff_response: update.staff_response,
      responded_by_user_id: update.staff_response ? req.user.id : null,
      responded_at: update.staff_response ? now : null,
      updated_at: now
    })
    .eq('ticket_id', positiveInteger(req.params.id, 'id'))
    .select('ticket_id, status, staff_response, updated_at, responded_at'));
  if (!ticket) throw new HttpError(404, 'Support ticket not found.');
  res.locals.auditRecordId = ticket.ticket_id;
  res.json(ticket);
}));

module.exports = router;
