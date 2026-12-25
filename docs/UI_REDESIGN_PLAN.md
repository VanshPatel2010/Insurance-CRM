# UI redesign plan for approval

**Status — proposed.** No implementation authorized. Review the [audit](UI_UX_AUDIT.md) and [design guide](DESIGN.md) together. Baseline commit 75934ac includes additional working-tree styling under review. Preserve that work.

## Decision requested

Approve a renewal-first dashboard and a search-first Policies page, delivered in small frontend changes. Keep the current Next.js stack and global CSS. Reuse existing controls before introducing a dependency. Exclude new reminder storage, automatic contact, new renewal states, schema changes and route renaming.

## Delivery sequence

| Phase | Scope and dependencies | Exit test |
|---|---|---|
| 0 · Browser baseline | Run an isolated development instance with disposable test credentials and synthetic MongoDB. Disable external delivery and block outbound browser requests. Capture both themes and record task timings before edits. | Authenticated synthetic dashboard and list render. Capture viewport evidence and distinguish confirmed defects from hypotheses. |
| 1 · Correctness and recovery | Address P1.1–3 in DashboardClient and CustomersContent. Separate previews from totals, successful periods from pending periods and failed searches from empty responses. | 14 due records never produce a total of 10. Failed initial lookup offers Retry without Add policy. Failed refresh retains the last successful data and period. |
| 2 · Foundations | Introduce semantic CSS variables, shared navigation metadata, PageHeader, QueryState and Dialog. Move WhatsApp and delete confirmations onto Dialog. | One active destination per navigation surface, visible focus and correct dialog return focus. No send on opening or cancelling. |
| 3 · Daily work | Promote ExpiringPoliciesClient above analytics. Reuse policy identity, badges and FilterBar in list and detail. Keep existing family and company reporting. | Reach all expiring policies in one activation. Reach a policy from a search result in one activation. Return without losing the working selection where supported. |
| 4 · Policy entry | Share field and error patterns across create and edit. Improve PDF review, section hierarchy and phone layouts. | Correct an invalid field without re-entering valid data. Compare request payloads against baseline for all eight types. |
| 5 · Consistency | Check shared changes across claims, referrals, family pages, settings, authentication and admin. Remove superseded styles only after checking consumers. | Browser matrix passes, existing tests pass and route access is unchanged. |

## Engineering boundaries

- Keep session checks, middleware, server reads, API paths, query parameters, response shapes, model operations, date calculations and mutation semantics intact. Preserve TanStack query keys, invalidation and optimistic rollback.
- Analytics compares ISO dates from the current instant. The dashboard page first normalizes to local midnight. Check today and day 30 in UTC and Asia/Kolkata before presenting analytics as the same total. Use preview wording if scopes differ. Escalate any business-rule discrepancy separately.
- Keep server data loading parallel. Pass existing serialized values to small interactive components. Avoid duplicate queries for mobile layouts. Check response ordering for rapid range switches and profile chart rendering before adding memoization or lazy loading.
- Review each phase independently. Revert only the affected presentation change if a guardrail fails. Keep the user's existing CSS edits intact.

## Verification checklist

Use generated TEST identifiers, synthetic names and non-routable contact fixtures. Intercept external handoffs without sending. Record screenshots, console errors, action counts and time to completion for three repeated runs per task. Compare medians with phase 0. No improvement claims until measured.

- [ ] Desktop 1440×900, tablet 768×1024, phone 390×844 and 320px narrow layout. Test zoom, keyboard-only operation, screen reader labels, contrast, reduced motion, focus visibility and bottom-tab clearance.
- [ ] Seed 0, 1, 10 and 14 due policies plus yesterday, today, day 30 and day 31. Compare preview, detail alert and filtered list on initial render and refresh.
- [ ] Search by name, phone and number. Combine type and status filters, group families, paginate and clear. Exercise slow, empty, error, retry and stale-data states.
- [ ] Test long names, missing optional fields, large INR values, invalid dates, duplicate policy errors, synthetic PDF parsing failure and manual correction. Verify existing rules and no duplicate submissions.
- [ ] Cancel both dialogs by keyboard. Simulate a failed delete in disposable fixtures and confirm row restoration. Confirm WhatsApp handoff never implies completed renewal.
- [ ] Run npm test and a production build with isolated configuration. Compare request contracts and test anonymous, agent and admin route access before release.
