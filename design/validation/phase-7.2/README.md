# Phase 7.2B–C browser validation

`home-1440x900.png` and `home-390x844.png` show the built application running against an isolated local FastAPI instance. The counts, report titles, and posts shown are browser-test fixtures. The city photograph is credited licensed editorial imagery. The map uses the existing MapLibre basemap.

The desktop and mobile Home crops were the visual benchmarks. The final pass tightened the hero, kept the mobile report action central, allowed two lines for mobile card titles, and aligned the impact strip and map panel. The desktop header follows the finalized navigation contract. Issue and evidence photos require real report media from the API. The screenshots show the corresponding placeholders. The editorial photograph is intentionally hidden at phone widths to match the mobile crop.

Checked 1440×900, 1280×800, 768×1024, 390×844 and 375×812 for horizontal page overflow and navigation. Also checked manual city selection and persistence, Explore-to-Home city synchronization, denied location permission, coarse coordinates and a matched city with a stubbed geocoder response, server-authenticated workspace redirects, citizen registration, CSRF logout, and light-surface contrast with the legacy dark preference enabled.
