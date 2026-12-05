# Mati Bolts Center - Recommended Improvements

This document identifies improvements based on the PDF requirements, the current implementation, and the completed QA report. Items marked as open should be addressed before the project is presented as fully production-ready.

## Priority summary

| Priority | Recommended action | Status |
|---|---|---|
| High | Add hosted deployment, backup, restore, and uptime evidence | Open |
| High | Remove or secure remaining generated and dependency content | In progress |
| High | Complete coverage for taxes, discounts, and procurement history | Open |
| High | Separate customer-facing and employee API authorization more strictly | Mostly implemented |
| Medium | Split the large frontend files into feature modules | Open |
| Medium | Add automated integration and browser tests | Open |
| Medium | Improve deployment and environment documentation | Open |
| Medium | Add database migration/version tracking | Open |
| Low | Improve accessibility and responsive usability | Open |
| Low | Add monitoring and operational dashboards | Open |

## 1. Deployment and operations

The application has a health endpoint and private environment configuration, but the PDF's availability, backup, and recovery requirements need hosting evidence.

### Recommended improvements

- Deploy the application to a stable hosted environment and verify the public HTTPS URL.
- Configure Supabase scheduled backups or Point-in-Time Recovery according to the selected plan.
- Perform a restore rehearsal on a separate Supabase project or branch.
- Store a separate, protected database export outside GitHub.
- Configure an uptime monitor that polls `/api/health` and sends alerts.
- Record uptime, response-time, backup, and restore evidence in the QA report.
- Document the production domain, hosting provider, database project, and owner responsibilities.
- Add a production readiness checklist for the final deployment.

### Acceptance criteria

- `/api/health` responds successfully over HTTPS.
- Restore testing confirms that data can be recovered without losing required relationships.
- The uptime monitor sends alerts for a deliberate health-check failure.
- Deployment and database secrets are stored in hosting settings, not in source files.

## 2. PDF technology-stack alignment

The PDF names PHP and MySQL, while the project uses Node.js/Express and Supabase/PostgreSQL. The implemented system is not structurally wrong, but the difference should be explained clearly in the final report.

### Recommended improvements

- Add a short document or presentation slide stating that the final implementation uses React, Express, JavaScript, and PostgreSQL/Supabase.
- Explain why this stack satisfies the PDF's browser-based, role-based, database-driven architecture.
- Avoid presenting PHP or MySQL files as part of the project because they are not used.
- Identify any PDF requirement that was not retained because of the selected stack.

The PDF describes the expected architecture and behavior, but it does not provide a mandatory source-code folder tree.

## 3. PDF functional coverage

The project covers the main inventory, order, customer, supplier, reporting, authentication, and role-control requirements. The following areas can be made more complete.

### Taxes and discounts

The PDF mentions automatic totals, taxes, and discounts. The current order model appears to calculate totals from product prices and quantity, but no dedicated tax or discount model is clearly documented.

Recommended improvements:

- Decide whether taxes and discounts are required for the assignment.
- Add explicit tax and discount fields to the order model if required.
- Validate percentage and fixed-value discount rules on the server.
- Recalculate totals in PostgreSQL so that client data cannot change prices or totals.
- Show a clear subtotal, discount, tax, and grand-total breakdown on receipts.

### Procurement and supplier history

Stock-in records supplier, quantity, cost, date, and notes, which provides a basic procurement history.

Recommended improvements:

- Display supplier purchase history in a dedicated report or supplier page.
- Add purchase-order or restock-request records if the assignment requires formal procurement.
- Report cost, quantity, and supplier trends over a date range.

### Audit trail

The activity log records authenticated API routes, users, methods, and response statuses. It is useful but does not prove every database change.

Recommended improvements:

- Document which actions are covered by the activity log.
- Add or clarify audit entries for product deletion, category deletion, supplier deletion, customer deletion, and account changes.
- Retain actor, action, target entity, timestamp, and old/new values where required.
- Exclude sensitive values, password hashes, PIN hashes, request bodies, and authorization headers.

## 4. Database improvements

