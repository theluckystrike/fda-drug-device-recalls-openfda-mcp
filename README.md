# fda-drug-device-recalls-openfda-mcp

Live U.S. FDA drug recalls, medical device recalls, food enforcement recalls, 510(k) device clearances, FAERS adverse event reports, and official prescribing labels served over Model Context Protocol (MCP). Connects directly to the official `api.fda.gov` public JSON API with zero API keys and zero sign-up.

## Hosted endpoint

Connect any Streamable HTTP MCP client directly to the free hosted Cloudflare Worker endpoint.

```text
https://fda-drug-device-recalls-openfda-mcp.lipmichal.workers.dev/mcp
```

## Available tools

| Tool | Purpose |
| --- | --- |
| `fda_drug_recalls` | Search FDA drug and food enforcement recalls by keyword, recalling firm, hazard class (Class I, II, or III), status, state, or date range |
| `fda_device_recalls` | Search FDA medical device enforcement recalls by keyword, manufacturer, hazard class, status, state, or date range |
| `fda_device_510k` | Search FDA 510(k) premarket device clearances by K-number, device name, applicant, product code, advisory committee, or decision date |
| `fda_drug_adverse_events` | Query FDA FAERS drug adverse event reports by drug name, MedDRA reaction, seriousness outcome, country, and date range, with top-reaction counts |
| `fda_drug_label` | Retrieve official FDA Structured Product Labeling (SPL) prescribing information, boxed warnings, indications, contraindications, and drug interactions |

## Client configuration

Add the remote URL to Claude Desktop, Cursor, or VS Code MCP settings.

```json
{
  "mcpServers": {
    "fda-drug-device-recalls-openfda": {
      "url": "https://fda-drug-device-recalls-openfda-mcp.lipmichal.workers.dev/mcp"
    }
  }
}
```

## Run locally over stdio

Build and start the local stdio transport with Node 20 or newer.

```bash
npm install
npm run build
npm start
```

## Compliance and reliability

All requests to `api.fda.gov` send an explicit `User-Agent` header (`McpStamp-OpenFDA/1.0 (support@zovo.one)`). Edge caching on Cloudflare Workers applies strictly to HTTP 2xx responses so upstream errors are never cached. Every tool exposes read-only, non-destructive, open-world annotations and negotiates protocol version `2026-07-28` cleanly to `2025-11-25`.

## More MCP Servers and Readiness Check

This server is part of the public MCP directory maintained by MCPStamp and Zovo.

- [Free live-data MCP directory](https://www.mcpstamp.com/free-servers/) with hosted keyless endpoints and client setup guides.
- [Free MCP readiness checker](https://www.mcpstamp.com/check/) to score any MCP server for Claude, ChatGPT, and registry submission.
- [MCP Readiness Audit ($490)](https://www.mcpstamp.com/services/#audit) for teams shipping a production server who want a hands-on security, schema, and store review.
- [Zovo Pro MCP Bundle ($39 one-time)](https://mcp.zovo.one/buy/bundle?src=gh.fda-drug-device-recalls-openfda-mcp) with hosted commercial servers and priority endpoints.
