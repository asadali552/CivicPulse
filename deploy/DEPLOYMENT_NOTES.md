# Deploy and operate UrbanFix

## Architecture and configuration

Build the Vite client in the Node 22 Docker stage. The non-root Python 3.12 runtime serves that build and the FastAPI API from the same origin. Render terminates HTTPS and polls `/api/ready`. Keep automatic deployment disabled. Vercel configuration remains in the repository, but release verification targets Docker and Render.

- Start from `backend/.env.example`. Use the deployment platform’s secret store for MongoDB, the unique administrator credential, the random reporter signing secret, and provider credentials. Keep `ALLOW_DEMO_ADMIN`, `ALLOW_MEMORY_FALLBACK` and `SEED_DEMO_DATA` false in production. Leave the frontend demo mode unset.
- Set `PUBLIC_BASE_URL` to the public HTTPS origin. Keep `CORS_ORIGINS=[]` for same-origin hosting. Restrict trusted forwarded headers to the actual ingress proxies so IP rate limits reflect clients. Omit access logs containing queries at every proxy and application layer. WhatsApp verification uses a query parameter.
- Use a transaction-capable MongoDB replica set with a dedicated database, encrypted connections and credentials scoped to that database. Set quota alerts. Production media lives in Cloudinary. Local upload storage is for development.
- Configure Stripe with test-mode credentials in staging, together with isolated Cloudinary, Gemini, recovery SMTP and WhatsApp gateway credentials. Disable optional integrations by leaving credentials unset when their features are outside the rollout. The production profile requires Stripe and Cloudinary configuration even when the staging credentials are test fixtures.
- Provision staff through the administrator-protected API after the user creates an ordinary account. Grant authority access by city and department. Link contractors to an existing verified contractor profile. Verify the new role after signing in again. The account-provisioning route, permissions and public/private boundaries are in the [API contract](../docs/API_CONTRACT.md).

## Deploy, migrate and roll back

1. Build and test the candidate in CI, including the MongoDB replica-set job. Build and smoke-test its Docker image in staging. Keep the last healthy image digest and its matching configuration revision.
2. Take a verified backup before upgrading. Restore into a separate database and start the candidate against it. Startup creates additive indexes and checks whether MongoDB supports transactions. Check legacy documents, unique-index build errors, city and scope fixtures, geospatial indexes and TTL indexes. Resolve duplicate data through an approved migration with a change log before retrying startup.
3. Require `/api/ready` to return 200 with MongoDB and verify guest browsing, staff scope, image delivery, recovery, and payment events using sandbox providers. Release approval is manual.
4. Roll back to the previous image and configuration if staging or production health degrades. Review payout holds before rolling back across a payment-workflow version. Leave additive indexes in place if the prior version supports them. Restore or migrate data separately only after assessing writes since the snapshot and obtaining approval from the incident lead.

## Backup and incident recovery

- The database owner should configure encrypted, provider-managed snapshots and point-in-time recovery where available. Set the recovery point, recovery time and retention targets with the municipal data owner before a pilot. Backups contain private data and require the same access controls as the database.
- A local restore drill can use `mongodump --uri "$SOURCE_URI" --archive=urbanfix.archive --gzip` followed by `mongorestore --uri "$RESTORE_URI" --archive=urbanfix.archive --gzip --nsInclude="$SOURCE_DB.*" --nsFrom="$SOURCE_DB.*" --nsTo="$RESTORE_DB.*"`. In the command arguments, substitute the isolated source and destination database names. Use an empty destination and restrict its credentials to the recovery environment. Compare counts for durable collections, indexes, and linked records. Expired sessions and rate buckets can age out during a restore. Never use a production destination for a drill.
- The storage owner should validate Cloudinary versioned recovery and restore private asset visibility without generating public delivery URLs. The configuration owner should retain recoverable secret versions in the secret manager and rotate any compromised credentials.
- The on-call operator should investigate readiness failures, increased 5xx responses or latency, database quota pressure, elevated AI fallback, and provider failures. Correlate with the request ID and route template. Avoid copying tokens, exact locations, citizen text, or signed provider URLs into incident tickets.
- For an uncertain payout, keep the case on hold. A finance operator should reconcile the saved offer or repair request, provider idempotency key, destination account and amount against the Stripe ledger. Record the result with an administrator before any further action. The app has no automated reconciliation endpoint. Do not retry an uncertain transfer blindly.
