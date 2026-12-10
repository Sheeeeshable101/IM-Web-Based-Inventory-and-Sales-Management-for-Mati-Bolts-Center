import { useEffect, useState } from 'react';
import {
  orderInputSchema,
  productInputSchema,
  stockAdjustmentInputSchema,
  stockInInputSchema,
  supportTicketInputSchema,
  supportTicketUpdateSchema
} from '../../shared/schemas.js';
import { downloadCsv, printView } from './csv-export.js';

const pageSize = 25;

function parseForm(schema, values) {
  const result = schema.safeParse(values);
  if (!result.success) {
    throw new Error(result.error.issues.map((issue) => issue.message).join(' '));
  }
  return result.data;
}

function useDebouncedValue(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timeout = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timeout);
  }, [value, delay]);

  return debounced;
}

function useResource(loader, dependencies, notify) {
  const [result, setResult] = useState({ data: null, loading: true });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setResult({ data: null, loading: true });
    loader().then((data) => {
      if (active) setResult({ data, loading: false });
    }).catch((error) => {
      if (active) {
        setResult({ data: null, loading: false });
        notify(error.message, true);
      }
    });
    return () => { active = false; };
  }, [...dependencies, attempt]);

  return { ...result, retry: () => setAttempt((value) => value + 1) };
}

function money(value) {
  return new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(Number(value || 0));
}

function dateTime(value) {
  if (!value) return '—';
  return new Date(String(value).replace(' ', 'T')).toLocaleString('en-PH', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });
}

function Table({ headers, rows, empty = 'No records found.', className = '' }) {
  if (!rows.length) return <div className="empty-state">{empty}</div>;
  return (
    <div className={`table-panel${className ? ` ${className}` : ''}`}>
      <div className="table-wrap">
        <table>
          <thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead>
          <tbody>{rows}</tbody>
        </table>
      </div>
    </div>
  );
}

function Pagination({ page, total, onPageChange, label = 'Pages' }) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);

  return (
    <div className="pagination" aria-label={label}>
      <span>Showing {start}–{end} of {total}</span>
      <div>
        <button type="button" className="button secondary" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Previous</button>
        <span>Page {page} of {pageCount}</span>
        <button type="button" className="button secondary" disabled={page >= pageCount} onClick={() => onPageChange(page + 1)}>Next</button>
      </div>
    </div>
  );
}

function ProductPicker({ api, notify, value, onChange, availableOnly = false, refreshKey = 0 }) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const debouncedQuery = useDebouncedValue(query);
  const { data, loading, retry } = useResource(() => {
    const params = new URLSearchParams({
      page: String(page),
      page_size: String(pageSize),
      q: debouncedQuery
    });
    if (availableOnly) params.set('available_only', '1');
    return api(`/products?${params}`);
  }, [api, page, debouncedQuery, availableOnly, refreshKey], notify);

  const selectedIsVisible = data?.items.some((product) => String(product.id) === String(value?.id));

  return (
    <>
      <div className="toolbar product-picker">
        <input
          type="search"
          placeholder="Search products by name or code"
          value={query}
          aria-label="Search products by name or Stock Keeping Unit"
          onChange={(event) => { setQuery(event.target.value); setPage(1); }}
        />
        <select
          aria-label="Product"
          value={value?.id || ''}
          disabled={loading}
          onChange={(event) => {
            const selected = data?.items.find((product) => String(product.id) === event.target.value);
            onChange(selected || (String(value?.id) === event.target.value ? value : null));
          }}
        >
          <option value="">Choose a product</option>
          {value && !selectedIsVisible && (
            <option value={value.id}>{value.sku} · {value.name}</option>
          )}
          {data?.items.map((product) => (
            <option
              value={product.id}
              disabled={availableOnly && Number(product.stock_quantity) < 1}
              key={product.id}
            >
              {product.sku} · {product.name}{product.stock_quantity === undefined ? '' : ` (${product.stock_quantity} available)`}
            </option>
          ))}
        </select>
      </div>
      {loading && <Loading label="Loading products…" />}
      {!loading && !data && <LoadFailure onRetry={retry} />}
      {data && <Pagination page={data.page} total={data.total} onPageChange={setPage} label="Product pages" />}
    </>
  );
}

function Badge({ status }) {
  return <span className={`badge ${String(status).toLowerCase().trim().replace(/\s+/g, '-')}`}>{status}</span>;
}

function Loading({ label = 'Loading…' }) {
  return <div className="empty-state" role="status">{label}</div>;
}

function LoadFailure({ onRetry }) {
  return (
    <div className="load-failure" role="alert">
      <span className="load-failure-icon" aria-hidden="true">!</span>
      <h2>We couldn’t load this information</h2>
      <p>Check that the application server is running and your connection is available, then try again.</p>
      <button type="button" className="button primary" onClick={onRetry}>Try again</button>
    </div>
  );
}

function PageAction({ children, className = '' }) {
  return <div className={`toolbar${className ? ` ${className}` : ''}`}>{children}</div>;
}

function useRefresh() {
  return useState(0);
}

export function DashboardPage({ api, notify, setPage, user }) {
  const { data, loading, retry } = useResource(
    async () => {
      const [summary, lowStock] = await Promise.all([
        api('/reports/dashboard'),
        api('/reports/low-stock')
      ]);
      return { summary, lowStock };
    },
    [api],
    notify
  );

  if (loading) return <Loading />;
  if (!data) return <LoadFailure onRetry={retry} />;
  const { summary, lowStock } = data;
  const hasProducts = Number(summary.inventory.product_count) > 0;
  const hasStock = Number(summary.inventory.units_in_stock) > 0;
  const quickActions = [
    { page: 'reports', label: 'Open reports', icon: '▥' },
    { page: 'suppliers', label: 'Manage suppliers', icon: '▱' },
    { page: 'customers', label: 'View customers', icon: '♙' },
    ...(user.role === 'Admin' ? [{ page: 'users', label: 'Team & access', icon: '♧' }] : [{ page: 'stock-in', label: 'Receive stock', icon: '↓' }])
  ];

  return (
    <div className="dashboard-page">
      <div className="dashboard-welcome">
        <div>
          <h2>Good day, {user.name.split(' ')[0]}</h2>
          <p>Here’s what’s happening at Mati Bolts Center today.</p>
        </div>
        <span className="dashboard-date">{new Date().toLocaleDateString('en-PH', { dateStyle: 'full' })}</span>
      </div>
      <div className="metric-grid">
        <article className="metric-card">
          <div className="metric-card-top"><span className="metric-label">Sales today</span><span className="metric-icon orange">₱</span></div>
          <div className="metric-value">{money(summary.today.sales_total)}</div>
          <div className="metric-note">{summary.today.order_count} completed {summary.today.order_count === 1 ? 'order' : 'orders'}</div>
        </article>
        <article className="metric-card">
          <div className="metric-card-top"><span className="metric-label">Products</span><span className="metric-icon blue">▤</span></div>
          <div className="metric-value">{summary.inventory.product_count}</div>
          <div className="metric-note">In your product catalog</div>
        </article>
        <article className="metric-card">
          <div className="metric-card-top"><span className="metric-label">Units in stock</span><span className="metric-icon green">▦</span></div>
          <div className="metric-value">{summary.inventory.units_in_stock.toLocaleString('en-PH')}</div>
          <div className="metric-note">Across all products</div>
        </article>
        <article className="metric-card">
          <div className="metric-card-top"><span className="metric-label">Replenishment alerts</span><span className="metric-icon red">!</span></div>
          <div className="metric-value">{summary.low_stock_count}</div>
          <div className="metric-note">Products at or below reorder level</div>
        </article>
      </div>

      <div className="dashboard-focus-grid">
        <section className="panel dashboard-priorities">
          <div className="panel-heading">
            <div><p className="section-kicker">INVENTORY HEALTH</p><h2>Replenishment priorities</h2><p>Products that may need restocking soon.</p></div>
            <button type="button" className="button secondary" onClick={() => setPage('inventory')}>View inventory</button>
          </div>
          <div className="stock-list">
            {lowStock.slice(0, 5).map((product) => {
              const isOutOfStock = Number(product.stock_quantity) === 0;
              return (
                <div className="stock-row priority-row" key={product.id}>
                  <span className={`priority-mark${isOutOfStock ? ' urgent' : ''}`} aria-hidden="true">{isOutOfStock ? '!' : '↓'}</span>
                  <div className="priority-product">
                    <strong>{product.name}</strong>
                    <small>{product.sku} · Reorder level {product.reorder_level}</small>
                  </div>
                  <span className={`stock-number${isOutOfStock ? ' out-of-stock' : ''}`}>{product.stock_quantity} left</span>
                </div>
              );
            })}
            {!lowStock.length && <div className="empty-state">All products are above their reorder level.</div>}
          </div>
        </section>

        <section className="panel business-readiness">
          <div className="panel-heading">
            <div><p className="section-kicker">AT A GLANCE</p><h2>Business data readiness</h2></div>
          </div>
          <div className="readiness-list">
            <div><span className={`readiness-indicator${hasProducts ? ' ready' : ' attention'}`} aria-hidden="true">{hasProducts ? '✓' : '!'}</span><span><strong>Product catalog</strong><small>{hasProducts ? `${summary.inventory.product_count} products tracked` : 'No products added yet'}</small></span></div>
            <div><span className={`readiness-indicator${hasStock ? ' ready' : ' attention'}`} aria-hidden="true">{hasStock ? '✓' : '!'}</span><span><strong>Inventory records</strong><small>{hasStock ? `${summary.inventory.units_in_stock.toLocaleString('en-PH')} units on hand` : 'No stock recorded yet'}</small></span></div>
            <div><span className={`readiness-indicator${lowStock.length ? ' attention' : ' ready'}`} aria-hidden="true">{lowStock.length ? '!' : '✓'}</span><span><strong>Replenishment</strong><small>{lowStock.length ? `${lowStock.length} products need review` : 'No low-stock products'}</small></span></div>
          </div>
        </section>
      </div>

      <section className="panel quick-actions-panel">
        <div className="panel-heading">
          <div><p className="section-kicker">QUICK ACCESS</p><h2>Manage your business</h2><p>Jump to a common task or workspace.</p></div>
        </div>
        <div className="quick-action-grid">
          {quickActions.map((action) => (
            <button type="button" className="quick-action" key={action.page} onClick={() => setPage(action.page)}>
              <span className="quick-action-icon" aria-hidden="true">{action.icon}</span>
              <span>{action.label}</span>
              <span className="quick-action-arrow" aria-hidden="true">↗</span>
            </button>
          ))}
        </div>
      </section>

      <section className="panel recent-orders-panel">
        <div className="panel-heading">
          <div><p className="section-kicker">LATEST ACTIVITY</p><h2>Recent orders</h2><p>Your latest sales activity.</p></div>
          <button type="button" className="button secondary" onClick={() => setPage('orders')}>All orders</button>
        </div>
        <Table
          headers={['Order', 'Customer', 'Date', 'Total', 'Status']}
          rows={summary.recent_orders.map((order) => (
            <tr key={order.id}>
              <td><strong>#{order.id}</strong></td>
              <td>{order.customer_name || 'Walk-in'}</td>
              <td>{dateTime(order.created_at)}</td>
              <td>{money(order.total_amount)}</td>
              <td><Badge status={order.status} /></td>
            </tr>
          ))}
          empty="No sales have been recorded yet."
        />
      </section>
    </div>
  );
}

