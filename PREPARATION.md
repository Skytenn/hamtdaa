# Repository preparation — 2026-12-15

This private repository was prepared from an explicit source-file allowlist in the local Hamtdaa application. Original application files and Git metadata were not modified or imported.

Excluded: .env.local, production .firebaserc, node_modules, build output, screenshots/review captures, logs, operational task notes and local caches. The optional map-flow fixture now requires demo-hamtdaa. Existing ISC package metadata was preserved; no new license was selected.

Validation on Node 24.21.0:
- npm ci --ignore-scripts completed: 573 packages installed; npm reported zero vulnerabilities.
- npm run build completed successfully.
- npm run typecheck completed successfully.
- npm run lint completed successfully.
- Auth/Firestore emulator suite: 5 tests passed, 0 failed, 0 skipped. Coverage includes phone verification/admin claim, pickup ETA, matching, anonymous/admin guards, Firestore authorization, concurrent reservations, PIN, chat and completion.
- Secret signature scan over the staged source allowlist found no private-key, GitHub-token, Google API-key, AWS-key, service-account JSON or Laravel-key signatures. This is a limited pattern scan, not proof against all sensitive data.

The emulator suite uses demo-hamtdaa on Auth 9198 / Firestore 8189. It does not send live SMS or access production data. The workstation's Firebase CLI was used locally; GitHub CI runs public firebase-tools major 15 and must be assessed independently.

Not validated here: real Maps/Routes, real SMS, GPS on physical devices, driver-document operations against live Storage, production deletion/retention and user consent policies. Optional browser scripts were not executed. No Firebase deployment or public release occurred.
