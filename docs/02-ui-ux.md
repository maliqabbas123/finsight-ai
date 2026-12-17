# 02 · UI/UX specification

## Modern Institutional

Use a charcoal-olive sidebar and warm-neutral workspace. Favor flat surfaces, fine dividers, compact navigation, strong report typography and 4–6 px radii. Use spacing and alignment for hierarchy. Keep shadows to overlays where elevation helps. Draw on Ramp and Runway for restraint, Drivetrain and Fathom for metric hierarchy, and Hex Threads and ThoughtSpot for conversational interaction. Design original layouts and assets.

### M4 reference hierarchy

- **Ramp** guides the compact shell, restrained accent, and the relationship between a primary trend and denser spending breakdowns. [Ramp Reporting](https://ramp.com/reporting), [Ramp reporting interface](https://support.ramp.com/hc/en-us/articles/6048244057747-Real-Time-Reporting)
- **Hex Threads** guides the open analytical report, editable follow-ups, and expandable evidence. FinSight exposes executed tools and verified calculations from its own API. [Hex Threads](https://hex.tech/product/threads/), [Threads workflow](https://learn.hex.tech/docs/explore-data/threads), [Hex report screenshot](https://learn.hex.tech/docs/agent-management/observability)
- **Fathom** guides period and comparator controls, financial terminology, and the density of budget variance tables. [Fathom Financial Analysis](https://www.fathomhq.com/features/financial-analysis), [Period and comparator controls](https://support.fathomhq.com/en/articles/2945008-view-your-financial-statements), [Actuals and budget screenshot](https://www.fathomhq.com/blog/new-enhanced-actuals-vs-budget-reporting)
- Secondary references inform numerical density, accounting sections, scoped follow-ups and variance presentation. [Syft Dashboards](https://help.syftanalytics.com/en/articles/9041125-create-a-dashboard), [ThoughtSpot Conversational Analytics](https://www.thoughtspot.com/product/conversational-analytics), [Drivetrain Financial Reporting](https://www.drivetrain.ai/use-cases/financial-reporting), [Runway financial planning](https://intelligence.runway.com/)

| Token | Value | Role |
| --- | --- | --- |
| Foreground/sidebar | `#242B23` | Primary text and dark shell |
| Brand accent | `#C4D98B` | Active navigation, action fills with dark text |
| Background | `#F4F5F0` | Workspace |
| Surface | `#FFFFFF` | Report, table and input surfaces |
| Muted foreground | `#666D62` | Secondary text on white or workspace |
| Border | `#E0E3D9` | Decorative separators |
| Tinted surface | `#E8EDDD` | Selected context or calculation details, with primary text |
| Analytical primary | `#526D50` | Main data series |
| Analytical secondary | `#8C96B5` | Secondary fills paired with outline, shape or line style |
| Analytical secondary ink | `#596788` | Secondary strokes, chart marks and text on light surfaces |
| Favorable / unfavorable | `#365C3F` / `#943D35` | Variance direction with text or icon |
| Warning / error | `#78571D` / `#A12C30` | Warnings and failures with explicit labels |
| Control boundary / light-surface focus | `#858C7D` / `#365C3F` | Boundaries that convey a control and visible focus. Use the accent for focus on the dark shell. |

Use **Manrope** for headings, branding and prominent metrics, **IBM Plex Sans** for navigation, body, tables and assistant prose, and **IBM Plex Mono** for calculation details. Load only necessary weights. Use tabular numerals for figures, right-align comparable values, format money with `en-GB`/GBP, and preserve pence in detailed tables and calculations. Label charts with units and clarify when displayed values are rounded.

### Contrast decisions

Calculated from the specified hex pairs. Check rendered states again during M5, including opacity, antialiasing, keyboard focus and adjacent chart series. Target WCAG 2.2 AA, including 4.5:1 for normal text and 3:1 for essential non-text indicators. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

| Pair | Ratio | Use |
| --- | ---: | --- |
| Foreground on workspace / white | 13.27:1 / 14.53:1 | Body and numbers |
| Muted on workspace / white / tint | 4.88:1 / 5.35:1 / 4.48:1 | Use primary foreground on tint |
| Dark foreground with accent / accent on white | 9.44:1 / 1.54:1 | Use dark text on accent fills. Add a distinct required boundary or focus state on light surfaces. |
| Decorative border / control boundary on white | 1.30:1 / 3.47:1 | The decorative border cannot identify interactive boundaries on its own |
| Control boundary / focus on workspace | 3.17:1 / 6.95:1 | Visible controls and focus |
| Analytical primary / secondary fill on white | 5.73:1 / 2.94:1 | Use the darker secondary ink for essential strokes (5.64:1 on white). Distinguish series by label or line style as well. |
| Favorable / unfavorable / warning / error on tint | 6.37:1 / 5.91:1 / 5.53:1 / 6.03:1 | Include readable text or icon with color |

## Application shell

- Provide two primary destinations, **Financial Overview** and **Ask FinSight**. Display the company and synthetic-data disclosure in the shell and answer provenance. Omit settings, account or export controls without an implemented workflow.
- Desktop uses a compact fixed-width navigation column and a fluid main workspace. At tablet widths, compact navigation and stack analytics sections as space narrows. Mobile uses an accessible drawer or compact header, one reading column, and a composer that stays usable with the on-screen keyboard.
- The desktop sidebar is approximately 232 px. Use 26–30 px page headings, 16–18 px section headings, 28–32 px prominent values, 14 px body copy and 12–14 px financial tables.
- Test at 1440, 1024, 768 and 375 px and at 200% zoom. Allow horizontal scroll only within wide tables with an accessible label and visible cue. Keep keyboard focus visible and unobscured. Use accessible shadcn/ui primitives, dialogs with focus return and Escape handling, and touch-friendly controls meeting the 24 CSS px WCAG minimum or its spacing exception. Aim for 44 px on primary mobile controls.

## Financial Overview

1. Company, period picker and labeled comparison basis. Keep the same period on refresh via validated URL state. Show a separate as-of date in the receivables section.
2. Four aligned KPI cells with clearly labeled deltas. Use percentage points for margin change. Tag unavailable comparisons with a reason and avoid marking expense increases as favorable.
3. Monthly revenue and expenses, with operating profit as an independently distinguishable series. Permit reading exact values in a table.
4. Expense breakdown, customer ranking, actual versus budget and outstanding receivables. Use aligned columns, a clear zero baseline where relevant, and distinct styles for actual and budget.
5. Entry points such as **Ask about profit changes** in the relevant section. Move to Ask FinSight with a visible period and editable question. Submission remains intentional.

Place the KPI cells in one strip with separators. Give the performance chart the larger column and use a narrower column for the expenses breakdown. Follow with customer revenue and concentration, budget variance and receivables.

## Ask FinSight

- Place local conversation history and **New conversation** in a secondary area on desktop and a drawer on mobile. Provide an empty state with a few editable suggestions covering drivers, concentration, budgets and aging. New conversation starts with fresh context. History is specific to this browser.
- Make answers report-like. Show the resolved period or as-of date under the answer summary, followed by key findings, relevant KPIs, charts and tables. Collapse calculation formulas, input totals, tool executions and source references under **Calculation details**. Make verified figures legible independently of explanatory text.
- Center completed conversations in a single report column. Tint the user’s question and leave the analytical response open. Keep charts and tables inline with their respective answer and keep the composer accessible while scrolling.
- Keep the composer clearly labeled. Support Enter to submit and Shift+Enter for a line break, with an explicit send control. During a request prevent duplicate submission, retain the question and announce progress in a polite live region. Loading text describes only actual request state. Completed tool activity reflects recorded executions.
- For clarification, keep the thread and offer a focused period or metric question. Unsupported requests explain the supported alternative when applicable. Show actionable timeout, provider and validation errors, preserving the draft for explicit retry. Give quota reset timing when known and keep Overview accessible. Handle Turnstile expiration with a fresh challenge before retry.
- Provide accessible chart titles, labels, keyboard-accessible exact values through tables, and tooltips as enhancement. Treat unavailable values as gaps or explicit missing cells and retain zero as a plotted value. Use plain text and typed report components for model output.