export function InventoryPage({ api, user, notify, openForm }) {
  const [refresh, setRefresh] = useRefresh();
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [page, setPage] = useState(1);
  const debouncedQuery = useDebouncedValue(query);
  const isAdmin = user.role === 'Admin';
  const { data, loading, retry } = useResource(
    async () => {
      const params = new URLSearchParams({
        page: String(page),
        page_size: String(pageSize),
        q: debouncedQuery
      });
      if (categoryId) params.set('category_id', categoryId);
      if (lowOnly) params.set('low', '1');
      if (includeInactive) params.set('include_inactive', '1');
      const [productPage, categories, suppliers] = await Promise.all([
        api(`/products?${params}`), api('/categories'), api('/suppliers')
      ]);
      return {
        products: productPage.items,
        pagination: productPage,
        categories,
        suppliers
      };
    },
    [api, refresh, page, debouncedQuery, categoryId, lowOnly, includeInactive],
    notify
  );

  if (loading) return <Loading />;
  if (!data) return <LoadFailure onRetry={retry} />;

  const openProductForm = (product = null) => openForm(
    product ? 'Edit product' : 'Add product',
    [
      { name: 'sku', label: 'Stock Keeping Unit', required: true, value: product?.sku },
      { name: 'name', label: 'Product name', required: true, value: product?.name },
      { name: 'category_id', label: 'Category', type: 'select', required: true, value: product?.category_id, options: data.categories.map((row) => [row.id, row.name]) },
      { name: 'supplier_id', label: 'Supplier', type: 'select', value: product?.supplier_id, options: [['', 'No supplier'], ...data.suppliers.map((row) => [row.id, row.name])] },
      { name: 'size', label: 'Size / specification', required: true, value: product?.size },
      { name: 'material', label: 'Material', required: true, value: product?.material },
      { name: 'thread_type', label: 'Thread type', required: true, value: product?.thread_type },
      { name: 'grade_type', label: 'Grade type', required: true, value: product?.grade_type },
      ...(isAdmin ? [{ name: 'purchase_price', label: 'Purchase cost (PHP)', type: 'number', step: '0.01', min: '0', value: product?.purchase_price ?? '' }] : []),
      { name: 'price', label: 'Selling price (PHP)', type: 'number', step: '0.01', min: '0', required: true, value: product?.price },
      { name: 'reorder_level', label: 'Reorder level', type: 'number', step: '1', min: '0', required: true, value: product?.reorder_level ?? 0 },
      { name: 'active', label: 'Catalog status', type: 'select', required: true, value: product ? (product.active === false ? 'false' : 'true') : 'true', options: [['true', 'Active'], ['false', 'Inactive']] },
      { name: 'description', label: 'Description', type: 'textarea', full: true, value: product?.description || '' }
    ],
    async (values) => {
      const input = parseForm(productInputSchema, values);
      if (!isAdmin) delete input.purchase_price;
      await api(product ? `/products/${product.id}` : '/products', {
        method: product ? 'PUT' : 'POST',
        body: JSON.stringify(input)
      });
      notify(product ? 'Product updated.' : 'Product added. Use Stock-in to record its starting stock.');
      setRefresh((value) => value + 1);
    }
  );

  const openAdjustForm = (product) => openForm(
    `Adjust stock — ${product.name}`,
    [
      { name: 'quantity_delta', label: `Quantity change (current stock: ${product.stock_quantity}; use negative to deduct)`, type: 'number', step: '1', required: true },
      { name: 'reason', label: 'Reason for adjustment', type: 'textarea', full: true, required: true }
    ],
    async (values) => {
      const input = parseForm(stockAdjustmentInputSchema, {
        product_id: product.id,
        quantity_delta: values.quantity_delta,
        reason: values.reason
      });
      const result = await api('/stock-movements/adjust', {
        method: 'POST',
        body: JSON.stringify(input)
      });
      notify(`Stock updated from ${result.previous_stock} to ${result.new_stock}.`);
      setRefresh((value) => value + 1);
    }
  );

  async function deleteProduct(productId) {
    if (!confirm('Delete this product? Products used in sales cannot be deleted.')) return;
    try {
      await api(`/products/${productId}`, { method: 'DELETE' });
      notify('Product deleted.');
      if (data.products.length === 1 && page > 1) setPage((value) => value - 1);
      else setRefresh((value) => value + 1);
    } catch (error) {
      notify(error.message, true);
    }
  }

  return (
    <>
      <PageAction><button type="button" className="button primary" onClick={() => openProductForm()}>＋ Add product</button></PageAction>
      <div className="toolbar">
        <input type="search" aria-label="Search by Stock Keeping Unit, product, or category" placeholder="Search products or categories" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
        <select aria-label="Filter by category" value={categoryId} onChange={(event) => { setCategoryId(event.target.value); setPage(1); }}>
          <option value="">All categories</option>
          {data.categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}
        </select>
        <label className="inline-check"><input type="checkbox" checked={lowOnly} onChange={(event) => { setLowOnly(event.target.checked); setPage(1); }} /><span>Low stock only</span></label>
        <label className="inline-check"><input type="checkbox" checked={includeInactive} onChange={(event) => { setIncludeInactive(event.target.checked); setPage(1); }} /><span>Show inactive</span></label>
      </div>
      <Table
        className="inventory-table"
        headers={[
          'SKU',
          'Product',
          'Category',
          'Specifications',
          ...(isAdmin ? ['Cost'] : []),
          'Price',
          'Stock / Reorder',
          'Status',
          'Actions'
        ]}
        rows={data.products.map((product) => {
          const isLow = product.active !== false && Number(product.stock_quantity) <= Number(product.reorder_level ?? 0);
          return (
            <tr key={product.id}>
              <td><strong>{product.sku || '—'}</strong></td>
              <td>
                <strong>{product.name}</strong>
                {product.description && <small className="muted table-subtext">{product.description}</small>}
              </td>
              <td>{product.category_name || '—'}</td>
              <td>{[product.size, product.material, product.thread_type, product.grade_type].filter(Boolean).join(' · ') || '—'}</td>
              {isAdmin && <td>{product.purchase_price !== null && product.purchase_price !== undefined ? money(product.purchase_price) : '—'}</td>}
              <td>{money(product.price)}</td>
              <td>
                {isLow ? <span className="stock-number">{product.stock_quantity}</span> : product.stock_quantity}
                <small className="muted table-subtext">Min {product.reorder_level ?? 0}</small>
              </td>
              <td><Badge status={product.active === false ? 'Inactive' : 'Active'} /></td>
              <td><div className="table-actions">
                <button type="button" className="button secondary" onClick={() => openProductForm(product)}>Edit</button>
                <button type="button" className="button secondary" onClick={() => openAdjustForm(product)}>Adjust</button>
                {isAdmin && <button type="button" className="button danger" onClick={() => deleteProduct(product.id)}>Delete</button>}
              </div></td>
            </tr>
          );
        })}
        empty="No matching products."
      />
      <Pagination page={data.pagination.page} total={data.pagination.total} onPageChange={setPage} />
    </>
  );
}

