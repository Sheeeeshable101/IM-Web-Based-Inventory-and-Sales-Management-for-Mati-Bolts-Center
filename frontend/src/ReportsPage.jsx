import { useCallback, useEffect, useMemo, useState } from 'react';
import { downloadCsv, printView } from './csv-export.js';

const PAGE_SIZE = 25;

function money(value) {
  return new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(Number(value || 0));
}

function compactMoney(value) {
  const num = Number(value || 0);
  if (Math.abs(num) >= 1_000_000) return `₱${(num / 1_000_000).toFixed(1)}M`;
  if (Math.abs(num) >= 1_000) return `₱${(num / 1_000).toFixed(1)}k`;
  return `₱${Math.round(num)}`;
}

function dateTime(value) {
  if (!value) return '—';
  return new Date(String(value).replace(' ', 'T')).toLocaleString('en-PH', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });
}

function isoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getPresetRange(presetKey) {
  const today = new Date();
  const end = isoDate(today);
  if (presetKey === 'all') return { from: '', to: '' };
  if (presetKey === 'today') return { from: end, to: end };
  if (presetKey === '7d') {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { from: isoDate(start), to: end };
  }
  if (presetKey === '30d') {
    const start = new Date(today);
    start.setDate(start.getDate() - 29);
    return { from: isoDate(start), to: end };
  }
  if (presetKey === 'month') {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    return { from: isoDate(start), to: end };
  }
  if (presetKey === 'year') {
    const start = new Date(today.getFullYear(), 0, 1);
    return { from: isoDate(start), to: end };
  }
  return { from: '', to: '' };
}

const DATE_PRESETS = [
  { key: 'all', label: 'All time' },
  { key: 'today', label: 'Today' },
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: 'month', label: 'This month' },
  { key: 'year', label: 'This year' }
];

function StatusBadge({ status }) {
  return (
    <span className={`badge ${String(status).toLowerCase().trim().replace(/\s+/g, '-')}`}>
      {status}
    </span>
  );
}

function shortPeriodLabel(raw, period) {
  if (!raw) return '—';
  const text = String(raw);
  if (period === 'monthly') return text.slice(0, 7);
  if (text.length >= 10) return text.slice(5, 10);
  return text;
}

