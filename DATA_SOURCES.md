# Data sources

This MCP server reads live public regulatory and safety data from official openFDA JSON API endpoints hosted by the U.S. Food and Drug Administration. No API key is required.

## Upstream endpoints

- Drug and food enforcement recalls from `https://api.fda.gov/drug/enforcement.json` and `https://api.fda.gov/food/enforcement.json`
- Medical device enforcement recalls from `https://api.fda.gov/device/enforcement.json`
- Medical device 510(k) premarket clearances from `https://api.fda.gov/device/510k.json`
- FAERS drug adverse event reports and reaction counts from `https://api.fda.gov/drug/event.json`
- Drug Structured Product Labeling (SPL) records from `https://api.fda.gov/drug/label.json`

## Caching and access policy

All upstream requests include `User-Agent: McpStamp-OpenFDA/1.0 (support@zovo.one)`. Only HTTP 2xx upstream responses are cached at the Cloudflare edge.
