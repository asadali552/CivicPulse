# UrbanFix AI

![UrbanFix AI — report city problems and track verified repairs](public/assets/urbanfix-social.png)

**Turn a citizen's photo and location into prioritized, trackable civic action.**

[Open the live demo](https://urbanfixpk.vercel.app/) · [90-second judge walkthrough](docs/DEMO_SCRIPT.md)

UrbanFix AI is an evidence-backed civic reporting and decision-support platform. Citizens report problems, AI structures the evidence, a transparent rules engine prioritizes work, and authorities coordinate verified contractors or eligible community micro-maintenance through completion.

> Hackathon submission status: functional full-stack MVP with automated frontend, backend, and responsive browser tests.

## Why it stands out

- **Action, not just reporting:** complaints move through assignment, proof, approval, and closure.
- **Explainable prioritization:** AI recommends a classification; deterministic scoring controls priority.
- **Public accountability:** receipts expose SLA state, evidence hashes, approvals, and a tamper-evident audit chain without revealing reporter identity.
- **Resilient demo:** seeded in-memory data keeps local demos working when MongoDB or external AI is unavailable.
- **Safety by design:** metadata stripping, PII screening, role-based access, CSRF protection, upload validation, and production configuration checks are built in.

## Demo flow

1. A citizen uploads a photo and confirms its location from EXIF, device GPS, a map pin, or an address.
2. AI recommends category, severity, department, confidence, and a short summary.
3. The priority engine calculates a transparent score and places the issue on the authority dashboard.
4. An administrator assigns an eligible contractor or reviews a low-risk community proposal.
5. The worker submits evidence; authority approval releases payment through the configured provider.
6. The citizen follows progress using the public complaint ID and accountability receipt.

For a presentation-ready walkthrough, use [the 90-second demo script](docs/DEMO_SCRIPT.md).

### Fast judge path

1. Open the live demo and select **View Verified Demo**—no case ID or account is required.
2. Inspect the SLA timeline, explainable priority score, before/after evidence, and accountability receipt.
3. Open **Authority Portal** and use the clearly labeled temporary judge access to inspect triage and assignment.

The landing page reports the active API, AI, database, and privacy mode so demo fallbacks are never presented as production integrations.

## Architecture

```text
React + Vite client
        │ same-origin /api
        ▼
FastAPI application ── Gemini analysis
        │              Cloudinary evidence
        │              Stripe payments
        ▼
MongoDB repository (seeded memory fallback in development)
```

The backend keeps AI recommendations separate from deterministic workflow and priority decisions. See the [API contract](docs/API_CONTRACT.md), [project structure](docs/PROJECT_STRUCTURE.md), and [engineering review](docs/ENGINEERING_REVIEW.md) for implementation detail.

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, Vite, Tailwind CSS, Leaflet |
| API | FastAPI, Pydantic |
| Data | MongoDB via Motor; in-memory demo fallback |
| Integrations | Gemini, Cloudinary, Stripe |
| Quality | Vitest, Testing Library, Pytest, Playwright |
| Deployment | Vercel, Docker, Render |

## Run locally

Prerequisites: Node.js 22+, Python 3.12+, and optionally MongoDB.

```bash
git clone https://github.com/asadali552/CivicPulse.git
cd CivicPulse
npm ci

python3.12 -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements-dev.txt
cp backend/.env.example backend/.env

npm run build
./scripts/run_backend.sh
```

Open <http://127.0.0.1:8000>. API documentation is at <http://127.0.0.1:8000/docs> and the health endpoint at <http://127.0.0.1:8000/api/health>.

If an earlier checkout already has a Python 3.9 environment in `backend/.venv`, move that environment aside before creating the Python 3.12 environment. Keep `backend/.env` for your local configuration.

Local Vite development exposes the judge demo. To include it in a demonstration build, set `VITE_URBANFIX_DEMO=true` when running `npm run build`. MongoDB is optional locally when `ALLOW_MEMORY_FALLBACK=true`.

For frontend hot reload, run `npm run dev` in a second terminal. Vite proxies `/api` and `/uploads` to FastAPI on port 8000.

## Configuration

Copy [`backend/.env.example`](backend/.env.example) to `backend/.env`. The template is safe to commit and contains no credentials.

- `GEMINI_API_KEY` enables live AI analysis; the demo remains usable without it.
- `MONGO_URI` enables persistent storage. Set `SEED_DEMO_DATA=false` and `ALLOW_DEMO_ADMIN=false` for production.
- `VITE_MAP_STYLE_URL` configures the MapLibre vector style. It defaults to OpenFreeMap Positron.
- `VITE_MAP_TILE_URL` and `VITE_MAP_TILE_ATTRIBUTION` configure the Leaflet fallback and report location picker at build time. The default is the [OpenStreetMap public raster service](https://operations.osmfoundation.org/policies/tiles/), which has a best-effort availability policy. For institutional deployments, point these variables at the approved tile provider.
- `CLOUDINARY_*` configures production evidence storage.
- `PAYMENT_PROVIDER=stripe` and `STRIPE_SECRET_KEY` enable production payment release.

Never commit `.env`; it is ignored by Git. `ALLOW_DEMO_ADMIN=true` temporarily permits the published judge login; disable it and rotate the credentials immediately after judging.

## Quality checks

```bash
npm test
npm run build
(cd backend && .venv/bin/python -m pytest -q tests)
npx playwright install chromium   # first run only
npm run test:e2e
```

For transaction tests, set `URBANFIX_TEST_MONGO_URI` to a disposable replica set. The tests create and remove uniquely named databases. GitHub Actions runs this replica-set configuration along with dependency audits, build, unit tests, Playwright, and a Docker build. See the [release readiness report](docs/PRODUCTION_READINESS.md).

## Deployment

### Vercel

Import the repository with its root as the project root. Vercel uses `index.py` for FastAPI and serves the compiled client and `/api` from the same domain. The root `.python-version` requests Python 3.12, matching CI and Docker. If a build selects a different interpreter, check the Python version and project root in its deployment log.

Set at least these production variables:

```text
ENVIRONMENT=production
ALLOW_MEMORY_FALLBACK=false
SEED_DEMO_DATA=false
MONGO_URI=<MongoDB Atlas connection string>
MONGO_DB_NAME=<database name>
ADMIN_USERNAME=<secure administrator name>
ADMIN_PASSWORD=<at least 12 characters>
ALLOW_DEMO_ADMIN=false
REPORTER_TOKEN_SECRET=<random value of at least 32 characters>
CLOUDINARY_URL=<Cloudinary connection URL>
PAYMENT_PROVIDER=stripe
STRIPE_SECRET_KEY=<Stripe secret key>
PUBLIC_BASE_URL=<deployed HTTPS URL>
GEMINI_API_KEY=<optional Gemini API key>
```

Use either `CLOUDINARY_URL` or the three separate `CLOUDINARY_*` values. Production refuses unsafe configuration instead of silently falling back to non-persistent storage.

The included `Dockerfile` and `render.yaml` support a single-service Render deployment. More detail is in [deployment notes](deploy/DEPLOYMENT_NOTES.md).

## Security and project boundaries

- Reporter contact details are protected by time-limited verification tokens.
- Uploaded images are decoded, pixel-limited, orientation-normalized, metadata-stripped, and re-encoded.
- Public text is screened for common phone, email, and national-identifier patterns; public coordinates use reduced precision.
- Community work is limited to explicitly eligible, low-risk cleanup and beautification tasks.
- Stripe transfers use one idempotency key per work order, and MongoDB production workflows require transaction support.

Please report vulnerabilities privately as described in [SECURITY.md](SECURITY.md). Contributions are welcome through [CONTRIBUTING.md](CONTRIBUTING.md).

## Team

UrbanFix AI is a hackathon project maintained by [@asadali552](https://github.com/asadali552). Contributions and feedback are welcome.

## License

Released under the [MIT License](LICENSE).
