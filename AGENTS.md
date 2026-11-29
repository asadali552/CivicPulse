# UrbanFix design instructions (handoff addition)

Apply this guidance to frontend work. When installing, merge this section into the existing root AGENTS.md; never discard prior repository instructions. Do not duplicate it on reinstall.

- Read `design/DESIGN.md` and `design/tokens.json` before UI work. Read `design/COMPONENTS.md`, `design/INTERACTIONS.md` and `design/API_INTEGRATION.md` as relevant.
- The seven approved boards in `design/references/` define the visual direction. Use only the relevant desktop/mobile crops for the current screen. The mockups are concept art, not product requirements or real data. In conflicts, explicit design rules, backend security and actual API behavior take precedence.
- Preserve the existing stack, MapLibre engine, routes where feasible, APIs and working features. No unrelated rewrites. Never turn generated mockups into background screenshots or invent production metrics, photos, authority roles or financial features.
- Implement in phases defined in `design/IMPLEMENTATION.md`. Do not advance past a visual approval gate without approval. Render actual pages at 1440x900 and 390x844, plus responsive checks at 1280, 768 and 375 px. Inspect screenshots and refine differences; run tests and build. Report genuine blockers and unverified work.
- Keep lime/navy brand, strong uppercase wordmark, warm white canvas, compact editorial layouts. No hardcoded city; guest view/report/ID tracking remain open, community participation requires authentication. Unified sign-in uses verified server account_role and permissions; never expose a production role switcher.
- Use tokens efficiently: inspect targeted files, reuse components, avoid repeating whole design documents or processing every reference per task.
