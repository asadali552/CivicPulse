# UrbanFix Phase 7.4 production readiness

**Release status — Development-ready.** Local builds, a production-mode smoke check, a full civic workflow, and an isolated restore passed. The next gate is an isolated staging deployment with the actual Docker runtime, provider sandboxes, and a rehearsed recovery plan. No public deployment, production data changes, or live transfers were performed.

## 1. Initial audit findings

Docker omitted the design tokens consumed by the frontend. Production configuration could admit default demo access. A payout could race with a rework request or outlive a partial workflow update. Guest intake recorded ownership and deduplication independently of the report. Recovery, ingestion and provider failures needed tighter operational boundaries. Receipts scanned bounded samples, and the authority overview counted only the most recent 500 cases. The audit also found published Python dependency advisories.

## 2. Issues resolved by severity

| Severity | Changes |
| --- | --- |
| P0 | Closed unsafe production startup paths and demo defaults. Serialized payout claims against case updates and rework. Made the report, guest ownership and intake deduplication one transaction. Kept signed community-media URLs server-side and checked visibility on each fresh request. Updated affected Python packages. |
| P1 | Added account-level login failure throttling, revocation on administrator credential rotation, body size limits, safe error responses, readiness checks, and request correlation. Made AI outages route to human review without an invented confidence score. Wired complete scoped metrics into the authority overview and filtered demo data from production analytics. |
| P2 | Indexed receipt lookups, bounded receipt payloads, tuned MongoDB pooling, removed repeated storage quota checks from transactions, and bounded client requests and uploads. |
| P3 | Updated the deployment runbook, environment template and API contract. Added CI checks without deployment. |

## 3. Remaining blockers

- Run the Docker image and CI workflow from a clean environment. Validate Render ingress, trusted proxy settings, TLS, provider sandboxes and operational alerts.
- Verify Stripe Connect destination ownership, webhook-driven reconciliation and uncertain-transfer recovery in staging. The current payout flow records synchronous transfers and has no Stripe event consumer or reconciliation endpoint.
- Validate Cloudinary authenticated media and restore procedures, live recovery email delivery, Gemini operating limits, and the WhatsApp gateway contract with real staging credentials.
- Establish a pilot privacy policy, terms, retention and deletion procedures, and accountable owners for review, incidents and recovery. Finish accessibility checks with assistive technology and physical mobile devices.
- Paginate the complete operational queue. Headline authority counts are exact and the drill-down still has a 500-case window. The legacy dashboard and analytics endpoints mark detailed distributions as sampled where applicable.

## 4. Security verification

Server-side permission tests covered citizen escalation, scoped authority access, contractor assignment ownership, role provisioning, payment permissions, and moderation. Additional checks covered CSRF, secure session cookies, recovery expiry and reuse, credential rotation, body and image validation, public receipt redaction, webhook replay, and request correlation without raw query strings. Production smoke verified rejection of default admin credentials and the demo WhatsApp endpoint. Guest tracking remains public. Private ownership proof is issued only to the original intake caller for verification and is stored as a hash. Passwords use salted PBKDF2-SHA256. A comprehensive independent penetration test remains pending.

## 5. Civic workflow validation

A guest photo submission went through simulated AI, human review, scoped departmental routing, contractor dispatch and acceptance, work, proof, authority verification, rework and new proof. An administrator then approved simulated settlement. The verified result appeared in public tracking, the accountability receipt, recent resolutions, leaderboard rankings and an official community post. The browser checked scope rejection and contractor isolation. The backend suite additionally covered guest ownership and notifications, personal activity, duplicate intake, case transitions, failed images, overdue cases, moderation, recovery and uncertain payment retries. Live provider events and a full separate reassignment journey were outside the browser run.

## 6. Automated checks

| Check | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Backend pytest with MongoDB replica set | 49 | 0 | 0 |
| Frontend Vitest | 15 | 0 | 0 |
| Repository Playwright tests, Chrome desktop and mobile | 6 | 0 | 0 |

The Vite build and a build using the Docker frontend stage’s file set passed. The backend suite reported two TestClient dependency deprecation warnings. The pinned Python runtime and development audit and the npm audit returned no known advisories on 29 November 2026. A production-mode local smoke test passed with inert provider settings. The Docker executable was unavailable on the validation host.

## 7. Performance

Local FastAPI and MongoDB, warmed fixture of 67 reports, eight concurrent requests. These measurements exclude network delay to staging, remote providers and municipality-scale ingestion.

| Endpoint | Requests | Requests/s | p50 | p95 | p99 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Public complaints, limit 24 | 144 | 422 | 18.6 ms | 24.0 ms | 27.1 ms |
| Public receipt | 24 | 537 | 11.9 ms | 21.6 ms | 22.6 ms |
| City impact | 20 | 629 | 11.7 ms | 16.3 ms | 16.3 ms |

