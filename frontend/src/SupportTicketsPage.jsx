import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  supportTicketInputSchema,
  supportTicketMessageInputSchema
} from '../../shared/schemas.js';
import { printView } from './csv-export.js';

const BOARD_STAGES = [
  {
    key: 'Unprocessed',
    label: 'Unprocessed',
    subtitle: 'New customer concerns waiting to be picked up',
    accent: 'unprocessed'
  },
  {
    key: 'Pending',
    label: 'Pending',
    subtitle: 'Active two-way conversation in progress',
    accent: 'pending'
  },
  {
    key: 'Finished',
    label: 'Finished',
    subtitle: 'Resolved and ready to stash as a receipt',
    accent: 'finished'
  }
];

const PIPELINE_STEPS = ['Unprocessed', 'Pending', 'Finished', 'Stashed'];
const CUSTOMER_STATUS_COPY = {
  Unprocessed: {
    short: 'Waiting for staff pickup',
    detail: 'Your ticket has been received and is queued for our support staff.'
  },
  Pending: {
    short: 'In conversation with staff',
    detail: 'Our staff is actively handling your ticket. Feel free to reply below anytime.'
  },
  Finished: {
    short: 'Marked as finished',
    detail: 'Staff marked your concern as resolved. Send a reply below if you still need help.'
  },
  Stashed: {
    short: 'Archived as support receipt',
    detail: 'This ticket has been finalized and saved as a support receipt for your records.'
  }
};
const RECEIPT_PAGE_SIZE = 24;

function parseForm(schema, values) {
  const result = schema.safeParse(values);
  if (!result.success) {
    throw new Error(result.error.issues.map((issue) => issue.message).join(' '));
  }
  return result.data;
}

function dateTime(value) {
  if (!value) return '—';
  return new Date(String(value).replace(' ', 'T')).toLocaleString('en-PH', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });
}

function shortDate(value) {
  if (!value) return '—';
  return new Date(String(value).replace(' ', 'T')).toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}

function StatusBadge({ status }) {
  return (
    <span className={`badge ${String(status).toLowerCase().trim().replace(/\s+/g, '-')}`}>
      {status}
    </span>
  );
}

function TicketChatThread({ messages, isCustomer, threadEndRef }) {
  return (
    <div className="ticket-chat-thread" aria-label="Ticket conversation messages">
      {(messages || []).map((msg) => {
        const isOwnSide = isCustomer
          ? msg.sender_role === 'Customer'
          : msg.sender_role !== 'Customer';
        return (
          <div
            key={msg.message_id}
            className={`chat-bubble-row${isOwnSide ? ' is-self' : ' is-other'}`}
          >
            <div className={`chat-bubble${isOwnSide ? ' is-self' : ' is-other'}`}>
              <div className="chat-bubble-meta">
                <strong>{msg.sender_name}</strong>
                <span className={`chat-role-tag ${msg.sender_role.toLowerCase()}`}>
                  {msg.sender_role}
                </span>
              </div>
              <p className="chat-bubble-body">{msg.body}</p>
              <time className="chat-bubble-time">{dateTime(msg.created_at)}</time>
            </div>
          </div>
        );
      })}
      <div ref={threadEndRef} />
    </div>
  );
}

function TicketReceiptPaper({ ticket }) {
  return (
    <article className="ticket-receipt-paper">
      <header className="ticket-receipt-header">
        <div className="ticket-receipt-brand">MB</div>
        <h1>Mati Bolts Center</h1>
        <p>Support Ticket Receipt</p>
        <span className="ticket-receipt-stamp">{ticket.receipt_number}</span>
      </header>

      <dl className="ticket-receipt-meta-grid">
        <div><dt>Ticket #</dt><dd>#{ticket.ticket_id}</dd></div>
        <div><dt>Status</dt><dd>{ticket.status}</dd></div>
        <div><dt>Customer</dt><dd>{ticket.customer_name}</dd></div>
        <div><dt>Messages</dt><dd>{ticket.messages.length}</dd></div>
        {ticket.customer_phone && <div><dt>Phone</dt><dd>{ticket.customer_phone}</dd></div>}
        {ticket.customer_email && <div><dt>Email</dt><dd>{ticket.customer_email}</dd></div>}
        <div><dt>Opened</dt><dd>{dateTime(ticket.created_at)}</dd></div>
        <div><dt>Finished</dt><dd>{dateTime(ticket.finished_at)}</dd></div>
        <div><dt>Stashed</dt><dd>{dateTime(ticket.stashed_at)}</dd></div>
        {ticket.stashed_by_name && <div><dt>Stashed by</dt><dd>{ticket.stashed_by_name}</dd></div>}
      </dl>

      <div className="ticket-receipt-divider" />

      <div className="ticket-receipt-subject-block">
        <small>SUBJECT</small>
        <strong>{ticket.subject}</strong>
      </div>

      <div className="ticket-receipt-divider" />

      <div className="ticket-receipt-transcript">
        <small>CONVERSATION LOG ({ticket.messages.length})</small>
        <ol className="ticket-receipt-log-list">
          {ticket.messages.map((msg) => (
            <li key={msg.message_id} className="ticket-receipt-log-entry">
              <div className="ticket-receipt-log-head">
                <strong>{msg.sender_name}</strong>
                <span className="ticket-receipt-log-role">{msg.sender_role}</span>
                <time>{dateTime(msg.created_at)}</time>
              </div>
              <p>{msg.body}</p>
            </li>
          ))}
        </ol>
      </div>

      <div className="ticket-receipt-divider" />

      <footer className="ticket-receipt-footer">
        <p>Archived support receipt · Mati Bolts Center</p>
      </footer>
    </article>
  );
}

