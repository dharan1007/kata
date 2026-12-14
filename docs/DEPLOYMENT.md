# KATA deployment and distribution

KATA uses two supported paths: Cloudflare Pages for the hosted browser app and API, and GitHub artifacts plus a Node.js 24 package for local or operator-managed self-hosting. Pages provides request/response execution; it does not run the durable local worker.

## Cloudflare Pages

Create or select the Cloudflare Pages project for this repository, with the repository root as the build root. Use no framework preset, `npm run build` as the build command, and `dist` as the output directory. The checked-in `wrangler.toml` configures that directory, the Pages runtime compatibility date, and Node.js API compatibility. `functions/api/[[path]].js` serves only `/api/*`; generated `_redirects` contains the explicit client routes and does not catch unknown assets or API requests.

Cloudflare Pages supplies `CF_PAGES_COMMIT_SHA` and `CF_PAGES_BRANCH` during a Pages build. Set the non-secret build variable `KATA_SOURCE_REPOSITORY` to the actual `owner/repository` slug. With all three values present, `/release.json` identifies the Pages commit and repository. `integrity.json` binds each generated static asset by SHA-256. This records build source identity; it does not prove that a later live deployment passed acceptance checks.

Set `MCP_ALLOWED_ORIGINS` as a runtime variable only for trusted browser origins that need remote MCP. If bearer protection is required, store `MCP_BEARER_TOKEN` as a Cloudflare secret. Do not put credentials in `wrangler.toml`, build variables, source code, or public Pages responses. Leave these values unset when remote MCP is not intended. No database, paid API key, or paid Cloudflare binding is required by this configuration.

After configuring the Pages project, deploy through its authorized Git integration or a separately reviewed operator action. This repository's GitHub verification workflow does not deploy to Cloudflare. After deployment, verify `/release.json`, `/integrity.json`, `/api/health`, `/api/capabilities`, `/api/openapi`, `/api/pricing`, `/api/invoke`, and `/api/mcp` against the live URL before treating the deployment as accepted.

## GitHub release package

The `release.yml` workflow runs only for version tags (`v*`). It requires the tag to match `package.json`, installs the Node 24 lockfile, runs the repository checks and package allowlist verification, packs the installable package, generates an SPDX SBOM and SHA-256 checksum, and creates a draft GitHub Release. GitHub Actions attaches a build-provenance attestation to the package archive. The workflow does not deploy the app or publish to npm.

Review and publish a draft release only after its checks and source revision are accepted. Verify an archive and its attestation with GitHub CLI:

```bash
gh attestation verify kata-webmcp-3.0.0.tgz --repo dharan1007/kata
```

Install a downloaded package with Node.js 24 or newer:

```bash
npm install --global ./kata-webmcp-3.0.0.tgz
kata --help
kata-worker --help
```

For a source checkout, `npm ci --ignore-scripts`, `npm run check`, then `npm start` builds before verification and starts the loopback server at `http://127.0.0.1:4173`. Run the CLI with `node bin/kata.mjs`; it defaults to that local server. Follow [`WORKER.md`](WORKER.md) for operator-managed worker setup and its storage/runtime requirements.

## Operational boundary

Cloudflare Pages handles the hosted web request path. The Node.js server and worker are local/self-hosted processes with operator-controlled storage, access controls, upgrades, backups and network exposure. Do not treat the static Pages deployment as an unattended durable scheduler. A network-facing self-host requires an operator-managed TLS terminator, authentication and rate controls; keep the backend private behind that proxy.
