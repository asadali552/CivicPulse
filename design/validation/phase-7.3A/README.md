# Phase 7.3A browser validation

## Visual refinement

| Screen | 1440 × 900 | 390 × 844 |
| --- | --- | --- |
| Home | [Desktop](refined-home-1440x900.png) | [Mobile](refined-home-390x844.png) |
| Report | [Capture](refined-report-1440x900.png) · [Locate](refined-report-locate-1440x900.png) · [Review](refined-report-review-1440x900.png) | [Capture](refined-report-390x844.png) |
| Tracking | [Desktop](refined-tracking-1440x900.png) | [Mobile](refined-tracking-390x844.png) |
| Transparency & Accountability | [Desktop](refined-accountability-1440x900.png) | [Mobile](refined-accountability-390x844.png) |

The refined Home and Report captures were compared with the approved desktop and mobile references. Tracking and the receipt use the shared design tokens. Chrome also checked layout at 1280, 1024, 768 and 375 px, including the search placeholder at the desktop breakpoint and the opaque sticky header.

The captures use isolated FastAPI fixture records. Karachi is selected while the credited Islamabad photograph remains in the hero. Tracking exercises both an overdue report with missing completion evidence and a verified resolution with two evidence panels. Photo upload and MapLibre pin selection were exercised with the AI and address-lookup fallback paths. [Editorial photo credits](../../../public/assets/editorial/README.md).

## Initial Explore and Report validation

The screenshots show the built application in Chrome with the existing live MapLibre basemap and isolated FastAPI fixture records. The report photo is a Creative Commons fixture used only in validation. Missing issue photography uses category placeholders.

| Viewport | Explore | Report |
| --- | --- | --- |
| 1440 × 900 | [Split view](explore-1440x900.png) · [Selected issue](explore-detail-1440x900.png) | [Capture](report-1440x900.png) · [Locate](report-locate-1440x900.png) · [Review](report-review-1440x900.png) |
| 1280 × 800 | [Explore](explore-1280x800.png) | [Capture](report-1280x800.png) |
| 768 × 1024 | [Explore](explore-768x1024.png) | [Capture](report-768x1024.png) |
| 390 × 844 | [Nearby issues](explore-390x844.png) · [Issue sheet](explore-detail-390x844.png) | [Capture](report-390x844.png) · [Receipt](report-receipt-390x844.png) |
| 375 × 812 | [Explore](explore-375x812.png) | [Capture](report-375x812.png) |

The first comparison showed mobile markers obscured by the sheet, an overly tight desktop map zoom on selection, a cropped contextual monument photo, and the legacy footer crowding mobile reporting. The final captures use the space above the sheet for the map, retain more context around a selected marker, and give the photo and reporting controls their own space.

Browser validation covered search, category and neighborhood filters, selecting from the list and vector map, closing details, map/list and full-map modes, mobile sheet heights, public confirmation, sign-in continuation for follow/save, reporting with and without a photo, editable review, MapLibre pin confirmation, denied geolocation, signed-in ownership, and public tracking with the private token held separately. The isolated server exercised the AI and reverse-geocoding fallback paths.

The live basemap differs from the concept map. Category, severity, status, date, and text filters operate on loaded public records and viewport results. Exact report IDs can also be looked up directly. The current backend detects duplicates during intake. Pre-submit duplicate suggestions are unavailable.

The pothole photo used in the captures is [Potholes.jpg](https://commons.wikimedia.org/wiki/File:Potholes.jpg) by Matt RF Webb, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), shown with a responsive crop. [Editorial city photography credits](../../../public/assets/editorial/README.md).
