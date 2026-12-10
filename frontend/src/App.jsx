import { useCallback, useEffect, useRef, useState } from 'react';
import { customerRegistrationInputSchema, loginInputSchema } from '../../shared/schemas.js';
import {
  ActivityPage,
  AttendancePage,
  CategoriesPage,
  CustomerProfilePage,
  CustomerShopPage,
  CustomersPage,
  DashboardPage,
  InventoryPage,
  OrdersPage,
  ReportsPage,
  SalesPage,
  StockInPage,
  StockMovementsPage,
  SupportTicketsPage,
  SuppliersPage,
  UsersPage
} from './pages.jsx';
import { formatPhoneForApi, phoneDigits } from './phone-input.js';

const employeePages = {
  dashboard: { title: 'Dashboard', eyebrow: 'OVERVIEW', component: DashboardPage },
  reports: { title: 'Reports', eyebrow: 'BUSINESS INSIGHTS', component: ReportsPage },
  inventory: { title: 'Inventory', eyebrow: 'OPERATIONS', component: InventoryPage },
  sales: { title: 'New sale', eyebrow: 'OPERATIONS', component: SalesPage },
  orders: { title: 'Orders', eyebrow: 'OPERATIONS', component: OrdersPage },
  'stock-in': { title: 'Stock-in', eyebrow: 'OPERATIONS', component: StockInPage },
  'stock-movements': { title: 'Stock movements', eyebrow: 'OPERATIONS', component: StockMovementsPage },
  attendance: { title: 'Staff attendance', eyebrow: 'OPERATIONS', component: AttendancePage },
  categories: { title: 'Categories', eyebrow: 'MANAGE', component: CategoriesPage, adminOnly: true },
  suppliers: { title: 'Suppliers', eyebrow: 'MANAGE', component: SuppliersPage },
  customers: { title: 'Customers', eyebrow: 'MANAGE', component: CustomersPage },
  'support-tickets': { title: 'Support tickets', eyebrow: 'CUSTOMER CARE', component: SupportTicketsPage },
  users: { title: 'Team & access', eyebrow: 'ADMINISTRATION', component: UsersPage, adminOnly: true },
  activity: { title: 'Activity log', eyebrow: 'ADMINISTRATION', component: ActivityPage, adminOnly: true }
};

const staffPages = Object.fromEntries(
  Object.entries(employeePages).filter(([, page]) => !page.adminOnly)
);

const customerPages = {
  shop: { title: 'Shop', eyebrow: 'CUSTOMER', component: CustomerShopPage },
  orders: { title: 'My orders', eyebrow: 'CUSTOMER', component: OrdersPage },
  'support-tickets': { title: 'Support tickets', eyebrow: 'CUSTOMER CARE', component: SupportTicketsPage },
  profile: { title: 'My profile', eyebrow: 'ACCOUNT', component: CustomerProfilePage }
};

const employeeNavigation = [
  { page: 'dashboard', icon: '▦', label: 'Dashboard' },
  { page: 'reports', icon: '▥', label: 'Reports' },
  { caption: 'OPERATIONS' },
  { page: 'inventory', icon: '▤', label: 'Inventory' },
  { page: 'sales', icon: '＋', label: 'New sale' },
  { page: 'orders', icon: '≡', label: 'Orders' },
  { page: 'stock-in', icon: '↓', label: 'Stock-in' },
  { page: 'stock-movements', icon: '⇅', label: 'Stock movements' },
  { page: 'attendance', icon: '◷', label: 'Attendance' },
  { caption: 'MANAGE' },
  { page: 'categories', icon: '◫', label: 'Categories', adminOnly: true },
  { page: 'suppliers', icon: '▱', label: 'Suppliers' },
  { page: 'customers', icon: '♙', label: 'Customers' },
  { page: 'support-tickets', icon: '✉', label: 'Support tickets' },
  { page: 'users', icon: '♧', label: 'Team & access', adminOnly: true },
  { page: 'activity', icon: '◷', label: 'Activity log', adminOnly: true }
];

const customerNavigation = [
  { page: 'shop', icon: '▦', label: 'Shop' },
  { page: 'orders', icon: '≡', label: 'My orders' },
  { page: 'support-tickets', icon: '✉', label: 'Support' },
  { page: 'profile', icon: '♙', label: 'My profile' }
];

