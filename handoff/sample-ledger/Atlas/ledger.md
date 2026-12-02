# Project Atlas: Ledger

Mobile app relaunch. Sponsor: Dana Whitfield. PM: Alex Moreno.
Last updated: 2026-11-24

## Facts
- **ATLAS-F-001**: Current app has 182,000 monthly active users (Oct 2026 analytics).
- **ATLAS-F-002**: Approved budget for the relaunch is $480,000, of which $95,000 remains (as of 2026-11-20).
- **ATLAS-F-003**: Payments provider contract with LedgerPay ends 2027-03-31.
- **ATLAS-F-004**: App store review currently takes 2–4 business days.

## Decisions
- **ATLAS-D-011** (2026-09-15, Steering): Launch date is **2026-12-15**. Owner: Dana. Status: superseded by D-014.
- **ATLAS-D-012** (2026-09-29, Steering): Offline sync is in scope for the relaunch. Owner: Priya. Status: active.
- **ATLAS-D-013** (2026-10-13, Product): Dark mode deferred to the next release. Owner: Alex. Status: active.
- **ATLAS-D-014** (2026-11-03, Steering): Launch date moved to **2027-01-19** to allow a full QA cycle on offline sync. Owner: Dana. Status: active.
- **ATLAS-D-015** (2026-11-17, Product): Use Vendor Brightline for push notifications; LedgerPay stays for payments. Owner: Alex. Status: active.
- **ATLAS-D-016** (pending): Whether to keep the legacy web checkout running after launch. Owner: Dana. Status: pending, needs decision by 2026-12-10.

## Actions
- **ATLAS-A-027**: Sam to deliver the QA test plan for offline sync. Due 2026-11-28. Status: open.
- **ATLAS-A-028**: Priya to finish offline sync conflict resolution. Due 2026-12-05. Status: open.
- **ATLAS-A-029**: Alex to send partner announcement draft to Legal before any external date is shared. Due 2026-11-21. Status: overdue.
- **ATLAS-A-030**: Jordan to triage Android crash on older devices (Android 10 and below). Due 2026-12-02. Status: open.
- **ATLAS-A-024**: Priya to migrate auth to the new identity service. Due 2026-11-07. Status: done.

## Risks
- **ATLAS-R-005**: Offline sync slips past 2026-12-05, compressing QA. Likelihood: medium. Impact: high. Owner: Priya. Mitigation: feature flag; ship with sync off if needed (flag-off path must be tested, see A-027).
- **ATLAS-R-006**: Budget overrun if extra contractors are added; only $95k remains (F-002). Likelihood: medium. Impact: medium. Owner: Dana.
- **ATLAS-R-007**: Android crash on older devices affects ~9% of users. Likelihood: high. Impact: medium. Owner: Jordan.
- **ATLAS-R-008**: Partners were told an external date before Legal review (see A-029). Likelihood: high. Impact: medium. Owner: Alex.

## Issues
- **ATLAS-I-003**: QA environment unstable since 2026-11-18; tests flaky. Owner: Sam. Status: open.

## Assumptions
- **ATLAS-AS-002**: Brightline integration takes no more than 2 weeks of one engineer.
