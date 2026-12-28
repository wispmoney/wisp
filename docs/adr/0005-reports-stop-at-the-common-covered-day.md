# Every report stops at the common covered day

Every report Wisp answers, on the web, through the AI tools and through access tokens, counts its accounts through their common covered day: every shown account, or the ones a report scope chooses. A period it can't count is unknown, and its totals are null, never zero (`ReportScope` in `packages/contracts/src/dashboard.ts`). One module decides that day for every read (`apps/api/src/app/modules/banking/reports/report-scope.service.ts`).

Banks update at different times, and an imported statement stops on the day it was exported, so the newest covered day across accounts is often days ahead of some of them. Counting to the newest day makes a late account's missing days look like days without spending, and a total stops on a different day than the chart or the recurring payments next to it. With one day for every read, the figures on one screen add up, and the AI assistant reports the same figures the app shows.

The cost is that one late account holds every total back until it updates. An account more than `MAX_DAYS_BEHIND` days behind takes no part, so a forgotten account can't hold reports back for good. One account's own line in its details may go on past its last covered day, faint, with that day's balance (`outOfDate=carryOn` in the balance trend); no report counts it. When every account is that far behind, reports count through the newest of their days, so an owner who only imports old statements still sees them.

A response without a scope has the scoped shape: totals that can be null, and a scope that names the accounts counted and the ones ending the count early. AI tools and token clients have to read null as unknown, not as zero; the tool descriptions say so.

Counting transactions by category without a scope (`allCategories` in the breakdown) is not a report. It matches the transaction list's category filter, so it counts every account, hidden ones too, through the day asked for.