A separate MongoDB query comparison used 10,000 synthetic documents in each of complaints, offers and audit events. The median of 12 runs fell from 2.18 ms for the previous 500-record scans to 0.69 ms for indexed receipt reads. The initial City Impact burst hit the configured 30-per-minute limit. The successful sample stayed within that limit. The main JS bundle was 100.57 kB gzip. The lazy MapLibre chunk was 300.53 kB gzip, and its worker was 556.63 kB before compression. Map download, device rendering and shared-network limits still need staging tests.

## 8. Responsive and visual verification

The actual application was inspected at all six requested viewport sizes. Captures cover desktop and mobile citizen views, Authority, Contractor and Administration, plus loading and failure states. The relevant approved references were compared for layout and visual identity. The centered report flow and compact dashboards retain the approved later refinements. Keyboard focus, dialog exit, touch targets, navigation and reduced motion were sampled. WCAG AA and cross-browser conformance remain unverified. [View the screenshot index](../design/validation/phase-7.4/README.md).

## 9. Database and migrations

MongoDB 7.0.31 replica-set tests exercised real transactions, indexes, unique constraints and location queries alongside the memory tests. Compatibility checks covered older dates, sessions, report IDs and legacy resolution fields. Startup indexes remain additive. Test the index build and rollback against a sanitized copy of representative municipal data before a pilot. Queue metrics use the complete eligible scope. Public leaderboard calculations exclude demo and rejected records and deduplicate incidents across reporting windows. A score requires at least 20 eligible reports and 80% SLA data coverage, with weights of 50% verified resolution, 30% SLA compliance and 20% backlog health. Insufficient data is reported separately.

## 10. Deployment and monitoring

The single-service Docker build serves the static frontend and FastAPI on one origin, with external MongoDB and Cloudinary. The container runs as a non-root user and the Render health check uses `/api/ready`. CI checks dependencies, backend compilation and tests, the frontend build, and Docker. Manual release remains required. Structured route-template logs include request ID, status and latency. Provider failures and quota pressure are logged. Alert routing and retention still need configuration. [Deployment and incident runbook](../deploy/DEPLOYMENT_NOTES.md).

## 11. External integrations

| Integration | Verified locally | Pending in staging |
| --- | --- | --- |
| Gemini | Structured parsing and timeout/fallback paths, guided human review, browser fixture | Live model availability, quotas, multilingual accuracy and failure monitoring |
| Cloudinary | Image validation, re-encoding, mock authenticated fetch and moderation denial | Real upload, authenticated delivery, quota, retention and recovery |
| WhatsApp | Signed normalized payload and duplicate replay | Native Meta event conversion at the gateway and signed end-to-end delivery |
| Stripe and Youth Escrow | Simulated payout, authorization, state guards, uncertain-result hold and retry protection | Sandbox transfers, destination controls, recovery and event reconciliation |
| Email and notifications | Simulated recovery delivery and single use, persisted notifications and preferences | Real SMTP delivery and mail-domain configuration |
| Maps and geocoding | MapLibre, clusters, city selection, issue synchronization and fallback tests | Mobile-network reliability and provider suitability for pilot volume |

OpenFreeMap permits commercial use and provides best-effort service. Check OpenStreetMap’s tile usage policy for the raster fallback and configure a compliant reverse-geocoding endpoint under the relevant policy. [OpenFreeMap terms](https://openfreemap.org/tos/), [OSM tile policy](https://operations.osmfoundation.org/policies/tiles/), [Nominatim policy](https://operations.osmfoundation.org/policies/nominatim/).

## 12. Backup and recovery

Restored 127 documents from the isolated MongoDB archive with zero restore failures. Verified matching index names, durable collection counts, and the restored verified case, linked work order and official post. Expiring rate buckets are excluded from stable-count comparisons. Cloudinary restore, point-in-time recovery, configuration recovery and RTO/RPO remain unverified. The runbook defines the drill and who should own each recovery path. [Recovery procedure](../deploy/DEPLOYMENT_NOTES.md).

## 13. Known limitations

- Report evidence currently uses public Cloudinary delivery for public cases. Community media is visibility-gated. Uploads strip metadata, but faces, plates and contextual identifiers can still be visible. Staff need a review and takedown process. A failed write after a successful upload can leave unused media for later reconciliation.
- Availability depends on an isolated MongoDB replica set and the public map providers. Rate limits shared by an ingress or NAT need staging validation. The legacy analytics sample is limited to 500 for detailed accountability timings, and the full operational queue needs deeper pagination.
- The client uses browser camera/file and GPS APIs, same-origin cookie authentication, configurable API origin, safe-area styling and an offline shell. Capacitor would require native permission and session handling, explicit origin policy and a retry plan. No native apps, offline mutations or push delivery were added.

## 14. Recommendation

**Development-ready.** Advance to isolated staging once CI builds and runs the container. Require live sandbox integrations, municipal-scale performance checks, accessibility review, verified provider and configuration recovery, and privacy sign-off before a limited pilot.
