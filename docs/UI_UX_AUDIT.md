# InsureCRM UX audit

24 December 2026 · Working tree including the existing globals.css edits · Review only

**First priority — protect the morning renewal review.** An agent with 14 policies due could read “10” on the dashboard, assume the queue is complete and miss four follow-ups. This is a source-derived scenario.

## Evidence and limits

I reviewed source and rendered the dashboard shell and DashboardClient to static React HTML in a disposable copy with one synthetic motor policy. The markup contained ₹12,500 premium, a three-day deadline, eight type counts, the expiry list and recently added records. No customer records, production configuration or outbound messages were used.

Next dev failed to bind to loopback (EPERM). Standalone browser launches failed and the integrated browser blocked local file navigation. No live session, hydrated charts, screenshots, pixel measurements, keyboard tests or responsive behavior were verified. Findings below describe code paths and risks. The [plan](UI_REDESIGN_PLAN.md) specifies browser checks.

## Architecture and constraints

- Next.js 16 App Router and React 19. middleware.js protects dashboard and admin routes. src/app/dashboard/layout.tsx checks the NextAuth session and wraps pages with Sidebar, TopBar and MobileTabBar.
- Dashboard page.tsx reads agent-scoped Mongoose records in parallel. DashboardClient receives serialized data and fetches updates and analytics separately. A browser API stub alone cannot isolate this page.
- Under src/app/dashboard/customers, CustomersContent uses TanStack Query, filters, pagination, family grouping and optimistic deletion. A Customer document carries policy fields. Avoid inferring unique people from record counts.
- NewCustomerForm handles conditional insurance fields, family and referral inputs, validation and cache invalidation. Shared badges, global CSS, Lucide and Recharts are useful foundations. Preserve the current routing and data boundaries.

## Findings by impact

Paths below are relative to src. P1 affects task correctness or access. P2 affects speed and consistency.

| ID | Evidence | Agent impact and recommendation |
|---|---|---|
| P1.1 Renewals | app/dashboard/page.tsx and app/api/dashboard/stats/route.ts cap expiry results at 10. DashboardClient.tsx lines 118 and 223 derive an analytics total but display array length. | Label the preview explicitly. Use an existing verified total only when its date window and scope match. Always provide access to the filtered list. |
| P1.2 Failed lookup | app/dashboard/customers/CustomersContent.tsx lines 179 and 402–450 default to an empty array and render the error separately from the empty branch. | A failed initial request can suggest adding a customer. Give failure precedence and offer Retry with filters intact. Preserve stale rows on refresh failure. |
| P1.3 Reporting | app/dashboard/DashboardClient.tsx lines 75–114 log failures or clear busy state without explaining failure. Range selection changes before the result arrives. | Previous premium can appear under a new period. Keep the last successful period beside its value and expose failed updates locally. Test out-of-order responses. |
| P1.4 Contact dialog | components/WhatsAppModal.tsx lines 97 and 124–127 open an external composer and use a clickable overlay without dialog semantics. | Keyboard users may lose context. Name the dialog, contain and restore focus, allow Escape and distinguish opening WhatsApp from delivery. |
| P1.5 Validation | app/dashboard/customers/new/NewCustomerForm.tsx lines 150–155 and 1319–1325 render labels and error spans and set errors without first-error focus or described-by wiring. | An invalid field can be far above Save. Link a summary to fields and announce each error. Retain entered values and validation rules. |
| P2.1 Navigation | components/Sidebar.tsx and MobileTabBar.tsx duplicate route matching. Dashboard/Home and Add Policy/Add vary. Policies maps to customers while empty copy counts customers. | Share route definitions and current-page state. Use policy language for records and customer language for people. Keep familiar URLs. |
| P2.2 Work order | DashboardClient.tsx places type breakdown and chart component before ExpiringPoliciesClient. Static HTML confirms all eight type entries precede the due list. | Put expiring records above analytics. Keep the existing detail alert and View all path to customers?filter=expiring. |
| P2.3 Tables | CustomersContent.tsx lines 240–396 and 599–660 place company reporting before lookup, use placeholder search and row click navigation alongside actions. | Lead with search, label filters, provide a primary text link and separate destructive controls. Scope family grouping and pagination clearly. |
| P2.4 Visual system | app/globals.css includes 11.5px form hints, 12px expiry metadata and repeated 767px rules. DashboardClient hard-codes category colors. | Small deadlines and competing hues can impede scanning. Consolidate type, spacing and semantic tokens. Verify both themes and mobile bottom clearance. |

Keep the existing search by name, phone or policy number, separate filtered-empty copy, skeleton rows, date shortcuts, safe-area handling and reduced-motion rules. Verify interactive behavior before deciding which styling needs replacement.
