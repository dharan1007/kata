# Crossref test fixture provenance

`crossref-large-language-models.json` is a verbatim Crossref REST API response captured on 2026-11-17 UTC for the query `large language models` with `rows=2` and the same selected metadata fields used by the connector.

Source: [Crossref REST API v1 works query](https://api.crossref.org/v1/works?query.bibliographic=large%20language%20models&rows=2&select=DOI%2Ctitle%2Cauthor%2Cpublished%2Cissued%2Cis-referenced-by-count%2CURL).

Crossref documents the public API as available without signup and describes its metadata reuse and abstract copyright boundary in the [REST API documentation](https://www.crossref.org/documentation/retrieve-metadata/rest-api/). The fixture is used only to verify normalization against records actually returned by Crossref; it is not displayed as live search data by KATA.
