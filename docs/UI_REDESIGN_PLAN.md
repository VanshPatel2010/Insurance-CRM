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

## Production rollout additions · 26 December 2026

These phases extend the original presentation plan with agent workflows and server-side checks. Keep the existing ledger storage and payment mutations.

| Phase | Local implementation | Staging checks before release |
|---|---|---|
| 4 · PDF extraction | Keep PDF.js in the browser. Explain provider sharing and ask before uploading a full PDF on local failure. Limit input bytes, filter text and model fields, and retain manual entry. | Use synthetic digital, scanned and encrypted PDFs. Check declined upload, provider timeout, rate limits and absence of file contents in logs. Verify hosting upload limits. Text masking is partial and does not cover images. |
| 5 · Policy reporting | Order by creation time and descending ID before pagination. Export CSV for the current filters across pages by added date, start or expiry. Both dates are inclusive in India time. | Compare a known statement with more than 20 policies, tied timestamps and an India-midnight boundary. Check two agents, spreadsheet safety, empty results and interrupted downloads. |
| 6 · Payment handling | Open Payments for customer advances, receipts and follow-ups or switch to Referrals for settlements, edits and voids. Reuse the existing ledgers. The outstanding queue puts earliest follow-ups first. | Verify retries, simultaneous writes, the referral unique index and balances after returning to each list. Exercise keyboard and mobile navigation and account switching. |

The new views require no ledger migration. For rollback, restore the prior navigation and page code together with the corresponding API version. Retain recorded entries and request IDs. Check both balances against synthetic statements before reopening writes.

## Release checks · 28 December 2026

| Phase | Implemented | Operational requirement |
|---|---|---|
| 7 · Financial consistency | Referral payment creation, voids, referral deletion and changes to linked policies use MongoDB transactions. A shared revision on each affected member serializes writes. A stale expected balance returns 409. Extraction stops on limiter timeout. | Use a replica set or transactional sharded cluster. Confirm the unique agent and payment request ID index exists and covers nonempty IDs. Review historical duplicates before changing an existing index. Do not mix old and new writers. |
| 8 · Reproducible build | Bundle Inter from npm. Use npm ci, npm audit, ESLint, TypeScript, Vitest and the default Next build. The GitHub workflow starts an isolated MongoDB replica and requires no application secrets. | Require the verify job in branch protection. Keep an independent deploy approval. Use Node 24 to match the checks. |
| 9 · Data handling | The CRM limits raw fallback uploads to 4 MiB, keeps local parsing at 10 MiB, and requires confirmation before uploading a full document or a scan. Per agent, allow five exports per minute, up to 1,000 policies per PDF or 10,000 per CSV. Oversized PDF responses are rejected above 4 MiB. | Keep rate limiting available. Check approved recipients and retention before enabling extraction. Limit access to downloaded reports containing phone and registration details. |
| 10 · Rehearsal | Use disposable records only. Test two accounts, concurrent submissions, identical retries, simultaneous voids, refusal of stale changes, corrections and account isolation. Compare all documents and indexes in a second restored database. | Local results do not establish hosted connectivity, backup retention or provider behavior. Review hosted settings separately before deployment. |

### Provider settings

Set POLICY_AI_PROVIDERS on the server to a comma-separated selection of gemini and groq after approval. An unset list keeps manual entry available with no provider calls. Configure each selected provider's API key separately. Gemini is attempted first when both providers are approved. POLICY_AI_ALLOW_IMAGES defaults to disabled. Set it to true only if sharing unredacted scans is approved. Text masking is best effort. Keep secrets out of source, test fixtures and browser configuration.

### Verification and rollback

Run npm ci and npm audit, then npm run verify in an isolated checkout with build-only settings. To include the database tests, set LOCAL_TEST_MONGO_PORT to the port of a dedicated temporary loopback replica set. Tests create and remove a random synthetic database. Never point the test instance at shared data.

Before releasing, confirm a restorable backup and record the deployed commit. If a ledger check fails, pause financial writes, retain request IDs and reconcile both ledgers against the last verified statement. Restore a backup to a separate target before comparing records. Preserve legitimate writes since the backup. Roll back application code only to a version compatible with session revocation, payment history and idempotency. Keep writes paused if compatibility is uncertain. If AI checks fail, remove provider approval and continue manual entry.
