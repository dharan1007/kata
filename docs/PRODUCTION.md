# KATA Free and Self-Hosted Production Contract

KATA's core is free and open source under the MIT license. No KATA account, subscription, payment provider, or paid API key is required to run it locally or self-host it. KATA does not promise unlimited free managed organizational hosting or an availability SLA.

## Supported product surfaces

- `/` and the product routes — local browser workspace and UI;
- `/api/health` — service liveness/version evidence;
- `/api/capabilities` — interoperability capabilities;
- `/api/agents` — agent bridge schemas;
- `/api/openapi` — HTTP API contract;
- `/api/search` — bounded OpenAlex search;
- `/api/invoke` — canonical tool invocation;
- `/api/mcp` — MCP Streamable HTTP transport;
- `/api/pricing` — compatibility endpoint with the single zero-cost KATA access record;
- `/release.json` and `/integrity.json` — release provenance and static-asset integrity.

`/api/readiness/commercial` is retained only as a compatibility path and returns `410 ENDPOINT_RETIRED`. KATA no longer offers a commercial SaaS control plane or paid workflow services. Legacy commercial modules and database migrations remain in the source tree for historical compatibility; they are not mounted in the supported product routes and do not gate access to the free core.

## Self-host locally

Use Node.js 24.x. From a source checkout:

```bash
npm ci --ignore-scripts
npm run check
npm start
```

Open `http://127.0.0.1:4173`. `npm run check` builds the static app before the server starts. The local server binds to loopback by default; `PORT` changes the port, and `KATA_HOST` selects another interface. Requests must use a loopback `Host` value on the actual listener port. The server rejects foreign or mismatched browser `Origin` values and cross-site Fetch Metadata before static/API dispatch; CLI and proxy requests may omit browser headers. The server has no built-in multi-user identity, tenant isolation, TLS termination or network-facing rate limiter. A network-facing reverse proxy must validate the public Host, Origin and authenticated user session, keep the KATA backend private, and only then create a server-to-server request with a loopback Host while removing the browser Origin and Fetch Metadata headers.

The CLI can use the local server:

```bash
node bin/kata.mjs health --base http://127.0.0.1:4173
node bin/kata.mjs search "browser interoperability" --base http://127.0.0.1:4173
node bin/kata.mjs doctor --base http://127.0.0.1:4173
```

`doctor` checks health, release provenance, integrity, capabilities, OpenAPI and the free-only access contract. Canonical-host verification applies only to the default canonical KATA URL; a custom self-host is evaluated on its own source and API evidence.

The browser workspace is local to this browser profile. If its saved JSON is malformed or has an unsupported shape, KATA keeps the original stored bytes, opens with an empty in-memory workspace, and shows an alert with an option to download `kata-workspace-recovery.json`. Automatic writes stay disabled while recovery is pending. Reset in Settings first asks for confirmation and explains that it removes browser-local data; the user can keep the workspace or export JSON before confirming. If browser storage itself is unavailable, reset fails without clearing in-memory state. Ordinary workspace export remains available from Settings, but unsaved in-memory changes do not survive closing the tab.

## External service and cost boundary

KATA's research connector always calls OpenAlex in keyless mode. It does not read or forward an OpenAlex API key, and it has no paid fallback. Each query is capped at 25 results; OpenAlex enforces its finite anonymous allowance and KATA surfaces rate-limit failures. On HTTP 429, KATA returns a bounded `retryAfterSeconds` hint parsed from standard `Retry-After` (delta-seconds or HTTP-date), falling back to `X-RateLimit-Reset`; when both valid values differ, the reset is also exposed as `rateLimitResetSeconds`. KATA does not sleep or automatically retry a 429, including for long daily resets. No-key mode prevents KATA from drawing on an account's paid or prepaid balance. OpenAlex may change its free quota, so shared hosted search remains bounded and is not guaranteed unlimited.

