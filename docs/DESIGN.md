# InsureCRM design proposal

**Design for an agent starting the day with a renewal list.** The first screen should answer who needs attention, which policy is involved and what action is available. Keep numbers aligned and actions predictable across screens.

## Page structure

- Desktop shell uses a 224px collapsible navigation rail, compact account header and 24px content gutters. Keep Dashboard, Policies, Add Policy, Referrals, Claims and Settings. Use a single route definition for current state, labels and icons. Mark the current destination with aria-current and a visible indicator.
- Dashboard opens with a title and Add policy. Follow a compact summary with Expiring soon, then recent policies, distribution and charts. Show the reporting period next to premium. Keep date controls local to that metric.
- Policies opens with search, type, status, family grouping and Clear filters. Place company premium reporting below the results or in a disclosure. Show the result count and page scope. Keep search terms containing personal data out of URLs and persistent storage.
- Policy detail leads with customer, policy number, status and end date. Group coverage, contact, family and referral details below. Keep Edit visible and destructive actions separated. The renewal alert links to existing actions only.
- Add and edit share section patterns for customer, coverage, type-specific details and related records. Keep the existing PDF import and manual entry paths. Put correction hints beside extracted values. Preserve field order where dependencies require it.

## Proposed tokens

| Role | Light | Dark |
|---|---|---|
| Canvas / surface | #F5F7FA / #FFFFFF | #101820 / #182430 |
| Text / secondary | #172633 / #475969 | #F1F5F9 / #BCCBD7 |
| Primary fill / label | #155A9C / #FFFFFF | #94CAFF / #102030 |
| Active text / background | #146042 / #E5F6EE | #91E4BE / #163C31 |
| Due text / background | #804000 / #FFF2D7 | #FFD38C / #463215 |
| Expired or error text / background | #982331 / #FDEBED | #FFB8BE / #481F29 |

Keep Inter. Use 24/32 semibold page titles, 18/26 section titles, 14/20 body and table text, 13/18 secondary labels and 26/32 tabular metrics. Use rem equivalents. Right-align INR amounts with existing formatters. Keep identifiers selectable and show absolute dates alongside relative deadlines.

Use 4, 8, 12, 16, 24 and 32px spacing. Start with 48px rows, 40px desktop controls, 44px touch targets and 8px corners. Use borders between rows and reserve shadows for overlays. Give status words priority over category color. Check final text contrast at 4.5 to 1 and control boundaries and focus indicators at 3 to 1 against adjacent colors.

## Shared components and behavior

| Component | Contract |
|---|---|
| PageHeader | One h1, optional breadcrumb, primary action and refresh status. |
| PolicyIdentity + existing badges | Customer link, policy number, type and text status. Same values in tables, detail and renewal previews. |
| RenewalList | Accept preview rows and optional verified total. With 10 rows and unknown total say “Showing 10 upcoming expiries” and “View all”. Show “Due today” at zero days. |
| FilterBar + PolicyTable | Use existing controlled filters. Label each input, retain focus on refresh, use column headers and separate row actions. Keep the existing pagination contract. |
| FormField + ErrorSummary | Stable input ID, associated label, required marker, hint and error IDs, aria-invalid and linked summary. Focus first invalid control after submit. |
| QueryState | Skeleton on initial load, quiet progress during refresh, Retry on failure, Clear filters on zero matches, Add policy on successful empty account. Announce changes politely. |
| Dialog | Accessible title, focus containment, Escape, return focus and clear Cancel. Show policy identity before deletion. Preview recipient and message before opening WhatsApp. |

## Responsive intent

At 1024px and above retain the table. At 768–1023px collapse navigation and allow horizontal scrolling within the table if necessary. Below 768px keep bottom tabs, a single-column form and policy summaries with name, number, expiry, premium and actions. Keep all other fields available through detail. Avoid duplicate focusable desktop/mobile controls. Reserve bottom space for the safe area and any action bar. Test the software keyboard and 200% zoom. Respect reduced motion and provide a text equivalent for chart values.