export function SupportTicketsPage(props) {
  if (props.user.role === 'Customer') {
    return <CustomerSupportView {...props} />;
  }
  return <StaffSupportBoardView {...props} />;
}

/* -------------------------------------------------------------------------- */
/* Customer Workspace: Personal Ticket List + Ticket Status + 2-Way Live Chat */
/* -------------------------------------------------------------------------- */

function CustomerSupportView({ api, notify }) {
  const [scope, setScope] = useState('all'); // 'all' | 'active' | 'stashed'
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState(false);
  const [ticketList, setTicketList] = useState({
    items: [],
    counts: { unprocessed: 0, pending: 0, finished: 0, stashed: 0 },
    total: 0
  });

  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [composingNew, setComposingNew] = useState(false);
  const [creating, setCreating] = useState(false);

  const [detail, setDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailTab, setDetailTab] = useState('chat'); // 'chat' | 'receipt'
  const [messageBody, setMessageBody] = useState('');
  const [sending, setSending] = useState(false);
  const threadEndRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const loadMyTickets = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoadingList(true);
      setListError(false);
    }
    try {
      const params = new URLSearchParams({
        scope,
        page: '1',
        page_size: '100'
      });
      if (debouncedSearch) params.set('q', debouncedSearch);
      const result = await api(`/support/tickets?${params}`);
      setTicketList(result);
      setListError(false);
    } catch (error) {
      if (!silent) {
        setListError(true);
        notify(error.message, true);
      }
    } finally {
      if (!silent) setLoadingList(false);
    }
  }, [api, scope, debouncedSearch, notify]);

  useEffect(() => {
    loadMyTickets();
  }, [loadMyTickets, refreshTick]);

  useEffect(() => {
    if (listError) return undefined;
    const interval = setInterval(() => loadMyTickets({ silent: true }), 15000);
    return () => clearInterval(interval);
  }, [loadMyTickets, listError]);

  // Auto-select the customer's latest ticket when the list loads.
  useEffect(() => {
    if (loadingList || composingNew) return;
    const items = ticketList.items || [];
    if (!items.length) {
      setSelectedTicketId(null);
      setDetail(null);
      return;
    }
    const stillExists = items.some((t) => t.ticket_id === selectedTicketId);
    if (!selectedTicketId || !stillExists) {
      const first = items[0];
      setSelectedTicketId(first.ticket_id);
      setDetailTab(first.status === 'Stashed' ? 'receipt' : 'chat');
    }
  }, [loadingList, composingNew, ticketList.items, selectedTicketId]);

  const loadSelectedDetail = useCallback(async ({ silent = false } = {}) => {
    if (!selectedTicketId) {
      setDetail(null);
      return;
    }
    if (!silent) setLoadingDetail(true);
    try {
      const result = await api(`/support/tickets/${selectedTicketId}`);
      setDetail(result);
    } catch (error) {
      if (!silent) notify(error.message, true);
    } finally {
      if (!silent) setLoadingDetail(false);
    }
  }, [api, selectedTicketId, notify]);

  useEffect(() => {
    if (!composingNew && selectedTicketId) {
      loadSelectedDetail();
    }
  }, [composingNew, selectedTicketId, loadSelectedDetail]);

  useEffect(() => {
    if (composingNew || !selectedTicketId || listError) return undefined;
    const interval = setInterval(() => loadSelectedDetail({ silent: true }), 5000);
    return () => clearInterval(interval);
  }, [composingNew, selectedTicketId, listError, loadSelectedDetail]);

  const messageCount = detail?.messages?.length || 0;
  useEffect(() => {
    if (!composingNew && detailTab === 'chat' && threadEndRef.current) {
      threadEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messageCount, detailTab, composingNew]);

  function selectTicket(ticket) {
    setComposingNew(false);
    setMessageBody('');
    setSelectedTicketId(ticket.ticket_id);
    setDetailTab(ticket.status === 'Stashed' ? 'receipt' : 'chat');
  }

  async function createTicket(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setCreating(true);
    try {
      const payload = parseForm(supportTicketInputSchema, Object.fromEntries(new FormData(form).entries()));
      const created = await api('/support/tickets', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      form.reset();
      setComposingNew(false);
      setScope('all');
      setSearch('');
      setSelectedTicketId(created.ticket_id);
      setDetailTab('chat');
      setDetail({
        ...created,
        messages: created.messages || []
      });
      notify(`Support ticket #${created.ticket_id} opened.`);
      setRefreshTick((v) => v + 1);
    } catch (error) {
      notify(error.message, true);
    } finally {
      setCreating(false);
    }
  }

  async function sendMessage(event) {
    if (event) event.preventDefault();
    if (sending || !detail || detail.status === 'Stashed') return;
    setSending(true);
    try {
      const parsed = parseForm(supportTicketMessageInputSchema, { body: messageBody });
      const result = await api(`/support/tickets/${detail.ticket_id}/messages`, {
        method: 'POST',
        body: JSON.stringify(parsed)
      });
      setMessageBody('');
      setDetail((current) => current ? {
        ...current,
        status: result.ticket?.status || current.status,
        updated_at: result.ticket?.updated_at || current.updated_at,
        finished_at: result.ticket?.finished_at ?? current.finished_at,
        messages: [...(current.messages || []), result.message]
      } : current);
      setRefreshTick((v) => v + 1);
    } catch (error) {
      notify(error.message, true);
    } finally {
      setSending(false);
    }
  }

  function handleComposerKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (messageBody.trim()) sendMessage();
    }
  }

  const counts = ticketList.counts || { unprocessed: 0, pending: 0, finished: 0, stashed: 0 };
  const activeCount = counts.unprocessed + counts.pending + counts.finished;
  const totalAllCount = activeCount + counts.stashed;
  const statusInfo = detail ? (CUSTOMER_STATUS_COPY[detail.status] || CUSTOMER_STATUS_COPY.Unprocessed) : null;
  const currentStepIndex = detail ? PIPELINE_STEPS.indexOf(detail.status) : 0;

  return (
    <div className="support-page customer-support-page">
      <section className="panel customer-support-header">
        <div className="customer-support-header-row">
          <div>
            <h2>My support tickets</h2>
            <p>Submit a concern, track its status, and chat two-way with Mati Bolts Center staff.</p>
          </div>
          <div className="customer-support-header-actions">
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setRefreshTick((v) => v + 1);
                if (selectedTicketId && !composingNew) loadSelectedDetail({ silent: true });
              }}
            >
              Refresh
            </button>
            <button
              type="button"
              className="button primary"
              onClick={() => setComposingNew((open) => !open)}
            >
              {composingNew ? 'Back to tickets' : '＋ New ticket'}
            </button>
          </div>
        </div>
      </section>

      {listError ? (
        <div className="load-failure" role="alert">
          <span className="load-failure-icon" aria-hidden="true">!</span>
          <h2>We couldn’t load your support tickets</h2>
          <p>Check your connection and try again.</p>
          <button type="button" className="button primary" onClick={() => setRefreshTick((v) => v + 1)}>Try again</button>
        </div>
      ) : (
        <div className="customer-support-shell">
          <aside className="panel customer-ticket-list-panel" aria-label="Your support tickets">
            <div className="customer-list-controls">
              <div className="customer-filter-pills" role="tablist" aria-label="Filter your tickets">
                <button
                  type="button"
                  role="tab"
                  aria-selected={scope === 'all'}
                  className={`customer-filter-pill${scope === 'all' ? ' active' : ''}`}
                  onClick={() => setScope('all')}
                >
                  All <span>{totalAllCount}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={scope === 'active'}
                  className={`customer-filter-pill${scope === 'active' ? ' active' : ''}`}
                  onClick={() => setScope('active')}
                >
                  Active <span>{activeCount}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={scope === 'stashed'}
                  className={`customer-filter-pill${scope === 'stashed' ? ' active' : ''}`}
                  onClick={() => setScope('stashed')}
                >
                  Receipts <span>{counts.stashed}</span>
                </button>
              </div>
              <input
                type="search"
                className="customer-list-search"
                placeholder="Search ticket # or subject…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="Search your support tickets"
              />
            </div>

            <div className="customer-ticket-items">
              {loadingList ? (
                <div className="empty-state" role="status">Loading your tickets…</div>
              ) : !ticketList.items.length ? (
                <div className="customer-list-empty">
                  <p>
                    {debouncedSearch
                      ? 'No tickets match your search.'
                      : scope === 'stashed'
                        ? 'You do not have any stashed ticket receipts yet.'
                        : 'You haven’t submitted any support tickets yet.'}
                  </p>
                  {!debouncedSearch && scope !== 'stashed' && (
                    <button
                      type="button"
                      className="button primary"
                      onClick={() => setComposingNew(true)}
                    >
                      ＋ Open your first ticket
                    </button>
                  )}
                </div>
              ) : (
                ticketList.items.map((ticket) => {
                  const selected = !composingNew && selectedTicketId === ticket.ticket_id;
                  const copy = CUSTOMER_STATUS_COPY[ticket.status] || CUSTOMER_STATUS_COPY.Unprocessed;
                  return (
                    <button
                      key={ticket.ticket_id}
                      type="button"
                      className={`customer-ticket-item${selected ? ' is-selected' : ''}`}
                      onClick={() => selectTicket(ticket)}
                    >
                      <div className="customer-ticket-item-top">
                        <span className="customer-ticket-id">#{ticket.ticket_id}</span>
                        <StatusBadge status={ticket.status} />
                      </div>
                      <strong className="customer-ticket-subject">{ticket.subject}</strong>
                      <span className="customer-ticket-status-note">{copy.short}</span>
                      <p className="customer-ticket-snippet">
                        <span>{ticket.last_sender_role === 'Customer' ? 'You' : 'Support'}:</span>{' '}
                        {ticket.last_message_preview}
                      </p>
                      <div className="customer-ticket-item-foot">
                        <span>{shortDate(ticket.last_message_at || ticket.updated_at)}</span>
                        <span>💬 {ticket.message_count}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          <section className="panel customer-ticket-detail-panel" aria-label="Ticket conversation and details">
            {composingNew || (!loadingList && totalAllCount === 0 && !debouncedSearch) ? (
              <div className="customer-new-ticket-pane">
                <div className="panel-heading">
                  <div>
                    <h2>Start a new support ticket</h2>
                    <p>Tell us what you need help with and we’ll respond right here in two-way chat.</p>
                  </div>
                </div>
                <form className="support-ticket-form" onSubmit={createTicket}>
                  <label>
                    Subject
                    <input
                      name="subject"
                      maxLength="120"
                      placeholder="e.g., Question about my order or product availability"
                      required
                    />
                  </label>
                  <label>
                    Message / concern
                    <textarea
                      name="concern"
                      maxLength="4000"
                      rows="6"
                      placeholder="Describe your concern in detail…"
                      required
                    />
                  </label>
                  <div className="support-form-actions">
                    <button type="submit" className="button primary" disabled={creating}>
                      {creating ? 'Submitting…' : 'Submit ticket & open chat'}
                    </button>
                    {totalAllCount > 0 && (
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => setComposingNew(false)}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
              </div>
            ) : !selectedTicketId ? (
              <div className="empty-state">Select one of your tickets on the left to view its status and chat with staff.</div>
            ) : loadingDetail && !detail ? (
              <div className="empty-state" role="status">Loading conversation…</div>
            ) : detail ? (
              <div className="customer-detail-shell">
                <header className="customer-detail-header">
                  <div className="customer-detail-title">
                    <div className="ticket-modal-eyebrow-row">
                      <span className="support-ticket-number">Ticket #{detail.ticket_id}</span>
                      <span className="ticket-receipt-code-inline">{detail.receipt_number}</span>
                      <StatusBadge status={detail.status} />
                    </div>
                    <h2>{detail.subject}</h2>
                    <p className="support-ticket-meta">
                      Opened {dateTime(detail.created_at)}
                      {detail.responded_at ? ` · Last staff reply ${dateTime(detail.responded_at)}` : ''}
                    </p>
                  </div>

                  {(detail.status === 'Finished' || detail.status === 'Stashed') && (
                    <div className="ticket-mode-switch">
                      <button
                        type="button"
                        className={`button secondary miro-card-btn${detailTab === 'chat' ? ' is-active' : ''}`}
                        onClick={() => setDetailTab('chat')}
                      >
                        Chat
                      </button>
                      <button
                        type="button"
                        className={`button secondary miro-card-btn${detailTab === 'receipt' ? ' is-active' : ''}`}
                        onClick={() => setDetailTab('receipt')}
                      >
                        Receipt
                      </button>
                    </div>
                  )}
                </header>

                <div className={`customer-status-banner ${detail.status.toLowerCase()}`}>
                  <div className="customer-status-banner-copy">
                    <strong>Status: {detail.status}</strong>
                    <p>{statusInfo.detail}</p>
                  </div>
                  <div className="customer-status-dots" aria-label={`Ticket stage: ${detail.status}`}>
                    {PIPELINE_STEPS.map((step, index) => (
                      <span
                        key={step}
                        className={`customer-step-chip${index === currentStepIndex ? ' is-current' : ''}${index < currentStepIndex ? ' is-done' : ''}`}
                      >
                        {step === 'Stashed' ? 'Receipt' : step}
                      </span>
                    ))}
                  </div>
                </div>

                {detailTab === 'receipt' ? (
                  <div className="ticket-receipt-body customer-receipt-body">
                    <TicketReceiptPaper ticket={detail} />
                    <div className="ticket-receipt-actions">
                      <button
                        type="button"
                        className="button primary"
                        onClick={() => printView('printing-ticket-receipt')}
                      >
                        Print receipt
                      </button>
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => setDetailTab('chat')}
                      >
                        View chat log
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <TicketChatThread
                      messages={detail.messages}
                      isCustomer
                      threadEndRef={threadEndRef}
                    />

                    {detail.status === 'Stashed' ? (
                      <div className="ticket-stashed-banner">
                        <div>
                          <strong>Saved as support receipt ({detail.receipt_number})</strong>
                          <p>This conversation has been archived and can be printed as a receipt.</p>
                        </div>
                        <button
                          type="button"
                          className="button primary"
                          onClick={() => setDetailTab('receipt')}
                        >
                          View &amp; print receipt
                        </button>
                      </div>
                    ) : (
                      <form className="ticket-chat-composer" onSubmit={sendMessage}>
                        <textarea
                          value={messageBody}
                          onChange={(event) => setMessageBody(event.target.value)}
                          onKeyDown={handleComposerKeyDown}
                          maxLength="4000"
                          rows="2"
                          placeholder="Type a message to Mati Bolts support…"
                          aria-label="Reply message"
                          disabled={sending}
                        />
                        <div className="ticket-composer-footer">
                          <span className="ticket-composer-hint">
                            {detail.status === 'Finished'
                              ? 'Sending a follow-up will move this ticket back to Pending.'
                              : 'Enter to send · Shift+Enter for new line'}
                          </span>
                          <button
                            type="submit"
                            className="button primary"
                            disabled={sending || !messageBody.trim()}
                          >
                            {sending ? 'Sending…' : 'Send message'}
                          </button>
                        </div>
                      </form>
                    )}
                  </>
                )}
              </div>
            ) : null}
          </section>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Staff / Admin Workspace: Miro-Style 3-Column Board + Stashed Receipts      */
/* -------------------------------------------------------------------------- */

function StaffSupportBoardView({ api, notify, user }) {
  const [view, setView] = useState('board'); // 'board' | 'stashed'
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [stashedPage, setStashedPage] = useState(1);
  const [refreshTick, setRefreshTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [boardData, setBoardData] = useState({
    items: [],
    counts: { unprocessed: 0, pending: 0, finished: 0, stashed: 0 },
    total: 0,
    page: 1
  });

  const [movingTicketId, setMovingTicketId] = useState(null);
  const [draggedTicket, setDraggedTicket] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);

  const [activeTicketId, setActiveTicketId] = useState(null);
  const [activeModalMode, setActiveModalMode] = useState('chat'); // 'chat' | 'receipt'

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setStashedPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const loadTickets = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
      setLoadError(false);
    }
    try {
      const params = new URLSearchParams({
        scope: view === 'stashed' ? 'stashed' : 'active',
        page: String(view === 'stashed' ? stashedPage : 1),
        page_size: String(view === 'stashed' ? RECEIPT_PAGE_SIZE : 100)
      });
      if (debouncedSearch) params.set('q', debouncedSearch);
      const result = await api(`/support/tickets?${params}`);
      setBoardData(result);
      setLoadError(false);
    } catch (error) {
      if (!silent) {
        setLoadError(true);
        notify(error.message, true);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [api, view, stashedPage, debouncedSearch, notify]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets, refreshTick]);

  useEffect(() => {
    if (loadError) return undefined;
    const interval = setInterval(() => {
      loadTickets({ silent: true });
    }, 15000);
    return () => clearInterval(interval);
  }, [loadTickets, loadError]);

  const columns = useMemo(() => {
    const grouped = {
      Unprocessed: [],
      Pending: [],
      Finished: []
    };
    for (const ticket of boardData.items || []) {
      if (grouped[ticket.status]) grouped[ticket.status].push(ticket);
    }
    return grouped;
  }, [boardData.items]);

  const counts = boardData.counts || { unprocessed: 0, pending: 0, finished: 0, stashed: 0 };
  const activeTotalCount = counts.unprocessed + counts.pending + counts.finished;

  const moveTicketStatus = useCallback(async (ticket, nextStatus) => {
    if (ticket.status === nextStatus) return true;
    if (nextStatus === 'Stashed' && ticket.status !== 'Finished') {
      notify('Move the ticket to Finished before stashing it as a receipt.', true);
      return false;
    }
    setMovingTicketId(ticket.ticket_id);
    try {
      await api(`/support/tickets/${ticket.ticket_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus })
      });
      if (nextStatus === 'Stashed') {
        notify(`Ticket #${ticket.ticket_id} stashed as receipt ${ticket.receipt_number}.`);
      } else if (ticket.status === 'Stashed') {
        notify(`Ticket #${ticket.ticket_id} restored to ${nextStatus}.`);
      } else {
        notify(`Ticket #${ticket.ticket_id} moved to ${nextStatus}.`);
      }
      setRefreshTick((v) => v + 1);
      return true;
    } catch (error) {
      notify(error.message, true);
      return false;
    } finally {
      setMovingTicketId(null);
    }
  }, [api, notify]);

  function openTicket(ticket, mode = null) {
    const resolvedMode = mode || (ticket.status === 'Stashed' ? 'receipt' : 'chat');
    setActiveModalMode(resolvedMode);
    setActiveTicketId(ticket.ticket_id);
  }

  function handleDragStart(event, ticket) {
    setDraggedTicket(ticket);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(ticket.ticket_id));
  }

  function handleDragEnd() {
    setDraggedTicket(null);
    setDropTarget(null);
  }

  function handleColumnDragOver(event, stageKey) {
    if (!draggedTicket) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dropTarget !== stageKey) setDropTarget(stageKey);
  }

  async function handleColumnDrop(event, stageKey) {
    event.preventDefault();
    const ticket = draggedTicket;
    setDraggedTicket(null);
    setDropTarget(null);
    if (!ticket) return;
    await moveTicketStatus(ticket, stageKey);
  }

  const stashedPageCount = Math.max(1, Math.ceil((boardData.total || 0) / RECEIPT_PAGE_SIZE));

  return (
    <div className="support-page">
      <section className="panel support-topbar-panel">
        <div className="support-topbar">
          <div className="support-view-tabs" role="tablist" aria-label="Support ticket views">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'board'}
              className={`support-tab${view === 'board' ? ' active' : ''}`}
              onClick={() => setView('board')}
            >
              <span>Ticket board</span>
              <span className="support-tab-count">{activeTotalCount}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'stashed'}
              className={`support-tab${view === 'stashed' ? ' active' : ''}`}
              onClick={() => setView('stashed')}
            >
              <span>Stashed receipts</span>
              <span className="support-tab-count">{counts.stashed}</span>
            </button>
          </div>

          <div className="support-topbar-controls">
            <input
              type="search"
              className="support-search-input"
              placeholder="Search ticket #, receipt, subject, or customer…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Search support tickets"
            />
            <button
              type="button"
              className="button secondary"
              onClick={() => setRefreshTick((v) => v + 1)}
            >
              Refresh
            </button>
          </div>
        </div>

        <div className="support-flow-strip" aria-label="Ticket workflow stages">
          <span className="flow-pill unprocessed">1. Unprocessed <strong>{counts.unprocessed}</strong></span>
          <span className="flow-arrow" aria-hidden="true">→</span>
          <span className="flow-pill pending">2. Pending <strong>{counts.pending}</strong></span>
          <span className="flow-arrow" aria-hidden="true">→</span>
          <span className="flow-pill finished">3. Finished <strong>{counts.finished}</strong></span>
          <span className="flow-arrow" aria-hidden="true">→</span>
          <span className="flow-pill stashed">4. Stashed receipts <strong>{counts.stashed}</strong></span>
          <span className="flow-hint">Drag cards across columns or click any ticket to chat</span>
        </div>

        {boardData.migration_required && (
          <div className="support-migration-notice" role="status">
            <strong>Database update required for full ticket features:</strong> Run <code>database/support-tickets.sql</code> in the Supabase SQL Editor to enable two-way chat threads and receipt stashing.
          </div>
        )}
      </section>

      {loading ? (
        <div className="empty-state" role="status">Loading support tickets…</div>
      ) : loadError ? (
        <div className="load-failure" role="alert">
          <span className="load-failure-icon" aria-hidden="true">!</span>
          <h2>We couldn’t load support tickets</h2>
          <p>Check that the backend is running and the latest support ticket SQL migration has been applied.</p>
          <button type="button" className="button primary" onClick={() => setRefreshTick((v) => v + 1)}>Try again</button>
        </div>
      ) : view === 'board' ? (
        <section className="miro-board-canvas" aria-label="Support ticket workflow board">
          <div className="miro-columns">
            {BOARD_STAGES.map((stage) => {
              const stageTickets = columns[stage.key] || [];
              const isOver = dropTarget === stage.key;
              return (
                <div
                  key={stage.key}
                  className={`miro-column ${stage.accent}${isOver ? ' is-drop-target' : ''}`}
                  onDragOver={(event) => handleColumnDragOver(event, stage.key)}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget) && dropTarget === stage.key) {
                      setDropTarget(null);
                    }
                  }}
                  onDrop={(event) => handleColumnDrop(event, stage.key)}
                >
                  <header className="miro-column-header">
                    <div className="miro-column-title">
                      <span className={`miro-stage-dot ${stage.accent}`} aria-hidden="true" />
                      <div>
                        <h2>{stage.label}</h2>
                        <p>{stage.subtitle}</p>
                      </div>
                    </div>
                    <span className="miro-column-count">{stageTickets.length}</span>
                  </header>

                  <div className="miro-column-cards">
                    {!stageTickets.length ? (
                      <div className="miro-column-empty">
                        Drop a ticket here or wait for {stage.label.toLowerCase()} items.
                      </div>
                    ) : (
                      stageTickets.map((ticket) => {
                        const isDragging = draggedTicket?.ticket_id === ticket.ticket_id;
                        const isMoving = movingTicketId === ticket.ticket_id;
                        const waitingOnStaff = ticket.last_sender_role === 'Customer';
                        return (
                          <article
                            key={ticket.ticket_id}
                            className={`miro-card ${stage.accent}${isDragging ? ' is-dragging' : ''}`}
                            draggable={!isMoving}
                            onDragStart={(event) => handleDragStart(event, ticket)}
                            onDragEnd={handleDragEnd}
                            onClick={() => openTicket(ticket, 'chat')}
                          >
                            <div className="miro-card-top">
                              <span className="miro-card-id">#{ticket.ticket_id}</span>
                              <span className="miro-card-time">{shortDate(ticket.last_message_at || ticket.updated_at)}</span>
                              <span className="miro-card-msg-count" title={`${ticket.message_count} messages`}>
                                💬 {ticket.message_count}
                              </span>
                            </div>

                            <h3 className="miro-card-subject">{ticket.subject}</h3>
                            <p className="miro-card-customer">{ticket.customer_name}</p>

                            <div className={`miro-card-preview${waitingOnStaff ? ' from-customer' : ' from-staff'}`}>
                              <span className="miro-card-speaker">
                                {ticket.last_sender_role === 'Customer' ? 'Customer' : (ticket.last_sender_name || 'Staff')}:
                              </span>{' '}
                              {ticket.last_message_preview}
                            </div>

                            <div className="miro-card-actions" onClick={(event) => event.stopPropagation()}>
                              <button
                                type="button"
                                className="button secondary miro-card-btn"
                                onClick={() => openTicket(ticket, 'chat')}
                              >
                                Chat
                              </button>

                              {stage.key === 'Unprocessed' && (
                                <button
                                  type="button"
                                  className="button primary miro-card-btn"
                                  disabled={isMoving}
                                  onClick={() => moveTicketStatus(ticket, 'Pending')}
                                >
                                  Start →
                                </button>
                              )}

                              {stage.key === 'Pending' && (
                                <>
                                  <button
                                    type="button"
                                    className="button secondary miro-card-btn"
                                    disabled={isMoving}
                                    onClick={() => moveTicketStatus(ticket, 'Unprocessed')}
                                    title="Move back to Unprocessed"
                                  >
                                    ←
                                  </button>
                                  <button
                                    type="button"
                                    className="button primary miro-card-btn"
                                    disabled={isMoving}
                                    onClick={() => moveTicketStatus(ticket, 'Finished')}
                                  >
                                    Finish ✓
                                  </button>
                                </>
                              )}

                              {stage.key === 'Finished' && (
                                <>
                                  <button
                                    type="button"
                                    className="button secondary miro-card-btn"
                                    disabled={isMoving}
                                    onClick={() => moveTicketStatus(ticket, 'Pending')}
                                  >
                                    Reopen
                                  </button>
                                  <button
                                    type="button"
                                    className="button stash miro-card-btn"
                                    disabled={isMoving}
                                    onClick={() => moveTicketStatus(ticket, 'Stashed')}
                                  >
                                    Stash receipt
                                  </button>
                                </>
                              )}
                            </div>
                          </article>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div
            className={`miro-stash-tray${dropTarget === 'Stashed' ? ' is-drop-target' : ''}${draggedTicket?.status === 'Finished' ? ' is-ready' : ''}`}
            onDragOver={(event) => handleColumnDragOver(event, 'Stashed')}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget) && dropTarget === 'Stashed') {
                setDropTarget(null);
              }
            }}
            onDrop={(event) => handleColumnDrop(event, 'Stashed')}
          >
            <div className="miro-stash-tray-content">
              <span className="miro-stash-icon" aria-hidden="true">🧾</span>
              <div>
                <strong>Receipt Stash Tray</strong>
                <p>
                  {draggedTicket
                    ? (draggedTicket.status === 'Finished'
                      ? `Drop Ticket #${draggedTicket.ticket_id} here to archive it as a support receipt.`
                      : `Finish Ticket #${draggedTicket.ticket_id} first before stashing it as a receipt.`)
                    : 'Drag any Finished ticket here — or click "Stash receipt" on a Finished card — to file it like a receipt.'}
                </p>
              </div>
            </div>
            <button type="button" className="button secondary" onClick={() => setView('stashed')}>
              Open stashed receipts ({counts.stashed})
            </button>
          </div>
        </section>
      ) : (
        <section className="receipt-stash-section" aria-label="Stashed support receipts">
          {!boardData.items.length ? (
            <div className="panel empty-state">
              {debouncedSearch
                ? 'No stashed receipts match your search.'
                : 'No stashed support receipts yet. Finished tickets appear here once stashed.'}
            </div>
          ) : (
            <>
              <div className="receipt-stash-grid">
                {boardData.items.map((ticket) => (
                  <article
                    key={ticket.ticket_id}
                    className="ticket-receipt-card"
                    onClick={() => openTicket(ticket, 'receipt')}
                  >
                    <div className="ticket-receipt-stub">
                      <span className="ticket-receipt-code">{ticket.receipt_number}</span>
                      <StatusBadge status={ticket.status} />
                    </div>
                    <h3 className="ticket-receipt-subject">{ticket.subject}</h3>
                    <dl className="ticket-receipt-summary">
                      <div>
                        <dt>Ticket</dt>
                        <dd>#{ticket.ticket_id}</dd>
                      </div>
                      <div>
                        <dt>Customer</dt>
                        <dd>{ticket.customer_name}</dd>
                      </div>
                      <div>
                        <dt>Stashed</dt>
                        <dd>{dateTime(ticket.stashed_at || ticket.updated_at)}</dd>
                      </div>
                      <div>
                        <dt>Messages</dt>
                        <dd>{ticket.message_count}</dd>
                      </div>
                      {ticket.stashed_by_name && (
                        <div>
                          <dt>Filed by</dt>
                          <dd>{ticket.stashed_by_name}</dd>
                        </div>
                      )}
                    </dl>
                    <div className="ticket-receipt-card-footer" onClick={(event) => event.stopPropagation()}>
                      <button
                        type="button"
                        className="button primary miro-card-btn"
                        onClick={() => openTicket(ticket, 'receipt')}
                      >
                        View receipt
                      </button>
                      <button
                        type="button"
                        className="button secondary miro-card-btn"
                        disabled={movingTicketId === ticket.ticket_id}
                        onClick={() => moveTicketStatus(ticket, 'Finished')}
                      >
                        Restore
                      </button>
                    </div>
                  </article>
                ))}
              </div>

              {boardData.total > RECEIPT_PAGE_SIZE && (
                <div className="pagination" aria-label="Stashed receipt pages">
                  <span>
                    Showing {(stashedPage - 1) * RECEIPT_PAGE_SIZE + 1}–{Math.min(stashedPage * RECEIPT_PAGE_SIZE, boardData.total)} of {boardData.total}
                  </span>
                  <div>
                    <button
                      type="button"
                      className="button secondary"
                      disabled={stashedPage <= 1}
                      onClick={() => setStashedPage((p) => p - 1)}
                    >
                      Previous
                    </button>
                    <span>Page {stashedPage} of {stashedPageCount}</span>
                    <button
                      type="button"
                      className="button secondary"
                      disabled={stashedPage >= stashedPageCount}
                      onClick={() => setStashedPage((p) => p + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {activeTicketId !== null && (
        <TicketWorkspaceModal
          ticketId={activeTicketId}
          mode={activeModalMode}
          onChangeMode={setActiveModalMode}
          api={api}
          notify={notify}
          user={user}
          onStatusChanged={() => setRefreshTick((v) => v + 1)}
          onMessageSent={() => setRefreshTick((v) => v + 1)}
          onMoveStatus={moveTicketStatus}
          onClose={() => setActiveTicketId(null)}
        />
      )}
    </div>
  );
}

function TicketWorkspaceModal({
  ticketId,
  mode,
  onChangeMode,
  api,
  notify,
  onStatusChanged,
  onMessageSent,
  onMoveStatus,
  onClose
}) {
  const dialogRef = useRef(null);
  const threadEndRef = useRef(null);
  const [ticket, setTicket] = useState(null);
  const [loading, setLoading] = useState(true);
  const [messageBody, setMessageBody] = useState('');
  const [sending, setSending] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const loadDetail = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const detail = await api(`/support/tickets/${ticketId}`);
      setTicket(detail);
    } catch (error) {
      if (!silent) {
        notify(error.message, true);
        onClose();
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [api, ticketId, notify, onClose]);

  useEffect(() => {
    const node = dialogRef.current;
    if (node && !node.open) node.showModal();
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    const interval = setInterval(() => {
      loadDetail({ silent: true });
    }, 5000);
    return () => clearInterval(interval);
  }, [loadDetail]);

  const messageCount = ticket?.messages?.length || 0;
  useEffect(() => {
    if (mode === 'chat' && threadEndRef.current) {
      threadEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messageCount, mode]);

  async function sendMessage(event) {
    if (event) event.preventDefault();
    if (sending || !ticket || ticket.status === 'Stashed') return;
    setSending(true);
    try {
      const parsed = parseForm(supportTicketMessageInputSchema, { body: messageBody });
      const result = await api(`/support/tickets/${ticket.ticket_id}/messages`, {
        method: 'POST',
        body: JSON.stringify(parsed)
      });
      setMessageBody('');
      setTicket((current) => current ? {
        ...current,
        status: result.ticket?.status || current.status,
        updated_at: result.ticket?.updated_at || current.updated_at,
        responded_at: result.ticket?.responded_at ?? current.responded_at,
        finished_at: result.ticket?.finished_at ?? current.finished_at,
        messages: [...(current.messages || []), result.message]
      } : current);
      onMessageSent();
    } catch (error) {
      notify(error.message, true);
    } finally {
      setSending(false);
    }
  }

  async function handleStepChange(nextStatus) {
    if (!ticket || updatingStatus || ticket.status === nextStatus) return;
    setUpdatingStatus(true);
    try {
      const ok = await onMoveStatus(ticket, nextStatus);
      if (ok) {
        await loadDetail({ silent: true });
        onStatusChanged();
        if (nextStatus === 'Stashed') {
          onChangeMode('receipt');
        }
      }
    } finally {
      setUpdatingStatus(false);
    }
  }

  function handleComposerKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (messageBody.trim()) sendMessage();
    }
  }

  const isStashed = ticket?.status === 'Stashed';
  const currentStepIndex = ticket ? PIPELINE_STEPS.indexOf(ticket.status) : 0;

  return (
    <dialog
      ref={dialogRef}
      className={`ticket-workspace-dialog${mode === 'receipt' ? ' is-receipt' : ''}`}
      aria-labelledby="ticket-modal-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) dialogRef.current.close();
      }}
    >
      <div className="ticket-modal-shell">
        <header className="ticket-modal-header">
          <div className="ticket-modal-title-group">
            <div className="ticket-modal-eyebrow-row">
              <span className="support-ticket-number">
                Ticket #{ticket?.ticket_id || ticketId}
              </span>
              {ticket && <span className="ticket-receipt-code-inline">{ticket.receipt_number}</span>}
              {ticket && <StatusBadge status={ticket.status} />}
            </div>
            <h2 id="ticket-modal-title">{ticket ? ticket.subject : 'Loading ticket…'}</h2>
            {ticket && (
              <p className="support-ticket-meta">
                {ticket.customer_name} · Opened {dateTime(ticket.created_at)}
              </p>
            )}
          </div>

          <div className="ticket-modal-header-actions">
            {ticket && (ticket.status === 'Finished' || ticket.status === 'Stashed') && (
              <div className="ticket-mode-switch">
                <button
                  type="button"
                  className={`button secondary miro-card-btn${mode === 'chat' ? ' is-active' : ''}`}
                  onClick={() => onChangeMode('chat')}
                >
                  Chat
                </button>
                <button
                  type="button"
                  className={`button secondary miro-card-btn${mode === 'receipt' ? ' is-active' : ''}`}
                  onClick={() => onChangeMode('receipt')}
                >
                  Receipt
                </button>
              </div>
            )}
            <button
              type="button"
              className="icon-button"
              onClick={() => dialogRef.current?.close()}
              aria-label="Close ticket window"
            >
              ×
            </button>
          </div>
        </header>

        {ticket && (
          <div className="ticket-pipeline-bar" aria-label="Ticket stage pipeline">
            {PIPELINE_STEPS.map((step, index) => {
              const active = ticket.status === step;
              const passed = index < currentStepIndex;
              const canClick = !updatingStatus && (
                step !== 'Stashed' || ticket.status === 'Finished' || ticket.status === 'Stashed'
              );
              const label = step === 'Stashed' ? 'Stash receipt' : step;
              return (
                <button
                  key={step}
                  type="button"
                  className={`pipeline-step ${step.toLowerCase()}${active ? ' is-current' : ''}${passed ? ' is-passed' : ''}`}
                  disabled={!canClick}
                  onClick={() => handleStepChange(step)}
                  title={
                    step === 'Stashed' && ticket.status !== 'Finished' && ticket.status !== 'Stashed'
                      ? 'Move to Finished before stashing as receipt'
                      : `Set status to ${step}`
                  }
                >
                  <span className="pipeline-step-num">{index + 1}</span>
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        )}

        {loading || !ticket ? (
          <div className="empty-state" role="status">Loading conversation…</div>
        ) : mode === 'receipt' ? (
          <div className="ticket-receipt-body">
            <TicketReceiptPaper ticket={ticket} />

            <div className="ticket-receipt-actions">
              <button
                type="button"
                className="button primary"
                onClick={() => printView('printing-ticket-receipt')}
              >
                Print receipt
              </button>
              {isStashed && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={updatingStatus}
                  onClick={() => handleStepChange('Finished')}
                >
                  Unstash to Finished
                </button>
              )}
              <button
                type="button"
                className="button secondary"
                onClick={() => dialogRef.current?.close()}
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <>
            <TicketChatThread
              messages={ticket.messages}
              isCustomer={false}
              threadEndRef={threadEndRef}
            />

            {isStashed ? (
              <div className="ticket-stashed-banner">
                <div>
                  <strong>Stashed as receipt ({ticket.receipt_number})</strong>
                  <p>This conversation is archived and read-only.</p>
                </div>
                <button
                  type="button"
                  className="button primary"
                  onClick={() => onChangeMode('receipt')}
                >
                  Open receipt
                </button>
              </div>
            ) : (
              <form className="ticket-chat-composer" onSubmit={sendMessage}>
                <textarea
                  value={messageBody}
                  onChange={(event) => setMessageBody(event.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  maxLength="4000"
                  rows="2"
                  placeholder="Write a reply to the customer…"
                  aria-label="Reply message"
                  disabled={sending}
                />
                <div className="ticket-composer-footer">
                  <span className="ticket-composer-hint">
                    {ticket.status === 'Unprocessed'
                      ? 'Sending a reply will automatically move this ticket to Pending.'
                      : 'Enter to send · Shift+Enter for new line'}
                  </span>
                  <div className="ticket-composer-buttons">
                    {ticket.status === 'Finished' && (
                      <button
                        type="button"
                        className="button stash"
                        disabled={updatingStatus}
                        onClick={() => handleStepChange('Stashed')}
                      >
                        Stash as receipt
                      </button>
                    )}
                    <button
                      type="submit"
                      className="button primary"
                      disabled={sending || !messageBody.trim()}
                    >
                      {sending ? 'Sending…' : 'Send'}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
