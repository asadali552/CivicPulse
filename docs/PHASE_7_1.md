# UrbanFix Phase 7.1

## Backend assessment

FastAPI and MongoDB already supported public complaint intake and tracking, a spatial map, Gemini triage with a fallback, duplicate signals, human review, SLA tracking, contractor work orders, completion evidence, signed WhatsApp intake, and Youth Escrow. Cookie sessions, CSRF protection, the audit log, and Cloudinary image validation were reusable.

The initial backend had administrator-wide rather than city and department permissions, public contractor self-registration, coarse discussion engagement, and no account recovery, personal activity, or in-app notifications. Some public responses carried nested operational fields, and the reverse geocoder cached precise lookup coordinates. Several legacy views read only a bounded sample of persisted reports.

## API and client integration

All paths below are relative to `/api`. See `/docs` for input schemas and response status codes.

| Area | Routes and behavior |
| --- | --- |
| Accounts | `POST /auth/register`, `POST /auth/login`, `GET /auth/me`, and `POST /auth/logout`. Read `account_role` and `permissions` for workspace routing. The legacy `role` field still uses `youth` and `admin` for existing clients. |
| Provisioning | `PATCH /auth/accounts/{user_id}/provision` assigns or revokes privileged roles on existing accounts. Supply city and department pairs for an authority or an approved contractor profile ID for a contractor. Public registration always creates a citizen account. |
| Recovery | `POST /auth/recovery/request` accepts an email. `POST /auth/recovery/confirm` accepts email, code, and replacement password. Codes expire after 30 minutes. A successful reset revokes existing sessions. |
| Location | `GET /geo/cities` for manual selection, `POST /geo/cities` for administrator catalog setup, and `GET /geo/reverse` for approximate lookup after location permission is granted. The existing complaint list, map, and clusters accept `city_id` and `neighborhood`. Both complaint intake formats accept them. |
| Community | `GET/POST /community/posts`, `GET/PATCH/DELETE /community/posts/{id}`. The public feed supports city, neighborhood, category, official-only, viewport, and cursor filters. Share each post using its stable public `url`. Upload one multipart image per request to `POST /community/posts/{id}/media`, up to three images per post. Media URLs honor post visibility. The legacy `/discussions` routes use the same post records. |
| Participation | `GET/POST /community/posts/{id}/comments` with optional `parent_id` for replies, `DELETE /community/comments/{id}`, `POST /community/posts/{id}/reactions`, `DELETE /community/posts/{id}/reactions/{reaction}`, `POST/DELETE /community/posts/{id}/save`, and `GET /community/saved`. |
| Moderation | `POST /community/{posts\|comments}/{id}/report`, `GET /community/moderation/queue`, and `PATCH /community/moderation/{posts\|comments}/{id}` with `remove`, `restore`, or `dismiss`. Review actions appear in `/operations/audit/{entity_type}/{id}`. |
| Activity | Public `GET /activity/city-impact` and `GET /activity/resolutions`. Citizens use `GET /activity/me` with `section=submitted\|followed\|saved\|posts\|comments`, `PATCH /activity/reports/{id}/preferences` with `followed` and `saved`, and `POST /activity/reports/{id}/claim` with the private reporter token. |
| Notifications | `GET /notifications` returns a cursor and unread count. `PATCH /notifications/{id}` accepts `read`. `GET/PATCH /notifications/preferences` reads or changes event-type switches. |
| Operations | Complaint mutations, the operations queue and incident workspace, offers, and repair decisions enforce current city and department grants. Contractors see and act on their own assignments. Administrators can correct report jurisdiction through `PATCH /operations/incidents/{id}/jurisdiction` and retain payout authorization. |

Send the session cookie with authenticated requests and `X-CSRF-Token` with authenticated writes. For complaint intake, the CSRF header opts a signed-in request into account ownership. Legacy and guest submissions remain trackable by ID. Preserve the separately returned private token for guest ownership verification. Clients should pass `next_cursor` back unchanged with the same feed filters.

Official badges are assigned server-side. A verified-resolution story links to a currently verified, real report in the same city and department. City Impact counts persisted, non-demo complaints created in an inclusive UTC date range. Active excludes Resolved and Rejected. Resolution rate divides currently resolved reports by all submitted reports in the cohort. Average resolution time uses resolved cohort members with valid timestamps. Monthly trends count reports by creation month and current resolutions by closure month, including reports created before the selected window. Verification requires a resolved report with the workflow verification flag and both contractor and government approvals.

## Migration and configuration

- Startup installs additive MongoDB indexes on existing and new collections. Existing reports and posts keep their IDs and remain readable. City and department scoped views require a verified catalog assignment. Administrators can set jurisdiction for legacy reports through the audited operation above.
- Use a transaction-capable MongoDB deployment. The database role needs index creation privileges. Check legacy duplicates on unique indexed fields, including user IDs, contractor profile user IDs, and discussion post IDs, before rollout.
- Configure `RECOVERY_SMTP_*` and `RECOVERY_FROM_EMAIL` for password reset delivery. The existing environment-managed administrator rotates credentials through deployment configuration.
- Configure `REVERSE_GEOCODER_URL` and `REVERSE_GEOCODER_USER_AGENT` to enable GPS lookup. Keep manual city selection available. The backend rounds lookup coordinates before sending them upstream and caches approximate results for seven days. Display the attribution from the API. [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/)
- Configure the existing Cloudinary integration. Community images use authenticated delivery and short-lived links issued after visibility checks. [Cloudinary authenticated media delivery](https://cloudinary.com/documentation/control_access_to_media)
- Set real administrator credentials, disable demo access, and load the approved city and department assignments before inviting production accounts. Existing Stripe, Gemini, and WhatsApp settings remain the integration points.

## Verification

Run `backend/.venv/bin/python -m pytest backend -q`. To verify indexes, scoped queries, and transactions, rerun `backend/tests/test_phase71.py` with `URBANFIX_TEST_MONGO_URI` pointed at an isolated replica set. Each test uses a separate disposable database. SMTP and reverse-geocoder calls are stubbed in tests. Live Cloudinary, payment, AI, and WhatsApp credentials require staging verification.
