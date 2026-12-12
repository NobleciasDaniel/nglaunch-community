# Versioning and release policy

- NgLaunch follows Semantic Versioning. Community and Pro share version numbers.
- **Patch:** bug fixes, rule-data refreshes that do not change rule semantics.
- **Minor:** new rules, commands, options or report fields (additive JSON changes).
- **Major:** removed/renamed commands or options, changed exit-code semantics, or a JSON schema major.
- Rule IDs are permanent. A rule's `revision` increases when its logic changes; findings record it.
- Rule data is reviewed monthly; `npm run rule-data:check` fails when sources are older than 120 days.
- Every release ships CHANGELOG notes, SBOMs, SHA-256 checksums and reproducible tarballs.