The database includes normalized tables, constraints, functions, procedures, triggers, pagination support, and business transactions. These improvements would increase reliability and long-term maintenance.

### Migration management

The project has large setup SQL files, but no visible migration history tool or migration runner.

Recommended improvements:

- Establish ordered migration files instead of using ad-hoc SQL files for every database change.
- Add a migration-readiness script or checklist.
- Record the applied migration version in the database.
- Test schema setup and upgrades from an existing database.
- Keep the demo-data script separate from production schema installation.

### Database constraints and validation

- Add stricter validation for phone numbers and email formats if the final business rules allow it.
- Define consistent status, role, and payment-method values in checks or lookup tables.
- Review nullable references and determine whether every optional relationship is intentional.
- Add indexes for columns used in frequent report and order filters.
- Verify that unique constraints cover all records that must be unique.
- Add a constraint preventing duplicate open attendance sessions for the same staff account if duplicate sessions are not permitted.

### Transactions and concurrency

- Add concurrency tests for simultaneous order creation and stock-in operations.
- Verify stock cannot become negative under concurrent sales.
- Test cancellation of already cancelled or completed orders.
- Test order status transitions to prevent invalid or duplicate transitions.
- Test rollback behavior with invalid products, quantities, customers, and status values.

## 5. Backend improvements

The Express API has authentication, role checks, validation, security headers, rate limiting, and centralized error handling. Additional hardening is recommended.

### Security hardening

- Rotate and review all Supabase and JWT secrets.
- Use separate development, QA, and production Supabase projects or branches where possible.
- Confirm that every protected route uses the required role middleware.
- Add logout/invalid-session handling if the chosen authentication model requires it.
- Consider shorter JWT lifetimes and refresh-token support for a production deployment.
- Add request-size limits appropriate to each route.
- Add CSRF protection if authentication cookies replace bearer JWT storage.
- Perform a dependency vulnerability scan and update outdated packages.
- Review CORS and allowed origins before exposing the API publicly.

### API and error handling

- Standardize success and error response formats.
- Return consistent validation field names for frontend form errors.
- Document every API endpoint with request and response examples.
- Add request identifiers to server logs for easier troubleshooting.
- Avoid exposing internal errors or database details in production responses.
- Add structured application logging with environment-based log levels.

### Testing

The backend currently has automated authorization, activity, database-procedure, and report-export tests.

Recommended improvements:

- Add tests for every CRUD route.
- Add tests for invalid, inactive, missing, and expired users.
- Add tests for customer access to another customer's order.
- Add tests for concurrent stock deductions.
- Add tests for status transition rules.
- Add tests for database migration from earlier schema versions.
- Integrate tests into GitHub Actions for pull requests and deployments.

## 6. Frontend improvements

The React frontend works as a role-based single-page application. The application is usable, but maintainability and test coverage can improve.

### Code organization

- Split `frontend/src/pages.jsx` and `frontend/src/App.jsx` into feature folders.
- Use one folder per domain, such as:

```text
frontend/src/
  features/
    auth/
    dashboard/
    inventory/
    orders/
    reports/
    customers/
    suppliers/
    users/
    attendance/
  shared/
    api/
    components/
    hooks/
    validation/
  styles/
```

- Move repeated dialogs, empty states, loading states, and notification logic into shared components.
- Centralize API requests and error handling instead of repeating fetch logic.
- Use role and page metadata consistently across navigation and route rendering.

### Usability

- Add visible confirmation before every destructive action.
- Preserve and restore form values after failed submissions.
- Show loading and disabled states for every submit button.
- Prevent duplicate submissions for sale, stock-in, registration, and status updates.
- Improve confirmation messages for stock, cancellation, and deletion actions.
- Add keyboard-friendly dialogs and focus management.
- Improve color contrast and add visible focus indicators.
- Support accessibility labels for icon-only controls and navigation.
- Test layouts at the PDF-listed 1366×768 size and smaller mobile sizes.

### Browser testing

Add Playwright or Cypress tests for:

- Public sign-in and customer registration.
- Each role's allowed and denied pages.
- Product, supplier, customer, category, and user CRUD.
- Sale creation, insufficient stock, cancellation, and receipt output.
- Stock-in and inventory updates.
- CSV download content.
- Filtered reports and print layouts.
- Session expiry and inactive-user access.