`GET /api/search?source=both` queries OpenAlex and Crossref independently. Each provider body is bounded to 1 MiB while streaming; an oversized body returns `UPSTREAM_RESPONSE_TOO_LARGE`, a body deadline returns `UPSTREAM_TIMEOUT`, and a disconnected caller returns `REQUEST_CANCELLED`. The `limit` applies to each provider, so combined mode returns at most 50 works before DOI grouping. It groups records only by normalized DOI; records without a DOI remain source-specific. Each returned work retains the exact OpenAlex and/or Crossref record IDs in `sources`. `meta.providers` reports each connector's status and count when available; one failed provider produces an explicit partial result, and failure of both returns a provider-by-provider error. Cancellation remains a request cancellation. KATA does not run `AFTER_SEARCH` automations on partial results.

The shared hosted instance has finite provider capacity, may be rate-limited or paused, and is provided as a convenience. It is not an unlimited service for organizations. For organizational deployment, operate the open-source server on infrastructure you control and supply the network controls appropriate to your environment.

## CLI

The dependency-free `kata` CLI uses the canonical hosted deployment by default. Alternate remote bases must use HTTPS; HTTP is allowed only for loopback development. `pricing` remains available as a compatibility command and shows the free-only access record. The former `readiness` command has been retired.

## Release and supply-chain verification

The release contract records the source identity, runtime, integrity manifest digest and required supported deployment routes. For GitHub Actions, source-bound provenance requires the checked-out `HEAD` to match the advertised SHA and a clean worktree. For Vercel Git deployments, provider-bound provenance requires Vercel's commit SHA, repository owner/slug and ref; the canonical hosted endpoint is accepted only for `dharan1007/kata` on `main`.

The read-only `KATA Verification` workflow runs for pushes and pull requests targeting `main`. It performs:

- locked dependency installation with lifecycle scripts disabled;
- high-severity npm advisory check;
- `npm run check` (tests, production build, static/security checks and syntax checks);
- package dry-run, including the package's existing build and SPDX 2.3 SBOM prepack steps.

This workflow has read-only repository permissions and does not deploy, verify live production, publish to the MCP Registry, or run CodeQL. A production release remains unqualified until an authorized deployment path and independent exact-source live verification are in place. The MCP Registry workflow tests remain skipped because no Registry publisher or production-deployment verification workflow is checked in on `main`; historical commercial workflows are incompatible with KATA's free-only product contract.

An installed npm package without a Git checkout cannot claim source-bound provenance. Use a clean source checkout when source provenance is part of your deployment acceptance criteria.

## Browser and agent security boundary

KATA's browser extension and active-tab paths use explicit user-authorized browser execution. Cross-origin controls, CORS, CSP, authentication, rate limits, bot challenges and Permissions Policy are evidence, not obstacles to bypass. The server denies camera, microphone and geolocation. It leaves WebMCP's `tools` permission at its specification default of `self`, rather than emitting the preview-only directive that Chromium warns about when WebMCP is unavailable ([Chrome WebMCP guide](https://developer.chrome.com/docs/ai/webmcp), [WebMCP specification](https://github.com/webmachinelearning/webmcp/blob/main/index.bs#permissions-policy-integration)). State-changing OpenAPI/MCP execution is preview-bound and guarded against stale contract fingerprints. Sensitive credential material stays in trusted session brokers rather than model/tool arguments or page-visible return values.

OpenAPI response contracts are carried into the exact execution preview. After the bounded response body is read, the local receipt matches the HTTP status (exact, range, then `default`), matches the response media type, and validates JSON bodies against resolved schemas using KATA's bounded schema validator. Truncated bodies, unsupported validation media, unresolved/truncated declarations and undocumented statuses remain explicitly unvalidated; response contract mismatch does not trigger retries. This is local contract checking, not independent endpoint or provider conformance testing.

Executable JSON Schema `pattern` constraints use a bounded ECMA-262 subset: no groups, alternation, backreferences, more than one quantifier, or counted repetition above 4096. Unsupported patterns fail closed before matching. This keeps untrusted discovered OpenAPI patterns from blocking the browser or local service with catastrophic backtracking; it is not full JSON Schema pattern compatibility.

See [`../SECURITY.md`](../SECURITY.md) before changing connector, protocol, credential or execution boundaries.

## Rollback

If a deployed release fails its source, API or integrity acceptance checks, treat it as failed, restore the last accepted deployment or revert the offending source commit, rerun the CI verification, and accept the canonical URL only after independent production verification passes. Application checks do not prove repository branch protection; administrators must configure required review and CI protections separately.