function SalesBarChart({ rows, periodKey, period }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const visibleRows = useMemo(() => {
    const list = [...(rows || [])].reverse();
    return list.slice(-14);
  }, [rows]);

  if (!visibleRows.length) {
    return (
      <div className="report-chart-empty">
        No completed sales recorded in this period.
      </div>
    );
  }

  const maxSales = Math.max(...visibleRows.map((row) => Number(row.sales_total || 0)), 1);
  const activeRow = hoveredIdx !== null ? visibleRows[hoveredIdx] : null;

  return (
    <div className="report-chart-wrap">
      <div className="report-chart-legend">
        <span>Showing {visibleRows.length} most recent {period === 'daily' ? 'days' : period === 'weekly' ? 'weeks' : 'months'}</span>
        {activeRow ? (
          <span className="report-chart-tooltip-inline">
            <strong>{activeRow[periodKey]}</strong> · {activeRow.order_count} order{Number(activeRow.order_count) === 1 ? '' : 's'} · <strong>{money(activeRow.sales_total)}</strong>
          </span>
        ) : (
          <span className="muted">Hover a bar for exact breakdown</span>
        )}
      </div>

      <div className="report-bar-chart" role="img" aria-label={`${period} sales bar chart`}>
        {visibleRows.map((row, index) => {
          const sales = Number(row.sales_total || 0);
          const heightPct = Math.max(6, Math.round((sales / maxSales) * 100));
          const isHovered = hoveredIdx === index;
          return (
            <div
              key={row[periodKey]}
              className={`report-bar-col${isHovered ? ' is-hovered' : ''}`}
              onMouseEnter={() => setHoveredIdx(index)}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              <span className="report-bar-val">{compactMoney(sales)}</span>
              <div className="report-bar-track">
                <div className="report-bar-fill" style={{ height: `${heightPct}%` }} />
              </div>
              <span className="report-bar-label">{shortPeriodLabel(row[periodKey], period)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ReportsPage({ api, notify }) {
  const [activeTab, setActiveTab] = useState('sales'); // 'sales' | 'orders' | 'procurement' | 'low-stock'
  const [activePreset, setActivePreset] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [orderStatus, setOrderStatus] = useState('');
  const [salesPeriod, setSalesPeriod] = useState('daily');

  const [lowStock, setLowStock] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [initialError, setInitialError] = useState(false);

  const [report, setReport] = useState(null);
  const [ordersReport, setOrdersReport] = useState(null);
  const [procurementReport, setProcurementReport] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);

  const loadStatic = useCallback(async () => {
    setInitialLoading(true);
    setInitialError(false);
    try {
      const [lowStockRows, supplierRows] = await Promise.all([
        api('/reports/low-stock'),
        api('/suppliers')
      ]);
      setLowStock(lowStockRows || []);
      setSuppliers(supplierRows || []);
    } catch (error) {
      setInitialError(true);
      notify(error.message, true);
    } finally {
      setInitialLoading(false);
    }
  }, [api, notify]);

  const runReport = useCallback(async ({
    fromDate = from,
    toDate = to,
    status = orderStatus,
    supplier = supplierId,
    orderPage = 1
  } = {}) => {
    if (fromDate && toDate && fromDate > toDate) {
      notify('The start date must be on or before the end date.', true);
      return;
    }
    const params = new URLSearchParams();
    if (fromDate) params.set('from', fromDate);
    if (toDate) params.set('to', toDate);

    const ordersParams = new URLSearchParams(params);
    ordersParams.set('page', String(orderPage));
    ordersParams.set('page_size', String(PAGE_SIZE));
    if (status) ordersParams.set('status', status);

    const procurementParams = new URLSearchParams(params);
    if (supplier) procurementParams.set('supplier_id', supplier);

    setReportLoading(true);
    try {
      const [salesResult, ordersResult, procurementResult] = await Promise.all([
        api(`/reports/sales?${params}`),
        api(`/reports/orders?${ordersParams}`),
        api(`/reports/procurement?${procurementParams}`)
      ]);
      setReport(salesResult);
      setOrdersReport(ordersResult);
      setProcurementReport(procurementResult);
    } catch (error) {
      notify(error.message, true);
    } finally {
      setReportLoading(false);
    }
  }, [api, from, to, orderStatus, supplierId, notify]);

  useEffect(() => {
    loadStatic();
    runReport({ fromDate: '', toDate: '', status: '', supplier: '', orderPage: 1 });
  }, [loadStatic]); // eslint-disable-line react-hooks/exhaustive-deps

  function applyPreset(presetKey) {
    const range = getPresetRange(presetKey);
    setActivePreset(presetKey);
    setFrom(range.from);
    setTo(range.to);
    runReport({ fromDate: range.from, toDate: range.to, orderPage: 1 });
  }

  function handleDateFormSubmit(event) {
    event.preventDefault();
    setActivePreset('custom');
    runReport({ fromDate: from, toDate: to, orderPage: 1 });
  }

  function handleOrderStatusChange(nextStatus) {
    setOrderStatus(nextStatus);
    runReport({ status: nextStatus, orderPage: 1 });
  }

  function handleSupplierChange(nextSupplier) {
    setSupplierId(nextSupplier);
    runReport({ supplier: nextSupplier, orderPage: 1 });
  }

  const periodMeta = {
    daily: { label: 'Date', key: 'sale_date', rows: report?.daily || [] },
    weekly: { label: 'Week starting', key: 'week_start', rows: report?.weekly || [] },
    monthly: { label: 'Month', key: 'sale_month', rows: report?.monthly || [] }
  }[salesPeriod];

  const salesSummary = report?.summary || {
    order_count: 0,
    subtotal_total: 0,
    discount_total: 0,
    tax_total: 0,
    sales_total: 0
  };
  const procurementSummary = procurementReport?.summary || {
    delivery_count: 0,
    total_units: 0,
    total_cost: 0
  };

  const avgOrderValue = Number(salesSummary.order_count) > 0
    ? Number(salesSummary.sales_total) / Number(salesSummary.order_count)
    : 0;
  const netCashflow = Number(salesSummary.sales_total || 0) - Number(procurementSummary.total_cost || 0);
  const outOfStockCount = lowStock.filter((item) => Number(item.stock_quantity) === 0).length;
  const maxSellerSales = Math.max(...(report?.top_sellers || []).map((item) => Number(item.sales_total || 0)), 1);
  const maxSupplierSpend = Math.max(...(procurementReport?.by_supplier || []).map((item) => Number(item.total_cost || 0)), 1);

  const sortedLowStock = useMemo(() => (
    [...lowStock].sort((a, b) => Number(a.stock_quantity) - Number(b.stock_quantity))
  ), [lowStock]);

  if (initialLoading) return <div className="empty-state" role="status">Loading business reports…</div>;
  if (initialError) {
    return (
      <div className="load-failure" role="alert">
        <span className="load-failure-icon" aria-hidden="true">!</span>
        <h2>We couldn’t load business reports</h2>
        <p>Check that the backend server is running and try again.</p>
        <button type="button" className="button primary" onClick={loadStatic}>Try again</button>
      </div>
    );
  }

  const rangeLabel = !from && !to
    ? 'All time'
    : `${from || 'Start'} to ${to || 'Today'}`;
  const orderPageCount = Math.max(1, Math.ceil((ordersReport?.total || 0) / PAGE_SIZE));

  return (
    <div className="reports-page printable-report">
      {/* Control Bar: Date Range Presets + Custom Dates + Print */}
      <section className="panel reports-control-panel">
        <div className="reports-control-top">
          <div>
            <p className="ticket-stub-kicker">BUSINESS INSIGHTS · {rangeLabel.toUpperCase()}</p>
            <h2>Performance &amp; Operations Reports</h2>
            <p>Filter by date range to analyze sales velocity, orders, supplier spend, and restock urgency.</p>
          </div>
          <div className="reports-global-actions">
            <button
              type="button"
              className="button secondary"
              disabled={reportLoading}
              onClick={() => { loadStatic(); runReport({ orderPage: ordersReport?.page || 1 }); }}
            >
              {reportLoading ? 'Updating…' : 'Refresh'}
            </button>
            <button
              type="button"
              className="button primary"
              disabled={!report || reportLoading}
              onClick={() => printView('printing-report')}
            >
              Print report
            </button>
          </div>
        </div>

        <p className="print-report-range">Date range: {rangeLabel}</p>

        <div className="reports-filter-bar">
          <div className="reports-presets" role="group" aria-label="Quick date presets">
            {DATE_PRESETS.map((preset) => (
              <button
                key={preset.key}
                type="button"
                className={`shop-cat-pill${activePreset === preset.key ? ' active' : ''}`}
                disabled={reportLoading}
                onClick={() => applyPreset(preset.key)}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <form className="reports-date-form" onSubmit={handleDateFormSubmit}>
            <label>
              <span>From</span>
              <input
                type="date"
                value={from}
                onChange={(event) => { setFrom(event.target.value); setActivePreset('custom'); }}
              />
            </label>
            <label>
              <span>To</span>
              <input
                type="date"
                value={to}
                onChange={(event) => { setTo(event.target.value); setActivePreset('custom'); }}
              />
            </label>
            <button type="submit" className="button primary reports-apply-btn" disabled={reportLoading}>
              Apply
            </button>
          </form>
        </div>
      </section>

      {/* Executive KPI Strip */}
      <section className={`reports-kpi-grid${reportLoading ? ' is-refreshing' : ''}`} aria-label="Key performance metrics">
        <article className="report-kpi-card accent-navy">
          <div className="report-kpi-top">
            <span>Net Sales</span>
            <span className="report-kpi-icon navy">₱</span>
          </div>
          <strong>{money(salesSummary.sales_total)}</strong>
          <small>
            {salesSummary.order_count} completed order{Number(salesSummary.order_count) === 1 ? '' : 's'} · Avg {money(avgOrderValue)}
          </small>
        </article>

        <article className="report-kpi-card accent-teal">
          <div className="report-kpi-top">
            <span>Procurement Spend</span>
            <span className="report-kpi-icon teal">↓</span>
          </div>
          <strong>{money(procurementSummary.total_cost)}</strong>
          <small>
            {procurementSummary.delivery_count} deliver{Number(procurementSummary.delivery_count) === 1 ? 'y' : 'ies'} · {Number(procurementSummary.total_units || 0).toLocaleString('en-PH')} units
          </small>
        </article>

        <article className={`report-kpi-card ${netCashflow >= 0 ? 'accent-green' : 'accent-amber'}`}>
          <div className="report-kpi-top">
            <span>Sales vs. Procurement</span>
            <span className={`report-kpi-icon ${netCashflow >= 0 ? 'green' : 'amber'}`}>±</span>
          </div>
          <strong className={netCashflow >= 0 ? 'kpi-positive' : 'kpi-negative'}>
            {netCashflow >= 0 ? '+' : '−'}{money(Math.abs(netCashflow))}
          </strong>
          <small>
            Discounts {money(salesSummary.discount_total)} · Tax {money(salesSummary.tax_total)}
          </small>
        </article>

        <article
          className={`report-kpi-card clickable ${lowStock.length ? 'accent-red' : 'accent-green'}`}
          onClick={() => setActiveTab('low-stock')}
          title="Jump to Low-stock alerts"
        >
          <div className="report-kpi-top">
            <span>Restock Alerts</span>
            <span className={`report-kpi-icon ${lowStock.length ? 'red' : 'green'}`}>!</span>
          </div>
          <strong>{lowStock.length}</strong>
          <small>
            {lowStock.length === 0
              ? 'All active products well stocked'
              : `${outOfStockCount} out of stock · Click to review`}
          </small>
        </article>
      </section>

      {/* Section Navigation Tabs (Progressive Disclosure) */}
      <div className="reports-tabs-bar" role="tablist" aria-label="Report sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'sales'}
          className={`reports-tab${activeTab === 'sales' ? ' active' : ''}`}
          onClick={() => setActiveTab('sales')}
        >
          Sales &amp; Best Sellers
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'orders'}
          className={`reports-tab${activeTab === 'orders' ? ' active' : ''}`}
          onClick={() => setActiveTab('orders')}
        >
          Orders Ledger
          {ordersReport && <span className="reports-tab-pill">{ordersReport.total}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'procurement'}
          className={`reports-tab${activeTab === 'procurement' ? ' active' : ''}`}
          onClick={() => setActiveTab('procurement')}
        >
          Procurement
          <span className="reports-tab-pill">{procurementSummary.delivery_count}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'low-stock'}
          className={`reports-tab${activeTab === 'low-stock' ? ' active' : ''}`}
          onClick={() => setActiveTab('low-stock')}
        >
          Low Stock
          <span className={`reports-tab-pill${lowStock.length > 0 ? ' alert' : ''}`}>{lowStock.length}</span>
        </button>
      </div>

      {/* TAB 1: SALES & BEST SELLERS */}
      {activeTab === 'sales' && (
        <div className={`reports-section-stack${reportLoading ? ' is-refreshing' : ''}`}>
          <section className="panel">
            <div className="panel-heading reports-panel-head">
              <div>
                <h2>Sales trend</h2>
                <p>Completed sales revenue grouped by {salesPeriod} intervals</p>
              </div>
              <div className="reports-head-controls">
                <div className="reports-segmented" role="tablist" aria-label="Sales period">
                  {['daily', 'weekly', 'monthly'].map((period) => (
                    <button
                      key={period}
                      type="button"
                      role="tab"
                      aria-selected={salesPeriod === period}
                      className={`reports-seg-btn${salesPeriod === period ? ' active' : ''}`}
                      onClick={() => setSalesPeriod(period)}
                    >
                      {period.charAt(0).toUpperCase() + period.slice(1)}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="button secondary miro-card-btn"
                  disabled={!report || reportLoading}
                  onClick={() => downloadCsv(
                    `${salesPeriod}-sales${from ? `-${from}` : ''}${to ? `-to-${to}` : ''}.csv`,
                    [periodMeta.label, 'Orders', 'Subtotal', 'Discounts', 'Tax', 'Sales'],
                    periodMeta.rows.map((row) => [
                      row[periodMeta.key],
                      row.order_count,
                      row.subtotal_total ?? row.sales_total,
                      row.discount_total ?? 0,
                      row.tax_total ?? 0,
                      row.sales_total
                    ])
                  )}
                >
                  Export CSV
                </button>
              </div>
            </div>

            {!report ? (
              <div className="empty-state" role="status">Loading sales chart…</div>
            ) : (
              <>
                <SalesBarChart rows={periodMeta.rows} periodKey={periodMeta.key} period={salesPeriod} />
                <div className="reports-sub-metrics">
                  <div><small>Gross Subtotal</small><strong>{money(salesSummary.subtotal_total)}</strong></div>
                  <div><small>Total Discounts</small><strong>− {money(salesSummary.discount_total)}</strong></div>
                  <div><small>Taxes Collected</small><strong>{money(salesSummary.tax_total)}</strong></div>
                  <div><small>Net Sales</small><strong>{money(salesSummary.sales_total)}</strong></div>
                </div>
              </>
            )}
          </section>

          {report && (
            <div className="reports-two-col">
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>{salesPeriod.charAt(0).toUpperCase() + salesPeriod.slice(1)} breakdown</h2>
                    <p>Detailed revenue, discounts, and taxes per period</p>
                  </div>
                </div>
                {!periodMeta.rows.length ? (
                  <div className="empty-state">No sales in this date range.</div>
                ) : (
                  <div className="table-wrap">
                    <table className="reports-num-table">
                      <thead>
                        <tr>
                          <th>{periodMeta.label}</th>
                          <th className="num">Orders</th>
                          <th className="num">Discount</th>
                          <th className="num">Tax</th>
                          <th className="num">Net sales</th>
                        </tr>
                      </thead>
                      <tbody>
                        {periodMeta.rows.map((row) => (
                          <tr key={row[periodMeta.key]}>
                            <td><strong>{row[periodMeta.key]}</strong></td>
                            <td className="num">{row.order_count}</td>
                            <td className="num">{money(row.discount_total ?? 0)}</td>
                            <td className="num">{money(row.tax_total ?? 0)}</td>
                            <td className="num"><strong>{money(row.sales_total)}</strong></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>Best-selling products</h2>
                    <p>Top hardware items ranked by revenue</p>
                  </div>
                  <button
                    type="button"
                    className="button secondary miro-card-btn"
                    disabled={!report.top_sellers?.length}
                    onClick={() => downloadCsv(
                      `best-sellers${from ? `-${from}` : ''}${to ? `-to-${to}` : ''}.csv`,
                      ['Product', 'Units sold', 'Sales'],
                      report.top_sellers.map((product) => [product.name, product.quantity_sold, product.sales_total])
                    )}
                  >
                    Export CSV
                  </button>
                </div>

                {!report.top_sellers?.length ? (
                  <div className="empty-state">No products sold in this date range.</div>
                ) : (
                  <div className="report-rank-list">
                    {report.top_sellers.map((product, index) => {
                      const pct = Math.max(4, Math.round((Number(product.sales_total || 0) / maxSellerSales) * 100));
                      return (
                        <div className="report-rank-item" key={product.id || product.name}>
                          <div className="report-rank-head">
                            <span className={`report-rank-badge${index < 3 ? ` top-${index + 1}` : ''}`}>
                              #{index + 1}
                            </span>
                            <div className="report-rank-name">
                              <strong>{product.name}</strong>
                              <small>{Number(product.quantity_sold || 0).toLocaleString('en-PH')} units sold</small>
                            </div>
                            <strong className="report-rank-total">{money(product.sales_total)}</strong>
                          </div>
                          <div className="report-rank-track">
                            <div className="report-rank-fill" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ORDERS LEDGER */}
      {activeTab === 'orders' && (
        <section className={`panel${reportLoading ? ' is-refreshing' : ''}`}>
          <div className="panel-heading reports-panel-head">
            <div>
              <h2>Orders ledger</h2>
              <p>Filterable transaction log for {rangeLabel.toLowerCase()}</p>
            </div>
            <div className="reports-head-controls">
              <div className="reports-segmented" role="tablist" aria-label="Filter orders by status">
                {[
                  ['', 'All'],
                  ['Completed', 'Completed'],
                  ['Pending', 'Pending'],
                  ['Cancelled', 'Cancelled']
                ].map(([val, label]) => (
                  <button
                    key={label}
                    type="button"
                    role="tab"
                    aria-selected={orderStatus === val}
                    className={`reports-seg-btn${orderStatus === val ? ' active' : ''}`}
                    onClick={() => handleOrderStatusChange(val)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="button secondary miro-card-btn"
                disabled={!ordersReport?.items?.length || reportLoading}
                onClick={() => downloadCsv(
                  `orders-page-${ordersReport.page}${from ? `-${from}` : ''}${to ? `-to-${to}` : ''}.csv`,
                  ['Order', 'Date', 'Customer', 'Created by', 'Status', 'Payment method', 'Subtotal', 'Discount', 'Tax', 'Total'],
                  ordersReport.items.map((order) => [
                    order.id,
                    order.created_at,
                    order.customer_name,
                    order.staff_name,
                    order.status,
                    order.payment_method || '',
                    order.subtotal_amount ?? order.total_amount,
                    order.discount_amount ?? 0,
                    order.tax_amount ?? 0,
                    order.total_amount
                  ])
                )}
              >
                Export page CSV
              </button>
            </div>
          </div>

          {!ordersReport ? (
            <div className="empty-state" role="status">Loading orders…</div>
          ) : !ordersReport.items.length ? (
            <div className="empty-state">No orders match this date range and status.</div>
          ) : (
            <>
              <div className="table-wrap">
                <table className="reports-num-table">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Date</th>
                      <th>Customer</th>
                      <th>Handled by</th>
                      <th>Status</th>
                      <th>Payment</th>
                      <th className="num">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ordersReport.items.map((order) => (
                      <tr key={order.id}>
                        <td><strong>#{order.id}</strong></td>
                        <td>{dateTime(order.created_at)}</td>
                        <td>{order.customer_name}</td>
                        <td>{order.staff_name}</td>
                        <td><StatusBadge status={order.status} /></td>
                        <td>{order.payment_method || '—'}</td>
                        <td className="num"><strong>{money(order.total_amount)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {ordersReport.total > PAGE_SIZE && (
                <div className="pagination" aria-label="Report order pages">
                  <span>
                    Showing {(ordersReport.page - 1) * PAGE_SIZE + 1}–{Math.min(ordersReport.page * PAGE_SIZE, ordersReport.total)} of {ordersReport.total}
                  </span>
                  <div>
                    <button
                      type="button"
                      className="button secondary"
                      disabled={ordersReport.page <= 1 || reportLoading}
                      onClick={() => runReport({ orderPage: ordersReport.page - 1 })}
                    >
                      Previous
                    </button>
                    <span>Page {ordersReport.page} of {orderPageCount}</span>
                    <button
                      type="button"
                      className="button secondary"
                      disabled={ordersReport.page >= orderPageCount || reportLoading}
                      onClick={() => runReport({ orderPage: ordersReport.page + 1 })}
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

      {/* TAB 3: PROCUREMENT & SUPPLIERS */}
      {activeTab === 'procurement' && (
        <div className={`reports-section-stack${reportLoading ? ' is-refreshing' : ''}`}>
          <section className="panel">
            <div className="panel-heading reports-panel-head">
              <div>
                <h2>Procurement &amp; supplier spending</h2>
                <p>Stock-in deliveries and purchase costs across suppliers</p>
              </div>
              <div className="reports-head-controls">
                <select
                  aria-label="Filter procurement by supplier"
                  className="reports-supplier-select"
                  value={supplierId}
                  onChange={(event) => handleSupplierChange(event.target.value)}
                >
                  <option value="">All suppliers</option>
                  {suppliers.map((supplier) => (
                    <option value={supplier.id} key={supplier.id}>{supplier.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="button secondary miro-card-btn"
                  disabled={!procurementReport?.by_supplier?.length || reportLoading}
                  onClick={() => downloadCsv(
                    `procurement-by-supplier${from ? `-${from}` : ''}${to ? `-to-${to}` : ''}.csv`,
                    ['Supplier', 'Deliveries', 'Units received', 'Total cost', 'Last delivery'],
                    procurementReport.by_supplier.map((row) => [
                      row.supplier_name,
                      row.delivery_count,
                      row.total_units,
                      row.total_cost,
                      row.last_received_at || ''
                    ])
                  )}
                >
                  Export suppliers CSV
                </button>
                <button
                  type="button"
                  className="button secondary miro-card-btn"
                  disabled={!procurementReport?.deliveries?.length || reportLoading}
                  onClick={() => downloadCsv(
                    `procurement-deliveries${from ? `-${from}` : ''}${to ? `-to-${to}` : ''}.csv`,
                    ['Date', 'SKU', 'Product', 'Supplier', 'Quantity', 'Cost / unit', 'Total cost', 'Recorded by', 'Notes'],
                    procurementReport.deliveries.map((row) => [
                      row.received_at,
                      row.sku,
                      row.product_name,
                      row.supplier_name,
                      row.quantity,
                      row.cost_per_unit,
                      row.total_cost,
                      row.staff_name,
                      row.notes || ''
                    ])
                  )}
                >
                  Export deliveries CSV
                </button>
              </div>
            </div>

            {procurementReport && (
              <div className="reports-sub-metrics">
                <div><small>Deliveries</small><strong>{procurementSummary.delivery_count}</strong></div>
                <div><small>Units Received</small><strong>{Number(procurementSummary.total_units || 0).toLocaleString('en-PH')}</strong></div>
                <div><small>Total Spend</small><strong>{money(procurementSummary.total_cost)}</strong></div>
                <div>
                  <small>Avg Cost / Delivery</small>
                  <strong>
                    {money(Number(procurementSummary.delivery_count) > 0
                      ? Number(procurementSummary.total_cost) / Number(procurementSummary.delivery_count)
                      : 0)}
                  </strong>
                </div>
              </div>
            )}
          </section>

          {procurementReport && (
            <div className="reports-two-col">
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>Spend by supplier</h2>
                    <p>Proportional share of procurement cost</p>
                  </div>
                </div>
                {!procurementReport.by_supplier.length ? (
                  <div className="empty-state">No supplier deliveries in this date range.</div>
                ) : (
                  <div className="report-rank-list">
                    {procurementReport.by_supplier.map((row, index) => {
                      const pct = Math.max(4, Math.round((Number(row.total_cost || 0) / maxSupplierSpend) * 100));
                      return (
                        <div className="report-rank-item" key={row.supplier_id || row.supplier_name}>
                          <div className="report-rank-head">
                            <span className={`report-rank-badge${index === 0 ? ' top-1' : ''}`}>#{index + 1}</span>
                            <div className="report-rank-name">
                              <strong>{row.supplier_name}</strong>
                              <small>{row.delivery_count} deliveries · {Number(row.total_units || 0).toLocaleString('en-PH')} units · Last {dateTime(row.last_received_at)}</small>
                            </div>
                            <strong className="report-rank-total">{money(row.total_cost)}</strong>
                          </div>
                          <div className="report-rank-track">
                            <div className="report-rank-fill teal" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>Recent deliveries</h2>
                    <p>Latest stock-in records matching the filter</p>
                  </div>
                </div>
                {!procurementReport.deliveries.length ? (
                  <div className="empty-state">No deliveries recorded in this date range.</div>
                ) : (
                  <div className="table-wrap">
                    <table className="reports-num-table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Product</th>
                          <th>Supplier</th>
                          <th className="num">Qty</th>
                          <th className="num">Total cost</th>
                        </tr>
                      </thead>
                      <tbody>
                        {procurementReport.deliveries.slice(0, 25).map((row) => (
                          <tr key={row.id}>
                            <td>{dateTime(row.received_at)}</td>
                            <td>
                              <strong>{row.product_name}</strong>
                              <small className="muted table-subtext">{row.sku}</small>
                            </td>
                            <td>{row.supplier_name}</td>
                            <td className="num">{row.quantity}</td>
                            <td className="num"><strong>{money(row.total_cost)}</strong></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: LOW STOCK ALERTS */}
      {activeTab === 'low-stock' && (
        <section className="panel">
          <div className="panel-heading reports-panel-head">
            <div>
              <h2>Low-stock &amp; out-of-stock alerts</h2>
              <p>Active products at or below reorder threshold, sorted by urgency</p>
            </div>
            <button
              type="button"
              className="button secondary miro-card-btn"
              disabled={!sortedLowStock.length}
              onClick={() => downloadCsv(
                'low-stock-products.csv',
                ['SKU', 'Product', 'Category', 'In stock', 'Reorder at'],
                sortedLowStock.map((product) => [product.sku, product.name, product.category_name, product.stock_quantity, product.reorder_level])
              )}
            >
              Export CSV
            </button>
          </div>

          {!sortedLowStock.length ? (
            <div className="empty-state">All active products are comfortably above their reorder levels.</div>
          ) : (
            <div className="table-wrap">
              <table className="reports-num-table">
                <thead>
                  <tr>
                    <th>Urgency</th>
                    <th>SKU</th>
                    <th>Product</th>
                    <th>Category</th>
                    <th className="num">In stock</th>
                    <th className="num">Reorder at</th>
                    <th>Stock level</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedLowStock.map((product) => {
                    const qty = Number(product.stock_quantity || 0);
                    const reorder = Math.max(1, Number(product.reorder_level || 1));
                    const pct = Math.min(100, Math.round((qty / reorder) * 100));
                    const isOut = qty === 0;
                    return (
                      <tr key={product.id}>
                        <td><StatusBadge status={isOut ? 'Out of stock' : 'Low stock'} /></td>
                        <td><span className="ticket-mono-code">{product.sku}</span></td>
                        <td><strong>{product.name}</strong></td>
                        <td>{product.category_name}</td>
                        <td className="num">
                          <span className={isOut ? 'delta-negative' : 'stock-number'}>{qty}</span>
                        </td>
                        <td className="num">{product.reorder_level}</td>
                        <td style={{ minWidth: 120 }}>
                          <div className="report-stock-bar">
                            <div
                              className={`report-stock-fill${isOut ? ' urgent' : ''}`}
                              style={{ width: `${Math.max(isOut ? 4 : 10, pct)}%` }}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
