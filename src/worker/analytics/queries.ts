export const readySnapshotSql = `
  SELECT version, digest, coverage_start AS coverageStart, coverage_end AS coverageEnd, reporting_date AS reportingDate
  FROM demo_dataset WHERE id = 1 AND status = 'ready'`;

export const revenueLinesSql = `
  WITH grouped AS (
    SELECT l.service_line_id AS id, CASE WHEN ?3 THEN substr(i.issued_on, 1, 7) END AS month,
      SUM(l.net_pence) AS amountPence
    FROM sales_invoices i JOIN invoice_line_items l ON l.invoice_id = i.id
    WHERE i.issued_on >= ?1 AND i.issued_on < ?2 AND (?4 IS NULL OR l.service_line_id = ?4)
    GROUP BY l.service_line_id, month
  )
  SELECT s.id, s.label, g.month, COALESCE(g.amountPence, 0) AS amountPence
  FROM service_lines s LEFT JOIN grouped g ON g.id = s.id
  WHERE ?4 IS NULL OR s.id = ?4
  ORDER BY s.id, g.month`;

export const expenseLinesSql = `
  WITH grouped AS (
    SELECT category_id AS id, CASE WHEN ?3 THEN substr(recognized_on, 1, 7) END AS month,
      SUM(amount_pence) AS amountPence
    FROM expenses WHERE recognized_on >= ?1 AND recognized_on < ?2
    GROUP BY category_id, month
  )
  SELECT c.id, c.label, g.month, COALESCE(g.amountPence, 0) AS amountPence
  FROM expense_categories c LEFT JOIN grouped g ON g.id = c.id
  ORDER BY c.id, g.month`;

export const rankingSql = `
  WITH invoiced AS (
    SELECT i.customer_id AS id, SUM(l.net_pence) AS companyPart,
      SUM(CASE WHEN ?3 IS NULL OR l.service_line_id = ?3 THEN l.net_pence ELSE 0 END) AS revenuePence
    FROM sales_invoices i JOIN invoice_line_items l ON l.invoice_id = i.id
    WHERE i.issued_on >= ?1 AND i.issued_on < ?2
    GROUP BY i.customer_id
  ), ranked AS (
    SELECT c.id, c.name AS label, c.reference, COALESCE(i.revenuePence, 0) AS revenuePence
    FROM customers c LEFT JOIN invoiced i ON i.id = c.id
    WHERE (?4 IS NULL AND i.revenuePence > 0) OR c.id = ?4
    ORDER BY revenuePence DESC, c.id LIMIT ?5
  )
  SELECT r.*, totals.companyRevenuePence,
    (?3 IS NULL OR EXISTS(SELECT 1 FROM service_lines WHERE id = ?3)) AS validService
  FROM (SELECT COALESCE(SUM(companyPart), 0) AS companyRevenuePence FROM invoiced) totals
  LEFT JOIN ranked r ON 1 = 1
  ORDER BY r.revenuePence DESC, r.id`;

export const budgetsSql = `
  SELECT 'revenue' AS kind, service_line_id AS id, COUNT(*) AS months, SUM(budget_pence) AS amountPence
  FROM monthly_revenue_budgets WHERE month_start >= ?1 AND month_start < ?2 GROUP BY service_line_id
  UNION ALL
  SELECT 'expense', category_id, COUNT(*), SUM(budget_pence)
  FROM monthly_expense_budgets WHERE month_start >= ?1 AND month_start < ?2 GROUP BY category_id`;

const openBalances = `
  WITH issued AS MATERIALIZED (
    SELECT id, customer_id, invoice_number, issued_on, due_on
    FROM sales_invoices WHERE issued_on <= ?1 AND (?2 IS NULL OR customer_id = ?2)
  ), face AS (
    SELECT i.id, SUM(l.net_pence) AS facePence
    FROM issued i JOIN invoice_line_items l ON l.invoice_id = i.id GROUP BY i.id
  ), paid AS (
    SELECT i.id, SUM(a.amount_pence) AS allocatedPence
    -- Drive allocation lookup from issued invoices, including early historical cutoffs.
    FROM issued i CROSS JOIN payment_allocations a ON a.invoice_id = i.id
    JOIN payments p ON p.id = a.payment_id AND p.received_on <= ?1
    GROUP BY i.id
  ), balances AS (
    SELECT i.*, f.facePence, COALESCE(p.allocatedPence, 0) AS allocatedPence,
      f.facePence - COALESCE(p.allocatedPence, 0) AS balancePence,
      CAST(julianday(?1) - julianday(i.due_on) AS INTEGER) AS daysPastDue
    FROM issued i JOIN face f ON f.id = i.id LEFT JOIN paid p ON p.id = i.id
    WHERE f.facePence > COALESCE(p.allocatedPence, 0)
  )`;

export const agingSql = `${openBalances}
  SELECT CASE WHEN daysPastDue <= 0 THEN 0 WHEN daysPastDue <= 30 THEN 1
    WHEN daysPastDue <= 60 THEN 2 WHEN daysPastDue <= 90 THEN 3 ELSE 4 END AS bucket,
    COUNT(*) AS count, SUM(balancePence) AS balancePence FROM balances GROUP BY bucket ORDER BY bucket`;

export const openInvoicesSql = `${openBalances}
  SELECT b.id AS invoiceId, b.invoice_number AS invoiceNumber, b.customer_id AS customerId, c.name AS customerName,
    b.issued_on AS issuedOn, b.due_on AS dueOn, MAX(b.daysPastDue, 0) AS daysOverdue,
    b.facePence, b.allocatedPence, b.balancePence
  FROM balances b JOIN customers c ON c.id = b.customer_id
  WHERE (?3 = 'open' OR b.daysPastDue > 0)
  ORDER BY b.due_on, b.balancePence DESC, b.id LIMIT ?4`;

export const receiptsSql = `
  SELECT COALESCE(SUM(amount_pence), 0) AS receivedPence, COUNT(*) AS receiptCount
  FROM payments WHERE received_on >= ?1 AND received_on < ?2 AND (?3 IS NULL OR customer_id = ?3)`;
