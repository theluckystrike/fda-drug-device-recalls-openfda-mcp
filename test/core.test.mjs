import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fdaDevice510k,
  fdaDeviceRecalls,
  fdaDrugAdverseEvents,
  fdaDrugLabel,
  fdaDrugRecalls,
  formatCompactDate,
  InputError,
} from '../dist/core.js';

test('formatCompactDate converts YYYYMMDD to YYYY-MM-DD', () => {
  assert.equal(formatCompactDate('20261125'), '2026-11-25');
  assert.equal(formatCompactDate('2026-11-22'), '2026-11-22');
  assert.equal(formatCompactDate(undefined), null);
});

test('fdaDrugRecalls queries drug and food enforcement endpoints with compact dates', async () => {
  const seen = [];
  const mockFetch = async (url) => {
    seen.push(url);
    return JSON.stringify({
      meta: { last_updated: '2026-11-25', results: { total: 49 } },
      results: [
        {
          recall_number: 'D-0184-2027',
          event_id: '95412',
          classification: 'Class I',
          status: 'Ongoing',
          recalling_firm: 'Acme Pharma LLC',
          city: 'Newark',
          state: 'NJ',
          country: 'United States',
          report_date: '20261125',
          recall_initiation_date: '20261023',
          voluntary_mandated: 'Voluntary: Firm initiated',
          product_type: 'Drugs',
          product_description: 'Sterile Injectable Solution 10 mL',
          reason_for_recall: 'Lack of assurance of sterility',
          openfda: { brand_name: ['ACMEINJ'], generic_name: ['STERILE AGENT'] },
        },
      ],
    });
  };

  const drugOut = await fdaDrugRecalls(mockFetch, {
    query: 'sterility',
    classification: 'Class I',
    status: 'Ongoing',
    state: 'nj',
    start_date: '2026-01-01',
    end_date: '2026-12-01',
    limit: 5,
  });

  assert.equal(seen.length, 1);
  assert.match(seen[0], /^https:\/\/api\.fda\.gov\/drug\/enforcement\.json\?/);
  assert.match(seen[0], /classification:%22Class\+I%22/);
  assert.match(seen[0], /state:NJ/);
  assert.match(seen[0], /report_date:\[20260101\+TO\+20261201\]/);
  assert.equal(drugOut.total_count, 49);
  assert.equal(drugOut.results[0].report_date, '2026-11-25');
  assert.match(drugOut.summary, /D-0184-2027/);

  await fdaDrugRecalls(mockFetch, { product_category: 'food', query: 'undeclared allergen' });
  assert.match(seen[1], /^https:\/\/api\.fda\.gov\/food\/enforcement\.json\?/);
});

test('fdaDeviceRecalls handles openFDA HTTP 404 as clean empty result set', async () => {
  const mockFetch = async () => {
    throw new Error('HTTP 404');
  };
  const out = await fdaDeviceRecalls(mockFetch, { query: 'nonexistent-xyz-device' });
  assert.equal(out.total_count, 0);
  assert.deepEqual(out.results, []);
  assert.match(out.summary, /Found 0 FDA medical device enforcement recall/);
});

test('fdaDevice510k builds ISO date range and returns official FDA URL', async () => {
  const seen = [];
  const mockFetch = async (url) => {
    seen.push(url);
    return JSON.stringify({
      meta: { last_updated: '2026-11-24', results: { total: 1 } },
      results: [
        {
          k_number: 'K263868',
          device_name: 'Heel Incision Safety Lancet',
          applicant: 'SteriLance Medical, Inc.',
          decision_date: '2026-11-22',
          date_received: '2026-10-15',
          decision_code: 'SESE',
          decision_description: 'Substantially Equivalent',
          clearance_type: 'Special',
          product_code: 'FMK',
          advisory_committee: 'SU',
          advisory_committee_description: 'General, Plastic Surgery',
          expedited_review_flag: 'N',
          third_party_flag: 'Y',
        },
      ],
    });
  };

  const out = await fdaDevice510k(mockFetch, {
    k_number: 'k263868',
    clearance_type: 'Special',
    advisory_committee: 'su',
    start_date: '2026-01-01',
    end_date: '2026-12-01',
  });

  assert.match(seen[0], /^https:\/\/api\.fda\.gov\/device\/510k\.json\?/);
  assert.match(seen[0], /k_number:K263868/);
  assert.match(seen[0], /advisory_committee:SU/);
  assert.match(seen[0], /decision_date:\[2026-01-01\+TO\+2026-12-01\]/);
  assert.equal(out.results[0].third_party, true);
  assert.equal(
    out.results[0].fda_510k_url,
    'https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpmn/pmn.cfm?ID=K263868'
  );
});

