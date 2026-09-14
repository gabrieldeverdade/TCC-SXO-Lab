import fs from 'node:fs/promises';

const centralAudits = {
  lcp_ms: 'largest-contentful-paint',
  cls: 'cumulative-layout-shift',
  fcp_ms: 'first-contentful-paint',
  tbt_ms: 'total-blocking-time',
  speed_index_ms: 'speed-index'
};

const nullableNumber = (value) => Number.isFinite(value) ? value : null;

function auditNumber(lhr, id) {
  return nullableNumber(lhr.audits?.[id]?.numericValue);
}

function relativeMs(timestampUs, originUs) {
  return Number.isFinite(timestampUs) && Number.isFinite(originUs)
    ? (timestampUs - originUs) / 1000
    : null;
}

export async function extractArtifacts({ lhrPath, tracePath, devtoolsLogPath }) {
  const [lhrText, traceText, devtoolsText] = await Promise.all([
    fs.readFile(lhrPath, 'utf8'),
    fs.readFile(tracePath, 'utf8'),
    fs.readFile(devtoolsLogPath, 'utf8')
  ]);
  const lhr = JSON.parse(lhrText);
  const trace = JSON.parse(traceText);
  const devtoolsLog = JSON.parse(devtoolsText);
  const events = trace.traceEvents || trace;
  const navigation = events.find((event) => event.name === 'navigationStart' && Number.isFinite(event.ts));
  const navigationStartUs = navigation?.ts ?? null;
  const domEvent = events.find((event) => event.name === 'MarkDOMContent' && Number.isFinite(event.ts));
  const loadEvent = events.find((event) => event.name === 'MarkLoad' && Number.isFinite(event.ts));
  const traceTimestamps = events.map((event) => event.ts).filter(Number.isFinite);
  const [traceStartUs, traceEndUs] = traceTimestamps.reduce(
    ([minimum, maximum], value) => [Math.min(minimum, value), Math.max(maximum, value)],
    [Infinity, -Infinity]
  );
  const normalizedTraceStartUs = Number.isFinite(traceStartUs) ? traceStartUs : null;
  const normalizedTraceEndUs = Number.isFinite(traceEndUs) ? traceEndUs : null;

  const metrics = Object.fromEntries(
    Object.entries(centralAudits).map(([field, id]) => [field, auditNumber(lhr, id)])
  );
  metrics.performance_score_0_1 = nullableNumber(lhr.categories?.performance?.score);
  metrics.performance_score_points = metrics.performance_score_0_1 === null
    ? null
    : metrics.performance_score_0_1 * 100;

  const requests = (lhr.audits?.['network-requests']?.details?.items || []).map((item) => ({
    url: item.url ?? null,
    resource_type: item.resourceType ?? null,
    status: item.statusCode ?? null,
    protocol: item.protocol ?? null,
    start_ms: nullableNumber(item.networkRequestTime),
    response_start_ms: nullableNumber(item.networkEndTime),
    end_ms: nullableNumber(item.networkEndTime),
    transfer_bytes: nullableNumber(item.transferSize),
    resource_bytes: nullableNumber(item.resourceSize),
    initial_priority: item.priority ?? null,
    final_priority: item.priority ?? null,
    mime_type: item.mimeType ?? null
  }));
  const heroRequest = requests.find((item) => item.url?.endsWith('/assets/hero-front.jpg'));
  const scriptRequest = requests.find((item) => item.url?.endsWith('/assets/product.js'));
  const documentRequest = requests.find((item) => /\/[RLDJ]\.html$/.test(item.url || ''));

  const lcpEvents = events
    .filter((event) => event.name === 'largestContentfulPaint::Candidate')
    .map((event, index) => ({
      index,
      timestamp_ms: relativeMs(event.ts, navigationStartUs),
      node_id: event.args?.data?.nodeId ?? null,
      backend_node_id: event.args?.data?.backendNodeId ?? null,
      url: event.args?.data?.url ?? null,
      area: nullableNumber(event.args?.data?.size),
      type: event.args?.data?.type ?? null
    }));
  const layoutShifts = events
    .filter((event) => event.name === 'LayoutShift')
    .map((event, index) => ({
      index,
      timestamp_ms: relativeMs(event.ts, navigationStartUs),
      score: nullableNumber(event.args?.data?.score),
      had_recent_input: event.args?.data?.had_recent_input ?? null,
      impacted_nodes: event.args?.data?.impacted_nodes ?? null
    }));

  const userTimings = events
    .filter((event) => [
      'product-js-evaluation-start',
      'product-js-evaluation-end',
      'product-js-initialization-complete'
    ].includes(event.name))
    .map((event) => ({ name: event.name, time_ms: relativeMs(event.ts, navigationStartUs) }));
  const timing = (name) => userTimings.find((item) => item.name === name)?.time_ms ?? null;
  const scriptEvaluations = events.filter((event) =>
    ['EvaluateScript', 'v8.compile'].includes(event.name) &&
    String(event.args?.data?.url || '').endsWith('/assets/product.js')
  );

  const lcpElementItem = lhr.audits?.['largest-contentful-paint-element']?.details?.items?.[0]?.items?.[0] ??
    lhr.audits?.['largest-contentful-paint-element']?.details?.items?.[0] ?? null;
  const lcpNode = lcpElementItem?.node ?? null;
  const finalCandidate = lcpEvents.at(-1) ?? null;
  const lcpResourceUrl = lcpNode?.snippet?.includes('hero-front.jpg')
    ? 'http://127.0.0.1:4173/assets/hero-front.jpg'
    : (finalCandidate?.url ?? null);
  const expectedOrigin = 'http://127.0.0.1:4173';
  const unexpectedRequests = requests.filter((item) => {
    if (!item.url) return false;
    try {
      return new URL(item.url).origin !== expectedOrigin && !item.url.startsWith('data:');
    } catch {
      return true;
    }
  });

  const missing = {};
  for (const field of Object.keys(centralAudits)) {
    if (metrics[field] === null) missing[field] = 'numericValue ausente no audit oficial do Lighthouse';
  }
  if (metrics.performance_score_0_1 === null) missing.performance_score_0_1 = 'score da categoria performance ausente';
  if (!navigation) missing.navigation_start = 'evento navigationStart não extraído do trace';
  if (!heroRequest) missing.hero_request = 'requisição do hero não encontrada em network-requests';
  if (!scriptRequest) missing.script_request = 'requisição do script não encontrada em network-requests';
  if (!lcpNode && !finalCandidate) missing.lcp_element = 'elemento/candidato LCP indisponível nos artefatos';

  return {
    lhr,
    devtoolsMessageCount: Array.isArray(devtoolsLog) ? devtoolsLog.length : null,
    metrics,
    diagnostics: {
      ttfb_ms: auditNumber(lhr, 'server-response-time'),
      dom_content_loaded_ms: relativeMs(domEvent?.ts, navigationStartUs),
      load_event_ms: relativeMs(loadEvent?.ts, navigationStartUs),
      trace_start_ms: relativeMs(normalizedTraceStartUs, navigationStartUs),
      trace_end_ms: relativeMs(normalizedTraceEndUs, navigationStartUs),
      trace_duration_ms: Number.isFinite(normalizedTraceStartUs) && Number.isFinite(normalizedTraceEndUs)
        ? (normalizedTraceEndUs - normalizedTraceStartUs) / 1000
        : null,
      lcp_element_id: lcpNode?.selector ?? lcpNode?.nodeLabel ?? null,
      lcp_backend_node_id: lcpNode?.backendNodeId ?? finalCandidate?.backend_node_id ?? null,
      lcp_resource_url: lcpResourceUrl,
      lcp_area_css_px2: finalCandidate?.area ?? null,
      lcp_is_hero: lcpResourceUrl === `${expectedOrigin}/assets/hero-front.jpg`
        ? true
        : (lcpResourceUrl === null ? null : false),
      hero_candidate_seen: lcpEvents.some((item) => item.url?.endsWith('/assets/hero-front.jpg')) ||
        (lcpResourceUrl?.endsWith('/assets/hero-front.jpg') ?? false),
      hero_request_start_ms: heroRequest?.start_ms ?? null,
      hero_response_start_ms: heroRequest?.response_start_ms ?? null,
      hero_response_end_ms: heroRequest?.end_ms ?? null,
      hero_initial_priority: heroRequest?.initial_priority ?? null,
      hero_final_priority: heroRequest?.final_priority ?? null,
      hero_transfer_bytes: heroRequest?.transfer_bytes ?? null,
      total_transfer_bytes: requests.length
        ? requests.reduce((sum, item) => sum + (item.transfer_bytes ?? 0), 0)
        : null,
      page_request_count: requests.length,
      script_request_start_ms: scriptRequest?.start_ms ?? null,
      script_response_end_ms: scriptRequest?.end_ms ?? null,
      script_eval_start_ms: timing('product-js-evaluation-start') ??
        relativeMs(scriptEvaluations[0]?.ts, navigationStartUs),
      script_eval_end_ms: timing('product-js-evaluation-end') ??
        (scriptEvaluations[0] ? relativeMs(scriptEvaluations[0].ts + (scriptEvaluations[0].dur || 0), navigationStartUs) : null),
      script_init_ms: timing('product-js-initialization-complete'),
      script_init_count: userTimings.filter((item) => item.name === 'product-js-initialization-complete').length,
      layout_shift_event_count: layoutShifts.length,
      hero_cls_evidence: layoutShifts.length === 0 ? 'absent' : 'unavailable',
      benchmark_index: nullableNumber(lhr.environment?.benchmarkIndex),
      document_http_status: documentRequest?.status ?? null,
      final_url: lhr.finalDisplayedUrl ?? lhr.finalUrl ?? null,
      protocol: documentRequest?.protocol ?? null
    },
    requests,
    lcpCandidates: lcpEvents,
    layoutShifts,
    userTimings,
    unexpectedRequests,
    warnings: lhr.runWarnings || [],
    missing
  };
}

export function validateCentralMetrics(metrics) {
  const rules = {
    lcp_ms: (value) => value > 0,
    cls: (value) => value >= 0,
    fcp_ms: (value) => value > 0,
    tbt_ms: (value) => value >= 0,
    speed_index_ms: (value) => value >= 0,
    performance_score_0_1: (value) => value >= 0 && value <= 1,
    performance_score_points: (value) => value >= 0 && value <= 100
  };
  const failures = Object.entries(rules)
    .filter(([field, predicate]) => !Number.isFinite(metrics[field]) || !predicate(metrics[field]))
    .map(([field]) => field);
  return failures;
}
