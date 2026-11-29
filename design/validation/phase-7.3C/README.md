# Phase 7.3C workspace validation

| View | 1440 × 900 | 390 × 844 |
| --- | --- | --- |
| Authority overview | [Desktop](authority-overview-1440x900.png) | [Mobile](authority-overview-390x844.png) |
| Municipal work queue | [Desktop](authority-queue-1440x900.png) | [Mobile](authority-queue-390x844.png) |
| Human review | [Desktop queue](authority-review-1440x900.png) | |
| Proof verification | [Administrator desktop](authority-proof-1440x900.png) | [Scoped authority mobile](authority-proof-390x844.png) |
| Contractor overview | [Desktop](contractor-overview-1440x900.png) | [Mobile](contractor-overview-390x844.png) |
| Contractor evidence and payments | | [Evidence form](contractor-evidence-390x844.png) · [Demo settlement](contractor-payments-390x844.png) |

The Chrome checks used an isolated MongoDB replica set and covered 1440, 1280, 768, 390 and 375 px. The approved authority and contractor crops guided navigation, metric hierarchy and photographic treatment. The desktop uses one collapsible sidebar. Mobile uses five destinations with secondary tools in More and fullscreen case details. Operational counts reflect the records available within the signed-in scope. Payment entries come from recorded work orders.

The lifecycle started with a guest photo report. A scoped authority corrected the AI classification, assigned responsibility and dispatched work. The assigned contractor accepted, started work and uploaded proof. An authority recorded government verification, requested rework and verified that the original sign-offs were cleared. A contractor resubmitted evidence and an administrator completed settlement through the demo ledger. The verified case appeared in public tracking and Activity, changed national ranking inputs, and supported an official resolution story.

The test also covered foreign-jurisdiction denial, unauthorized contractor actions, administrator-only payment release, guest tracking, return to the public platform, sidebar collapse, and queue filters after closing a case. The regression suite exercised signed WhatsApp intake and Youth Escrow through demo settlement. The workspaces' management entry points for both were checked in Chrome.

Both proof images use the same [licensed validation photograph](../phase-7.3A/README.md) to exercise the two-panel layout. AI output and Drive verification used isolated fixtures. Uploads used local storage and payments used the demo provider. Production credentials and transfers were outside this run.