The QA report already identifies the browser CSV download and rendered receipt output as unverified.

## 7. Testing and QA improvements

The existing QA report provides good evidence for the local project.

Recommended improvements:

- Define separate test accounts for Admin, Staff, and Customer.
- Test against a dedicated QA database and reset it after each QA run.
- Record test data, database branch/project name, application version, and test date.
- Re-run all manual workflows after each deployment.
- Perform a concurrent-user load test.
- Verify hosted performance against the PDF's 3-second target.
- Test backup and restore recovery.
- Include browser screenshots for every major role and workflow.
- Add pass/fail evidence for CSV downloads and printed receipts.
- Add security testing for role bypasses and cross-customer order access.

The PDF's 3-second requirement should be interpreted as a deployment-level response-time target. Local timing below one second is useful evidence, but it does not prove hosted performance.

## 8. Security and privacy improvements

- Confirm that `.env` is excluded from Git and no secret values exist in Git history.
- Keep the Supabase service-role key only in the backend environment.
- Keep JWT signing secrets private and unique for each environment.
- Review the GitHub repository for generated `dist/`, `node_modules/`, screenshots, logs, exports, or database dumps.
- Remove `frontend/dist/` and `node_modules/` from the repository if they are still tracked.
- Add automated secret scanning in CI.
- Review customer and staff data handling and apply the minimum data collected.
- Add account lockout or additional login throttling if the school/assignment risk assessment requires it.
- Document password and PIN reset responsibilities.

## 9. Documentation improvements

The project already has a README, project documentation, and a QA report.

Recommended improvements:

- Add a requirements traceability matrix connecting PDF requirements to implementation files and tests.
- Add screenshots for dashboard, inventory, POS/sales, orders, reports, suppliers, and customer pages.
- Add an architecture diagram showing React, Express, Supabase, functions, procedures, and triggers.
- Add a database entity relationship diagram matching the implementation.
- Add a deployment guide for Vercel or the final hosting provider.
- Add a known-issues section and separate verified results from planned features.
- Record the PDF technology mismatch so reviewers do not assume PHP/MySQL was used.
- Add an assignment demo script with expected credentials and test data.
- Remove secrets or private project names from documentation and screenshots.

## 10. Repository and release improvements

- Use a top-level `package.json` for common setup and validation commands if needed.
- Keep dependencies and lock files under version control.
- Exclude `node_modules/`, build output, environment files, logs, and temporary exports.
- Add a minimal CI workflow that runs:
  - backend syntax checks
  - backend tests
  - shared-schema tests
  - frontend build
  - secret scan
  - diff/whitespace check
- Add a versioned release or tag before final submission.
- Add a release checklist with database migration, environment values, build, smoke test, and backup steps.
- Confirm that the GitHub default branch contains only the source, SQL, documentation, and approved QA evidence.

## 11. Suggested implementation order

1. Remove sensitive or unnecessary generated files from Git history or repository storage as needed.
2. Finish hosted deployment and configure backups, restore, uptime monitoring, and HTTPS.
3. Verify all PDF requirements, especially taxes/discounts or procurement requirements.
4. Complete role and customer-access integration tests.
5. Add concurrent inventory and order tests.
6. Add browser tests for download and print workflows.
7. Split the frontend into feature modules.
8. Add CI and secret/dependency scanning.
9. Update QA evidence with deployed performance and recovery results.
10. Add the requirements traceability matrix and final architecture diagrams.

## 12. Final readiness condition

The project should not be called production-complete until the following are verified:

- Hosted application works over HTTPS.
- Database backup and restore procedures are documented and tested.
- Uptime monitoring is active.
- No secrets or private environment files are committed.
- Main Admin, Staff, and Customer workflows pass in the deployed environment.
- CSV and print workflows are verified in a browser.
- Concurrent sales do not cause negative stock or lost transactions.
- CI runs tests and builds automatically.
- Final PDF comparison is documented with verified matches and known deviations.
