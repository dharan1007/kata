# KATA Support

## Usage and integration questions

After GitHub Discussions is enabled, use **Discussions → Q&A** for setup, OpenAlex, workflow and MCP/WebMCP integration questions that are not confirmed defects.

Before asking, check:

- `README.md`
- `/developers` on the live product
- `GET /api/capabilities`
- existing issues/discussions

## Bugs

Use the structured bug issue form. Include the surface involved (UI, OpenAlex, HTTPS, MCP, WebMCP, automation or taught program), exact request/workflow, expected behavior and observed typed error/result.

For protocol bugs, include protocol version and relevant headers/envelope with credentials removed.

## Free product and community support

KATA is free and open source under the MIT license. Community support is best-effort and no response-time or hosted-availability SLA is offered. Do not include API secrets, passwords, private keys, session tokens or production credentials in public issues or discussions.

## Integration requests

Use a public feature/integration issue for product requests. Describe the real upstream/service contract: authentication, rate limits, required normalization, error semantics and why the integration belongs in KATA's research-automation scope. Customer-specific paid services are not offered.

## Security

Do not publicly disclose vulnerabilities involving auth, origin controls, tool validation, state integrity or injection. Follow `SECURITY.md`.

## Response expectations

Public GitHub support remains best-effort. KATA has no paid support or guaranteed-response SLA.
