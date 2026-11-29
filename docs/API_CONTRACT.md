# API Contract

Base URL: `http://localhost:8000/api`

## Health

- `GET /health`

## Complaints

- `GET /complaints`
- `GET /complaints/{complaint_id}`
- `POST /complaints`
- `POST /complaints/analyze` (multipart AI preview; returns permitted EXIF GPS fields when present and a 15-minute signed analysis token; does not store evidence)
- `POST /complaints/with-image` (accepts the signed preview token to avoid duplicate AI analysis, plus confirmed location source and accuracy fields)
- `PATCH /complaints/{complaint_id}/status`
- `POST /complaints/{complaint_id}/resolution-approval`

Resolution map state is derived from `resolution_approvals.contractor` and `resolution_approvals.government`. Contractor evidence plus authority approval produce a fully verified resolution; the citizen does not need an account or approval step.

Location source values are `photo_exif`, `device_gps`, `map_pin`, or `manual`. EXIF coordinates are suggestions only and require explicit confirmation. Exact accuracy and capture time are removed from public complaint responses, and stored images contain no EXIF metadata.

MongoDB storage usage is checked after inserts. Usage above `MONGO_CLEANUP_THRESHOLD_MB` is logged for operator-managed retention.

## Dashboard

- `GET /dashboard`

## Contractors

- `GET /contractors`
- `POST /contractors`
- `GET /contractors/match/{complaint_id}`

## Offers

- `GET /offers`
- `POST /offers`
- `PATCH /offers/{offer_id}/status`

## Tracking

- `GET /track/{complaint_id}`

Tracking responses include both a compact summary and an allowlisted public complaint record under `complaint` for the citizen timeline and evidence UI.

## Community Repair Funding

- `GET /repair-requests`
- `POST /repair-requests`
- `PATCH /repair-requests/{request_id}/decision`
- `POST /repair-requests/{request_id}/proof`
- `POST /repair-requests/{request_id}/release-funds`

Budget reservation is an internal workflow state. After review of submitted proof, administrator release uses the existing payment integration. Production transfers require Stripe credentials and a recipient payout account.

## Authority Operations

- `GET /operations/incidents/{complaint_id}` — complaint evidence, citizen input, AI assessment, risk flags, recommendation, contractor matches, work orders, and related funding requests.
- `GET /geo/reverse?latitude=...&longitude=...` returns a cached, approximate location from the configured reverse geocoder for user-triggered lookups.

See [Phase 7.1](PHASE_7_1.md) for the new routes, metrics, role scopes, and deployment settings. The live OpenAPI specification is available at `/openapi.json`, with Swagger UI at `/docs`.

## Civic Performance Leaderboard

`GET /api/activity/leaderboard` is public. The default is `scope=national&days=90` and returns up to 10 qualifying Pakistani cities. Pass `scope=city&city_id={id}` to rank departments within a Pakistani city from the catalog. The inclusive supported range for `days` is 30–365. An invalid scope or period returns 422. An unknown city or a city outside the national catalog returns 404.

Responses contain `scope`, `city_id`, `period` (`from`, `through`, `days`), versioned `methodology` including weights and eligibility thresholds, `rankings`, `qualified_count` before truncation and `insufficient_data`. Each ranked entry includes `rank`, `id`, `name`, `eligible_reports`, `sla_sample`, `active_cases`, `active_sla_sample`, coverage rates, the three component percentages and `score`. Insufficient-data entries include counts and coverage, with no rank or score. Null coverage denotes an empty denominator.

- Use persisted complaints created in the rolling UTC window, from inclusive through exclusive, and evaluate current operational states at `through`. Exclude demo and rejected records. Count the earliest remaining complaint per city and incident, breaking same-time ties by public complaint ID. A duplicate of a prior-period incident does not re-enter the window. Legacy complaints without incident IDs stand alone. City rankings include unassigned cases. Department rankings require a recorded department.
- Active cases with a recorded deadline at or after the evaluation time are outside the eligible denominator for verified resolution and SLA compliance. They still count in the active backlog. Closed cases, overdue active cases and active cases with unknown deadlines enter the eligible denominator.
- **Verified resolution rate** is the verified share of the eligible sample. Verification requires a resolved status, the verification flag and both contractor and government approvals. **SLA compliance rate** is the share of eligible cases with verified completion at or before a valid recorded deadline. Overdue, unverified or missing-deadline cases earn no credit. **Backlog health score** is 100 minus the percentage of active cases with valid deadlines that are overdue. Zero active cases score 100 for backlog health if the jurisdiction otherwise qualifies.
- Ranking requires at least 20 eligible cases and valid deadlines for at least 80% of the eligible sample and 80% of any nonempty active sample. Deadlines before report creation are treated as missing. Empty or insufficient samples receive no rank.
- Score is 50% verified resolution, 30% SLA compliance and 20% backlog health. Calculate from unrounded inputs and publish scores and metrics to two decimal places. Sort by published score, published verified resolution rate and eligible case count, descending, then by jurisdiction identifier ascending.

### Community additions for Phase 7.3B

`GET /api/community/posts` supports `kind=discussion|initiative` for category groups, `mine=true` for signed-in authors and `interactions=true` for reaction totals, comment counts and session-scoped `viewer` flags. The post detail endpoint returns these fields by default. `GET /api/community/saved` accepts `interactions=true`. The public app URL for a visible post is `/?post={post_id}`.

`GET /api/community/posts/{id}/comments` includes a session-scoped `owned` boolean. `PATCH /api/community/comments/{id}` updates the author's message with the same length bounds as creation and requires session and CSRF validation. Verified resolution links may carry a public `resolution_evidence` pair with nullable URLs. Official authorship and resolution verification are determined on the server.

## Release verification behavior

- `GET /api/ready` returns 503 if MongoDB fails its readiness ping. Local memory mode can report ready only when explicitly allowed.
- `GET /api/operations/queue?include_overview=true` adds `overview.metrics` and `overview.departments`. Counts include the caller’s complete eligible scope. The existing queue result is capped at 500, with `has_more` signaling an incomplete list.
- Public accountability receipts include the full incident report count and expose up to 50 linked reports, 50 assignments and 100 audit summaries. `incident_reports_truncated` describes the visible linked-report list.
- Community media is fetched through the visibility-checked media route. The Cloudinary download signature remains on the server. Responses use `Cache-Control: no-store`.
- `POST /api/whatsapp/webhook` requires `X-Hub-Signature-256` over the raw request body and a unique gateway `provider_message_id`. It accepts the normalized gateway payload. Native Meta event conversion belongs at the gateway.
- A payout with an uncertain provider result leaves the work and case on a reconciliation hold. Repeat requests do not issue another transfer. See the [reconciliation runbook](../deploy/DEPLOYMENT_NOTES.md).
