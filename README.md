# KATA — Remote OpenAlex MCP Server & Zero-Hallucination Citation Audit

KATA is a free remote OpenAlex MCP server and research workspace. Search scholarly works, check a DOI against its paper metadata, and preview repeatable research workflows. The optional $19 Citation Audit Pass checks a bibliography against OpenAlex and produces a signed verification manifest.

[Live KATA](https://kata.dharan-poduvu.workers.dev/) · [Remote MCP endpoint](https://kata.dharan-poduvu.workers.dev/api/mcp) · [Verify AI citations](https://kata.dharan-poduvu.workers.dev/verify-ai-citations) · [OpenAlex MCP setup](https://kata.dharan-poduvu.workers.dev/openalex-mcp) · [Citation Audit Pass](https://kata.dharan-poduvu.workers.dev/pricing) · [Manifest format](https://kata.dharan-poduvu.workers.dev/citation-audit-manifest)

[Production contract](docs/PRODUCTION.md) · [Security](SECURITY.md) · [Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md) | [Glama MCP listing](https://glama.ai/mcp/servers/dharan1007/kata)

[![KATA Verification](https://github.com/dharan1007/kata/actions/workflows/verify.yml/badge.svg)](https://github.com/dharan1007/kata/actions/workflows/verify.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## What KATA does

```text
research / interoperability task
            ↓
real connector or caller-authorized browser evidence
            ↓
normalize + validate + preserve explicit blocked states
            ↓
save / prioritize / annotate / demonstrate workflow
            ↓
anti-unify repeatable demonstrations
            ↓
validated portable workflow program
            ↓
UI / HTTPS / MCP / WebMCP / model schemas / CLI
```

KATA does not hide nondeterminism behind an “agent” label. Connector failures remain failures. Browser controls such as authentication, CORS, CSP, rate limits, bot challenges and Permissions Policy are evidence to respect, not restrictions to bypass. Tool arguments are schema-validated. State-changing browser/API/MCP operations are preview-bound. Cancellation is propagated through execution/state commits.

## Using the local research workspace

Use Node.js 24.x. Run `npm run build` and `npm start` in the checkout and open the printed local URL.

1. Search **Research** with Crossref or OpenAlex. Pick at least three different papers. Open **Library search, imports and saved searches** to save the search fields, reload them without a network request, filter saved papers, or export matching records as BibTeX.
2. In **Teach**, choose **Record A** and save a paper in Research. Stop the recording. Repeat with **Record B** and a different paper. To add examples, keep a completed recording before reusing its slot.
3. Under **Learn from multiple examples**, give the workflow a unique name and review the actions and variable inputs before installation. Use 2 to 64 distinct examples with matching step structure, up to 32 commands each, subject to the request size limit. If KATA cannot infer a safe common workflow, check the order and arguments.
4. Select the third paper under **Run a learned workflow**. Preview and review the title and each change. Apply and reload to confirm the saved result. The preview is tied to the current workspace. A stale preview needs another review.

Compilation sends the demonstrated paper IDs, tags and priorities to the configured KATA server. The recording UI excludes private note edits. The local reviewed replay runs in the browser. Existing remote automation and tool endpoints process submitted workspace snapshots, which may contain notes. Use a trusted server and keep backups private.

The library accepts a UTF-8 RIS subset with a required title per record, optional authors, year and DOI, up to 500 records and 2 MB per file. Check the review before committing. Existing DOIs are skipped and papers without a DOI remain separate. Keep the original file for fields outside this subset. Bibliography export uses generic BibTeX entries.

See [Running a research worker](docs/WORKER.md) for recurring provider queries on a local machine or a self-hosted Node.js host. A worker has its own SQLite database. A worker can apply explicitly approved research workflows to new results while the browser is closed. It cannot read browser storage. See [Team administration](docs/TEAM.md) before enabling a group host.

## Public product

The canonical deployment uses the Cloudflare Worker origin configured in `PUBLIC_BASE_URL`.

Product routes include `/research`, `/dashboard`, `/automations`, `/teach`, `/tools`, `/developers`, `/activity`, `/learn`, and `/settings`.

The scholarly search supports **OpenAlex**, **Crossref**, or **both** through one normalized contract. OpenAlex is the default. Each provider response is limited to 1 MiB; oversized responses fail explicitly. In combined mode the result limit applies to each provider, so up to 50 works may be returned before DOI grouping. Combined results group only records with the same normalized DOI, preserve each provider ID, and report each provider's availability; a partial result does not trigger `AFTER_SEARCH` automations. KATA never replaces a failed real connector request with synthetic success data.

Search results keep all available author names in provider order. OpenAlex records also include `openAlexAuthorships`, with one entry per supplied authorship, the author ID and name, and its matched institutions' OpenAlex and ROR identifiers when available. `openAlexAuthorsTruncated` preserves the provider's boolean flag or is null when the provider omits it. OpenAlex list responses can contain only the first 100 authorships. The research page shows this limit when the provider flags it. [OpenAlex authorship reference](https://help.openalex.org/data/authorships/)

Expand **Source records** to see when KATA read each provider response. In the API, each entry in `work.sources` contains its provider, record ID and `observedAt` (UTC). OpenAlex entries carry the original `updated_date` as `updatedAt`. Crossref entries distinguish the member's `depositedAt` from Crossref's `indexedAt` and `indexVersion`. An absent provider field is null. DOI grouping retains those fields independently for each provider. Older saved results may have only source IDs.

For OpenAlex, enter both inclusive year bounds and optionally select one or more work types. Use `fromYear=2020&toYear=2024&workType=article&workType=dataset` on `/api/search` or pass `workTypes: ["article", "dataset"]` and the two years to the search tools. A work may match either type and must match the year range. Crossref and combined search reject these provider-specific filters. The Research page retains the latest successful search and shows its source controls after reload. A failed search leaves the last successful results labeled as previous results.


### Save and export a research library

Open **Research**, choose OpenAlex, Crossref or both, and search by title or DOI. Save papers you want to keep. Expand **Saved papers** above the results to see previous selections after another search. Choose **Export citations (.ris)** to download a UTF-8 file for a reference manager. The export uses the generic RIS record type and includes titles and available author names, publication years and DOIs. Check incomplete provider metadata before citing. A missing saved title blocks the export to avoid dropping a record. Notes and tags stay out of the citation file. Use the JSON download in **Settings** for a workspace copy.

One search can run at a time in each tab. **Cancel search** stops the current request through the existing cancellation path. Before writing or clearing the workspace, KATA checks whether the saved bytes changed since this tab read or wrote them. If another tab has saved changes, export unsaved edits in Settings and reload before continuing. This optimistic check catches stale tabs. Simultaneous writes between the browser storage read and write can still race. Use one editing tab per workspace.

## Canonical production API

```text
GET  /api/health
GET  /api/capabilities
GET  /api/search?query=web%20agents&limit=8
POST /api/invoke
POST /api/triage
POST /api/compile
POST /api/execute
GET  /api/agents
POST /api/mcp
GET  /api/openapi
GET  /api/pricing
GET  /release.json
GET  /integrity.json
```

Compatibility alias:

```text
/api/openalex/search -> /api/search
```

`/api/pricing` remains as a compatibility endpoint and returns one zero-cost access record. KATA has no paid plans or checkout. The former `/api/readiness/commercial` endpoint returns `410 ENDPOINT_RETIRED`.

## Free source and self-hosting

KATA is MIT-licensed. The core product is free to use, modify and self-host; it does not require a KATA account, subscription or API key. Local and self-hosted compute is operated by you. Shared managed hosting has finite capacity and upstream limits; KATA does not promise unlimited free managed organizational hosting or an availability SLA.

The self-host server binds to loopback by default. It accepts only a loopback `Host` value on the actual listener port, rejects foreign or mismatched browser `Origin` values, and rejects cross-site Fetch Metadata before serving static files or dispatching API routes. Native CLI requests without browser headers remain supported. Do not expose it to a network without an operator-managed TLS terminator, authentication and request-rate controls. A public-origin reverse proxy must validate the public Host, Origin and user session itself, then make a server-to-server request with a loopback Host and without forwarding browser `Origin` or `Sec-Fetch-*` headers. Keep the backend inaccessible except through that proxy. KATA does not provide multi-user identity, tenant isolation or managed organizational hosting in this core.

### Generic invocation

```http
POST /api/invoke
Content-Type: application/json
```

```json
{
  "name": "kata_search_research",
  "arguments": {
    "query": "web agents",
    "limit": 5
  }
}
```

## Production CLI

The dependency-free CLI defaults to the local server at `http://127.0.0.1:4173`. Run `npm run build` and `npm start` in the source checkout first. Earlier versions defaulted to the shared deployment. To use a different endpoint, supply `--base` with its URL. When `KATA_TOKEN` is set, an explicit `--base` is required on each request. Search sends the query to the selected scholarly source through that endpoint.

```bash
node bin/kata.mjs health
node bin/kata.mjs capabilities
node bin/kata.mjs pricing
node bin/kata.mjs search "browser interoperability" --source both
node bin/kata.mjs search "climate change" --source openalex --from-year 2020 --to-year 2024 --work-type article --work-type review
node bin/kata.mjs invoke kata_search_research --args '{"query":"MCP interoperability"}'
node bin/kata.mjs doctor
```

`doctor` checks health, release provenance, integrity, capabilities, OpenAPI and the free-only access contract. Against the canonical hosted deployment it also verifies the canonical repository; on an alternate self-hosted base it checks that deployment's own provenance.

Protected endpoints may use a bearer credential supplied only through:

```bash
export KATA_TOKEN='...'
```

The CLI rejects `--token` so credentials are not encouraged into shell history/process listings. Remote alternate bases must use HTTPS; cleartext HTTP is accepted only for loopback development.

## Scholarly sources

KATA always calls OpenAlex in keyless mode. It sends no API key, accepts no paid-key configuration, and has no paid fallback. Each query is limited to 25 results; OpenAlex enforces its keyless free allowance and returns an explicit rate-limit error when that allowance is exhausted. OpenAlex's free allowance is finite and may change; KATA does not promise unlimited hosted searches.

Crossref's public REST API is also available without signup or an API key. KATA sends one bounded works query per search, returns DOI-namespaced record IDs, and reports upstream failures without fallback. Crossref applies public and polite rate limits; limits vary by request type and can change. A deployment may set `CROSSREF_MAILTO` to identify itself to Crossref's polite pool. That email is sent as the API's `mailto` parameter. Crossref metadata is broadly reusable, but abstracts may carry separate copyright restrictions; KATA does not fetch abstracts or full text. Neither source guarantees unlimited capacity for shared hosting.

## Remote MCP

KATA exposes MCP Streamable HTTP at:

```text
POST /api/mcp
```

The machine-readable current protocol contract is published by `/api/capabilities` and `/api/openapi`. KATA supports the checked-in modern protocol path plus tested compatibility semantics for the earlier handshake-era path. Header/body routing disagreement is rejected rather than guessed.

A valid tool call is:

```http
POST /api/mcp
Content-Type: application/json
Accept: application/json, text/event-stream
MCP-Protocol-Version: 2026-07-28
Mcp-Method: tools/call
Mcp-Name: kata_search_research
```

```json
{
  "jsonrpc": "2.0",
  "id": "research-1",
  "method": "tools/call",
  "params": {
    "name": "kata_search_research",
    "arguments": {
      "query": "web agents",
      "limit": 5
    },
    "_meta": {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientCapabilities": {}
    }
  }
}
```

Optional server-side controls:

```text
MCP_BEARER_TOKEN
MCP_ALLOWED_ORIGINS
```

Browser-origin MCP is default-deny when an allowlist is required. Non-browser clients do not need to invent an `Origin` header. Authentication failures remain an authorization boundary; KATA does not fall through into broader discovery/execution.

## Browser WebMCP and active-tab interoperability

When available, KATA registers browser tools through `document.modelContext.registerTool()` and retains the tested transitional browser fallback. Registration generations are abortable. Invocation cancellation flows into browser requests and state transactions so cancelled work cannot commit a partial workspace update.

The browser extension uses temporary active-tab authority and session-only credential brokers. It does not expose raw credentials as model/tool arguments. Protected OpenAPI and MCP execution re-discovers the live contract and compares a preview-bound fingerprint before the final request. Stale or forged previews fail before dispatch.

KATA can diagnose cross-origin/browser restrictions but does not bypass CORS, CSP, authentication, bot controls, paywalls or CAPTCHA.

## Workflow engine

The canonical engine includes:

- versioned browser-owned workspace state;
- saved work, priorities, tags and notes;
- preview-bound automations;
- bounded nested tool calls;
- two-demonstration anti-unification into portable programs;
- schema-validated canonical tools projected into HTTPS/MCP/WebMCP/model-native schemas;
- explicit state snapshots for stateless server calls.

Browser triggers run while KATA is open. The public core does **not** pretend an unattended cloud runner exists when durable authenticated cloud execution is not configured.

## Legacy modules

The repository retains an unmounted commercial-control-plane prototype and its database migrations for historical compatibility. The supported API and self-host server do not mount billing, subscription or commercial-identity routes; the old readiness endpoint returns `410 ENDPOINT_RETIRED`. These legacy modules do not grant or restrict access to the free KATA core. Do not deploy them as a supported product surface.

See [`docs/PRODUCTION.md`](docs/PRODUCTION.md) for the supported self-host and release contract.

## Run and verify locally

Requirement: Node.js 24.x.

```bash
git clone https://github.com/dharan1007/kata.git
cd kata
npm ci --ignore-scripts
npm audit --audit-level=high
npm run check
npm start
```

Open `http://127.0.0.1:4173`. The server binds to `127.0.0.1` by default. Set `PORT` to change the port or `KATA_HOST` to select another bind interface; requests must still use a loopback Host on the listener port. A network-facing reverse proxy must authenticate users, validate the public Host and browser Origin, keep the backend private, then rewrite Host to the loopback backend and remove browser Origin/Fetch Metadata before forwarding. The local workspace and KATA API run without an account or paid provider. Scholarly search uses the selected public source directly and reports its finite upstream limits.

To check your local server with the CLI:

```bash
node bin/kata.mjs health --base http://127.0.0.1:4173
node bin/kata.mjs doctor --base http://127.0.0.1:4173
```

The repository also supports a dependency-free CLI that can be used against the shared deployment or any compatible self-hosted server. The current core has no third-party runtime npm dependencies. A committed lockfile and SPDX SBOM are still required release evidence.

```bash
npm run verify:package
npm run sbom
```

## Release integrity

The `KATA Verification` workflow checks the source on pushes and pull requests to `main`. It runs the locked install, high-severity npm audit, `npm run check`, and package dry-run. It is read-only: it does not deploy, verify the live canonical service, publish to the MCP Registry, or run CodeQL. A successful CI run is not production-release evidence.

For a production release to be accepted, the exact clean source SHA and live canonical URL must be verified. Vercel provenance must be provider-bound to repository `dharan1007/kata`, ref `main`, and that exact commit SHA; the deployment environment must not be treated as a normal local `.git` worktree. Required live checks include:

- source-bound release metadata;
- SHA-256 integrity manifest binding;
- health;
- canonical capability names;
- OpenAPI/MCP surface;
- a zero-cost free-only access response;
- CodeQL, once repository CodeQL configuration is enabled.

The package dry-run runs the existing prepack scripts, which emit the SPDX 2.3 SBOM. Dependabot monitors npm and GitHub Actions dependencies. Deployment, live verification, Registry publication, CodeQL, and branch protection are not configured by the read-only KATA Verification workflow.

A Vercel deployment marked `READY` is not sufficient production evidence if canonical source/API/integrity verification fails.

## Security principles

- no `eval`, `new Function`, arbitrary shell execution or generic arbitrary-URL agent fetcher;
- strict first-party CSP and bounded HTTP bodies/responses;
- external research content is untrusted content;
- unsupported workflow/transport inputs fail explicitly;
- cross-origin browser tool exposure is default-deny;
- secrets are not model/tool arguments;
- network-facing self-hosts require operator-provided TLS, authentication and rate controls;
- browser/service restrictions are represented as evidence, not bypass opportunities.

See [`SECURITY.md`](SECURITY.md) before modifying connector, protocol, credential or execution boundaries.

## Production governance

Application tests cannot replace repository administration. A repository administrator should protect `main` with required pull requests, the KATA Verification status, reviewed changes, and blocked force-push/deletion. This workflow checks source, dependencies, build, static/security rules and package contents; it does not deploy or publish to the MCP Registry. CodeQL and repository branch rules require separate configuration and are not claimed as active here.

## Contributing

High-value contributions include connector fixtures, workflow examples, protocol compatibility cases, interop evidence fixtures, security tests and carefully bounded integrations. See [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Related projects

- [PACT](https://github.com/dharan1007/pact) — transactional safety for consequential agent actions.
- [SPOOL](https://github.com/dharan1007/spool) — deterministic local-first data migration.
- [FAULTLINE](https://github.com/dharan1007/faultline) — causal browser-failure reduction.

## License

MIT — see [`LICENSE`](LICENSE).

## Installing a local candidate

Build from the checkout on Node 24 with `npm ci --ignore-scripts`, `npm run check` and `npm run verify:package`. Install the resulting file with `npm install --offline --ignore-scripts --no-audit --no-fund ./artifacts/release/kata-webmcp-3.0.0.tgz` in a private directory. Start the installed web app there using `node node_modules/kata-webmcp/server.mjs`. Run `npx --no-install kata doctor` to check the local endpoint. The local checkout can also be started with `npm start` after a build. Windows, Linux, and macOS each need independent qualification for the archive being released.

Use Settings to move an existing personal library to IndexedDB. Upgrades require a browser with Web Locks. Export a JSON backup first. The prior generation is retained in IndexedDB for recovery. Browser data belongs to the current origin, so export before switching sites. Restoring pauses schedules and disables exposure of restored tools to browser clients. Version 2 workflows support explicit local review, a five-minute preview and opt-in WebMCP exposure. Older two-demonstration clients can continue to use the unversioned HTTP contract.

In Research, enable page browsing to page through a text query against one source. OpenAlex accepts author, institution, venue and access filters. Crossref uses a continuation cursor. Each continuation is tied to the original query. Repeated identifiers are shown once. For citation import, use UTF-8 RIS or braced BibTeX records with literal values. Macros, complex TeX and unsupported fields are outside this importer. Review records before committing. Search and sorting of the saved library are local.

## Optional approved browser checks

Run the installed `kata-browser` binary from a trusted working directory containing Playwright and the chosen browser. Supply a JSON file with `version` equal to 1, an exact `url` for a page you operate or are authorized to check, and a `checks` array. Each entry uses an accessible `role` and exact `name`, optionally a `contains` text assertion and an exact same-origin frame name in `frame`. Use `kata-browser inspect` with the file, then `kata-browser run` with the file, reviewed digest and engine name. Missing, repeated or hidden targets stop the run. Review the page and update the file before approving a new digest. The worker opens an isolated session for readable pages. It does not use existing user profiles or perform clicks, form submissions or sign-in. Treat URLs as trusted input and keep this CLI off public request paths.

## Removing a local installation

Stop servers and workers, export any needed browser and worker records, then uninstall `kata-webmcp` with npm in the same installation directory. Removing the package preserves site data and the separate worker database. To erase local personal data, use Settings to reset the library, clear site storage for that origin, and remove any private exports and the stopped worker database with its sidecar files. For shared installations use the operator procedure in [Team administration](docs/TEAM.md).
