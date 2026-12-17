# Changelog

## 1.3.0 — 2026-12-17

- New application: an optional Database section to use an existing database or create a new one, with default or custom variable names. The first deploy already has the database variables.

## 1.2.2 — 2026-12-14

- After installing the GitHub App on github.com, Settings → Integrations finishes the GitHub connection on its own (needs LH-API 1.4.3). An install that waits for an organization owner's approval shows a message instead.

## 1.2.1 — 2026-12-14

- Show the DigitalOcean integration and cluster management only to platform admins. Other workspaces create databases on the clusters Legacy Hosting offers.

## 1.2.0 — 2026-12-14

- New Databases page: create MySQL databases on an available cluster, show connection details (host, port, user, password, database, URI and CA as base64), rotate the password and delete databases.
- Connect a database to an application with default variable names (`DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE`, `DB_CA_BASE64`) or your own, then restart the application to apply them. The application page lists connected databases and their variable names.
- Connect DigitalOcean under Settings → Integrations, and list, create, register, share and delete DigitalOcean managed database clusters from the Databases page.

## 1.1.6 — 2026-12-12

- Offer `dotnet` as a process executable and accept `dotnet` install, build and check commands when creating or editing an application.

## 1.1.5 — 2026-12-04

- Keep the domain retry button on the same line as the domain, after the certificate column.

## 1.1.4 — 2026-12-04

- Explain node port conflicts on application create instead of reporting a name or hostname clash.
- Update Vite to 8.4.1 (GHSA-587h-7wmj-h5pm).

## 1.1.3 — 2026-10-06

- Normalize package-manager lock metadata for clean, reproducible Linux release builds.
- Check that CI leaves release inputs unchanged and report changed paths when the release clean-worktree gate fails.
- Include the separate-process hostname fixes and dependency security update from 1.1.2, whose release build was blocked before signing or deployment.

## 1.1.2 — 2026-10-06

- Explain full-hostname requirements for additional public Web/API processes.
- Report saved settings separately from incomplete DNS/proxy setup and provide retry guidance.
- Display actionable errors for unconnected Cloudflare zones, hostname conflicts and shared-alias misuse.
- Add desktop/mobile regression coverage for separate-hostname edits and provisioning warnings.
- Update the transitive build dependency `source-map-js` to 1.2.2 to resolve GHSA-68fv-2mgg-jv7q and pass the release security gate.
