import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { orderInputSchema } from '../../shared/schemas.js';

const SHOP_PAGE_SIZE = 18;
const BULK_QTY_PRESETS = [1, 5, 10, 25, 50];

function parseForm(schema, values) {
  const result = schema.safeParse(values);
  if (!result.success) {
    throw new Error(result.error.issues.map((issue) => issue.message).join(' '));
  }
  return result.data;
}

function money(value) {
  return new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(Number(value || 0));
}

function cleanSpec(value) {
  if (!value) return null;
  const text = String(value).trim();
  if (!text || text.toLowerCase() === 'unspecified' || text === '—') return null;
  return text;
}

function cartStorageKey(userId) {
  return `mati_bolts_cart_${userId || 'guest'}`;
}

function readSavedCart(userId) {
  try {
    const raw = localStorage.getItem(cartStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && item.id && Number.isInteger(item.quantity) && item.quantity > 0);
  } catch {
    return [];
  }
}

function HardwareGlyph({ categoryName }) {
  const lower = String(categoryName || '').toLowerCase();
  if (lower.includes('nut')) {
    return (
      <svg viewBox="0 0 36 36" width="26" height="26" fill="none" aria-hidden="true">
        <path d="M18 4L30 11V25L18 32L6 25V11L18 4Z" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
        <circle cx="18" cy="18" r="5.5" stroke="currentColor" strokeWidth="2.2" />
      </svg>
    );
  }
  if (lower.includes('washer')) {
    return (
      <svg viewBox="0 0 36 36" width="26" height="26" fill="none" aria-hidden="true">
        <circle cx="18" cy="18" r="12" stroke="currentColor" strokeWidth="2.2" />
        <circle cx="18" cy="18" r="5" stroke="currentColor" strokeWidth="2.2" />
      </svg>
    );
  }
  if (lower.includes('screw')) {
    return (
      <svg viewBox="0 0 36 36" width="26" height="26" fill="none" aria-hidden="true">
        <path d="M10 9H26L22 14H14L10 9Z" stroke="currentColor" strokeWidth="2.1" strokeLinejoin="round" />
        <path d="M15 14V27L18 31L21 27V14" stroke="currentColor" strokeWidth="2.1" strokeLinejoin="round" />
        <path d="M14.5 18.5L21.5 17M14.5 22.5L21.5 21M15 26L21 24.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 36 36" width="26" height="26" fill="none" aria-hidden="true">
      <rect x="9" y="6" width="18" height="7" rx="2" stroke="currentColor" strokeWidth="2.1" />
      <path d="M14 13V28.5C14 29.3 14.7 30 15.5 30H20.5C21.3 30 22 29.3 22 28.5V13" stroke="currentColor" strokeWidth="2.1" />
      <path d="M14 17.5H22M14 21.5H22M14 25.5H22" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

function categoryTone(categoryName) {
  const lower = String(categoryName || '').toLowerCase();
  if (lower.includes('nut')) return 'tone-teal';
  if (lower.includes('washer')) return 'tone-amber';
  if (lower.includes('screw')) return 'tone-green';
  return 'tone-navy';
}

export function CustomerShopPage({ api, user, notify, setPage }) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [sortBy, setSortBy] = useState('default');
  const [catalogPage, setCatalogPage] = useState(1);

  const [categories, setCategories] = useState([]);
  const [productPage, setProductPage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  const [cart, setCart] = useState(() => readSavedCart(user?.id));
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [submitting, setSubmitting] = useState(false);
  const [profileActionNeeded, setProfileActionNeeded] = useState(false);
  const [quickViewProduct, setQuickViewProduct] = useState(null);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const cartPanelRef = useRef(null);

  // Persist cart per customer account so switching tabs never loses selections.
  useEffect(() => {
    try {
      localStorage.setItem(cartStorageKey(user?.id), JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors.
    }
  }, [cart, user?.id]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim());
      setCatalogPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  // Load categories once for filter pills.
  useEffect(() => {
    let active = true;
    api('/categories')
      .then((rows) => {
        if (active && Array.isArray(rows)) setCategories(rows);
      })
      .catch(() => {
        // Categories filter is non-blocking; shop still loads cleanly.
      });
    return () => { active = false; };
  }, [api]);

  const loadProducts = useCallback(async () => {
    setFetching(true);
    setLoadError(false);
    try {
      const params = new URLSearchParams({
        page: String(catalogPage),
        page_size: String(SHOP_PAGE_SIZE),
        q: debouncedQuery
      });
      if (categoryId) params.set('category_id', String(categoryId));
      const result = await api(`/products?${params}`);
      setProductPage(result);
    } catch (error) {
      setLoadError(true);
      notify(error.message, true);
    } finally {
      setLoading(false);
      setFetching(false);
    }
  }, [api, catalogPage, debouncedQuery, categoryId, notify]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts, retryTick]);

  const sortedItems = useMemo(() => {
    const items = [...(productPage?.items || [])];
    if (sortBy === 'price-asc') items.sort((a, b) => Number(a.price) - Number(b.price));
    else if (sortBy === 'price-desc') items.sort((a, b) => Number(b.price) - Number(a.price));
    else if (sortBy === 'name-asc') items.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return items;
  }, [productPage?.items, sortBy]);

  const cartById = useMemo(() => {
    const map = new Map();
    for (const item of cart) map.set(String(item.id), item);
    return map;
  }, [cart]);

  const totalUnits = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );
  const totalAmount = useMemo(
    () => cart.reduce((sum, item) => sum + Number(item.price) * item.quantity, 0),
    [cart]
  );

  function addToCart(product, qtyToAdd = 1) {
    const increment = Math.max(1, Math.floor(Number(qtyToAdd) || 1));
    setCart((items) => {
      const existing = items.find((item) => item.id === product.id);
      if (existing) {
        return items.map((item) => item.id === product.id
          ? { ...item, quantity: item.quantity + increment }
          : item);
      }
      return [...items, {
        id: product.id,
        sku: product.sku,
        name: product.name,
        size: product.size,
        material: product.material,
        category_name: product.category_name,
        price: product.price,
        quantity: increment
      }];
    });
    if (increment > 1) {
      notify(`Added ${increment} × ${product.name} to cart.`);
    }
  }

  function updateQuantity(productId, nextQty) {
    const qty = Number(nextQty);
    if (!Number.isInteger(qty) || qty < 1) {
      setCart((items) => items.filter((item) => item.id !== productId));
      return;
    }
    setCart((items) => items.map((item) => item.id === productId ? { ...item, quantity: qty } : item));
  }

  function removeFromCart(productId) {
    setCart((items) => items.filter((item) => item.id !== productId));
  }

  function clearFilters() {
    setQuery('');
    setDebouncedQuery('');
    setCategoryId('');
    setSortBy('default');
    setCatalogPage(1);
  }

  async function placeOrder() {
    if (!cart.length) {
      notify('Add at least one product to your cart.', true);
      return;
    }
    setSubmitting(true);
    setProfileActionNeeded(false);
    try {
      const order = await api('/orders', {
        method: 'POST',
        body: JSON.stringify(parseForm(orderInputSchema, {
          payment_method: paymentMethod,
          items: cart.map((item) => ({ product_id: item.id, quantity: item.quantity }))
        }))
      });
      setCart([]);
      setMobileCartOpen(false);
      notify(`Order #${order.id} placed! Staff will process it shortly.`);
      setPage('orders');
    } catch (error) {
      if (/contact|phone|email|address|profile/i.test(error.message)) {
        setProfileActionNeeded(true);
      }
      notify(error.message, true);
    } finally {
      setSubmitting(false);
    }
  }

  const pageCount = Math.max(1, Math.ceil((productPage?.total || 0) / SHOP_PAGE_SIZE));
  const activeCategoryName = categories.find((cat) => String(cat.id) === String(categoryId))?.name;
  const hasFilters = Boolean(debouncedQuery || categoryId || sortBy !== 'default');

  return (
    <div className="shop-page">
      <section className="panel shop-hero">
        <div className="shop-hero-top">
          <div>
            <p className="shop-kicker">MATI BOLTS CENTER CATALOG</p>
            <h2>Fasteners, bolts &amp; hardware ready for order</h2>
            <p className="shop-hero-sub">
              Browse in-stock hardware by size, material, or category. Add items to your order cart and our team will prepare them for pickup or dispatch.
            </p>
          </div>
          <div className="shop-hero-stats">
            <div>
              <strong>{productPage ? productPage.total : '—'}</strong>
              <small>Available items</small>
            </div>
            <div>
              <strong>{totalUnits}</strong>
              <small>In your cart</small>
            </div>
          </div>
        </div>

        <div className="shop-search-row">
          <div className="shop-search-box">
            <span className="shop-search-icon" aria-hidden="true">⌕</span>
            <input
              type="search"
              placeholder="Search by product name, SKU, size (e.g. M8), or material…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Search hardware catalog"
            />
            {query && (
              <button
                type="button"
                className="shop-search-clear"
                aria-label="Clear search"
                onClick={() => { setQuery(''); setDebouncedQuery(''); setCatalogPage(1); }}
              >
                ×
              </button>
            )}
          </div>

          <label className="shop-sort-control">
            <span>Sort</span>
            <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
              <option value="default">Featured</option>
              <option value="price-asc">Price: Low to High</option>
              <option value="price-desc">Price: High to Low</option>
              <option value="name-asc">Name: A to Z</option>
            </select>
          </label>
        </div>

        {categories.length > 0 && (
          <div className="shop-category-strip" role="tablist" aria-label="Filter by category">
            <button
              type="button"
              role="tab"
              aria-selected={categoryId === ''}
              className={`shop-cat-pill${categoryId === '' ? ' active' : ''}`}
              onClick={() => { setCategoryId(''); setCatalogPage(1); }}
            >
              All hardware
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={String(categoryId) === String(cat.id)}
                className={`shop-cat-pill${String(categoryId) === String(cat.id) ? ' active' : ''}`}
                onClick={() => { setCategoryId(String(cat.id)); setCatalogPage(1); }}
              >
                {cat.name}
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="shop-workspace">
        <div className="shop-catalog-column">
          <div className="shop-results-bar">
            <p className="shop-results-summary">
              {fetching && !productPage
                ? 'Loading catalog…'
                : productPage
                  ? (productPage.total === 0
                    ? 'No matching products found'
                    : `Showing ${(productPage.page - 1) * SHOP_PAGE_SIZE + 1}–${Math.min(productPage.page * SHOP_PAGE_SIZE, productPage.total)} of ${productPage.total} available products`)
                  : ''}
              {activeCategoryName && <span className="shop-active-tag">Category: {activeCategoryName}</span>}
              {debouncedQuery && <span className="shop-active-tag">Search: “{debouncedQuery}”</span>}
            </p>
            {hasFilters && (
              <button type="button" className="shop-clear-link" onClick={clearFilters}>
                Clear filters
              </button>
            )}
          </div>

          {loadError && !productPage ? (
            <div className="load-failure" role="alert">
              <span className="load-failure-icon" aria-hidden="true">!</span>
              <h2>We couldn’t load the product catalog</h2>
              <p>Check that the server is running and try again.</p>
              <button type="button" className="button primary" onClick={() => setRetryTick((v) => v + 1)}>Try again</button>
            </div>
          ) : loading && !productPage ? (
            <div className="shop-product-grid" aria-busy="true" aria-label="Loading products">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="shop-card shop-card-skeleton" />
              ))}
            </div>
          ) : !sortedItems.length ? (
            <div className="panel shop-empty-catalog">
              <h3>No available products match your filter</h3>
              <p>Try a different search term or switch back to all hardware categories.</p>
              {hasFilters && (
                <button type="button" className="button primary" onClick={clearFilters}>
                  Show all products
                </button>
              )}
            </div>
          ) : (
            <>
              <div className={`shop-product-grid${fetching ? ' is-refreshing' : ''}`}>
                {sortedItems.map((product) => {
                  const cartItem = cartById.get(String(product.id));
                  const specs = [
                    cleanSpec(product.size) && { label: 'Size', value: cleanSpec(product.size) },
                    cleanSpec(product.material) && { label: 'Material', value: cleanSpec(product.material) },
                    cleanSpec(product.thread_type) && { label: 'Thread', value: cleanSpec(product.thread_type) },
                    cleanSpec(product.grade_type) && { label: 'Grade', value: cleanSpec(product.grade_type) }
                  ].filter(Boolean);
                  const tone = categoryTone(product.category_name);

                  return (
                    <article
                      key={product.id}
                      className={`shop-card${cartItem ? ' is-in-cart' : ''}`}
                    >
                      <div className={`shop-card-visual ${tone}`} onClick={() => setQuickViewProduct(product)}>
                        <div className="shop-card-visual-top">
                          <span className="shop-card-cat">{product.category_name || 'Hardware'}</span>
                          <span className="shop-stock-pill">● In stock</span>
                        </div>
                        <div className="shop-card-emblem">
                          <span className="shop-glyph-wrap">
                            <HardwareGlyph categoryName={product.category_name} />
                          </span>
                          {cleanSpec(product.size) && (
                            <span className="shop-size-callout">{cleanSpec(product.size)}</span>
                          )}
                        </div>
                      </div>

                      <div className="shop-card-body">
                        <div className="shop-card-sku-row">
                          <span className="shop-sku">{product.sku}</span>
                          <button
                            type="button"
                            className="shop-specs-trigger"
                            onClick={() => setQuickViewProduct(product)}
                          >
                            Quick view
                          </button>
                        </div>

                        <h3 className="shop-card-title" onClick={() => setQuickViewProduct(product)}>
                          {product.name}
                        </h3>

                        {product.description && (
                          <p className="shop-card-desc">{product.description}</p>
                        )}

                        {specs.length > 0 && (
                          <div className="shop-spec-chips">
                            {specs.slice(0, 4).map((spec) => (
                              <span key={spec.label} className="shop-spec-chip" title={`${spec.label}: ${spec.value}`}>
                                <small>{spec.label}</small> {spec.value}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="shop-card-footer">
                        <div className="shop-price-block">
                          <strong>{money(product.price)}</strong>
                          <small>per unit</small>
                        </div>

                        {cartItem ? (
                          <div className="shop-qty-stepper" aria-label={`Cart quantity for ${product.name}`}>
                            <button
                              type="button"
                              className="stepper-btn"
                              aria-label={`Decrease quantity of ${product.name}`}
                              onClick={() => updateQuantity(product.id, cartItem.quantity - 1)}
                            >
                              −
                            </button>
                            <input
                              type="number"
                              min="1"
                              value={cartItem.quantity}
                              aria-label={`Quantity for ${product.name}`}
                              onChange={(event) => {
                                const val = Number(event.target.value);
                                if (Number.isInteger(val) && val >= 1) updateQuantity(product.id, val);
                              }}
                            />
                            <button
                              type="button"
                              className="stepper-btn"
                              aria-label={`Increase quantity of ${product.name}`}
                              onClick={() => addToCart(product, 1)}
                            >
                              +
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="button primary shop-add-btn"
                            onClick={() => addToCart(product, 1)}
                          >
                            ＋ Add
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>

              {productPage && productPage.total > SHOP_PAGE_SIZE && (
                <div className="pagination" aria-label="Catalog pages">
                  <span>
                    Page {productPage.page} of {pageCount} ({productPage.total} products)
                  </span>
                  <div>
                    <button
                      type="button"
                      className="button secondary"
                      disabled={catalogPage <= 1}
                      onClick={() => setCatalogPage((p) => p - 1)}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="button secondary"
                      disabled={catalogPage >= pageCount}
                      onClick={() => setCatalogPage((p) => p + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <aside
          ref={cartPanelRef}
          className={`panel shop-cart-panel${mobileCartOpen ? ' is-open' : ''}`}
          aria-label="Your order cart"
        >
          <div className="shop-cart-header">
            <div>
              <h2>Order cart</h2>
              <p>{cart.length ? `${cart.length} product${cart.length === 1 ? '' : 's'} · ${totalUnits} unit${totalUnits === 1 ? '' : 's'}` : 'Ready when you are'}</p>
            </div>
            <div className="shop-cart-header-actions">
              {cart.length > 0 && (
                <button
                  type="button"
                  className="shop-clear-link"
                  onClick={() => setCart([])}
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                className="icon-button shop-cart-close-mobile"
                aria-label="Close cart"
                onClick={() => setMobileCartOpen(false)}
              >
                ×
              </button>
            </div>
          </div>

          {!cart.length ? (
            <div className="shop-cart-empty">
              <span className="shop-cart-empty-icon" aria-hidden="true">🛒</span>
              <strong>Your cart is empty</strong>
              <p>Click <b>＋ Add</b> on any product card or use <b>Quick view</b> to add bulk quantities.</p>
            </div>
          ) : (
            <>
              <div className="shop-cart-items">
                {cart.map((item) => (
                  <div className="shop-cart-row" key={item.id}>
                    <div className="shop-cart-row-top">
                      <div className="shop-cart-row-info">
                        <strong>{item.name}</strong>
                        <small>
                          {item.sku}{cleanSpec(item.size) ? ` · ${cleanSpec(item.size)}` : ''} · {money(item.price)} ea
                        </small>
                      </div>
                      <button
                        type="button"
                        className="icon-button shop-cart-remove"
                        aria-label={`Remove ${item.name}`}
                        onClick={() => removeFromCart(item.id)}
                      >
                        ×
                      </button>
                    </div>
                    <div className="shop-cart-row-bottom">
                      <div className="shop-qty-stepper compact">
                        <button
                          type="button"
                          className="stepper-btn"
                          aria-label={`Decrease ${item.name}`}
                          onClick={() => updateQuantity(item.id, item.quantity - 1)}
                        >
                          −
                        </button>
                        <input
                          type="number"
                          min="1"
                          value={item.quantity}
                          aria-label={`Quantity for ${item.name}`}
                          onChange={(event) => {
                            const val = Number(event.target.value);
                            if (Number.isInteger(val) && val >= 1) updateQuantity(item.id, val);
                          }}
                        />
                        <button
                          type="button"
                          className="stepper-btn"
                          aria-label={`Increase ${item.name}`}
                          onClick={() => updateQuantity(item.id, item.quantity + 1)}
                        >
                          +
                        </button>
                      </div>
                      <strong className="shop-cart-line-total">
                        {money(Number(item.price) * item.quantity)}
                      </strong>
                    </div>
                  </div>
                ))}
              </div>

              <div className="shop-checkout-box">
                <label className="shop-payment-label">
                  Preferred payment method
                  <select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}>
                    <option value="Cash">Cash</option>
                    <option value="GCash">GCash</option>
                    <option value="Bank transfer">Bank transfer</option>
                  </select>
                </label>

                <div className="shop-cart-totals">
                  <div>
                    <span>Items ({totalUnits})</span>
                    <span>{money(totalAmount)}</span>
                  </div>
                  <div className="shop-cart-grand-total">
                    <strong>Estimated total</strong>
                    <strong>{money(totalAmount)}</strong>
                  </div>
                </div>

                {profileActionNeeded && (
                  <div className="shop-profile-warning">
                    <span>Complete your phone, email, and address in your profile before placing an order.</span>
                    <button
                      type="button"
                      className="button secondary miro-card-btn"
                      onClick={() => setPage('profile')}
                    >
                      Open My Profile
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  className="button primary wide shop-checkout-btn"
                  disabled={submitting}
                  onClick={placeOrder}
                >
                  {submitting ? 'Placing order…' : `Place order · ${money(totalAmount)}`}
                </button>
                <p className="shop-checkout-note">
                  Orders are submitted as <b>Pending</b> and confirmed by Mati Bolts Center staff.
                </p>
              </div>
            </>
          )}
        </aside>
      </div>

      {cart.length > 0 && (
        <div className="shop-mobile-cart-bar">
          <div>
            <strong>{totalUnits} item{totalUnits === 1 ? '' : 's'} · {money(totalAmount)}</strong>
            <small>{cart.length} product{cart.length === 1 ? '' : 's'} ready for checkout</small>
          </div>
          <button
            type="button"
            className="button primary"
            onClick={() => {
              setMobileCartOpen(true);
              cartPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          >
            Review cart
          </button>
        </div>
      )}

      {quickViewProduct && (
        <ProductQuickViewModal
          product={quickViewProduct}
          inCartQty={cartById.get(String(quickViewProduct.id))?.quantity || 0}
          onAdd={(qty) => {
            addToCart(quickViewProduct, qty);
            setQuickViewProduct(null);
          }}
          onClose={() => setQuickViewProduct(null)}
        />
      )}
    </div>
  );
}

function ProductQuickViewModal({ product, inCartQty, onAdd, onClose }) {
  const dialogRef = useRef(null);
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    const node = dialogRef.current;
    if (node && !node.open) node.showModal();
  }, []);

  const tone = categoryTone(product.category_name);
  const specs = [
    { label: 'SKU', value: product.sku },
    { label: 'Category', value: product.category_name || 'Hardware' },
    { label: 'Size', value: cleanSpec(product.size) || 'Standard' },
    { label: 'Material', value: cleanSpec(product.material) || 'Standard' },
    { label: 'Thread type', value: cleanSpec(product.thread_type) || 'Standard' },
    { label: 'Grade', value: cleanSpec(product.grade_type) || 'Standard' }
  ];

  const safeQty = Math.max(1, Math.floor(Number(quantity) || 1));

  return (
    <dialog
      ref={dialogRef}
      className="shop-quickview-dialog"
      aria-labelledby="quickview-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) dialogRef.current.close();
      }}
    >
      <div className="quickview-shell">
        <div className={`quickview-banner ${tone}`}>
          <div className="quickview-banner-left">
            <span className="shop-glyph-wrap large">
              <HardwareGlyph categoryName={product.category_name} />
            </span>
            <div>
              <span className="shop-card-cat">{product.category_name || 'Hardware'}</span>
              <h2 id="quickview-title">{product.name}</h2>
              <p className="quickview-sku">{product.sku} · <span className="quickview-stock">● In stock</span></p>
            </div>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close product details"
            onClick={() => dialogRef.current?.close()}
          >
            ×
          </button>
        </div>

        <div className="quickview-body">
          {product.description && (
            <p className="quickview-description">{product.description}</p>
          )}

          <div className="quickview-specs-grid">
            {specs.map((spec) => (
              <div key={spec.label} className="quickview-spec-item">
                <small>{spec.label}</small>
                <strong>{spec.value}</strong>
              </div>
            ))}
          </div>

          <div className="quickview-order-section">
            <div className="quickview-price-row">
              <div>
                <small>Unit price</small>
                <strong>{money(product.price)}</strong>
              </div>
              {inCartQty > 0 && (
                <span className="quickview-in-cart-pill">{inCartQty} already in cart</span>
              )}
            </div>

            <div className="quickview-presets">
              <span>Quick quantity:</span>
              {BULK_QTY_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`button secondary miro-card-btn${safeQty === preset ? ' is-active' : ''}`}
                  onClick={() => setQuantity(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="quickview-actions">
              <div className="shop-qty-stepper">
                <button
                  type="button"
                  className="stepper-btn"
                  aria-label="Decrease quantity"
                  onClick={() => setQuantity((q) => Math.max(1, (Number(q) || 1) - 1))}
                >
                  −
                </button>
                <input
                  type="number"
                  min="1"
                  value={quantity}
                  aria-label="Quantity to add"
                  onChange={(event) => setQuantity(event.target.value)}
                />
                <button
                  type="button"
                  className="stepper-btn"
                  aria-label="Increase quantity"
                  onClick={() => setQuantity((q) => (Number(q) || 1) + 1)}
                >
                  +
                </button>
              </div>
              <button
                type="button"
                className="button primary quickview-add-btn"
                onClick={() => onAdd(safeQty)}
              >
                Add {safeQty} to cart · {money(Number(product.price) * safeQty)}
              </button>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
