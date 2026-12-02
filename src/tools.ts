// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  BUNDLE_URL,
  CHECK_URL,
  fdaDevice510k,
  fdaDeviceRecalls,
  fdaDrugAdverseEvents,
  fdaDrugLabel,
  fdaDrugRecalls,
  FREE_SERVERS_URL,
  InputError,
  REPO,
  SERVICES_URL,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'fda-drug-device-recalls-openfda',
  metaDescription:
    'Live U.S. FDA MCP server for drug, device, and food recalls, 510(k) device clearances, FAERS adverse events, and drug prescribing labels from api.fda.gov. Free keyless hosted endpoint.',
  intro:
    'Live U.S. FDA drug, device, and food recalls, medical device 510(k) clearances, FAERS adverse event reports, and official drug prescribing labels for AI assistants, read directly from the official openFDA API.',
};

export const TOOL_INFO = [
  {
    name: 'fda_drug_recalls',
    blurb: 'Search U.S. FDA drug and food enforcement recalls by keyword, recalling firm, hazard classification (Class I/II/III), status, state, or report date range.',
  },
  {
    name: 'fda_device_recalls',
    blurb: 'Search U.S. FDA medical device enforcement recalls by keyword, manufacturer, hazard classification, status, state, or report date range.',
  },
  {
    name: 'fda_device_510k',
    blurb: 'Search U.S. FDA medical device 510(k) premarket clearances by K-number, device name, applicant, 3-letter product code, advisory committee, or decision date.',
  },
  {
    name: 'fda_drug_adverse_events',
    blurb: 'Query FDA FAERS drug adverse event reports by drug name, MedDRA reaction, seriousness outcome, country, and date range, with top-reaction signal counts.',
  },
  {
    name: 'fda_drug_label',
    blurb: 'Retrieve official FDA Structured Product Labeling (SPL) prescribing information, boxed warnings, indications, contraindications, and drug interactions.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream openFDA API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => unknown) => async (a: A) => {
  try {
    return ok((await fn(a)) as any);
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION, websiteUrl: FREE_SERVERS_URL } as any, {
    instructions:
      'Live U.S. FDA drug, device, and food recalls, medical device 510(k) clearances, FAERS adverse event reports, and official drug prescribing labels from api.fda.gov (no API key required). ' +
      'Use fda_drug_recalls for drug or food enforcement recalls, fda_device_recalls for medical device enforcement recalls, ' +
      'fda_device_510k for medical device 510(k) premarket clearances, fda_drug_adverse_events for FAERS pharmacovigilance signals and top reactions, ' +
      'and fda_drug_label for official SPL prescribing labels and boxed warnings. ' +
      `Explore more free live-data MCP servers at ${FREE_SERVERS_URL}, run automated MCP checks at ${CHECK_URL}, request a security audit at ${SERVICES_URL}, or unlock commercial MCP tools in the Zovo Pro Bundle at ${BUNDLE_URL}.`,
  });

  server.registerTool(
    'fda_drug_recalls',
    {
      title: 'Search FDA drug and food recalls',
      description:
        'Search live U.S. FDA Drug Enforcement Reports (and optionally Food Enforcement Reports via product_category="food") by keyword, recalling firm, hazard classification (Class I, Class II, Class III), recall status, state, and report date range.',
      inputSchema: {
        query: z.string().optional().describe('Keyword search across recall reason, product description, and firm (e.g. "nitrosamine", "sterility", "insulin").'),
        firm: z.string().optional().describe('Optional recalling firm name filter (e.g. "Pfizer", "Teva", "Cardinal Health").'),
        classification: z
          .enum(['Class I', 'Class II', 'Class III'])
          .optional()
          .describe('Optional FDA hazard classification: Class I (highest risk), Class II, or Class III.'),
        status: z
          .enum(['Ongoing', 'Completed', 'Terminated', 'Pending'])
          .optional()
          .describe('Optional recall status filter.'),
        state: z.string().optional().describe('Optional 2-letter U.S. state code of the recalling firm (e.g. "NJ", "CA").'),
        product_category: z
          .enum(['drug', 'food'])
          .optional()
          .describe('Enforcement report category: "drug" (default) or "food".'),
        start_date: z.string().optional().describe('Optional minimum FDA report date inclusive (YYYY-MM-DD).'),
        end_date: z.string().optional().describe('Optional maximum FDA report date inclusive (YYYY-MM-DD).'),
        limit: z.number().int().min(1).max(25).optional().describe('Maximum recall records to return (1 to 25). Default 10.'),
      },
      annotations: { title: 'Search FDA drug and food recalls', ...RO },
    },
    wrap((a: any) => fdaDrugRecalls(fetchText, a))
  );

  server.registerTool(
    'fda_device_recalls',
    {
      title: 'Search FDA medical device recalls',
      description:
        'Search live U.S. FDA Medical Device Enforcement Reports by keyword, manufacturer or recalling firm, hazard classification (Class I, Class II, Class III), recall status, state, and report date range.',
      inputSchema: {
        query: z.string().optional().describe('Keyword search across recall reason, product description, and firm (e.g. "infusion pump", "pacemaker", "battery").'),
        firm: z.string().optional().describe('Optional recalling firm or manufacturer filter (e.g. "Medtronic", "Philips", "Baxter").'),
        classification: z
          .enum(['Class I', 'Class II', 'Class III'])
          .optional()
          .describe('Optional FDA hazard classification: Class I (highest risk), Class II, or Class III.'),
        status: z
          .enum(['Ongoing', 'Completed', 'Terminated', 'Pending'])
          .optional()
          .describe('Optional recall status filter.'),
        state: z.string().optional().describe('Optional 2-letter U.S. state code of the recalling firm (e.g. "MN", "CA").'),
        start_date: z.string().optional().describe('Optional minimum FDA report date inclusive (YYYY-MM-DD).'),
        end_date: z.string().optional().describe('Optional maximum FDA report date inclusive (YYYY-MM-DD).'),
        limit: z.number().int().min(1).max(25).optional().describe('Maximum recall records to return (1 to 25). Default 10.'),
      },
      annotations: { title: 'Search FDA medical device recalls', ...RO },
    },
    wrap((a: any) => fdaDeviceRecalls(fetchText, a))
  );

  server.registerTool(
    'fda_device_510k',
    {
      title: 'Search FDA 510(k) device clearances',
      description:
        'Search official U.S. FDA 510(k) premarket medical device clearances by K-number, device name, applicant/manufacturer, 3-character product code, advisory committee, clearance type, and decision date range.',
      inputSchema: {
        k_number: z.string().optional().describe('Exact FDA 510(k) clearance number (e.g. "K263868").'),
        device_name: z.string().optional().describe('Device name keyword (e.g. "glucose monitor", "ultrasound", "catheter").'),
        applicant: z.string().optional().describe('Applicant or manufacturer name (e.g. "Medtronic", "Abbott", "GE Healthcare").'),
        product_code: z.string().optional().describe('3-character FDA product code (e.g. "FMK", "QAS", "LLZ").'),
        advisory_committee: z
          .string()
          .optional()
          .describe('2-letter FDA advisory committee code (e.g. "CV" Cardiovascular, "RA" Radiology, "OR" Orthopedic) or committee keyword.'),
        clearance_type: z
          .enum(['Traditional', 'Special', 'Abbreviated'])
          .optional()
          .describe('Optional 510(k) clearance pathway.'),
        start_date: z.string().optional().describe('Optional minimum FDA decision date inclusive (YYYY-MM-DD).'),
        end_date: z.string().optional().describe('Optional maximum FDA decision date inclusive (YYYY-MM-DD).'),
        limit: z.number().int().min(1).max(25).optional().describe('Maximum clearances to return (1 to 25). Default 10.'),
      },
      annotations: { title: 'Search FDA 510(k) device clearances', ...RO },
    },
    wrap((a: any) => fdaDevice510k(fetchText, a))
  );

  server.registerTool(
    'fda_drug_adverse_events',
    {
      title: 'Search FAERS drug adverse events',
      description:
        'Search the FDA Adverse Event Reporting System (FAERS) for post-market drug safety reports by drug name, MedDRA reaction term, seriousness, clinical outcome, country, and receive date range. Optionally includes top reported reaction counts.',
      inputSchema: {
        drug: z.string().optional().describe('Brand, generic, or medicinal product name (e.g. "Ozempic", "Keytruda", "ibuprofen").'),
        reaction: z.string().optional().describe('MedDRA preferred reaction term (e.g. "nausea", "pancreatitis", "anaphylaxis").'),
        serious_only: z.boolean().optional().describe('When true, return only serious adverse event reports.'),
        outcome: z
          .enum(['death', 'hospitalization', 'life_threatening', 'disability', 'congenital_anomaly'])
          .optional()
          .describe('Optional clinical seriousness outcome filter.'),
        country: z.string().optional().describe('Optional 2-letter ISO country code where the event occurred (e.g. "US", "GB").'),
        start_date: z.string().optional().describe('Optional minimum FDA receive date inclusive (YYYY-MM-DD).'),
        end_date: z.string().optional().describe('Optional maximum FDA receive date inclusive (YYYY-MM-DD).'),
        include_top_reactions: z
          .boolean()
          .optional()
          .describe('When true, also return the top 10 reported MedDRA reactions for the query. Defaults to true when drug is provided.'),
        limit: z.number().int().min(1).max(25).optional().describe('Maximum adverse event reports to return (1 to 25). Default 10.'),
      },
      annotations: { title: 'Search FAERS drug adverse events', ...RO },
    },
    wrap((a: any) => fdaDrugAdverseEvents(fetchText, a))
  );

  server.registerTool(
    'fda_drug_label',
    {
      title: 'Get FDA drug prescribing label',
      description:
        'Retrieve official U.S. FDA Structured Product Labeling (SPL) prescribing information by brand or generic drug name, NDC, NDA/BLA/ANDA application number, or manufacturer, including boxed warnings, indications, dosage, contraindications, adverse reactions, and drug interactions.',
      inputSchema: {
        drug: z.string().optional().describe('Brand name, generic name, or active substance (e.g. "Ozempic", "metformin", "Humira").'),
        ndc: z.string().optional().describe('Product or package National Drug Code (e.g. "0169-4132").'),
        application_number: z.string().optional().describe('FDA NDA, ANDA, or BLA number (e.g. "NDA209637", "BLA125514").'),
        manufacturer: z.string().optional().describe('Manufacturer or labeler name (e.g. "Novo Nordisk", "Eli Lilly").'),
        boxed_warning_only: z.boolean().optional().describe('When true, filter to labels containing an FDA boxed warning.'),
        max_section_chars: z
          .number()
          .int()
          .min(200)
          .max(4000)
          .optional()
          .describe('Maximum characters returned per label section (200 to 4000). Default 1200.'),
        limit: z.number().int().min(1).max(10).optional().describe('Maximum drug labels to return (1 to 10). Default 3.'),
      },
      annotations: { title: 'Get FDA drug prescribing label', ...RO },
    },
    wrap((a: any) => fdaDrugLabel(fetchText, a))
  );

  return server;
}
