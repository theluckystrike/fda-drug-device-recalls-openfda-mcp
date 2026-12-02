// Core U.S. FDA openFDA API query helpers shared by stdio and Cloudflare Worker runtimes.
import type { FetchText } from './types.js';

export const REPO = 'fda-drug-device-recalls-openfda-mcp';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const BUNDLE_URL = 'https://mcp.zovo.one/buy/bundle?src=gh.fda-drug-device-recalls-openfda-mcp';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';

const OPENFDA_API_BASE = 'https://api.fda.gov';

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

const VALID_CLASSIFICATIONS = new Set(['Class I', 'Class II', 'Class III']);
const VALID_STATUSES = new Set(['Ongoing', 'Completed', 'Terminated', 'Pending']);
const VALID_CLEARANCE_TYPES = new Set(['Traditional', 'Special', 'Abbreviated']);

const OUTCOME_FIELDS: Record<string, string> = {
  death: 'seriousnessdeath',
  hospitalization: 'seriousnesshospitalization',
  life_threatening: 'seriousnesslifethreatening',
  disability: 'seriousnessdisabling',
  congenital_anomaly: 'seriousnesscongenitalanomali',
};

const PATIENT_SEX_MAP: Record<string, string> = {
  '0': 'Unknown',
  '1': 'Male',
  '2': 'Female',
};

export function validateIsoDate(value: string | undefined, label: string): string | undefined {
  if (value === undefined || value === '') return undefined;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new InputError(`${label} must be formatted as YYYY-MM-DD (got "${value}").`);
  }
  const d = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== trimmed) {
    throw new InputError(`${label} is not a valid calendar date ("${value}").`);
  }
  return trimmed;
}

export function toCompactDate(iso: string): string {
  return iso.replace(/-/g, '');
}

export function formatCompactDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^\d{8}$/.test(trimmed)) {
    return `${trimmed.slice(0, 4)}-${trimmed.slice(4, 6)}-${trimmed.slice(6, 8)}`;
  }
  return trimmed || null;
}

export function sanitizeQueryValue(raw: string): string {
  return raw
    .replace(/["\\+!(){}[\]^~*?:\/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function encodeQuotedPhrase(raw: string): string {
  const clean = sanitizeQueryValue(raw);
  if (!clean) return '';
  const parts = clean.split(' ').map((part) => encodeURIComponent(part));
  return `%22${parts.join('+')}%22`;
}

function encodeToken(raw: string): string {
  const clean = sanitizeQueryValue(raw);
  if (!clean) return '';
  return encodeURIComponent(clean);
}

function buildDateRangeClause(
  field: string,
  startIso: string | undefined,
  endIso: string | undefined,
  compact: boolean
): string | undefined {
  if (!startIso && !endIso) return undefined;
  const todayIso = new Date().toISOString().slice(0, 10);
  const lo = startIso ? (compact ? toCompactDate(startIso) : startIso) : compact ? '19000101' : '1900-01-01';
  const hi = endIso ? (compact ? toCompactDate(endIso) : endIso) : compact ? toCompactDate(todayIso) : todayIso;
  if (lo > hi) {
    throw new InputError(`start_date (${startIso}) cannot be after end_date (${endIso}).`);
  }
  return `${field}:[${lo}+TO+${hi}]`;
}

export function buildOpenFdaUrl(
  endpointPath: string,
  clauses: string[],
  opts: { sort?: string; limit?: number; count?: string } = {}
): string {
  const qs: string[] = [];
  const filtered = clauses.filter(Boolean);
  if (filtered.length > 0) {
    qs.push(`search=${filtered.join('+AND+')}`);
  }
  if (opts.count) {
    qs.push(`count=${encodeURIComponent(opts.count)}`);
  } else if (opts.sort) {
    qs.push(`sort=${opts.sort}`);
  }
  if (opts.limit !== undefined) {
    qs.push(`limit=${opts.limit}`);
  }
  return `${OPENFDA_API_BASE}${endpointPath}${qs.length > 0 ? `?${qs.join('&')}` : ''}`;
}

async function fetchOpenFdaJson(
  fetchText: FetchText,
  url: string,
  cacheTtl: number
): Promise<{ meta?: { results?: { total?: number; skip?: number; limit?: number }; last_updated?: string }; results?: any[] }> {
  try {
    const raw = await fetchText(url, { cacheTtl });
    return JSON.parse(raw);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/HTTP 404/.test(msg)) {
      return { meta: { results: { total: 0 } }, results: [] };
    }
    throw e;
  }
}

function clampLimit(val: number | undefined, fallback: number, max: number): number {
  if (val === undefined) return fallback;
  if (!Number.isInteger(val) || val < 1 || val > max) {
    throw new InputError(`limit must be an integer between 1 and ${max}.`);
  }
  return val;
}

function normalizeStateCode(state: string | undefined): string | undefined {
  if (!state || !state.trim()) return undefined;
  const code = state.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) {
    throw new InputError(`state must be a 2-letter U.S. state code (got "${state}").`);
  }
  return code;
}

