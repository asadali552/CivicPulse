# Phase 7.3B.1 visual validation

| Interface | 1440 × 900 | 390 × 844 |
| --- | --- | --- |
| Home | [Desktop, keyboard-focused search](home-1440x900.png) | [Mobile](home-390x844.png) |
| Explore | [Desktop, keyboard-focused search](explore-1440x900.png) | [Mobile, keyboard-focused search](explore-390x844.png) |
| Report | [Desktop capture](report-1440x900.png) | [Mobile capture](report-390x844.png) · [Form validation](report-form-error-390x844.png) |
| Tracking | [Desktop](tracking-1440x900.png) | [Mobile](tracking-390x844.png) |
| Community | [Desktop](community-1440x900.png) | [Mobile](community-390x844.png) |
| Activity | [Desktop](activity-1440x900.png) | [Mobile](activity-390x844.png) · [Loading](activity-loading-390x844.png) · [Retryable error](activity-error-390x844.png) |
| Leaderboard | [Desktop](leaderboard-1440x900.png) | [Mobile](leaderboard-390x844.png) |
| Authentication | [Desktop](authentication-1440x900.png) | [Mobile](authentication-390x844.png) · [Invalid credentials](authentication-error-390x844.png) |
| Account | [Desktop dropdown](account-1440x900.png) | [Mobile sheet](account-390x844.png) |

Chrome ran against the built frontend and a local FastAPI server with isolated fixture records. Responsive and interaction checks also covered 1280 × 800, 768 × 1024, and 375 × 812. The audit checked search focus geometry and placeholder fit, 44 px form controls, report validation, menu and dialog focus restoration, hover and pressed feedback, the opaque header, and the five-destination mobile bar. The 375 px pass included reduced motion and the app's dark preference.

The loading and error captures use a delayed 503 for City Impact, followed by a successful retry from the local API. Report photos use the [licensed test image noted in Phase 7.3A](../phase-7.3A/README.md). The ranking figures and missing-evidence states come from the isolated fixtures.
