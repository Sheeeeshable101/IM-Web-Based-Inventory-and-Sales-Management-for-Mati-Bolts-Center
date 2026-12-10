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

const ACTIVE_STATUSES = ['Unprocessed', 'Pending', 'Finished'];
const VALID_STATUSES = [...ACTIVE_STATUSES, 'Stashed'];
const LEGACY_TO_MODERN_STATUS = {
  Open: 'Unprocessed',
  'In Progress': 'Pending',
  Resolved: 'Finished'
};
const MODERN_TO_LEGACY_STATUS = {
  Unprocessed: 'Open',
  Pending: 'In Progress',
  Finished: 'Resolved'
};

const legacyTicketColumns = [
  'ticket_id',
  'customer_id',
  'customer_user_id',
  'subject',
  'concern',
  'staff_response',
  'status',
  'created_at',
  'updated_at',
  'responded_by_user_id',
  'responded_at'
].join(', ');

const ticketColumns = [
  legacyTicketColumns,
  'finished_at',
  'stashed_at',
  'stashed_by_user_id'
].join(', ');

const messageColumns = 'message_id, ticket_id, sender_user_id, sender_role, sender_name, body, created_at';
const MIGRATION_HINT = 'Run database/support-tickets.sql in the Supabase SQL Editor to enable two-way chat and stashed support receipts.';

function isMissingSchemaError(error) {
  const code = String(error?.code || '');
  if (['42703', '42P01', 'PGRST204', 'PGRST205'].includes(code)) return true;
  const message = String(error?.message || '');
  return /does not exist|schema cache/i.test(message);
}

function isLegacyStatusConstraintError(error) {
  return String(error?.code || '') === '23514'
    && /support_ticket_status_check|status/i.test(String(error?.message || ''));
}

function normalizeStatus(status) {
  return LEGACY_TO_MODERN_STATUS[status] || status;
}

function statusToLegacy(status) {
  return MODERN_TO_LEGACY_STATUS[status] || status;
}

function formatReceiptNumber(ticketId) {
  return `RCPT-TKT-${String(ticketId).padStart(5, '0')}`;
}

