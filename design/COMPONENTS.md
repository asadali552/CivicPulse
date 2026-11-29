# Shared component contracts

Implement using existing frontend framework; inspect existing components before adding new ones. Bind tokens to CSS variables or existing theme layer. These are semantic contracts, not mandatory component filenames.

| Component | Visual and behavior contract |
|---|---|
| Brand / app shell | Original bold uppercase wordmark, lime mark, white header, explicit navy color, shared responsive shell. Use one navigation per viewport. |
| Citizen nav | Four text links plus Report CTA on desktop; five bottom destinations on mobile. Active state subtle lime/underline, clear aria-current. |
| Account menu | Guest Sign in; signed-in role-aware menu, notifications, sign out. Server role controls workspace. |
| Buttons | Lime + navy primary, navy + white alternative, white outline secondary, icon-only with label, disabled/loading states. Minimum 44px touch target. |
| City selector | City catalog, consent-based locate, manual choice, loading/denied/no service states. Never fake city. |
| Hero | Real selected-city editorial image or neutral fallback; navy headline and lime highlight; mobile stacked layout. |
| Issue card | Actual thumbnail or neutral category placeholder, short title, neighborhood, time, category icon, status. Card opens issue; independent keyboard-accessible secondary actions. |
| Map controls | Existing MapLibre instance, native clusters, category symbols, compact controls, attribution. Avoid duplicated controls and remounts. |
| Issue panel / sheet | Desktop contextual drawer; mobile accessible bottom sheet, focus restoration and close action. Map selection sync, no lost filters. |
| Status / category | Shared semantic tokens; labels and icons, not color alone. Map actual backend statuses to display labels. |
| Report stepper | Capture, Locate, Review; photo optional, upload preview, validation, state preserved across back/next; receipt and ID. |
| Evidence comparison | Actual before/after images, verified badge only if server confirms, alt text, no stock evidence. |
| Community post | Author, server badge, time, text, up to 3 images, linked case, reactions/comments/save/share, visibility and moderation. |
| Composer | Sign-in gate, text/photo input, city/category, preview, publish pending/error/retry; official options only for authorized roles. |
| Metrics / charts | Real API results, accessible labels, date/city scope, no fabricated trends or values. Empty/zero/unknown distinguished. |
| Work queue / task list | Compact rows, status/severity, actionable filters, details, authorized transitions. Mobile use readable cards. |
| Feedback | Skeleton, empty, permission denied, retry, toast/inline errors, confirmation for destructive actions; no silent failures. |

Use existing icon library if compatible; maintain one outline family (Lucide-style) and a consistent map symbol set. Preserve typography and layout across all portals. Do not invent UI controls to match an unsupported feature in a mockup.
