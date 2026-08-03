# RedCell — Licensing & Resale Discipline

RedCell is a product you sell. A single non-compliant dependency in the resale path can force you to
open-source your work or expose you legally. Treat licensing as a build gate, not an afterthought.

## Allowed in the resale path
**MIT · Apache-2.0 · BSD** (2/3-clause) — or a commercial license you actually hold.

## Handle with care / isolate
- **AGPL / GPL / other copyleft:** only behind a network boundary (a separate service called over
  API/MCP), never linked into your code. Prefer avoiding entirely.
- **Source-available / research / non-commercial licenses** (e.g. **CAI**): **do not use at all.**
- **Metasploit Framework:** BSD framework is fine; Rapid7 marks and Pro features are not — integrate
  the OSS framework only and keep branding clear.

## C2 / post-exploitation frameworks (the Sessions layer)
RedCell brokers interactive sessions from existing frameworks behind one Sessions abstraction; it
does not build an implant. Integrate each per its license:
- **Metasploit Framework (BSD-3)** — integrate via `msfrpcd`; in-process/API use is fine. Meterpreter.
- **Mythic (BSD-3)** — integrate via its GraphQL/REST API + Docker agents; permissive, container-native.
- **Sliver (GPL-3.0)** — ⚠️ **copyleft.** Run it as a **separate service and call its gRPC API**; never
  link or vendor its code into the resale core. The network boundary keeps GPL off your product.
- **Pupy (BSD-3)** — permissive but less maintained; support optionally, don't depend on it.
Whatever the backend, the operator UX, scope enforcement, and audit are **yours** and stay uniform.

## PentAGI specifically
- Top-level license is **MIT** (forkable, rebrandable, resellable).
- ⚠️ It ships a **bundled EULA** and has a **large transitive dependency tree**. MIT on the repo does
  **not** guarantee every dependency underneath is resale-clean.
- **Before shipping commercially:** (1) read the EULA and confirm it doesn't add resale restrictions;
  (2) run a full dependency license scan; (3) have counsel sign off. This is a lawyer-review item,
  not an eyeball check.

## CI gate (must pass to merge/deploy)
- Generate an **SBOM** (Syft) and scan (Grype/FOSSA); fail the build on any license outside the
  allowed set.
- Re-run on every new dependency, tool container, and MCP adapter — the engine's surface is where
  risk hides.
- Maintain `LICENSES.md` (or `THIRD_PARTY_NOTICES`) enumerating every bundled component + license.

## Branding
Replace the `RedCell` codename and all PentAGI branding with your own before launch (see
`packages/design-system` white-label token). Do not ship upstream marks.