function summarizeMessage(text, maxLength = 160) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength - 1).trimEnd()}…`;
}

async function loadUserNames(userIds) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const users = await db.allRows(() => db.client
    .from('user')
    .select('id:user_id, name:full_name')
    .in('user_id', ids));
  return new Map(users.map((entry) => [String(entry.id), entry.name]));
}

async function loadCustomersMap(customerIds) {
  const ids = [...new Set(customerIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const customers = await db.allRows(() => db.client
    .from('customer')
    .select('id:customer_id, name:customer_name, phone, email, address')
    .in('customer_id', ids));
  return new Map(customers.map((customer) => [String(customer.id), customer]));
}

async function loadStatusCounts(req) {
  const rows = await db.allRows(() => {
    let query = db.client.from('support_ticket').select('status');
    if (req.user.role === 'Customer') {
      query = query.eq('customer_user_id', req.user.id);
    }
    return query;
  });

  const counts = {
    unprocessed: 0,
    pending: 0,
    finished: 0,
    stashed: 0
  };
  for (const row of rows) {
    const status = normalizeStatus(row.status);
    if (status === 'Unprocessed') counts.unprocessed += 1;
    else if (status === 'Pending') counts.pending += 1;
    else if (status === 'Finished') counts.finished += 1;
    else if (status === 'Stashed') counts.stashed += 1;
  }
  return counts;
}

function formatTicketItem(ticket, { role, customers, userNames, messageMeta }) {
  const normalizedStatus = normalizeStatus(ticket.status);
  const customer = customers.get(String(ticket.customer_id));
  const meta = messageMeta.get(String(ticket.ticket_id));
  const item = {
    ticket_id: ticket.ticket_id,
    receipt_number: formatReceiptNumber(ticket.ticket_id),
    subject: ticket.subject,
    concern: ticket.concern,
    status: normalizedStatus,
    created_at: ticket.created_at,
    updated_at: ticket.updated_at,
    responded_at: ticket.responded_at,
    finished_at: ticket.finished_at ?? (normalizedStatus === 'Finished' ? ticket.updated_at : null),
    stashed_at: ticket.stashed_at ?? null,
    responded_by_name: ticket.responded_by_user_id
      ? (userNames.get(String(ticket.responded_by_user_id)) || 'Support Staff')
      : null,
    stashed_by_name: ticket.stashed_by_user_id
      ? (userNames.get(String(ticket.stashed_by_user_id)) || 'Support Staff')
      : null,
    message_count: meta ? meta.count : (ticket.staff_response ? 2 : 1),
    last_message_preview: meta
      ? summarizeMessage(meta.last.body)
      : summarizeMessage(ticket.staff_response || ticket.concern),
    last_message_at: meta
      ? meta.last.created_at
      : (ticket.responded_at || ticket.updated_at || ticket.created_at),
    last_sender_role: meta
      ? meta.last.sender_role
      : (ticket.staff_response ? 'Staff' : 'Customer'),
    last_sender_name: meta
      ? meta.last.sender_name
      : (ticket.staff_response ? 'Support Staff' : (customer?.name || 'Customer'))
  };

  if (role !== 'Customer') {
    item.customer_id = ticket.customer_id;
    item.customer_name = customer?.name || 'Former customer';
  }

  return item;
}

function fallbackMessagesForTicket(ticket, customerName, responderName) {
  const fallback = [{
    message_id: `legacy-concern-${ticket.ticket_id}`,
    ticket_id: ticket.ticket_id,
    sender_role: 'Customer',
    sender_name: customerName || 'Customer',
    body: ticket.concern,
    created_at: ticket.created_at
  }];
  if (ticket.staff_response) {
    fallback.push({
      message_id: `legacy-reply-${ticket.ticket_id}`,
      ticket_id: ticket.ticket_id,
      sender_role: 'Staff',
      sender_name: responderName || 'Support Staff',
      body: ticket.staff_response,
      created_at: ticket.responded_at || ticket.updated_at || ticket.created_at
    });
  }
  return fallback;
}

router.get('/support/tickets', requireRoles('Admin', 'Staff', 'Customer'), wrap(async (req, res) => {
  const page = req.query.page === undefined ? 1 : positiveInteger(req.query.page, 'page');
  const pageSize = req.query.page_size === undefined ? 50 : positiveInteger(req.query.page_size, 'page_size');
  if (page > 100000 || pageSize > 100) {
    throw new HttpError(400, 'page must be at most 100000 and page_size must be at most 100.');
  }

  const scope = String(req.query.scope || 'all').toLowerCase();
  if (!['all', 'active', 'stashed'].includes(scope)) {
    throw new HttpError(400, 'scope must be all, active, or stashed.');
  }

  const statusFilter = req.query.status ? String(req.query.status).trim() : '';
  if (statusFilter && !VALID_STATUSES.includes(statusFilter)) {
    throw new HttpError(400, `status must be one of: ${VALID_STATUSES.join(', ')}.`);
  }

  const searchTerm = String(req.query.q || '').trim().toLowerCase();
  if (searchTerm.length > 100) {
    throw new HttpError(400, 'Search query must be 100 characters or fewer.');
  }

  function buildBaseQuery(selectOptions, legacyMode = false) {
    let query = db.client
      .from('support_ticket')
      .select(legacyMode ? legacyTicketColumns : ticketColumns, selectOptions);

    if (req.user.role === 'Customer') {
      query = query.eq('customer_user_id', req.user.id);
    }

    if (legacyMode) {
      if (statusFilter === 'Stashed' || (!statusFilter && scope === 'stashed')) {
        query = query.eq('status', '__none__');
      } else if (statusFilter) {
        query = query.in('status', [statusFilter, statusToLegacy(statusFilter)]);
      } else if (scope === 'active') {
        query = query.in('status', ['Open', 'In Progress', 'Resolved', ...ACTIVE_STATUSES]);
      }
      query = query
        .order('updated_at', { ascending: false })
        .order('created_at', { ascending: false })
        .order('ticket_id', { ascending: false });
      return query;
    }

    if (statusFilter) {
      query = query.eq('status', statusFilter);
    } else if (scope === 'active') {
      query = query.in('status', ACTIVE_STATUSES);
    } else if (scope === 'stashed') {
      query = query.eq('status', 'Stashed');
    }

    if (scope === 'stashed' || statusFilter === 'Stashed') {
      query = query
        .order('stashed_at', { ascending: false, nullsFirst: false })
        .order('updated_at', { ascending: false })
        .order('ticket_id', { ascending: false });
    } else {
      query = query
        .order('updated_at', { ascending: false })
        .order('created_at', { ascending: false })
        .order('ticket_id', { ascending: false });
    }
    return query;
  }

  const counts = await loadStatusCounts(req);
  let legacyMode = false;
  let tickets;
  let total;
  let customers = new Map();

  async function fetchTickets(useLegacy) {
    if (searchTerm) {
      const allTickets = await db.allRows(() => buildBaseQuery(undefined, useLegacy));
      if (req.user.role !== 'Customer') {
        customers = await loadCustomersMap(allTickets.map((ticket) => ticket.customer_id));
      }
      const filtered = allTickets.filter((ticket) => {
        const customerName = customers.get(String(ticket.customer_id))?.name || '';
        const receipt = formatReceiptNumber(ticket.ticket_id).toLowerCase();
        return (
          String(ticket.ticket_id).includes(searchTerm) ||
          receipt.includes(searchTerm) ||
          String(ticket.subject || '').toLowerCase().includes(searchTerm) ||
          String(ticket.concern || '').toLowerCase().includes(searchTerm) ||
          (req.user.role !== 'Customer' && customerName.toLowerCase().includes(searchTerm))
        );
      });
      return {
        rows: filtered.slice((page - 1) * pageSize, page * pageSize),
        count: filtered.length
      };
    }

    const { data, error, count } = await buildBaseQuery({ count: 'exact' }, useLegacy)
      .range((page - 1) * pageSize, page * pageSize - 1);
    if (error) throw error;
    const rows = data || [];
    if (req.user.role !== 'Customer') {
      customers = await loadCustomersMap(rows.map((ticket) => ticket.customer_id));
    }
    return { rows, count: count || 0 };
  }

  try {
    const result = await fetchTickets(false);
    tickets = result.rows;
    total = result.count;
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
    legacyMode = true;
    const result = await fetchTickets(true);
    tickets = result.rows;
    total = result.count;
  }

  const userNames = await loadUserNames(
    tickets.flatMap((ticket) => [ticket.responded_by_user_id, ticket.stashed_by_user_id])
  );

  const ticketIds = tickets.map((ticket) => ticket.ticket_id);
  const messageMeta = new Map();
  if (ticketIds.length && !legacyMode) {
    try {
      const messages = await db.allRows(() => db.client
        .from('support_ticket_message')
        .select('message_id, ticket_id, sender_role, sender_name, body, created_at')
        .in('ticket_id', ticketIds)
        .order('created_at', { ascending: true })
        .order('message_id', { ascending: true }));

      for (const msg of messages) {
        const key = String(msg.ticket_id);
        const current = messageMeta.get(key);
        if (current) {
          current.count += 1;
          current.last = msg;
        } else {
          messageMeta.set(key, { count: 1, last: msg });
        }
      }
    } catch (error) {
      if (!isMissingSchemaError(error)) throw error;
      legacyMode = true;
    }
  }

  res.json({
    items: tickets.map((ticket) => formatTicketItem(ticket, {
      role: req.user.role,
      customers,
      userNames,
      messageMeta
    })),
    counts,
    migration_required: legacyMode,
    page,
    page_size: pageSize,
    total
  });
}));

router.get('/support/tickets/:id', requireRoles('Admin', 'Staff', 'Customer'), wrap(async (req, res) => {
  const ticketId = positiveInteger(req.params.id, 'id');
  let legacyMode = false;
  let ticket;

  try {
    ticket = await db.execute(db.client
      .from('support_ticket')
      .select(ticketColumns)
      .eq('ticket_id', ticketId)
      .maybeSingle());
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
    legacyMode = true;
    ticket = await db.execute(db.client
      .from('support_ticket')
      .select(legacyTicketColumns)
      .eq('ticket_id', ticketId)
      .maybeSingle());
  }

  if (!ticket) throw new HttpError(404, 'Support ticket not found.');
  if (req.user.role === 'Customer' && Number(ticket.customer_user_id) !== Number(req.user.id)) {
    throw new HttpError(404, 'Support ticket not found.');
  }

  const [customers, userNames] = await Promise.all([
    loadCustomersMap([ticket.customer_id]),
    loadUserNames([ticket.responded_by_user_id, ticket.stashed_by_user_id])
  ]);

  let rawMessages = [];
  if (!legacyMode) {
    try {
      rawMessages = await db.allRows(() => db.client
        .from('support_ticket_message')
        .select(messageColumns)
        .eq('ticket_id', ticketId)
        .order('created_at', { ascending: true })
        .order('message_id', { ascending: true }));
    } catch (error) {
      if (!isMissingSchemaError(error)) throw error;
      legacyMode = true;
    }
  }

  const normalizedStatus = normalizeStatus(ticket.status);
  const customer = customers.get(String(ticket.customer_id));
  const responderName = ticket.responded_by_user_id
    ? (userNames.get(String(ticket.responded_by_user_id)) || 'Support Staff')
    : null;
  const stashedByName = ticket.stashed_by_user_id
    ? (userNames.get(String(ticket.stashed_by_user_id)) || 'Support Staff')
    : null;

  const messages = rawMessages.length
    ? rawMessages.map(({ sender_user_id, ...msg }) => msg)
    : fallbackMessagesForTicket(ticket, customer?.name, responderName);

  const response = {
    ticket_id: ticket.ticket_id,
    receipt_number: formatReceiptNumber(ticket.ticket_id),
    subject: ticket.subject,
    concern: ticket.concern,
    status: normalizedStatus,
    created_at: ticket.created_at,
    updated_at: ticket.updated_at,
    responded_at: ticket.responded_at,
    finished_at: ticket.finished_at ?? (normalizedStatus === 'Finished' ? ticket.updated_at : null),
    stashed_at: ticket.stashed_at ?? null,
    responded_by_name: responderName,
    stashed_by_name: stashedByName,
    customer_name: customer?.name || (req.user.role === 'Customer' ? req.user.name : 'Former customer'),
    customer_phone: customer?.phone || null,
    customer_email: customer?.email || null,
    migration_required: legacyMode,
    messages
  };

  if (req.user.role !== 'Customer') {
    response.customer_id = ticket.customer_id;
  }

  res.locals.auditRecordId = ticket.ticket_id;
  res.json(response);
}));

router.post('/support/tickets', requireCustomer, wrap(async (req, res) => {
  if (!req.user.customer_id) throw new HttpError(403, 'Customer profile is not linked to this account.');
  const { supportTicketInputSchema } = await sharedSchemas;
  const ticketInput = parseInput(supportTicketInputSchema, req.body);

  let ticket;
  let legacyMode = false;
  try {
    ticket = await db.execute(db.client
      .from('support_ticket')
      .insert({
        customer_id: req.user.customer_id,
        customer_user_id: req.user.id,
        subject: ticketInput.subject,
        concern: ticketInput.concern,
        status: 'Unprocessed'
      })
      .select('ticket_id, subject, concern, status, created_at, updated_at')
      .single());
  } catch (error) {
    if (!isLegacyStatusConstraintError(error)) throw error;
    legacyMode = true;
    ticket = await db.execute(db.client
      .from('support_ticket')
      .insert({
        customer_id: req.user.customer_id,
        customer_user_id: req.user.id,
        subject: ticketInput.subject,
        concern: ticketInput.concern,
        status: 'Open'
      })
      .select('ticket_id, subject, concern, status, created_at, updated_at')
      .single());
  }

  let openingMessage = {
    message_id: `legacy-concern-${ticket.ticket_id}`,
    ticket_id: ticket.ticket_id,
    sender_role: 'Customer',
    sender_name: req.user.name || 'Customer',
    body: ticketInput.concern,
    created_at: ticket.created_at
  };

  if (!legacyMode) {
    try {
      openingMessage = await db.execute(db.client
        .from('support_ticket_message')
        .insert({
          ticket_id: ticket.ticket_id,
          sender_user_id: req.user.id,
          sender_role: 'Customer',
          sender_name: req.user.name || 'Customer',
          body: ticketInput.concern
        })
        .select('message_id, ticket_id, sender_role, sender_name, body, created_at')
        .single());
    } catch (error) {
      if (!isMissingSchemaError(error)) throw error;
    }
  }

  res.locals.auditRecordId = ticket.ticket_id;
  res.status(201).json({
    ...ticket,
    status: normalizeStatus(ticket.status),
    receipt_number: formatReceiptNumber(ticket.ticket_id),
    message_count: 1,
    messages: [openingMessage]
  });
}));

router.post('/support/tickets/:id/messages', requireRoles('Admin', 'Staff', 'Customer'), wrap(async (req, res) => {
  const ticketId = positiveInteger(req.params.id, 'id');
  const { supportTicketMessageInputSchema } = await sharedSchemas;
  const messageInput = parseInput(supportTicketMessageInputSchema, req.body);

  let ticket;
  try {
    ticket = await db.execute(db.client
      .from('support_ticket')
      .select('ticket_id, customer_user_id, status, finished_at')
      .eq('ticket_id', ticketId)
      .maybeSingle());
  } catch (error) {
    if (isMissingSchemaError(error)) {
      throw new HttpError(503, MIGRATION_HINT);
    }
    throw error;
  }

  if (!ticket) throw new HttpError(404, 'Support ticket not found.');
  if (req.user.role === 'Customer' && Number(ticket.customer_user_id) !== Number(req.user.id)) {
    throw new HttpError(404, 'Support ticket not found.');
  }
  if (normalizeStatus(ticket.status) === 'Stashed') {
    throw new HttpError(409, 'This ticket has been stashed as a receipt and can no longer receive new messages.');
  }

  const now = new Date().toISOString();
  let message;
  try {
    message = await db.execute(db.client
      .from('support_ticket_message')
      .insert({
        ticket_id: ticketId,
        sender_user_id: req.user.id,
        sender_role: req.user.role,
        sender_name: req.user.name || req.user.role,
        body: messageInput.body
      })
      .select('message_id, ticket_id, sender_role, sender_name, body, created_at')
      .single());
  } catch (error) {
    if (isMissingSchemaError(error)) {
      throw new HttpError(503, MIGRATION_HINT);
    }
    throw error;
  }

  const ticketPatch = { updated_at: now };
  const currentStatus = normalizeStatus(ticket.status);
  if (req.user.role === 'Customer') {
    if (currentStatus === 'Finished') {
      ticketPatch.status = 'Pending';
      ticketPatch.finished_at = null;
    }
  } else {
    ticketPatch.staff_response = messageInput.body;
    ticketPatch.responded_by_user_id = req.user.id;
    ticketPatch.responded_at = now;
    if (currentStatus === 'Unprocessed') {
      ticketPatch.status = 'Pending';
    }
  }

  const [updatedTicket] = await db.execute(db.client
    .from('support_ticket')
    .update(ticketPatch)
    .eq('ticket_id', ticketId)
    .select('ticket_id, status, updated_at, responded_at, finished_at, stashed_at'));

  res.locals.auditRecordId = ticketId;
  res.status(201).json({
    message,
    ticket: updatedTicket
  });
}));

router.patch('/support/tickets/:id', requireStaff, wrap(async (req, res) => {
  const ticketId = positiveInteger(req.params.id, 'id');
  const { supportTicketUpdateSchema } = await sharedSchemas;
  const update = parseInput(supportTicketUpdateSchema, req.body);

  let legacyMode = false;
  let existing;
  try {
    existing = await db.execute(db.client
      .from('support_ticket')
      .select('ticket_id, status, finished_at, stashed_at, stashed_by_user_id')
      .eq('ticket_id', ticketId)
      .maybeSingle());
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
    legacyMode = true;
    existing = await db.execute(db.client
      .from('support_ticket')
      .select('ticket_id, status')
      .eq('ticket_id', ticketId)
      .maybeSingle());
  }

  if (!existing) throw new HttpError(404, 'Support ticket not found.');

  const currentStatus = normalizeStatus(existing.status);
  if (update.status === 'Stashed' && currentStatus !== 'Finished' && currentStatus !== 'Stashed') {
    throw new HttpError(400, 'Move the ticket to Finished before stashing it as a receipt.');
  }

  const now = new Date().toISOString();
  if (legacyMode) {
    if (update.status === 'Stashed') {
      throw new HttpError(503, MIGRATION_HINT);
    }
    const [ticket] = await db.execute(db.client
      .from('support_ticket')
      .update({
        status: statusToLegacy(update.status),
        updated_at: now
      })
      .eq('ticket_id', ticketId)
      .select('ticket_id, status, updated_at, responded_at'));

    res.locals.auditRecordId = ticket.ticket_id;
    return res.json({
      ...ticket,
      status: normalizeStatus(ticket.status),
      finished_at: update.status === 'Finished' ? now : null,
      stashed_at: null,
      receipt_number: formatReceiptNumber(ticket.ticket_id)
    });
  }

  const patch = {
    status: update.status,
    updated_at: now
  };

  if (update.status === 'Finished') {
    patch.finished_at = existing.finished_at || now;
    patch.stashed_at = null;
    patch.stashed_by_user_id = null;
  } else if (update.status === 'Stashed') {
    patch.finished_at = existing.finished_at || now;
    patch.stashed_at = existing.stashed_at || now;
    patch.stashed_by_user_id = existing.stashed_by_user_id || req.user.id;
  } else {
    patch.finished_at = null;
    patch.stashed_at = null;
    patch.stashed_by_user_id = null;
  }

  const [ticket] = await db.execute(db.client
    .from('support_ticket')
    .update(patch)
    .eq('ticket_id', ticketId)
    .select('ticket_id, status, updated_at, responded_at, finished_at, stashed_at'));

  res.locals.auditRecordId = ticket.ticket_id;
  res.json({
    ...ticket,
    receipt_number: formatReceiptNumber(ticket.ticket_id)
  });
}));

module.exports = router;