test('fdaDrugAdverseEvents fetches reports and top reactions in parallel', async () => {
  const seen = [];
  const mockFetch = async (url) => {
    seen.push(url);
    if (url.includes('count=')) {
      return JSON.stringify({
        results: [
          { term: 'NAUSEA', count: 4210 },
          { term: 'VOMITING', count: 1980 },
        ],
      });
    }
    return JSON.stringify({
      meta: { last_updated: '2026-11-20', results: { total: 35203 } },
      results: [
        {
          safetyreportid: '24998123',
          receivedate: '20261119',
          serious: '1',
          seriousnesshospitalization: '1',
          occurcountry: 'US',
          patient: {
            patientsex: '2',
            patientonsetage: '54',
            drug: [{ medicinalproduct: 'OZEMPIC', drugcharacterization: '1', drugindication: 'DIABETES' }],
            reaction: [{ reactionmeddrapt: 'Nausea' }],
          },
        },
      ],
    });
  };

  const out = await fdaDrugAdverseEvents(mockFetch, {
    drug: 'Ozempic',
    serious_only: true,
    outcome: 'hospitalization',
    country: 'us',
    limit: 5,
  });

  assert.equal(seen.length, 2);
  assert.match(seen[0], /serious:1/);
  assert.match(seen[0], /seriousnesshospitalization:1/);
  assert.match(seen[0], /occurcountry:US/);
  assert.match(seen[1], /count=patient\.reaction\.reactionmeddrapt\.exact/);
  assert.equal(out.results[0].patient_sex, 'Female');
  assert.deepEqual(out.results[0].seriousness_flags, ['hospitalization']);
  assert.equal(out.top_reactions[0].reaction, 'NAUSEA');
});

test('fdaDrugLabel returns truncated SPL sections and detects boxed warnings', async () => {
  const seen = [];
  const mockFetch = async (url) => {
    seen.push(url);
    return JSON.stringify({
      meta: { last_updated: '2026-11-25', results: { total: 4 } },
      results: [
        {
          id: 'spl-001',
          effective_time: '20260915',
          boxed_warning: ['WARNING: RISK OF THYROID C-CELL TUMORS.'],
          indications_and_usage: ['Indicated as an adjunct to diet and exercise.'],
          openfda: {
            brand_name: ['OZEMPIC'],
            generic_name: ['SEMAGLUTIDE'],
            manufacturer_name: ['Novo Nordisk'],
            application_number: ['NDA209637'],
            product_ndc: ['0169-4132'],
            route: ['SUBCUTANEOUS'],
          },
        },
      ],
    });
  };

  const out = await fdaDrugLabel(mockFetch, {
    drug: 'Ozempic',
    boxed_warning_only: true,
    max_section_chars: 300,
  });

  assert.match(seen[0], /_exists_:boxed_warning/);
  assert.equal(out.results[0].has_boxed_warning, true);
  assert.equal(out.results[0].effective_date, '2026-09-15');
  assert.match(out.summary, /has FDA boxed warning/);
});

test('validation rejects malformed dates, invalid K-numbers, bad states, and empty label filters', async () => {
  const noop = async () => '{}';
  await assert.rejects(fdaDrugRecalls(noop, { start_date: '12/01/2026' }), InputError);
  await assert.rejects(fdaDrugRecalls(noop, { state: 'California' }), InputError);
  await assert.rejects(fdaDevice510k(noop, { k_number: 'INVALID' }), InputError);
  await assert.rejects(fdaDrugAdverseEvents(noop, { outcome: 'unknown_outcome' }), InputError);
  await assert.rejects(fdaDrugLabel(noop, {}), InputError);
});
