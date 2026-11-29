# Implementation phases and Codex gates

## 7.2A — Install design handoff only
Merge files safely, validate refs and tokens, inspect existing frontend stack and identify integration boundaries. No application changes or dependency installation in setup. Report collisions and missing assets.

## 7.2B–C — Foundation + homepage (first visual gate)
Read AGENTS.md, DESIGN.md, tokens.json, COMPONENTS.md and relevant API/interaction notes. Inspect only 01-home desktop/mobile reference and full board if needed. Establish shared tokens, typography, buttons, wordmark, navigation shells, city context, unified sign-in/account entry and accessible primitives; implement Home to match approved reference, using actual backend data and licensed assets. Keep existing routes working; no unrelated page redesign. Render at required widths; compare against references, correct contrast/typography/spacing and layout; report screenshots and tests. Stop for user approval.

## 7.3A — Explore + Report
Reuse approved shell and components. Inspect 02/03 refs only. Preserve actual working MapLibre and API; implement synchronized discovery and three-step guest intake. Validate browser map and reporting, mobile sheet, tracking receipt. Stop for approval.

## 7.3B — Community + Activity
Inspect 04/05 refs only; integrate Phase 7.1 community, moderation, impact, resolutions, personal activity, notifications, guest ID tracking. Guest browsing and signed-in participation; actual metrics. Validate permission states and all supported actions. Stop for approval.

## 7.3C — Authority + Contractor
Inspect 06/07 refs only. Unified auth routing by server account_role, scoped workflows, real case data; preserve reviews, WhatsApp, SLA and Youth Escrow. Separate professional workspaces; no unsupported concept features. Test roles and resource access; stop for approval.

## 7.4 — Production integration and regression
All routes and responsive widths, visual regression screenshots after approval, accessibility, performance, real API integration, security and tests. Report exact passed/failed/skipped counts; staging verification for external providers. Use real supported capabilities, no mock production data. Report blockers and differences.

## Copyable phase prompt
Implement only the requested phase above. Read root AGENTS.md and targeted design documents and screen crops. Match approved visual composition; preserve API, map and existing business logic. Render the actual application on desktop/mobile, capture screenshots and compare with the references; iterate on discrepancies. Run relevant tests, build and report genuine limitations. Do not silently replace unavailable assets with fabricated evidence. Use tokens efficiently; no unrelated refactoring. Stop at the phase approval gate.