const staffNavigation = employeeNavigation.filter((item) => !item.adminOnly);
const adminNavigation = employeeNavigation.map((item) => (
  item.page === 'inventory' ? { ...item, label: 'Catalog & stock' } : item
));

function parseForm(schema, values) {
  const result = schema.safeParse(values);
  if (!result.success) {
    throw new Error(result.error.issues.map((issue) => issue.message).join(' '));
  }
  return result.data;
}

function readSession() {
  const token = localStorage.getItem('mati_bolts_token');
  const savedUser = localStorage.getItem('mati_bolts_user');
  if (!token || !savedUser) return null;

  try {
    const user = JSON.parse(savedUser);
    return user && user.id && user.name && user.role ? { token, user } : null;
  } catch {
    return null;
  }
}

function clearStoredSession() {
  localStorage.removeItem('mati_bolts_token');
  localStorage.removeItem('mati_bolts_user');
}

function App() {
  const [session, setSession] = useState(readSession);
  const [page, setPage] = useState(() => readSession()?.user.role === 'Customer' ? 'shop' : 'dashboard');
  const customerMode = session?.user.role === 'Customer';
  const pages = customerMode ? customerPages : (session?.user.role === 'Staff' ? staffPages : employeePages);
  const navigation = customerMode
    ? customerNavigation
    : (session?.user.role === 'Staff' ? staffNavigation : adminNavigation);
  const [toastMessage, setToastMessage] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const notify = useCallback((message, error = false) => {
    setToastMessage({ message, error });
  }, []);

  useEffect(() => {
    if (!toastMessage) return undefined;
    const timeout = setTimeout(() => setToastMessage(null), 3600);
    return () => clearTimeout(timeout);
  }, [toastMessage]);

  const request = useCallback(async (path, options = {}) => {
    const headers = {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers
    };
    if (session?.token) headers.Authorization = `Bearer ${session.token}`;

    let response;
    try {
      response = await fetch(`/api${path}`, { ...options, headers });
    } catch {
      throw new Error('Cannot reach the API. Check that the backend is running.');
    }

    const payload = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 401 && path !== '/auth/login') {
        clearStoredSession();
        setSession(null);
      }
      throw new Error(payload?.error || `Request failed (${response.status}).`);
    }
    return payload;
  }, [session]);

  const signOut = useCallback(() => {
    clearStoredSession();
    setLogoutConfirmOpen(false);
    setSession(null);
    setPage('dashboard');
  }, []);

  const signIn = useCallback(async (values) => {
    const result = await request('/auth/login', {
      method: 'POST',
      body: JSON.stringify(values)
    });
    const nextSession = { token: result.token, user: result.user };
    localStorage.setItem('mati_bolts_token', nextSession.token);
    localStorage.setItem('mati_bolts_user', JSON.stringify(nextSession.user));
    setSession(nextSession);
    setPage(nextSession.user.role === 'Customer' ? 'shop' : 'dashboard');
  }, [request]);

  const registerCustomer = useCallback(async (values) => {
    const result = await request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(values)
    });
    const nextSession = { token: result.token, user: result.user };
    localStorage.setItem('mati_bolts_token', nextSession.token);
    localStorage.setItem('mati_bolts_user', JSON.stringify(nextSession.user));
    setSession(nextSession);
    setPage('shop');
  }, [request]);

  const updateSessionName = useCallback((name) => {
    setSession((current) => {
      if (!current) return current;
      const next = { ...current, user: { ...current.user, name } };
      localStorage.setItem('mati_bolts_user', JSON.stringify(next.user));
      return next;
    });
  }, []);

  useEffect(() => {
    if (session && !pages[page]) {
      setPage(customerMode ? 'shop' : 'dashboard');
    }
  }, [page, session, pages, customerMode]);

  if (!session) return <LoginScreen onSignIn={signIn} onRegister={registerCustomer} />;

  const selectedPage = pages[page] || (customerMode ? customerPages.shop : employeePages.dashboard);
  const currentPage = session.user.role === 'Admin' && page === 'inventory'
    ? { ...selectedPage, title: 'Catalog & stock' }
    : selectedPage;
  const Page = currentPage.component;
  const workspaceLabel = customerMode ? 'Customer' : `${session.user.role} workspace`;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="Mati Bolts home" onClick={(event) => {
          event.preventDefault();
          setPage(customerMode ? 'shop' : 'dashboard');
        }}>
          <span className="brand-mark">MB</span>
          <span><strong>Mati Bolts</strong><small>Inventory &amp; Sales</small></span>
        </a>
        <nav id="navigation" aria-label="Main navigation">
          {navigation.map((item) => {
            if (item.caption) return <p className="nav-caption" key={item.caption}>{item.caption}</p>;
            if (item.adminOnly && session.user.role !== 'Admin') return null;
            return (
              <button
                key={item.page}
                type="button"
                data-page={item.page}
                className={`nav-link${page === item.page ? ' active' : ''}`}
                aria-current={page === item.page ? 'page' : undefined}
                onClick={() => { setPage(item.page); setLogoutConfirmOpen(false); }}
              >
                <span aria-hidden="true">{item.icon}</span>{item.label}
              </button>
            );
          })}
          <button
            type="button"
            className={`nav-link nav-logout-trigger${logoutConfirmOpen ? ' active' : ''}`}
            aria-expanded={logoutConfirmOpen}
            onClick={() => setLogoutConfirmOpen((open) => !open)}
          >
            <span aria-hidden="true">↗</span>Log out
          </button>
        </nav>

        <div className="sidebar-account-area">
          {logoutConfirmOpen && (
            <div className="sidebar-logout-popover" role="region" aria-label="Confirm log out">
              <p className="sidebar-logout-kicker">END SESSION</p>
              <strong>Are you sure?</strong>
              <p className="sidebar-logout-sub">Sign out of {session.user.name}’s account.</p>
              <div className="sidebar-logout-actions">
                <button
                  type="button"
                  className="sidebar-logout-confirm"
                  onClick={signOut}
                >
                  Log out
                </button>
                <button
                  type="button"
                  className="sidebar-logout-cancel"
                  onClick={() => setLogoutConfirmOpen(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            className={`sidebar-footer sidebar-account-btn${logoutConfirmOpen ? ' is-open' : ''}`}
            aria-expanded={logoutConfirmOpen}
            onClick={() => setLogoutConfirmOpen((open) => !open)}
            title="Account & log out"
          >
            <div className="avatar">{session.user.name.slice(0, 1).toUpperCase()}</div>
            <div className="user-summary">
              <strong>{session.user.name}</strong>
              <small>{session.user.role}</small>
            </div>
            <span className="sidebar-account-caret" aria-hidden="true">{logoutConfirmOpen ? '▾' : '▴'}</span>
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="page-heading">
            <p className="eyebrow">{currentPage.eyebrow}</p>
            <h1>{currentPage.title}</h1>
          </div>
          <div className="topbar-actions">
            <span className="workspace-badge">{workspaceLabel}</span>
            <div className="topbar-user" aria-label={`${session.user.name}, ${session.user.role}`}>
              <span className="avatar">{session.user.name.slice(0, 1).toUpperCase()}</span>
              <span><strong>{session.user.name}</strong><small>{session.user.role}</small></span>
            </div>
          </div>
        </header>
        <section id="page-content" aria-live="polite">
          <Page
            api={request}
            user={session.user}
            notify={notify}
            setPage={setPage}
            onProfileNameChange={updateSessionName}
            onSignOut={signOut}
            openForm={(title, fields, onSubmit) => setDialog({ type: 'form', title, fields, onSubmit })}
            openInfo={(title, content) => setDialog({ type: 'info', title, content })}
            openConfirm={(options) => setConfirmDialog(options)}
          />
        </section>
      </main>

      {toastMessage && (
        <div className={`toast${toastMessage.error ? ' error' : ''}`} role="status">
          {toastMessage.message}
        </div>
      )}
      <RecordDialog dialog={dialog} onClose={() => setDialog(null)} />
      <ConfirmDialog dialog={confirmDialog} onClose={() => setConfirmDialog(null)} />
    </div>
  );
}

function LoginScreen({ onSignIn, onRegister }) {
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [mode, setMode] = useState('login');

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      if (mode === 'register') {
        values.phone = formatPhoneForApi(values.phone);
        const requiredFields = ['name', 'phone', 'email', 'address', 'username', 'password', 'confirmPassword'];
        if (requiredFields.some((field) => !String(values[field] || '').trim())) {
          throw new Error('Please fill out all required fields before creating your account.');
        }
        if (values.password !== values.confirmPassword) {
          throw new Error('Passwords do not match.');
        }
        delete values.confirmPassword;
        await onRegister(parseForm(customerRegistrationInputSchema, values));
      } else {
        await onSignIn(parseForm(loginInputSchema, values));
      }
    } catch (loginError) {
      setError(loginError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div id="login-screen" className="login-screen">
      <form key={mode} className="login-card" noValidate onSubmit={handleSubmit}>
        <div className="brand-mark">MB</div>
        <p className="eyebrow">MATI BOLTS CENTER</p>
        <h1>{mode === 'register' ? 'Create customer account' : 'Welcome back'}</h1>
        <p className="muted">{mode === 'register' ? 'Sign up to shop and track your orders.' : 'Sign in to continue to your account.'}</p>
        {mode === 'register' && (
          <>
            <label>Full name<input name="name" autoComplete="name" maxLength="120" required /></label>
            <label>Phone<input name="phone" type="tel" inputMode="numeric" autoComplete="tel" maxLength="12" placeholder="639171234567" pattern="63\d{10}" title="Enter 12 digits starting with 63" onChange={(event) => { event.currentTarget.value = phoneDigits(event.currentTarget.value); }} required /></label>
            <p className="muted username-hint">Enter 12 digits starting with 63 (e.g., 639171234567).</p>
            <label>Email<input name="email" type="email" autoComplete="email" maxLength="254" required /></label>
            <label>Address<textarea name="address" maxLength="200" required /></label>
          </>
        )}
        <label>Username<input name="username" autoComplete="username" autoCapitalize="none" required /></label>
        {mode === 'register' && <p className="muted username-hint">Use 3–32 letters, numbers, dots, underscores, or hyphens.</p>}
        <label>Password<PasswordInput name="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} minLength={mode === 'register' ? 12 : undefined} required /></label>
        {mode === 'register' && <label>Confirm password<PasswordInput name="confirmPassword" autoComplete="new-password" minLength="12" required /></label>}
        <button className="button primary wide" type="submit" disabled={submitting}>
          {submitting ? (mode === 'register' ? 'Creating account…' : 'Signing in…') : (mode === 'register' ? 'Create account' : 'Sign in')}
        </button>
        <p className="error-message" role="alert">{error}</p>
        <button
          type="button"
          className="auth-switch"
          disabled={submitting}
          onClick={() => {
            setError('');
            setMode((value) => value === 'login' ? 'register' : 'login');
          }}
        >
          {mode === 'register' ? 'Already have an account? Sign in' : 'New customer? Create an account'}
        </button>
      </form>
    </div>
  );
}

function RecordDialog({ dialog, onClose }) {
  const dialogRef = useRef(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setError('');
    setSubmitting(false);
    const node = dialogRef.current;
    if (dialog && node && !node.open) node.showModal();
    if (!dialog && node?.open) node.close();
  }, [dialog]);

  async function handleSubmit(event) {
    event.preventDefault();
    if (dialog?.type !== 'form') return;
    setError('');
    setSubmitting(true);
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      if (values.phone) values.phone = formatPhoneForApi(values.phone);
      await dialog.onSubmit(values);
      dialogRef.current?.close();
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="record-dialog"
      aria-labelledby="dialog-title"
      onClose={onClose}
    >
      {dialog && (
        <form onSubmit={handleSubmit}>
          <div className="dialog-heading">
            <div>
              <p className="eyebrow">{dialog.type === 'form' ? 'RECORD' : 'DETAILS'}</p>
              <h2 id="dialog-title">{dialog.title}</h2>
            </div>
            <button type="button" className="icon-button" onClick={() => dialogRef.current?.close()} aria-label="Close dialog">×</button>
          </div>
          {dialog.type === 'form'
            ? <div className="form-grid">{dialog.fields.map((field) => <RecordField key={field.name} field={field} />)}</div>
            : <div className="detail-list">{dialog.content}</div>}
          <p className="error-message" role="alert">{error}</p>
          {dialog.type === 'form' && (
            <div className="dialog-actions">
              <button type="button" className="button secondary" onClick={() => dialogRef.current?.close()}>Cancel</button>
              <button type="submit" className="button primary" disabled={submitting}>{submitting ? 'Saving…' : 'Save'}</button>
            </div>
          )}
        </form>
      )}
    </dialog>
  );
}

function ConfirmDialog({ dialog, onClose }) {
  const dialogRef = useRef(null);
  const cancelButtonRef = useRef(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setError('');
    setSubmitting(false);
    const node = dialogRef.current;
    if (dialog && node && !node.open) {
      node.showModal();
      cancelButtonRef.current?.focus();
    }
    if (!dialog && node?.open) node.close();
  }, [dialog]);

  async function handleConfirm() {
    if (!dialog?.onConfirm || submitting) return;
    setError('');
    setSubmitting(true);
    try {
      await dialog.onConfirm();
      dialogRef.current?.close();
    } catch (confirmError) {
      setError(confirmError.message || 'Action failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="record-dialog confirm-warning-dialog"
      aria-labelledby="confirm-dialog-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current && !submitting) dialogRef.current.close();
      }}
    >
      {dialog && (
        <div className="confirm-dialog-body">
          <div className="confirm-dialog-header">
            <span className="confirm-warning-icon" aria-hidden="true">⚠</span>
            <div>
              <p className="eyebrow confirm-warning-eyebrow">{dialog.eyebrow || 'WARNING · PERMANENT ACTION'}</p>
              <h2 id="confirm-dialog-title">{dialog.title}</h2>
            </div>
            <button
              type="button"
              className="icon-button"
              disabled={submitting}
              onClick={() => dialogRef.current?.close()}
              aria-label="Close warning dialog"
            >
              ×
            </button>
          </div>

          {dialog.targetSummary && (
            <div className="confirm-target-box">
              <strong>{dialog.targetSummary.name}</strong>
              {dialog.targetSummary.meta && <small>{dialog.targetSummary.meta}</small>}
            </div>
          )}

          {dialog.message && <p className="confirm-dialog-message">{dialog.message}</p>}

          {Array.isArray(dialog.details) && dialog.details.length > 0 && (
            <ul className="confirm-warning-list">
              {dialog.details.map((line) => <li key={line}>{line}</li>)}
            </ul>
          )}

          <p className="confirm-read-hint">Read carefully before proceeding — buttons are intentionally swapped to prevent accidental deletion.</p>

          {error && <p className="error-message" role="alert">{error}</p>}

          <div className="confirm-swapped-actions">
            <button
              type="button"
              className="button confirm-delete-white"
              disabled={submitting}
              onClick={handleConfirm}
            >
              {submitting ? 'Deleting…' : (dialog.confirmLabel || 'Delete')}
            </button>
            <button
              ref={cancelButtonRef}
              type="button"
              className="button confirm-cancel-red"
              disabled={submitting}
              onClick={() => dialogRef.current?.close()}
            >
              {dialog.cancelLabel || 'Cancel'}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}

function RecordField({ field }) {
  const common = {
    name: field.name,
    required: field.required,
    min: field.min,
    max: field.max,
    step: field.step,
    minLength: field.minlength,
    maxLength: field.maxlength,
    placeholder: field.placeholder,
    pattern: field.pattern,
    title: field.title,
    inputMode: field.inputMode,
    defaultValue: field.numericPhone ? phoneDigits(field.value) : (field.value ?? '')
  };
  let control;
  if (field.type === 'select') {
    control = (
      <select {...common}>
        {(field.options || []).map(([value, label]) => (
          <option value={value} key={String(value)}>{label}</option>
        ))}
      </select>
    );
  } else if (field.type === 'textarea') {
    control = <textarea {...common} />;
  } else if (field.type === 'password') {
    control = <PasswordInput {...common} />;
  } else {
    control = (
      <input
        {...common}
        type={field.type || 'text'}
        inputMode={field.numericPhone ? 'numeric' : (field.type === 'number' ? 'decimal' : undefined)}
        onChange={field.numericPhone ? (event) => { event.currentTarget.value = phoneDigits(event.currentTarget.value); } : undefined}
      />
    );
  }
  return <label className={field.full ? 'full' : undefined}>{field.label}{control}</label>;
}

function PasswordInput(props) {
  const [visible, setVisible] = useState(false);
  return (
    <span className="password-field">
      <input {...props} type={visible ? 'text' : 'password'} />
      <button
        type="button"
        className="password-toggle"
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        onClick={() => setVisible((value) => !value)}
      >
        {visible ? 'Hide' : 'Show'}
      </button>
    </span>
  );
}

export default App;