function truncateText(val: unknown, maxChars: number): string | null {
  const raw = Array.isArray(val) ? val.filter((x) => typeof x === 'string').join(' ') : typeof val === 'string' ? val : '';
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars).trimEnd()}...`;
}

function normalizeRecallItem(r: any) {
  const openfda = r?.openfda && typeof r.openfda === 'object' ? r.openfda : {};
  return {
    recall_number: r?.recall_number ?? null,
    event_id: r?.event_id ?? null,
    classification: r?.classification ?? null,
    status: r?.status ?? null,
    recalling_firm: r?.recalling_firm ?? null,
    city: r?.city ?? null,
    state: r?.state ?? null,
    country: r?.country ?? null,
    report_date: formatCompactDate(r?.report_date),
    recall_initiation_date: formatCompactDate(r?.recall_initiation_date),
    voluntary_mandated: r?.voluntary_mandated ?? null,
    product_type: r?.product_type ?? null,
    product_description: truncateText(r?.product_description, 500),
    reason_for_recall: truncateText(r?.reason_for_recall, 500),
    distribution_pattern: truncateText(r?.distribution_pattern, 250),
    product_quantity: r?.product_quantity ?? null,
    code_info: truncateText(r?.code_info, 250),
    brand_names: Array.isArray(openfda.brand_name) ? openfda.brand_name.slice(0, 5) : [],
    generic_names: Array.isArray(openfda.generic_name) ? openfda.generic_name.slice(0, 5) : [],
  };
}

export interface EnforcementRecallArgs {
  query?: string;
  firm?: string;
  classification?: string;
  status?: string;
  state?: string;
  product_category?: 'drug' | 'food';
  start_date?: string;
  end_date?: string;
  limit?: number;
}

async function queryEnforcementRecalls(
  fetchText: FetchText,
  category: 'drug' | 'device' | 'food',
  args: EnforcementRecallArgs
) {
  const limit = clampLimit(args.limit, 10, 25);
  const startDate = validateIsoDate(args.start_date, 'start_date');
  const endDate = validateIsoDate(args.end_date, 'end_date');
  const state = normalizeStateCode(args.state);

  if (args.classification && !VALID_CLASSIFICATIONS.has(args.classification)) {
    throw new InputError(`classification must be one of: Class I, Class II, Class III.`);
  }
  if (args.status && !VALID_STATUSES.has(args.status)) {
    throw new InputError(`status must be one of: Ongoing, Completed, Terminated, Pending.`);
  }

  const clauses: string[] = [];
  if (args.query?.trim()) {
    const q = encodeQuotedPhrase(args.query);
    if (q) {
      clauses.push(`(reason_for_recall:${q}+OR+product_description:${q}+OR+recalling_firm:${q})`);
    }
  }
  if (args.firm?.trim()) {
    const f = encodeQuotedPhrase(args.firm);
    if (f) clauses.push(`recalling_firm:${f}`);
  }
  if (args.classification) {
    clauses.push(`classification:${encodeQuotedPhrase(args.classification)}`);
  }
  if (args.status) {
    clauses.push(`status:${encodeQuotedPhrase(args.status)}`);
  }
  if (state) {
    clauses.push(`state:${encodeToken(state)}`);
  }
  const dateClause = buildDateRangeClause('report_date', startDate, endDate, true);
  if (dateClause) clauses.push(dateClause);

  const url = buildOpenFdaUrl(`/${category}/enforcement.json`, clauses, {
    sort: 'report_date:desc',
    limit,
  });

  const data = await fetchOpenFdaJson(fetchText, url, 900);
  const rawResults = Array.isArray(data.results) ? data.results : [];
  const results = rawResults.map(normalizeRecallItem);
  const totalCount = data.meta?.results?.total ?? results.length;
  const label = category === 'device' ? 'medical device' : category;
  const topLine =
    results.length > 0
      ? ` Latest: ${results[0].recall_number ?? 'n/a'} (${results[0].classification ?? 'unclassified'}, ${results[0].report_date ?? 'unknown date'}) by ${results[0].recalling_firm ?? 'unknown firm'}.`
      : '';

  return {
    summary: `Found ${totalCount} FDA ${label} enforcement recall(s); returning ${results.length}.${topLine}`,
    product_category: category,
    last_updated: data.meta?.last_updated ?? null,
    total_count: totalCount,
    returned_count: results.length,
    source_url: url,
    results,
  };
}

export async function fdaDrugRecalls(fetchText: FetchText, args: EnforcementRecallArgs = {}) {
  const category = args.product_category ?? 'drug';
  if (category !== 'drug' && category !== 'food') {
    throw new InputError(`product_category must be "drug" or "food" (got "${category}").`);
  }
  return queryEnforcementRecalls(fetchText, category, args);
}

export async function fdaDeviceRecalls(fetchText: FetchText, args: Omit<EnforcementRecallArgs, 'product_category'> = {}) {
  return queryEnforcementRecalls(fetchText, 'device', args);
}

export interface Device510kArgs {
  k_number?: string;
  device_name?: string;
  applicant?: string;
  product_code?: string;
  advisory_committee?: string;
  clearance_type?: string;
  start_date?: string;
  end_date?: string;
  limit?: number;
}

export async function fdaDevice510k(fetchText: FetchText, args: Device510kArgs = {}) {
  const limit = clampLimit(args.limit, 10, 25);
  const startDate = validateIsoDate(args.start_date, 'start_date');
  const endDate = validateIsoDate(args.end_date, 'end_date');

  if (args.clearance_type && !VALID_CLEARANCE_TYPES.has(args.clearance_type)) {
    throw new InputError(`clearance_type must be one of: Traditional, Special, Abbreviated.`);
  }

  const clauses: string[] = [];
  if (args.k_number?.trim()) {
    const k = args.k_number.trim().toUpperCase();
    if (!/^K\d{6}$/.test(k)) {
      throw new InputError(`k_number must look like K263868 (got "${args.k_number}").`);
    }
    clauses.push(`k_number:${encodeToken(k)}`);
  }
  if (args.device_name?.trim()) {
    const d = encodeQuotedPhrase(args.device_name);
    if (d) clauses.push(`device_name:${d}`);
  }
  if (args.applicant?.trim()) {
    const a = encodeQuotedPhrase(args.applicant);
    if (a) clauses.push(`applicant:${a}`);
  }
  if (args.product_code?.trim()) {
    const pc = args.product_code.trim().toUpperCase();
    if (!/^[A-Z0-9]{3}$/.test(pc)) {
      throw new InputError(`product_code must be a 3-character FDA product code (got "${args.product_code}").`);
    }
    clauses.push(`product_code:${encodeToken(pc)}`);
  }
  if (args.advisory_committee?.trim()) {
    const ac = args.advisory_committee.trim();
    if (/^[A-Za-z]{2}$/.test(ac)) {
      clauses.push(`advisory_committee:${encodeToken(ac.toUpperCase())}`);
    } else {
      const phrase = encodeQuotedPhrase(ac);
      if (phrase) clauses.push(`advisory_committee_description:${phrase}`);
    }
  }
  if (args.clearance_type) {
    clauses.push(`clearance_type:${encodeQuotedPhrase(args.clearance_type)}`);
  }
  const dateClause = buildDateRangeClause('decision_date', startDate, endDate, false);
  if (dateClause) clauses.push(dateClause);

  const url = buildOpenFdaUrl('/device/510k.json', clauses, {
    sort: 'decision_date:desc',
    limit,
  });

  const data = await fetchOpenFdaJson(fetchText, url, 1800);
  const rawResults = Array.isArray(data.results) ? data.results : [];
  const results = rawResults.map((r: any) => ({
    k_number: r?.k_number ?? null,
    device_name: r?.device_name ?? null,
    applicant: r?.applicant ?? null,
    city: r?.city ?? null,
    state: r?.state ?? null,
    country_code: r?.country_code ?? null,
    date_received: r?.date_received ?? null,
    decision_date: r?.decision_date ?? null,
    decision_code: r?.decision_code ?? null,
    decision_description: r?.decision_description ?? null,
    clearance_type: r?.clearance_type ?? null,
    product_code: r?.product_code ?? null,
    advisory_committee: r?.advisory_committee ?? null,
    advisory_committee_description: r?.advisory_committee_description ?? null,
    expedited_review: r?.expedited_review_flag === 'Y',
    third_party: r?.third_party_flag === 'Y',
    fda_510k_url: r?.k_number
      ? `https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpmn/pmn.cfm?ID=${encodeURIComponent(r.k_number)}`
      : null,
  }));

  const totalCount = data.meta?.results?.total ?? results.length;
  const topLine =
    results.length > 0
      ? ` Latest: ${results[0].k_number ?? 'n/a'} (${results[0].decision_date ?? 'unknown date'}) ${results[0].device_name ?? ''} by ${results[0].applicant ?? 'unknown applicant'}.`
      : '';

  return {
    summary: `Found ${totalCount} FDA 510(k) device clearance(s); returning ${results.length}.${topLine}`,
    last_updated: data.meta?.last_updated ?? null,
    total_count: totalCount,
    returned_count: results.length,
    source_url: url,
    results,
  };
}

export interface DrugAdverseEventsArgs {
  drug?: string;
  reaction?: string;
  serious_only?: boolean;
  outcome?: string;
  country?: string;
  start_date?: string;
  end_date?: string;
  include_top_reactions?: boolean;
  limit?: number;
}

export async function fdaDrugAdverseEvents(fetchText: FetchText, args: DrugAdverseEventsArgs = {}) {
  const limit = clampLimit(args.limit, 10, 25);
  const startDate = validateIsoDate(args.start_date, 'start_date');
  const endDate = validateIsoDate(args.end_date, 'end_date');

  if (args.outcome && !OUTCOME_FIELDS[args.outcome]) {
    throw new InputError(`outcome must be one of: ${Object.keys(OUTCOME_FIELDS).join(', ')}.`);
  }
  if (args.country && !/^[A-Za-z]{2}$/.test(args.country.trim())) {
    throw new InputError(`country must be a 2-letter ISO code (got "${args.country}").`);
  }

  const clauses: string[] = [];
  if (args.drug?.trim()) {
    const d = encodeQuotedPhrase(args.drug);
    if (d) {
      clauses.push(
        `(patient.drug.medicinalproduct:${d}+OR+patient.drug.openfda.brand_name:${d}+OR+patient.drug.openfda.generic_name:${d})`
      );
    }
  }
  if (args.reaction?.trim()) {
    const r = encodeQuotedPhrase(args.reaction);
    if (r) clauses.push(`patient.reaction.reactionmeddrapt:${r}`);
  }
  if (args.serious_only) {
    clauses.push('serious:1');
  }
  if (args.outcome) {
    clauses.push(`${OUTCOME_FIELDS[args.outcome]}:1`);
  }
  if (args.country?.trim()) {
    clauses.push(`occurcountry:${encodeToken(args.country.trim().toUpperCase())}`);
  }
  const dateClause = buildDateRangeClause('receivedate', startDate, endDate, true);
  if (dateClause) clauses.push(dateClause);

  const url = buildOpenFdaUrl('/drug/event.json', clauses, {
    sort: 'receivedate:desc',
    limit,
  });

  const wantTopReactions = args.include_top_reactions ?? Boolean(args.drug?.trim());
  const topReactionsUrl = wantTopReactions
    ? buildOpenFdaUrl('/drug/event.json', clauses, {
        count: 'patient.reaction.reactionmeddrapt.exact',
        limit: 10,
      })
    : null;

  const [data, countData] = await Promise.all([
    fetchOpenFdaJson(fetchText, url, 900),
    topReactionsUrl ? fetchOpenFdaJson(fetchText, topReactionsUrl, 900).catch(() => null) : Promise.resolve(null),
  ]);

  const rawResults = Array.isArray(data.results) ? data.results : [];
  const results = rawResults.map((r: any) => {
    const seriousnessFlags: string[] = [];
    if (r?.seriousnessdeath === '1') seriousnessFlags.push('death');
    if (r?.seriousnesshospitalization === '1') seriousnessFlags.push('hospitalization');
    if (r?.seriousnesslifethreatening === '1') seriousnessFlags.push('life_threatening');
    if (r?.seriousnessdisabling === '1') seriousnessFlags.push('disability');
    if (r?.seriousnesscongenitalanomali === '1') seriousnessFlags.push('congenital_anomaly');
    if (r?.seriousnessother === '1') seriousnessFlags.push('other_serious');

    const drugs = Array.isArray(r?.patient?.drug)
      ? r.patient.drug.slice(0, 6).map((d: any) => ({
          name: d?.medicinalproduct ?? null,
          indication: d?.drugindication ?? null,
          role:
            d?.drugcharacterization === '1'
              ? 'suspect'
              : d?.drugcharacterization === '2'
                ? 'concomitant'
                : d?.drugcharacterization === '3'
                  ? 'interacting'
                  : 'unknown',
        }))
      : [];

    const reactions = Array.isArray(r?.patient?.reaction)
      ? r.patient.reaction
          .map((rx: any) => rx?.reactionmeddrapt)
          .filter((x: unknown): x is string => typeof x === 'string')
          .slice(0, 10)
      : [];

    return {
      safety_report_id: r?.safetyreportid ?? null,
      receive_date: formatCompactDate(r?.receivedate),
      serious: r?.serious === '1',
      seriousness_flags: seriousnessFlags,
      occur_country: r?.occurcountry ?? r?.primarysourcecountry ?? null,
      patient_sex: PATIENT_SEX_MAP[String(r?.patient?.patientsex ?? '')] ?? 'Unknown',
      patient_age: r?.patient?.patientonsetage ? String(r.patient.patientonsetage) : null,
      drugs,
      reactions,
    };
  });

  const topReactions = Array.isArray(countData?.results)
    ? countData.results
        .filter((x: any) => typeof x?.term === 'string' && typeof x?.count === 'number')
        .map((x: any) => ({ reaction: x.term, count: x.count }))
    : [];

  const totalCount = data.meta?.results?.total ?? results.length;
  const topRxNote =
    topReactions.length > 0
      ? ` Top reactions: ${topReactions
          .slice(0, 3)
          .map((t) => `${t.reaction} (${t.count})`)
          .join(', ')}.`
      : '';

  return {
    summary: `Found ${totalCount} FAERS adverse event report(s); returning ${results.length}.${topRxNote}`,
    last_updated: data.meta?.last_updated ?? null,
    total_count: totalCount,
    returned_count: results.length,
    top_reactions: topReactions,
    source_url: url,
    results,
  };
}

export interface DrugLabelArgs {
  drug?: string;
  ndc?: string;
  application_number?: string;
  manufacturer?: string;
  boxed_warning_only?: boolean;
  max_section_chars?: number;
  limit?: number;
}

export async function fdaDrugLabel(fetchText: FetchText, args: DrugLabelArgs = {}) {
  const limit = clampLimit(args.limit, 3, 10);
  const maxChars = args.max_section_chars ?? 1200;
  if (!Number.isInteger(maxChars) || maxChars < 200 || maxChars > 4000) {
    throw new InputError('max_section_chars must be an integer between 200 and 4000.');
  }

  const clauses: string[] = [];
  if (args.drug?.trim()) {
    const d = encodeQuotedPhrase(args.drug);
    if (d) {
      clauses.push(
        `(openfda.brand_name:${d}+OR+openfda.generic_name:${d}+OR+openfda.substance_name:${d})`
      );
    }
  }
  if (args.ndc?.trim()) {
    const ndcClean = args.ndc.trim();
    if (!/^[0-9-]+$/.test(ndcClean)) {
      throw new InputError(`ndc must contain only digits and hyphens (got "${args.ndc}").`);
    }
    const encoded = `%22${encodeURIComponent(ndcClean)}%22`;
    clauses.push(`(openfda.product_ndc:${encoded}+OR+openfda.package_ndc:${encoded})`);
  }
  if (args.application_number?.trim()) {
    const app = args.application_number.trim().toUpperCase();
    if (!/^[A-Z]{2,4}\d{5,7}$/.test(app)) {
      throw new InputError(`application_number must look like NDA209637 or BLA125514 (got "${args.application_number}").`);
    }
    clauses.push(`openfda.application_number:${encodeToken(app)}`);
  }
  if (args.manufacturer?.trim()) {
    const m = encodeQuotedPhrase(args.manufacturer);
    if (m) clauses.push(`openfda.manufacturer_name:${m}`);
  }
  if (args.boxed_warning_only) {
    clauses.push('_exists_:boxed_warning');
  }

  if (clauses.length === 0) {
    throw new InputError('Provide at least one filter: drug, ndc, application_number, manufacturer, or boxed_warning_only.');
  }

  const url = buildOpenFdaUrl('/drug/label.json', clauses, { limit });
  const data = await fetchOpenFdaJson(fetchText, url, 3600);
  const rawResults = Array.isArray(data.results) ? data.results : [];
  const results = rawResults.map((r: any) => {
    const openfda = r?.openfda && typeof r.openfda === 'object' ? r.openfda : {};
    const boxedWarning = truncateText(r?.boxed_warning, maxChars);
    return {
      id: r?.id ?? null,
      set_id: r?.set_id ?? null,
      effective_date: formatCompactDate(r?.effective_time),
      brand_names: Array.isArray(openfda.brand_name) ? openfda.brand_name.slice(0, 5) : [],
      generic_names: Array.isArray(openfda.generic_name) ? openfda.generic_name.slice(0, 5) : [],
      manufacturer_names: Array.isArray(openfda.manufacturer_name) ? openfda.manufacturer_name.slice(0, 5) : [],
      application_numbers: Array.isArray(openfda.application_number) ? openfda.application_number.slice(0, 5) : [],
      product_ndcs: Array.isArray(openfda.product_ndc) ? openfda.product_ndc.slice(0, 8) : [],
      routes: Array.isArray(openfda.route) ? openfda.route.slice(0, 5) : [],
      pharm_classes: Array.isArray(openfda.pharm_class_epc) ? openfda.pharm_class_epc.slice(0, 5) : [],
      has_boxed_warning: Boolean(boxedWarning),
      boxed_warning: boxedWarning,
      indications_and_usage: truncateText(r?.indications_and_usage, maxChars),
      dosage_and_administration: truncateText(r?.dosage_and_administration, maxChars),
      contraindications: truncateText(r?.contraindications, maxChars),
      warnings_and_precautions: truncateText(r?.warnings_and_precautions ?? r?.warnings, maxChars),
      adverse_reactions: truncateText(r?.adverse_reactions, maxChars),
      drug_interactions: truncateText(r?.drug_interactions, maxChars),
    };
  });

  const totalCount = data.meta?.results?.total ?? results.length;
  const firstBrand = results[0]?.brand_names?.[0] ?? results[0]?.generic_names?.[0] ?? null;
  const topLine = firstBrand
    ? ` Top match: ${firstBrand}${results[0].has_boxed_warning ? ' (has FDA boxed warning)' : ''}.`
    : '';

  return {
    summary: `Found ${totalCount} FDA drug label(s); returning ${results.length}.${topLine}`,
    last_updated: data.meta?.last_updated ?? null,
    total_count: totalCount,
    returned_count: results.length,
    source_url: url,
    results,
  };
}
