# Cross-provider DOI fixture provenance

These files preserve responses captured from the public provider APIs. They are test inputs only; KATA does not return them as live results or use them as a fallback.

## OpenAlex exact DOI response

- File: `openalex-large-language-models-doi.json`
- Captured: 2026-11-17 18:53:38 UTC
- Request: [OpenAlex Works DOI filter](https://api.openalex.org/works?filter=doi%3A10.7551%2Fmitpress%2F15517.003.0003&per-page=2&select=id%2Ctitle%2Cpublication_year%2Ccited_by_count%2Cauthorships%2Cdoi%2Cprimary_location)
- HTTP status: 200; body size: 2,469 bytes
- SHA-256: `34f8f511c4fef04a977a4e65e96c12cfa275ecbfa3102b6a9a3a4f0727665274`
- Returned source ID: `https://openalex.org/W4415627869`; DOI: `https://doi.org/10.7551/mitpress/15517.003.0003`.

## Crossref exact DOI response

- File: `crossref-large-language-models-doi.json`
- Captured: 2026-11-17 19:01:24 UTC
- Request: [Crossref Works exact DOI endpoint](https://api.crossref.org/v1/works/10.7551/mitpress/15517.003.0003)
- HTTP status: 200; body size: 1,608 bytes
- SHA-256: `cd0e72143e85697ff75094e71fe6b86f19931b2d4a9a441e31f40c52efe9551d`
- Returned source ID: `10.7551/mitpress/15517.003.0003`; title: `Large Language Models`.

The two responses identify the same DOI and title while preserving distinct provider IDs. Provider metadata can change; the fixture proves normalization and merge behavior for the captured record, not current provider freshness or broad catalog parity.

## Crossref bibliographic query with a DOI input

- File: `crossref-large-language-models-doi-query.json`
- Captured: 2026-11-17 19:00:44 UTC
- Request: [Crossref bibliographic query](https://api.crossref.org/v1/works?query.bibliographic=10.7551%2Fmitpress%2F15517.003.0003&rows=2&select=DOI%2Ctitle%2Cauthor%2Cpublished%2Cissued%2Cis-referenced-by-count%2CURL)
- HTTP status: 200; body size: 1,867 bytes
- SHA-256: `17732b4e88e459f7cd08f2cf6ff3b5930f9ce69611a9b4c5adfb911f13ade01d`
- Neither returned DOI matched the query DOI. This single observation motivated using Crossref's exact `/works/{doi}` endpoint for DOI-shaped inputs; it is not a general relevance benchmark.

## OpenAlex non-exact search response

- File: `openalex-large-language-models-search.json`
- Captured: 2026-11-17 19:00:29 UTC
- Request: [OpenAlex Works search](https://api.openalex.org/works?search=large%20language%20models&per-page=2&select=id%2Ctitle%2Cpublication_year%2Ccited_by_count%2Cauthorships%2Cdoi%2Cprimary_location)
- HTTP status: 200; body size: 28,016 bytes
- SHA-256: `a0d332b3aabc6ec6d13704dbb49e390562510b43d8623038b0bf5b9ec8f1d96d`

The existing `crossref-large-language-models.json` fixture is a verbatim Crossref response for `large language models`, captured 2026-11-17. Its provenance is documented in `CROSSREF-FIXTURE-PROVENANCE.md`; SHA-256: `dcb1c00a60f3b476236de2eaa9e89cda71e3e24b52529f9daa6a7c1d53f2ff9c`.