export function SalesPage({ api, notify, setPage }) {
  const [lookups, setLookups] = useState(null);
  const [cart, setCart] = useState([]);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [quantity, setQuantity] = useState('1');
  const [customerId, setCustomerId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [status, setStatus] = useState('Completed');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [taxRate, setTaxRate] = useState('0');
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [lookupError, setLookupError] = useState(false);
  const [lookupAttempt, setLookupAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLookupError(false);
    api('/customers')
      .then((customers) => {
        if (active) setLookups({ customers });
      })
      .catch((error) => {
        if (active) {
          setLookupError(true);
          notify(error.message, true);
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, notify, lookupAttempt]);

  if (loading) return <Loading />;
  if (lookupError || !lookups) return <LoadFailure onRetry={() => setLookupAttempt((value) => value + 1)} />;

  function addToCart() {
    const product = selectedProduct;
    const count = Number(quantity);
    if (!product || !Number.isInteger(count) || count < 1) {
      notify('Choose a product and valid quantity.', true);
      return;
    }
    const existing = cart.find((item) => String(item.id) === String(product.id));
    if (count + (existing?.quantity || 0) > Number(product.stock_quantity)) {
      notify(`Only ${product.stock_quantity} units are available.`, true);
      return;
    }
    setCart((items) => existing
      ? items.map((item) => String(item.id) === String(product.id) ? { ...item, quantity: item.quantity + count } : item)
      : [...items, {
        id: product.id,
        name: product.name,
        price: Number(product.price),
        stock_quantity: Number(product.stock_quantity),
        quantity: count
      }]);
    setQuantity('1');
  }

  function changeQuantity(index, rawValue) {
    const item = cart[index];
    const count = Number(rawValue);
    if (!Number.isInteger(count) || count < 1 || count > item.stock_quantity) {
      notify(`Quantity must be between 1 and ${item.stock_quantity}.`, true);
      return;
    }
    setCart((items) => items.map((row, rowIndex) => rowIndex === index ? { ...row, quantity: count } : row));
  }

  const subtotal = Math.round(cart.reduce((sum, item) => sum + item.price * item.quantity, 0) * 100) / 100;
  const parsedDiscount = Number(discountAmount || 0);
  const parsedTaxRate = Number(taxRate || 0);
  const effectiveDiscount = Number.isFinite(parsedDiscount) && parsedDiscount >= 0 ? Math.min(parsedDiscount, subtotal) : 0;
  const taxableAmount = Math.max(0, Math.round((subtotal - effectiveDiscount) * 100) / 100);
  const estimatedTax = Number.isFinite(parsedTaxRate) && parsedTaxRate >= 0 && parsedTaxRate <= 100
    ? Math.round(taxableAmount * (parsedTaxRate / 100) * 100) / 100
    : 0;
  const total = Math.round((taxableAmount + estimatedTax) * 100) / 100;

  async function checkout() {
    if (!cart.length) {
      notify('Add at least one product to the sale.', true);
      return;
    }
    if (Number.isFinite(parsedDiscount) && parsedDiscount > subtotal) {
      notify('Discount cannot exceed the order subtotal.', true);
      return;
    }
    setSubmitting(true);
    try {
      const result = await api('/orders', {
        method: 'POST',
        body: JSON.stringify(parseForm(orderInputSchema, {
          customer_id: customerId || null,
          status,
          payment_method: paymentMethod,
          discount_amount: discountAmount === '' ? 0 : discountAmount,
          tax_rate: taxRate === '' ? 0 : taxRate,
          items: cart.map((item) => ({ product_id: item.id, quantity: item.quantity }))
        }))
      });
      setCart([]);
      setDiscountAmount('0');
      setTaxRate('0');
      notify(`Order #${result.id} saved as ${result.status.toLowerCase()} for ${money(result.total_amount)}.`);
      setPage('orders');
    } catch (error) {
      notify(error.message, true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="cart-layout">
      <section className="panel">
        <div className="panel-heading"><div><h2>Build a sale</h2><p>Add products to the current order</p></div></div>
        <ProductPicker api={api} notify={notify} value={selectedProduct} onChange={setSelectedProduct} availableOnly />
        <div className="toolbar">
          <input type="number" min="1" value={quantity} aria-label="Quantity" onChange={(event) => setQuantity(event.target.value)} />
          <button type="button" id="add-to-cart" className="button secondary" onClick={addToCart}>Add item</button>
        </div>
        <div className="cart-list">
          {cart.map((item, index) => (
            <div className="cart-item" key={item.id}>
              <div><strong>{item.name}</strong><small>{money(item.price)} each</small></div>
              <input className="cart-qty" type="number" min="1" max={item.stock_quantity} value={item.quantity} aria-label={`Quantity for ${item.name}`} onChange={(event) => changeQuantity(index, event.target.value)} />
              <strong>{money(item.price * item.quantity)}</strong>
              <button type="button" className="icon-button" aria-label={`Remove ${item.name}`} onClick={() => setCart((items) => items.filter((_, itemIndex) => itemIndex !== index))}>×</button>
            </div>
          ))}
          {!cart.length && <div className="empty-state">Your sale is empty. Choose products to begin.</div>}
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading"><div><h2>Order summary</h2><p>Prices, taxes, and discounts are verified by the server</p></div></div>
        <label className="form-grid-label">Customer
          <select value={customerId} onChange={(event) => setCustomerId(event.target.value)}>
            <option value="">Walk-in customer</option>
            {lookups.customers.map((customer) => <option value={customer.id} key={customer.id}>{customer.name}</option>)}
          </select>
        </label>
        <label className="form-grid-label">Order status
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="Completed">Completed</option><option value="Pending">Pending</option>
          </select>
        </label>
        <label className="form-grid-label">Payment method
          <select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}>
            <option value="Cash">Cash</option><option value="GCash">GCash</option>
            <option value="Bank transfer">Bank transfer</option><option value="Credit">Credit</option><option value="Other">Other</option>
          </select>
        </label>
        <div className="sale-adjustments">
          <label className="form-grid-label">Discount (PHP)
            <input type="number" min="0" step="0.01" value={discountAmount} onChange={(event) => setDiscountAmount(event.target.value)} />
          </label>
          <label className="form-grid-label">Tax rate (%)
            <input type="number" min="0" max="100" step="0.01" value={taxRate} onChange={(event) => setTaxRate(event.target.value)} />
          </label>
        </div>
        <div className="tax-presets">
          <button type="button" className="button secondary" onClick={() => setTaxRate('0')}>0% Tax</button>
          <button type="button" className="button secondary" onClick={() => setTaxRate('12')}>12% VAT</button>
        </div>
        <div className="summary-breakdown">
          <div><span>Subtotal</span><span>{money(subtotal)}</span></div>
          <div><span>Discount</span><span>− {money(effectiveDiscount)}</span></div>
          <div><span>Tax ({Number.isFinite(parsedTaxRate) ? parsedTaxRate : 0}%)</span><span>{money(estimatedTax)}</span></div>
        </div>
        <div className="total-line"><span>Total</span><strong>{money(total)}</strong></div>
        <button type="button" id="checkout-button" className="button primary wide" disabled={submitting} onClick={checkout}>
          {submitting ? 'Saving order…' : 'Save order'}
        </button>
      </section>
    </div>
  );
}

export function OrdersPage({ api, user, notify, openInfo }) {
  const [refresh, setRefresh] = useRefresh();
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const { data, loading, retry } = useResource(
    () => {
      const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
      if (statusFilter) params.set('status', statusFilter);
      return api(`/orders?${params}`);
    },
    [api, refresh, page, statusFilter],
    notify
  );

  async function updateStatus(order, status) {
    try {
      await api(`/orders/${order.id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      notify(status === 'Cancelled' ? 'Order cancelled and stock restored.' : 'Order marked completed.');
      setRefresh((value) => value + 1);
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function showDetails(orderId) {
    try {
      const order = await api(`/orders/${orderId}`);
      const subtotalValue = Number(order.subtotal_amount ?? order.total_amount ?? 0);
      const discountValue = Number(order.discount_amount ?? 0);
      const taxRateValue = Number(order.tax_rate ?? 0);
      const taxValue = Number(order.tax_amount ?? 0);
      openInfo(`Order #${order.id}`, <>
        {user.role !== 'Customer' && <div><strong>Customer:</strong> {order.customer_name || 'Walk-in'}</div>}
        {user.role !== 'Customer' && <div><strong>Created by:</strong> {order.staff_name}</div>}
        <div><strong>Date:</strong> {dateTime(order.created_at)}</div>
        <div><strong>Payment method:</strong> {order.payment_method || 'Not specified'}</div>
        <div><strong>Status:</strong> <Badge status={order.status} /></div>
        <div><strong>Items:</strong></div>
        {order.items.map((item, index) => (
          <div key={`${item.product_id}-${index}`}>
            {item.quantity} × {item.name || 'Product'}
            {item.sku?.trim() ? ` (${item.sku.trim()})` : ''}
            {' — '}{money(item.line_total)}
          </div>
        ))}
        <div><strong>Subtotal:</strong> {money(subtotalValue)}</div>
        {discountValue > 0 && <div><strong>Discount:</strong> − {money(discountValue)}</div>}
        {(taxValue > 0 || taxRateValue > 0) && <div><strong>Tax ({taxRateValue}%):</strong> {money(taxValue)}</div>}
        <div><strong>Total: {money(order.total_amount)}</strong></div>
        <button type="button" className="button secondary print-receipt-button" onClick={() => printView('printing-receipt')}>Print receipt</button>
        <section className="print-document" aria-hidden="true">
          <header className="receipt-header">
            <h1>Mati Bolts Center</h1>
            <p>Sales receipt</p>
          </header>
          <dl className="receipt-meta">
            <div><dt>Order</dt><dd>#{order.id}</dd></div>
            <div><dt>Date</dt><dd>{dateTime(order.created_at)}</dd></div>
            <div><dt>Customer</dt><dd>{user.role === 'Customer' ? user.name : (order.customer_name || 'Walk-in')}</dd></div>
            <div><dt>Status</dt><dd>{order.status}</dd></div>
            <div><dt>Payment method</dt><dd>{order.payment_method || 'Not specified'}</dd></div>
          </dl>
          <table className="receipt-table">
            <thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Subtotal</th></tr></thead>
            <tbody>{order.items.map((item, index) => (
              <tr key={`${item.product_id}-${index}`}>
                <td>{item.name || 'Product'}{item.sku?.trim() ? ` (${item.sku.trim()})` : ''}</td>
                <td>{item.quantity}</td>
                <td>{money(item.unit_price)}</td>
                <td>{money(item.line_total)}</td>
              </tr>
            ))}</tbody>
          </table>
          <div className="receipt-summary">
            <div><span>Subtotal</span><span>{money(subtotalValue)}</span></div>
            {discountValue > 0 && <div><span>Discount</span><span>− {money(discountValue)}</span></div>}
            {(taxValue > 0 || taxRateValue > 0) && <div><span>Tax ({taxRateValue}%)</span><span>{money(taxValue)}</span></div>}
          </div>
          <p className="receipt-total"><strong>Total</strong><strong>{money(order.total_amount)}</strong></p>
        </section>
      </>);
    } catch (error) {
      notify(error.message, true);
    }
  }

  if (loading) return <Loading />;
  if (!data) return <LoadFailure onRetry={retry} />;
  const orders = data.items;
  const isCustomer = user.role === 'Customer';
  return (
    <>
      <div className="toolbar">
        <select aria-label="Filter by order status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          <option value="Pending">Pending</option>
          <option value="Completed">Completed</option>
          <option value="Cancelled">Cancelled</option>
        </select>
      </div>
      <Table
        className={isCustomer ? 'customer-orders-table' : 'orders-table'}
        headers={isCustomer
          ? ['Order', 'Items', 'Date', 'Total', 'Status', 'Actions']
          : ['Order', 'Customer', 'Created by', 'Items', 'Date', 'Total', 'Status', 'Actions']}
        rows={orders.map((order) => (
          <tr key={order.id}>
            <td><strong>#{order.id}</strong></td>
            {!isCustomer && <td>{order.customer_name || 'Walk-in'}</td>}
            {!isCustomer && <td>{order.staff_name}</td>}
            <td>{order.item_count}</td>
            <td>{dateTime(order.created_at)}</td>
            <td>{money(order.total_amount)}</td>
            <td><Badge status={order.status} /></td>
            <td><div className="table-actions">
              <button type="button" className="button secondary" onClick={() => showDetails(order.id)}>Details</button>
              {!isCustomer && order.status === 'Pending' && <button type="button" className="button secondary" onClick={() => updateStatus(order, 'Completed')}>Complete</button>}
              {!isCustomer && order.status !== 'Cancelled' && <button type="button" className="button danger" onClick={() => {
                if (confirm(`Cancel order #${order.id}? Its items will be returned to stock.`)) updateStatus(order, 'Cancelled');
              }}>Cancel</button>}
            </div></td>
          </tr>
        ))}
        empty="No orders recorded yet."
      />
      <Pagination page={data.page} total={data.total} onPageChange={setPage} label="Order pages" />
    </>
  );
}

export function ActivityPage({ api, notify }) {
  const [page, setPage] = useState(1);
  const [method, setMethod] = useState('');
  const { data, loading, retry } = useResource(
    () => {
      const params = new URLSearchParams({ page: String(page) });
      if (method) params.set('method', method);
      return api(`/activity?${params}`);
    },
    [api, page, method],
    notify
  );

  if (loading) return <Loading />;
  if (!data) return <LoadFailure onRetry={retry} />;

  return (
    <>
      <p className="muted">Authenticated API actions, target records, and response outcomes. Request bodies and credentials are never recorded.</p>
      <div className="toolbar" style={{ marginTop: 10 }}>
        <select aria-label="Filter by HTTP method" value={method} onChange={(event) => { setMethod(event.target.value); setPage(1); }}>
          <option value="">All methods</option>
          <option value="GET">GET</option>
          <option value="POST">POST</option>
          <option value="PUT">PUT</option>
          <option value="PATCH">PATCH</option>
          <option value="DELETE">DELETE</option>
        </select>
      </div>
      <Table
        className="activity-table"
        headers={['Time', 'User', 'Action', 'Description', 'Record', 'Status']}
        rows={data.items.map((entry) => (
          <tr key={entry.activity_id}>
            <td>{dateTime(entry.created_at)}</td>
            <td>
              <strong>{entry.actor_name}</strong>
              {entry.actor_username && <small className="muted table-subtext">@{entry.actor_username}</small>}
            </td>
            <td><Badge status={entry.action || entry.method} /></td>
            <td>{entry.description || `${entry.method} ${entry.route}`}</td>
            <td>{entry.related_record_id ? `#${entry.related_record_id}` : '—'}</td>
            <td>{entry.status_code}</td>
          </tr>
        ))}
        empty="No activity has been recorded."
      />
      <Pagination page={data.page} total={data.total} onPageChange={setPage} label="Activity pages" />
    </>
  );
}

export function AttendancePage({ api, user, notify, openForm }) {
  const [refresh, setRefresh] = useRefresh();
  const [pin, setPin] = useState('');
  const [saving, setSaving] = useState(false);
  const { data, loading, retry } = useResource(() => api('/attendance'), [api, refresh], notify);

  if (loading) return <Loading />;
  if (!data) return <LoadFailure onRetry={retry} />;

  const isAdmin = user.role === 'Admin';

  function managePin() {
    const fields = [
      ...(data.has_pin ? [{
        name: 'current_pin',
        label: 'Current PIN',
        type: 'password',
        required: true,
        minlength: '6',
        maxlength: '6',
        inputMode: 'numeric'
      }] : []),
      { name: 'new_pin', label: 'New six-digit PIN', type: 'password', required: true, minlength: '6', maxlength: '6', inputMode: 'numeric' },
      { name: 'confirm_pin', label: 'Confirm new PIN', type: 'password', required: true, minlength: '6', maxlength: '6', inputMode: 'numeric' }
    ];
    openForm(data.has_pin ? 'Change attendance PIN' : 'Set attendance PIN', fields, async (values) => {
      if (values.new_pin !== values.confirm_pin) throw new Error('PINs do not match.');
      await api('/attendance/pin', {
        method: 'PUT',
        body: JSON.stringify({ current_pin: values.current_pin || undefined, new_pin: values.new_pin })
      });
      notify('Attendance PIN saved.');
      setRefresh((value) => value + 1);
    });
  }

  async function clockInOrOut(event) {
    event.preventDefault();
    if (!/^\d{6}$/.test(pin)) {
      notify('Enter your six-digit attendance PIN.', true);
      return;
    }
    const action = data.current_record ? 'clock-out' : 'clock-in';
    setSaving(true);
    try {
      await api(`/attendance/${action}`, {
        method: 'POST',
        body: JSON.stringify({ pin })
      });
      setPin('');
      notify(action === 'clock-in' ? 'Clocked in successfully.' : 'Clocked out successfully.');
      setRefresh((value) => value + 1);
    } catch (error) {
      notify(error.message, true);
    } finally {
      setSaving(false);
    }
  }

  const records = data.records || [];
  return (
    <>
      {!isAdmin && (
        <section className="panel attendance-clock">
          <div className="panel-heading">
            <div>
              <h2>Time clock</h2>
              <p>{data.current_record
                ? `Clocked in at ${dateTime(data.current_record.time_in)}`
                : 'You are currently clocked out.'}</p>
            </div>
            <button type="button" className="button secondary" onClick={managePin}>
              {data.has_pin ? 'Change PIN' : 'Set PIN'}
            </button>
          </div>
          {data.has_pin ? (
            <form className="toolbar attendance-clock-form" onSubmit={clockInOrOut}>
              <label>Six-digit PIN
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength="6"
                  value={pin}
                  onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                />
              </label>
              <button type="submit" className="button primary" disabled={saving}>
                {saving ? 'Saving…' : (data.current_record ? 'Clock out' : 'Clock in')}
              </button>
            </form>
          ) : (
            <div className="empty-state">Set your attendance PIN before clocking in.</div>
          )}
        </section>
      )}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>{isAdmin ? 'Staff attendance records' : 'My attendance history'}</h2>
            <p>{isAdmin ? 'Review time-in and time-out records for staff.' : 'Your most recent attendance records.'}</p>
          </div>
        </div>
        <Table
          headers={isAdmin
            ? ['Staff', 'PIN ID', 'Time in', 'Time out', 'Role']
            : ['PIN ID', 'Time in', 'Time out', 'Role', 'Status']}
          rows={records.map((record) => (
            <tr key={record.attendance_id}>
              {isAdmin
                ? <td><strong>{record.staff_name || `Staff #${record.staff_id}`}</strong><small className="muted"> {record.username || ''}</small></td>
                : null}
              <td>{record.pin_id}</td>
              <td>{dateTime(record.time_in)}</td>
              <td>{dateTime(record.time_out)}</td>
              <td>{record.role}</td>
              {!isAdmin && <td>{record.time_out ? 'Clocked out' : 'Clocked in'}</td>}
            </tr>
          ))}
          empty={isAdmin ? 'No staff attendance has been recorded.' : 'You have no attendance records yet.'}
        />
      </section>
    </>
  );
}

export function CustomerShopPage({ api, notify, setPage }) {
  const [query, setQuery] = useState('');
  const [catalogPage, setCatalogPage] = useState(1);
  const [cart, setCart] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const debouncedQuery = useDebouncedValue(query);
  const { data: productPage, loading, retry } = useResource(() => {
    const params = new URLSearchParams({
      page: String(catalogPage),
      page_size: String(pageSize),
      q: debouncedQuery
    });
    return api(`/products?${params}`);
  }, [api, catalogPage, debouncedQuery], notify);

  if (loading) return <Loading />;
  if (!productPage) return <LoadFailure onRetry={retry} />;

  function addToCart(product) {
    setCart((items) => {
      const current = items.find((item) => item.id === product.id);
      return current
        ? items.map((item) => item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item)
        : [...items, { ...product, quantity: 1 }];
    });
  }

  function changeQuantity(productId, rawValue) {
    const quantity = Number(rawValue);
    if (!Number.isInteger(quantity) || quantity < 1) {
      notify('Quantity must be a positive whole number.', true);
      return;
    }
    setCart((items) => items.map((item) => item.id === productId ? { ...item, quantity } : item));
  }

  async function placeOrder() {
    if (!cart.length) {
      notify('Add at least one product to your cart.', true);
      return;
    }
    setSubmitting(true);
    try {
      const order = await api('/orders', {
        method: 'POST',
        body: JSON.stringify(parseForm(orderInputSchema, {
          items: cart.map((item) => ({ product_id: item.id, quantity: item.quantity }))
        }))
      });
      setCart([]);
      notify(`Order #${order.id} placed. Staff will process it shortly.`);
      setPage('orders');
    } catch (error) {
      notify(error.message, true);
    } finally {
      setSubmitting(false);
    }
  }

  const total = cart.reduce((sum, item) => sum + Number(item.price) * item.quantity, 0);
  return (
    <>
      <div className="panel-heading customer-intro">
        <div><h2>Browse products</h2><p>Available products are shown below. Your order will be sent to the store for processing.</p></div>
      </div>
      <div className="toolbar">
        <input type="search" placeholder="Search products" value={query} onChange={(event) => { setQuery(event.target.value); setCatalogPage(1); }} />
      </div>
      <Table
        headers={['Product', 'Category', 'Size / material / thread / grade', 'Price', 'Availability', 'Action']}
        rows={productPage.items.map((product) => (
          <tr key={product.id}>
            <td>
              <strong>{product.name}</strong><small className="muted"> {product.sku}</small>
              {product.description && <small className="muted table-subtext">{product.description}</small>}
            </td>
            <td>{product.category_name || '—'}</td>
            <td>{[product.size, product.material, product.thread_type, product.grade_type].filter(Boolean).join(' · ') || '—'}</td>
            <td>{money(product.price)}</td>
            <td><Badge status="In stock" /></td>
            <td><button type="button" className="button secondary" onClick={() => addToCart(product)}>Add to cart</button></td>
          </tr>
        ))}
        empty="No products are currently available."
      />
      <Pagination page={productPage.page} total={productPage.total} onPageChange={setCatalogPage} />
      <section className="panel customer-cart">
        <div className="panel-heading"><div><h2>Your cart</h2><p>Orders are created as pending and processed by staff.</p></div></div>
        {cart.map((item) => (
          <div className="cart-item" key={item.id}>
            <div><strong>{item.name}</strong><small>{money(item.price)} each</small></div>
            <input
              className="cart-qty"
              type="number"
              min="1"
              value={item.quantity}
              aria-label={`Quantity for ${item.name}`}
              onChange={(event) => changeQuantity(item.id, event.target.value)}
            />
            <strong>{money(Number(item.price) * item.quantity)}</strong>
            <button type="button" className="icon-button" aria-label={`Remove ${item.name}`} onClick={() => setCart((items) => items.filter((row) => row.id !== item.id))}>×</button>
          </div>
        ))}
        {!cart.length && <div className="empty-state">Your cart is empty.</div>}
        <div className="total-line"><span>Total</span><strong>{money(total)}</strong></div>
        <button type="button" className="button primary wide" disabled={!cart.length || submitting} onClick={placeOrder}>
          {submitting ? 'Placing order…' : 'Place order'}
        </button>
      </section>
    </>
  );
}

export function CustomerProfilePage({ api, notify, onProfileNameChange }) {
  const [refresh, setRefresh] = useRefresh();
  const [saving, setSaving] = useState(false);
  const { data: profile, loading, retry } = useResource(() => api('/customer/profile'), [api, refresh], notify);

  if (loading) return <Loading />;
  if (!profile) return <LoadFailure onRetry={retry} />;

  async function updateProfile(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const values = Object.fromEntries(new FormData(event.currentTarget).entries());
      const updated = await api('/customer/profile', { method: 'PUT', body: JSON.stringify(values) });
      onProfileNameChange(updated.name);
      notify('Profile updated.');
      setRefresh((value) => value + 1);
    } catch (error) {
      notify(error.message, true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel profile-panel">
      <div className="panel-heading"><div><h2>Contact details</h2><p>Update the name and contact details used for your orders.</p></div></div>
      <form className="profile-form" onSubmit={updateProfile}>
        <label>Full name<input name="name" autoComplete="name" maxLength="120" defaultValue={profile.name} required /></label>
        <label>Username<input value={profile.username} disabled /></label>
        <label>Phone<input name="phone" type="tel" autoComplete="tel" maxLength="40" defaultValue={profile.phone || ''} /></label>
        <label>Email<input name="email" type="email" autoComplete="email" maxLength="254" defaultValue={profile.email || ''} /></label>
        <label className="full">Address<textarea name="address" maxLength="200" defaultValue={profile.address || ''} /></label>
        <button type="submit" className="button primary" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</button>
      </form>
    </section>
  );
}

export function SupportTicketsPage({ api, notify, user }) {
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useRefresh();
  const [submitting, setSubmitting] = useState(false);
  const [updatingTicket, setUpdatingTicket] = useState(null);
  const isCustomer = user.role === 'Customer';
  const { data, loading, retry } = useResource(
    () => api(`/support/tickets?page=${page}&page_size=${pageSize}`),
    [api, page, refresh],
    notify
  );

  async function createTicket(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setSubmitting(true);
    try {
      const ticket = parseForm(supportTicketInputSchema, Object.fromEntries(new FormData(form).entries()));
      const created = await api('/support/tickets', {
        method: 'POST',
        body: JSON.stringify(ticket)
      });
      form.reset();
      notify(`Support ticket #${created.ticket_id} submitted.`);
      setPage(1);
      setRefresh((value) => value + 1);
    } catch (error) {
      notify(error.message, true);
    } finally {
      setSubmitting(false);
    }
  }

  async function updateTicket(event, ticket) {
    event.preventDefault();
    const form = event.currentTarget;
    setUpdatingTicket(ticket.ticket_id);
    try {
      const update = parseForm(supportTicketUpdateSchema, Object.fromEntries(new FormData(form).entries()));
      await api(`/support/tickets/${ticket.ticket_id}`, {
        method: 'PATCH',
        body: JSON.stringify(update)
      });
      notify(`Ticket #${ticket.ticket_id} updated.`);
      setRefresh((value) => value + 1);
    } catch (error) {
      notify(error.message, true);
    } finally {
      setUpdatingTicket(null);
    }
  }

  if (loading) return <Loading label="Loading support tickets…" />;
  if (!data) return <LoadFailure onRetry={retry} />;

  return (
    <div className="support-page">
      {isCustomer && (
        <section className="panel">
          <div className="panel-heading">
            <div><h2>Tell us how we can help</h2><p>Submit your concern and track staff replies using your ticket number.</p></div>
          </div>
          <form className="support-ticket-form" onSubmit={createTicket}>
            <label>Subject<input name="subject" maxLength="120" required /></label>
            <label>Describe your concern<textarea name="concern" maxLength="4000" rows="5" required /></label>
            <button type="submit" className="button primary" disabled={submitting}>
              {submitting ? 'Submitting…' : 'Open support ticket'}
            </button>
          </form>
        </section>
      )}

      <section>
        <div className="panel-heading support-list-heading">
          <div>
            <h2>{isCustomer ? 'Your tickets' : 'Customer tickets'}</h2>
            <p>{isCustomer ? 'View the status of your concerns and staff replies.' : 'Review customer concerns and respond to open tickets.'}</p>
          </div>
        </div>
        {!data.items.length ? (
          <div className="empty-state">{isCustomer ? 'You have not submitted any support tickets.' : 'There are no support tickets yet.'}</div>
        ) : (
          <div className="support-ticket-list">
            {data.items.map((ticket) => (
              <article className="panel support-ticket-card" key={ticket.ticket_id}>
                <div className="support-ticket-header">
                  <div>
                    <p className="support-ticket-number">Ticket #{ticket.ticket_id}</p>
                    <h3>{ticket.subject}</h3>
                    <p className="support-ticket-meta">
                      {isCustomer ? '' : `${ticket.customer_name} · `}
                      Submitted {dateTime(ticket.created_at)}
                    </p>
                  </div>
                  <Badge status={ticket.status} />
                </div>
                <div className="support-ticket-concern">
                  <strong>Concern</strong>
                  <p>{ticket.concern}</p>
                </div>
                {ticket.staff_response && (
                  <div className="support-ticket-response">
                    <strong>Staff response</strong>
                    <p>{ticket.staff_response}</p>
                    {ticket.responded_at && <small>Replied {dateTime(ticket.responded_at)}</small>}
                  </div>
                )}
                {!isCustomer && (
                  <form className="support-ticket-reply" onSubmit={(event) => updateTicket(event, ticket)}>
                    <label>
                      Status
                      <select name="status" defaultValue={ticket.status}>
                        <option value="Open">Open</option>
                        <option value="In Progress">In progress</option>
                        <option value="Resolved">Resolved</option>
                      </select>
                    </label>
                    <label>
                      Reply to customer
                      <textarea name="staff_response" maxLength="4000" rows="3" defaultValue={ticket.staff_response || ''} />
                    </label>
                    <button type="submit" className="button primary" disabled={updatingTicket === ticket.ticket_id}>
                      {updatingTicket === ticket.ticket_id ? 'Saving…' : 'Save update'}
                    </button>
                  </form>
                )}
              </article>
            ))}
          </div>
        )}
        {data.total > pageSize && <Pagination page={data.page} total={data.total} onPageChange={setPage} label="Support ticket pages" />}
      </section>
    </div>
  );
}

export function StockInPage({ api, notify, openForm }) {
  const [refresh, setRefresh] = useRefresh();
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [supplierFilter, setSupplierFilter] = useState('');
  const { data, loading, retry } = useResource(
    async () => {
      const params = new URLSearchParams();
      if (supplierFilter) params.set('supplier_id', supplierFilter);
      const queryString = params.toString();
      const [rows, suppliers] = await Promise.all([
        api(`/stock-in${queryString ? `?${queryString}` : ''}`),
        api('/suppliers')
      ]);
      return { rows, suppliers };
    },
    [api, refresh, supplierFilter],
    notify
  );

  if (loading) return <Loading />;
  if (!data) return <LoadFailure onRetry={retry} />;
  function addStockIn() {
    if (!selectedProduct) {
      notify('Choose a product before recording stock-in.', true);
      return;
    }
    openForm('Record stock-in', [
      { name: 'product_id', label: 'Product', type: 'select', required: true, value: selectedProduct.id, options: [[selectedProduct.id, `${selectedProduct.sku} · ${selectedProduct.name}`]] },
      { name: 'supplier_id', label: 'Supplier', type: 'select', value: selectedProduct.supplier_id || '', options: [['', 'No supplier'], ...data.suppliers.map((supplier) => [supplier.id, supplier.name])] },
      { name: 'quantity', label: 'Quantity received', type: 'number', min: '1', required: true },
      { name: 'cost_per_unit', label: 'Cost per unit (PHP)', type: 'number', min: '0', step: '0.01', required: true },
      { name: 'date_received', label: 'Date received (leave blank for now)', type: 'datetime-local', full: true },
      { name: 'notes', label: 'Notes', type: 'textarea', full: true }
    ], async (values) => {
      const parsed = parseForm(stockInInputSchema, values);
      await api('/stock-in', { method: 'POST', body: JSON.stringify(parsed) });
      setSelectedProduct((current) => current
        ? { ...current, stock_quantity: Number(current.stock_quantity || 0) + Number(parsed.quantity) }
        : current);
      notify('Stock-in recorded and inventory updated.');
      setRefresh((value) => value + 1);
    });
  }

  return (
    <>
      <ProductPicker api={api} notify={notify} value={selectedProduct} onChange={setSelectedProduct} refreshKey={refresh} />
      <PageAction className="stock-in-actions">
        <button type="button" className="button primary" onClick={addStockIn}>＋ Record stock-in</button>
        <select aria-label="Filter deliveries by supplier" value={supplierFilter} onChange={(event) => setSupplierFilter(event.target.value)}>
          <option value="">All suppliers</option>
          {data.suppliers.map((supplier) => <option value={supplier.id} key={supplier.id}>{supplier.name}</option>)}
        </select>
      </PageAction>
      <Table
        headers={['Date', 'Product', 'Supplier', 'Quantity', 'Cost / unit', 'Total cost', 'Recorded by', 'Notes']}
        rows={data.rows.map((row) => (
          <tr key={row.id}>
            <td>{dateTime(row.received_at)}</td>
            <td><strong>{row.product_name}</strong><small className="muted"> {row.sku}</small></td>
            <td>{row.supplier_name || '—'}</td>
            <td>{row.quantity}</td>
            <td>{money(row.cost_per_unit)}</td>
            <td>{money(Number(row.quantity) * Number(row.cost_per_unit))}</td>
            <td>{row.staff_name}</td>
            <td>{row.notes || '—'}</td>
          </tr>
        ))}
        empty="No deliveries recorded yet."
      />
    </>
  );
}

export function StockMovementsPage({ api, notify, openForm }) {
  const [refresh, setRefresh] = useRefresh();
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [movementType, setMovementType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const { data, loading, retry } = useResource(
    () => {
      if (from && to && from > to) {
        return Promise.reject(new Error('The start date must be on or before the end date.'));
      }
      const params = new URLSearchParams({
        page: String(page),
        page_size: String(pageSize)
      });
      if (movementType) params.set('movement_type', movementType);
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      return api(`/stock-movements?${params}`);
    },
    [api, refresh, page, movementType, from, to],
    notify
  );

  function openAdjustment() {
    if (!selectedProduct) {
      notify('Choose a product before recording a stock adjustment.', true);
      return;
    }
    openForm(`Adjust stock — ${selectedProduct.name}`, [
      {
        name: 'quantity_delta',
        label: `Quantity change (current stock: ${selectedProduct.stock_quantity}; use negative to deduct)`,
        type: 'number',
        step: '1',
        required: true
      },
      { name: 'reason', label: 'Reason for adjustment', type: 'textarea', full: true, required: true }
    ], async (values) => {
      const payload = parseForm(stockAdjustmentInputSchema, {
        product_id: selectedProduct.id,
        quantity_delta: values.quantity_delta,
        reason: values.reason
      });
      const result = await api('/stock-movements/adjust', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      setSelectedProduct((current) => current ? { ...current, stock_quantity: result.new_stock } : current);
      notify(`Stock updated from ${result.previous_stock} to ${result.new_stock}.`);
      setRefresh((value) => value + 1);
    });
  }

  return (
    <>
      <section className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-heading">
          <div>
            <h2>Manual stock adjustment</h2>
            <p>Reconcile physical bin counts, damaged fasteners, or shrinkage with a tracked reason.</p>
          </div>
          <button type="button" className="button primary" onClick={openAdjustment}>± Adjust stock</button>
        </div>
        <ProductPicker api={api} notify={notify} value={selectedProduct} onChange={setSelectedProduct} refreshKey={refresh} />
      </section>

      <div className="toolbar">
        <select aria-label="Filter by movement type" value={movementType} onChange={(event) => { setMovementType(event.target.value); setPage(1); }}>
          <option value="">All movement types</option>
          <option value="Stock-in">Stock-in</option>
          <option value="Sale">Sale</option>
          <option value="Order Cancelled">Order Cancelled</option>
          <option value="Adjustment">Adjustment</option>
          <option value="Order Adjustment">Order Adjustment</option>
          <option value="Order Reversal">Order Reversal</option>
        </select>
        <label>From <input type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1); }} /></label>
        <label>To <input type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1); }} /></label>
        <button
          type="button"
          className="button secondary"
          disabled={!data?.items?.length}
          onClick={() => downloadCsv(
            `stock-movements-page-${data.page}.csv`,
            ['Date', 'SKU', 'Product', 'Type', 'Delta', 'Before', 'After', 'Reference', 'User', 'Reason'],
            data.items.map((row) => [
              row.created_at,
              row.product_sku,
              row.product_name,
              row.movement_type,
              row.quantity_delta,
              row.previous_stock,
              row.new_stock,
              row.reference_type ? `${row.reference_type}${row.reference_id ? ` #${row.reference_id}` : ''}` : '',
              row.actor_name,
              row.reason || ''
            ])
          )}
        >
          Export CSV
        </button>
      </div>

      {loading && <Loading />}
      {!loading && !data && <LoadFailure onRetry={retry} />}
      {!loading && data && (
        <>
          <Table
            headers={['Date', 'Product', 'Type', 'Change', 'Before → After', 'Reference', 'User', 'Reason']}
            rows={data.items.map((row) => {
              const delta = Number(row.quantity_delta);
              return (
                <tr key={row.movement_id}>
                  <td>{dateTime(row.created_at)}</td>
                  <td><strong>{row.product_name}</strong><small className="muted"> {row.product_sku}</small></td>
                  <td><Badge status={row.movement_type} /></td>
                  <td>
                    <span className={delta > 0 ? 'delta-positive' : 'delta-negative'}>
                      {delta > 0 ? `+${delta}` : delta}
                    </span>
                  </td>
                  <td>{row.previous_stock} → <strong>{row.new_stock}</strong></td>
                  <td>{row.reference_type ? `${row.reference_type}${row.reference_id ? ` #${row.reference_id}` : ''}` : '—'}</td>
                  <td>{row.actor_name}</td>
                  <td>{row.reason || '—'}</td>
                </tr>
              );
            })}
            empty="No stock movements recorded yet."
          />
          <Pagination page={data.page} total={data.total} onPageChange={setPage} label="Stock movement pages" />
        </>
      )}
    </>
  );
}

export function CategoriesPage({ api, notify, openForm }) {
  const [refresh, setRefresh] = useRefresh();
  const { data: categories, loading, retry } = useResource(
    () => api('/categories'),
    [api, refresh],
    notify
  );

  if (loading) return <Loading />;
  if (!categories) return <LoadFailure onRetry={retry} />;

  async function deleteCategory(category) {
    if (!confirm(`Delete "${category.name}"? Categories used by products cannot be deleted.`)) return;
    try {
      await api(`/categories/${category.id}`, { method: 'DELETE' });
      notify('Category deleted.');
      setRefresh((value) => value + 1);
    } catch (error) {
      notify(error.message, true);
    }
  }

  return (
    <>
      <PageAction>
        <button type="button" className="button primary" onClick={() => openForm('Add category', [
          { name: 'name', label: 'Category name', required: true },
          { name: 'description', label: 'Description', type: 'textarea', full: true }
        ], async (values) => {
          await api('/categories', { method: 'POST', body: JSON.stringify(values) });
          notify('Category added.');
          setRefresh((value) => value + 1);
        })}>＋ Add category</button>
      </PageAction>
      <Table
        headers={['Category', 'Description', 'Products', 'Actions']}
        rows={categories.map((category) => (
          <tr key={category.id}>
            <td><strong>{category.name}</strong></td>
            <td>{category.description || '—'}</td>
            <td>{category.product_count || '—'}</td>
            <td><div className="table-actions">
              <button type="button" className="button secondary" onClick={() => openForm('Edit category', [
                { name: 'name', label: 'Category name', required: true, value: category.name },
                { name: 'description', label: 'Description', type: 'textarea', full: true, value: category.description }
              ], async (values) => {
                await api(`/categories/${category.id}`, { method: 'PUT', body: JSON.stringify(values) });
                notify('Category updated.');
                setRefresh((value) => value + 1);
              })}>Edit</button>
              <button type="button" className="button danger" onClick={() => deleteCategory(category)}>Delete</button>
            </div></td>
          </tr>
        ))}
        empty="No categories added."
      />
    </>
  );
}

function contactFields(record = {}, includeAddress = false, includeContactPerson = false) {
  return [
    { name: 'name', label: 'Name', required: true, value: record.name },
    ...(includeContactPerson ? [{ name: 'contact_person', label: 'Contact person', value: record.contact_person }] : []),
    { name: 'phone', label: 'Phone', value: record.phone },
    { name: 'email', label: 'Email', type: 'email', value: record.email },
    ...(includeAddress ? [{ name: 'address', label: 'Address', type: 'textarea', full: true, value: record.address }] : [])
  ];
}

export function SuppliersPage({ api, user, notify, openForm }) {
  const [refresh, setRefresh] = useRefresh();
  const { data: suppliers, loading, retry } = useResource(() => api('/suppliers'), [api, refresh], notify);

  if (loading) return <Loading />;
  if (!suppliers) return <LoadFailure onRetry={retry} />;
  const isAdmin = user.role === 'Admin';
  const canManage = isAdmin || user.role === 'Staff';

  function addSupplier() {
    openForm('Add supplier', contactFields({ address: '' }, true, true), async (values) => {
      await api('/suppliers', { method: 'POST', body: JSON.stringify(values) });
      notify('Supplier added.');
      setRefresh((value) => value + 1);
    });
  }

  async function deleteSupplier(id) {
    if (!confirm('Delete this supplier? Linked products and deliveries will keep working without a supplier.')) return;
    try {
      await api(`/suppliers/${id}`, { method: 'DELETE' });
      notify('Supplier deleted.');
      setRefresh((value) => value + 1);
    } catch (error) {
      notify(error.message, true);
    }
  }

  return (
    <>
      {canManage && <PageAction><button type="button" className="button primary" onClick={addSupplier}>＋ Add supplier</button></PageAction>}
      <Table
        headers={['Supplier', 'Contact person', 'Phone', 'Email', 'Address', ...(canManage ? ['Actions'] : [])]}
        rows={suppliers.map((supplier) => (
          <tr key={supplier.id}>
            <td><strong>{supplier.name}</strong></td>
            <td>{supplier.contact_person || '—'}</td>
            <td>{supplier.phone || '—'}</td>
            <td>{supplier.email || '—'}</td>
            <td>{supplier.address || '—'}</td>
            {canManage && <td><div className="table-actions">
              <button type="button" className="button secondary" onClick={() => openForm('Edit supplier', contactFields(supplier, true, true), async (values) => {
                await api(`/suppliers/${supplier.id}`, { method: 'PUT', body: JSON.stringify(values) });
                notify('Supplier updated.');
                setRefresh((value) => value + 1);
              })}>Edit</button>
              {isAdmin && <button type="button" className="button danger" onClick={() => deleteSupplier(supplier.id)}>Delete</button>}
            </div></td>}
          </tr>
        ))}
        empty="No suppliers added."
      />
    </>
  );
}

export function CustomersPage({ api, user, notify, openForm }) {
  const [refresh, setRefresh] = useRefresh();
  const { data: customers, loading, retry } = useResource(() => api('/customers'), [api, refresh], notify);

  if (loading) return <Loading />;
  if (!customers) return <LoadFailure onRetry={retry} />;
  const isAdmin = user.role === 'Admin';

  async function deleteCustomer(id) {
    if (!confirm('Delete this customer record?')) return;
    try {
      await api(`/customers/${id}`, { method: 'DELETE' });
      notify('Customer deleted.');
      setRefresh((value) => value + 1);
    } catch (error) {
      notify(error.message, true);
    }
  }

  return (
    <>
      <PageAction><button type="button" className="button primary" onClick={() => openForm('Add customer', contactFields({}, true), async (values) => {
        await api('/customers', { method: 'POST', body: JSON.stringify(values) });
        notify('Customer added.');
        setRefresh((value) => value + 1);
      })}>＋ Add customer</button></PageAction>
      <Table
        headers={['Customer', 'Phone', 'Email', 'Address', 'Added', 'Actions']}
        rows={customers.map((customer) => (
          <tr key={customer.id}>
            <td><strong>{customer.name}</strong></td>
            <td>{customer.phone || '—'}</td>
            <td>{customer.email || '—'}</td>
            <td>{customer.address || '—'}</td>
            <td>{dateTime(customer.created_at)}</td>
            <td><div className="table-actions">
              <button type="button" className="button secondary" onClick={() => openForm('Edit customer', contactFields(customer, true), async (values) => {
                await api(`/customers/${customer.id}`, { method: 'PUT', body: JSON.stringify(values) });
                notify('Customer updated.');
                setRefresh((value) => value + 1);
              })}>Edit</button>
              {isAdmin && <button type="button" className="button danger" onClick={() => deleteCustomer(customer.id)}>Delete</button>}
            </div></td>
          </tr>
        ))}
        empty="No customers added."
      />
    </>
  );
}

export function ReportsPage({ api, notify }) {
  const { data: initialData, loading, retry } = useResource(
    async () => {
      const [lowStock, suppliers] = await Promise.all([
        api('/reports/low-stock'),
        api('/suppliers')
      ]);
      return { lowStock, suppliers };
    },
    [api],
    notify
  );
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [orderStatus, setOrderStatus] = useState('');
  const [salesPeriod, setSalesPeriod] = useState('daily');
  const [report, setReport] = useState(null);
  const [ordersReport, setOrdersReport] = useState(null);
  const [procurementReport, setProcurementReport] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);

  async function runReport(event, orderPage = 1) {
    event?.preventDefault();
    if (from && to && from > to) {
      notify('The start date must be on or before the end date.', true);
      return;
    }
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    setReportLoading(true);
    try {
      const ordersParams = new URLSearchParams(params);
      ordersParams.set('page', String(orderPage));
      ordersParams.set('page_size', String(pageSize));
      if (orderStatus) ordersParams.set('status', orderStatus);

      const procurementParams = new URLSearchParams(params);
      if (supplierId) procurementParams.set('supplier_id', supplierId);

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
  }

  useEffect(() => { runReport(); }, [api]);

  if (loading) return <Loading />;
  if (!initialData) return <LoadFailure onRetry={retry} />;
  const { lowStock, suppliers } = initialData;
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

  return (
    <div className="printable-report">
      <section className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-heading">
          <div><h2>Sales report</h2><p>Completed sales by day, week, or month and best-selling products</p></div>
          <div className="report-actions">
            <button type="button" className="button secondary" disabled={!report || reportLoading} onClick={() => printView('printing-report')}>Print reports</button>
            <button type="button" className="button secondary" onClick={() => downloadCsv(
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
            )} disabled={!report || reportLoading}>Export {salesPeriod} sales</button>
            <button type="button" className="button secondary" disabled={!report || reportLoading} onClick={() => downloadCsv(
              `best-sellers${from ? `-${from}` : ''}${to ? `-to-${to}` : ''}.csv`,
              ['Product', 'Units sold', 'Sales'],
              report.top_sellers.map((product) => [product.name, product.quantity_sold, product.sales_total])
            )}>Export best sellers</button>
            <button type="button" className="button secondary" onClick={() => downloadCsv(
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
            )} disabled={!ordersReport || reportLoading}>Export orders page</button>
          </div>
        </div>
        <p className="print-report-range">
          Date range: {from || 'All dates'} to {to || 'All dates'}
        </p>
        <form className="toolbar" onSubmit={runReport}>
          <label>From <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
          <label>To <input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
          <label>Order status
            <select value={orderStatus} onChange={(event) => setOrderStatus(event.target.value)}>
              <option value="">All statuses</option>
              <option value="Completed">Completed</option>
              <option value="Pending">Pending</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </label>
          <label>Supplier (procurement)
            <select value={supplierId} onChange={(event) => setSupplierId(event.target.value)}>
              <option value="">All suppliers</option>
              {suppliers.map((supplier) => <option value={supplier.id} key={supplier.id}>{supplier.name}</option>)}
            </select>
          </label>
          <button type="submit" className="button primary" disabled={reportLoading}>{reportLoading ? 'Running…' : 'Run report'}</button>
        </form>
        {reportLoading && !report && <Loading label="Loading report…" />}
        {report && (
          <>
            <div className="report-summary-strip">
              <div><small>Completed orders</small><strong>{salesSummary.order_count}</strong></div>
              <div><small>Gross subtotal</small><strong>{money(salesSummary.subtotal_total)}</strong></div>
              <div><small>Discounts</small><strong>{money(salesSummary.discount_total)}</strong></div>
              <div><small>Taxes collected</small><strong>{money(salesSummary.tax_total)}</strong></div>
              <div><small>Net sales</small><strong>{money(salesSummary.sales_total)}</strong></div>
            </div>
            <div className="period-tabs" role="tablist" aria-label="Sales report period">
              {['daily', 'weekly', 'monthly'].map((period) => (
                <button
                  key={period}
                  type="button"
                  role="tab"
                  aria-selected={salesPeriod === period}
                  className={`button ${salesPeriod === period ? 'primary' : 'secondary'}`}
                  onClick={() => setSalesPeriod(period)}
                >
                  {period.charAt(0).toUpperCase() + period.slice(1)}
                </button>
              ))}
            </div>
            <div className="report-grid">
              <Table
                headers={[periodMeta.label, 'Orders', 'Discount', 'Tax', 'Sales']}
                rows={periodMeta.rows.map((row) => (
                  <tr key={row[periodMeta.key]}>
                    <td>{row[periodMeta.key]}</td>
                    <td>{row.order_count}</td>
                    <td>{money(row.discount_total ?? 0)}</td>
                    <td>{money(row.tax_total ?? 0)}</td>
                    <td><strong>{money(row.sales_total)}</strong></td>
                  </tr>
                ))}
                empty="No sales in this date range."
              />
              <Table
                headers={['Best sellers', 'Units', 'Sales']}
                rows={report.top_sellers.map((product) => <tr key={product.id || product.name}><td><strong>{product.name}</strong></td><td>{product.quantity_sold}</td><td>{money(product.sales_total)}</td></tr>)}
                empty="No products sold in this date range."
              />
            </div>
          </>
        )}
        {ordersReport && (
          <>
            <h3>Orders</h3>
            <Table
              headers={['Order', 'Date', 'Customer', 'Created by', 'Status', 'Payment', 'Total']}
              rows={ordersReport.items.map((order) => (
                <tr key={order.id}>
                  <td>#{order.id}</td>
                  <td>{dateTime(order.created_at)}</td>
                  <td>{order.customer_name}</td>
                  <td>{order.staff_name}</td>
                  <td><Badge status={order.status} /></td>
                  <td>{order.payment_method || '—'}</td>
                  <td>{money(order.total_amount)}</td>
                </tr>
              ))}
              empty="No orders in this date range."
            />
            <Pagination
              page={ordersReport.page}
              total={ordersReport.total}
              onPageChange={(nextPage) => runReport(undefined, nextPage)}
              label="Report order pages"
            />
          </>
        )}
      </section>

      <section className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-heading">
          <div><h2>Procurement &amp; supplier history</h2><p>Stock-in deliveries and purchase spending by supplier</p></div>
          <div className="report-actions">
            <button
              type="button"
              className="button secondary"
              disabled={!procurementReport || reportLoading}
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
              Export supplier summary
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={!procurementReport || reportLoading}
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
              Export deliveries
            </button>
          </div>
        </div>
        {procurementReport && (
          <>
            <div className="report-summary-strip">
              <div><small>Deliveries</small><strong>{procurementSummary.delivery_count}</strong></div>
              <div><small>Units received</small><strong>{Number(procurementSummary.total_units || 0).toLocaleString('en-PH')}</strong></div>
              <div><small>Total procurement cost</small><strong>{money(procurementSummary.total_cost)}</strong></div>
            </div>
            <div className="report-grid" style={{ marginBottom: 16 }}>
              <Table
                headers={['Supplier', 'Deliveries', 'Units', 'Total cost', 'Last delivery']}
                rows={procurementReport.by_supplier.map((row) => (
                  <tr key={row.supplier_id || row.supplier_name}>
                    <td><strong>{row.supplier_name}</strong></td>
                    <td>{row.delivery_count}</td>
                    <td>{row.total_units}</td>
                    <td><strong>{money(row.total_cost)}</strong></td>
                    <td>{dateTime(row.last_received_at)}</td>
                  </tr>
                ))}
                empty="No supplier deliveries in this date range."
              />
              <Table
                headers={['Date', 'Product', 'Supplier', 'Qty', 'Total cost']}
                rows={procurementReport.deliveries.slice(0, 25).map((row) => (
                  <tr key={row.id}>
                    <td>{dateTime(row.received_at)}</td>
                    <td><strong>{row.product_name}</strong><small className="muted"> {row.sku}</small></td>
                    <td>{row.supplier_name}</td>
                    <td>{row.quantity}</td>
                    <td>{money(row.total_cost)}</td>
                  </tr>
                ))}
                empty="No deliveries recorded in this date range."
              />
            </div>
          </>
        )}
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div><h2>Low-stock products</h2><p>Active products whose quantity is at or below reorder level</p></div>
          <button type="button" className="button secondary" onClick={() => downloadCsv(
            'low-stock-products.csv',
            ['SKU', 'Product', 'Category', 'In stock', 'Reorder at'],
            lowStock.map((product) => [product.sku, product.name, product.category_name, product.stock_quantity, product.reorder_level])
          )}>Export low stock</button>
        </div>
        <Table
          headers={['Stock Keeping Unit', 'Product', 'Category', 'In stock', 'Reorder at']}
          rows={lowStock.map((product) => (
            <tr key={product.id}>
              <td><strong>{product.sku}</strong></td><td>{product.name}</td><td>{product.category_name}</td>
              <td><span className="stock-number">{product.stock_quantity}</span></td><td>{product.reorder_level}</td>
            </tr>
          ))}
          empty="No products need restocking."
        />
      </section>
    </div>
  );
}

export function UsersPage({ api, user, notify, openForm }) {
  const [refresh, setRefresh] = useRefresh();
  const { data: users, loading, retry } = useResource(() => api('/users'), [api, refresh], notify);

  if (loading) return <Loading />;
  if (!users) return <LoadFailure onRetry={retry} />;
  function userFields(record = null) {
    const roleOptions = record?.role === 'Customer'
      ? [['Customer', 'Customer'], ['Staff', 'Staff'], ['Admin', 'Admin']]
      : [['Staff', 'Staff'], ['Admin', 'Admin']];
    return [
      { name: 'name', label: 'Full name', required: true, value: record?.name },
      { name: 'username', label: 'Username', required: true, value: record?.username },
      { name: 'password', label: record ? 'New password (leave blank to keep current)' : 'Temporary password (12+ characters)', type: 'password', required: !record, minlength: '12' },
      { name: 'role', label: 'Role', type: 'select', required: true, value: record?.role || 'Staff', options: roleOptions },
      ...(record ? [{ name: 'active', label: 'Account status', type: 'select', value: record.active ? 'true' : 'false', options: [['true', 'Active'], ['false', 'Inactive']] }] : [])
    ];
  }

  function addUser() {
    openForm('Add user', userFields(), async (values) => {
      await api('/users', { method: 'POST', body: JSON.stringify(values) });
      notify('User created.');
      setRefresh((value) => value + 1);
    });
  }

  async function deleteUser(id) {
    if (!confirm('Delete this account? Accounts with sales history cannot be deleted.')) return;
    try {
      await api(`/users/${id}`, { method: 'DELETE' });
      notify('User deleted.');
      setRefresh((value) => value + 1);
    } catch (error) {
      notify(error.message, true);
    }
  }

  return (
    <>
      <PageAction><button type="button" className="button primary" onClick={addUser}>＋ Add user</button></PageAction>
      <Table
        headers={['User', 'Username', 'Role', 'Status', 'Created', 'Actions']}
        rows={users.map((record) => (
          <tr key={record.id}>
            <td><strong>{record.name}</strong></td><td>{record.username}</td><td>{record.role}</td>
            <td><Badge status={record.active ? 'Active' : 'Inactive'} /></td><td>{dateTime(record.created_at)}</td>
            <td><div className="table-actions">
              <button type="button" className="button secondary" onClick={() => openForm('Edit user', userFields(record), async (values) => {
                values.active = values.active === 'true';
                await api(`/users/${record.id}`, { method: 'PUT', body: JSON.stringify(values) });
                notify('User updated.');
                setRefresh((value) => value + 1);
              })}>Edit</button>
              <button type="button" className="button danger" disabled={Number(record.id) === Number(user.id)} onClick={() => deleteUser(record.id)}>Delete</button>
            </div></td>
          </tr>
        ))}
        empty="No user accounts found."
      />
    </>
  );
}
