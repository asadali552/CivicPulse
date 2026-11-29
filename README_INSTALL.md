# UrbanFix | Design handoff kit

This is a repository overlay, not a replacement application. Extract into a temporary directory and merge only the supplied files into your existing UrbanFix repository. Do not extract blindly over existing files. The included AGENTS.md is an addition, not a replacement. If `design/` already exists, compare files and preserve unrelated content; the approved Contemporary Civic spec supersedes older UrbanFix visual specs only after you preserve the older version or confirm it is tracked in Git. Never overwrite backend/, frontend/, .env or user changes.

1. Inspect Git status and existing instructions. Do not reset, stash, commit or delete user changes without permission.
2. Copy `design/` into the project root, resolving collisions deliberately. Merge the handoff block in root AGENTS.md once.
3. Verify the seven original boards, seven desktop crops, seven mobile crops, documentation, JSON tokens and the visual PDF. Run `python3 -m json.tool design/tokens.json` to validate tokens.
4. Read `design/IMPLEMENTATION.md`. Install only the handoff in this task; do not change application code or install dependencies until the next phase is requested.

The original generated boards are supplied unchanged; crops isolate the device composition and may include device bezels. The PDF is a convenient overview. The old forest-green design PDF is deliberately excluded. The new lime/navy direction supersedes it. All depicted report photos, map geometry, names and statistics are illustrative; do not use them as production evidence. Branding SVG is a reconstructed concept asset, not the original vector logo. No real production photography or bundled fonts/icon libraries are included. The backend API notes are transcribed from the Phase 7.1 completion report, not independently verified against source code.
