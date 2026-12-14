# KATA team service

This optional Node.js 24 service is for operator-controlled hosts. One process serves one organization and its shared library of scheduled results. Personal KATA, the public web app and Cloudflare Pages do not need accounts. Team operation requires private disk, a trusted client certificate authority and a separate server certificate. Use a dedicated OS identity and restricted directory for each organization. Never give a client direct access to the database directory. The personal worker must never open a team database.

## Start a private organization

Install the archive in a clean directory. The following commands assume the installed binaries are on PATH. The same commands are available via `node bin/kata-team.mjs` from source. Have your operator issue client certificates with a client authentication purpose and keep each private key with its owner. The operator chooses a certificate for the first administrator. Do not use a certificate authority as a client.

1. Run `kata-team init` with a lower-case organization slug, a private parent directory and the administrator's public certificate file. Initialization refuses to replace an existing administrator.
2. Set `KATA_TEAM_CERT`, `KATA_TEAM_KEY` and `KATA_TEAM_CA` to file paths for the server certificate chain, private key and trusted client CA. The service uses mutual TLS. The default listener is loopback on port 9443. Only set `KATA_TEAM_HOST` and `KATA_TEAM_PORT` for an appropriately protected network.
3. Run `kata-team serve` with the same organization slug and parent directory. Authenticate with a certificate signed by the configured CA and registered in this organization. A TLS client must verify the server certificate and host name. Requests from browser origins are denied. Do not use a TLS-terminating proxy that replaces client identity.

## Operate a team

Use a mutual TLS client and JSON. Every principal can read `GET /identity` and `GET /results`. Results include up to three recent shared runs, including queries and papers. Anyone who may see these results should be trusted with the entire organization. Use a different process and directory when teams require different access.

| Role | Operations |
| --- | --- |
| Viewer | Reads identity and results |
| Editor | Submits an immutable scheduled workflow to `POST /proposals` |
| Approver | Reviews, approves or disables work and reads the audit history |
| Administrator | Registers or removes clients, inspects membership and audit history, and can suspend jobs |

An administrator posts a PEM string in the `certificate` field and one role in `role` to `/members`. Use `GET /members` for exact fingerprints. To remove a client, supply its `fingerprint` and the role `remove`. Administrators cannot modify themselves. Add a second administrator before rotating the first. A role change invalidates earlier approvals and suspends work involving that client.

Editors submit a JSON object containing `name` (lower-case slug), `query`, `source`, `limit` (1–25), `everyMinutes` (15–525600) and `program` (an exported research workflow object). The same restrictions as [the worker](WORKER.md) apply. Limit each editor to 32 pending drafts. An organization may have 25 active schedules.

Editors, approvers and administrators can read `GET /proposals` and append the proposal ID to that path for the full definition. An approver must examine the exact program, search, destination and cadence. To authorize it, send the returned `id` and `digest` to `POST /approve`. Changes require a new proposal. The creator cannot approve their own job. Work begins after one full interval. An approver or administrator may send the ID to `POST /disable`. The schedule cannot be resumed with a prior approval.

`GET /audit` returns the last 200 decisions, including member fingerprints, action, subject, digest when applicable and time. Protect this information. On loss of a client key remove the fingerprint immediately. The server reevaluates membership before dispatch and before committing results. Network requests already sent cannot be recalled.

## Backup and recovery

Stop the team service. Protect and copy the full organization directory including both SQLite files and any journal files on private storage. Never copy a running database as a loose file. Preserve the original and restore into an isolated directory first. Reconcile memberships, certificate expiry, revoked identities, approvals and schedule times with current operator records before permitting network access. Restoring an older copy can restore access that was later revoked. The application does not provide a distributed revocation list, automated key rotation, SSO or a team web dashboard. Keep team hosts isolated until client identity, recovery and access policies have been independently reviewed.
