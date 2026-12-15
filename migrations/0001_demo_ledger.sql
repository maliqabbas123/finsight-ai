CREATE TABLE demo_dataset (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version TEXT NOT NULL CHECK (length(version) > 0),
  digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
  coverage_start TEXT NOT NULL CHECK (coverage_start = '2025-01-01'),
  coverage_end TEXT NOT NULL CHECK (coverage_end = '2026-12-31'),
  reporting_date TEXT NOT NULL CHECK (reporting_date = '2026-12-31'),
  status TEXT NOT NULL CHECK (status IN ('loading', 'ready'))
) STRICT;

CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE CHECK (length(reference) > 0),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0)
) STRICT;

CREATE TABLE service_lines (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE CHECK (length(code) > 0),
  label TEXT NOT NULL CHECK (length(trim(label)) > 0)
) STRICT;

CREATE TABLE expense_categories (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE CHECK (length(code) > 0),
  label TEXT NOT NULL CHECK (length(trim(label)) > 0)
) STRICT;

CREATE TABLE sales_invoices (
  id TEXT PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE CHECK (length(invoice_number) > 0),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  issued_on TEXT NOT NULL CHECK (
    date(issued_on, '+0 days') IS issued_on AND issued_on BETWEEN '2025-01-01' AND '2026-12-31'
  ),
  due_on TEXT NOT NULL CHECK (date(due_on, '+0 days') IS due_on AND due_on >= issued_on)
) STRICT;
CREATE INDEX invoices_issued ON sales_invoices(issued_on, id);
CREATE INDEX invoices_customer_issued ON sales_invoices(customer_id, issued_on);
CREATE INDEX invoices_due ON sales_invoices(due_on, issued_on);

CREATE TABLE invoice_line_items (
  invoice_id TEXT NOT NULL REFERENCES sales_invoices(id),
  line_no INTEGER NOT NULL CHECK (line_no BETWEEN 1 AND 100),
  service_line_id TEXT NOT NULL REFERENCES service_lines(id),
  label TEXT CHECK (label IS NULL OR length(trim(label)) > 0),
  net_pence INTEGER NOT NULL CHECK (net_pence BETWEEN 1 AND 9007199254740991),
  PRIMARY KEY (invoice_id, line_no)
) STRICT;
CREATE INDEX invoice_lines_service ON invoice_line_items(service_line_id, invoice_id);

CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE CHECK (length(reference) > 0),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  received_on TEXT NOT NULL CHECK (
    date(received_on, '+0 days') IS received_on AND received_on BETWEEN '2025-01-01' AND '2026-12-31'
  ),
  amount_pence INTEGER NOT NULL CHECK (amount_pence BETWEEN 1 AND 9007199254740991)
) STRICT;
CREATE INDEX payments_received ON payments(received_on, id);
CREATE INDEX payments_customer_received ON payments(customer_id, received_on);

CREATE TABLE payment_allocations (
  payment_id TEXT NOT NULL REFERENCES payments(id),
  invoice_id TEXT NOT NULL REFERENCES sales_invoices(id),
  amount_pence INTEGER NOT NULL CHECK (amount_pence BETWEEN 1 AND 9007199254740991),
  PRIMARY KEY (payment_id, invoice_id)
) STRICT;
CREATE INDEX allocations_invoice ON payment_allocations(invoice_id, payment_id);

CREATE TABLE expenses (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE CHECK (length(reference) > 0),
  category_id TEXT NOT NULL REFERENCES expense_categories(id),
  recognized_on TEXT NOT NULL CHECK (
    date(recognized_on, '+0 days') IS recognized_on AND recognized_on BETWEEN '2025-01-01' AND '2026-12-31'
  ),
  amount_pence INTEGER NOT NULL CHECK (amount_pence BETWEEN 1 AND 9007199254740991),
  label TEXT CHECK (label IS NULL OR length(trim(label)) > 0)
) STRICT;
CREATE INDEX expenses_recognized ON expenses(recognized_on, category_id);

CREATE TABLE monthly_revenue_budgets (
  month_start TEXT NOT NULL CHECK (
    date(month_start, 'start of month') IS month_start AND month_start BETWEEN '2025-01-01' AND '2026-12-01'
  ),
  service_line_id TEXT NOT NULL REFERENCES service_lines(id),
  budget_pence INTEGER NOT NULL CHECK (budget_pence BETWEEN 0 AND 9007199254740991),
  PRIMARY KEY (month_start, service_line_id)
) STRICT;

CREATE TABLE monthly_expense_budgets (
  month_start TEXT NOT NULL CHECK (
    date(month_start, 'start of month') IS month_start AND month_start BETWEEN '2025-01-01' AND '2026-12-01'
  ),
  category_id TEXT NOT NULL REFERENCES expense_categories(id),
  budget_pence INTEGER NOT NULL CHECK (budget_pence BETWEEN 0 AND 9007199254740991),
  PRIMARY KEY (month_start, category_id)
) STRICT;
