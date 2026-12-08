const baseUrl = process.env.API_BASE_URL || 'http://127.0.0.1:3000';
const token = process.env.API_TOKEN;
const thresholdMs = Number(process.env.PERFORMANCE_THRESHOLD_MS || 3000);
const samplesPerEndpoint = 5;

if (!token) {
  throw new Error('Set API_TOKEN to an authorized staff/admin bearer token before running this check.');
}
if (!Number.isFinite(thresholdMs) || thresholdMs <= 0) {
  throw new Error('PERFORMANCE_THRESHOLD_MS must be a positive number.');
}

const endpoints = [
  '/api/health',
  '/api/products?page=1&page_size=25',
  '/api/orders?page=1&page_size=25',
  '/api/reports/dashboard',
  '/api/reports/sales'
];

async function checkEndpoint(endpoint) {
  const durations = [];
  for (let sample = 0; sample < samplesPerEndpoint; sample += 1) {
    const startedAt = performance.now();
    const response = await fetch(new URL(endpoint, baseUrl), {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) {
      throw new Error(`${endpoint} returned HTTP ${response.status}.`);
    }
    await response.arrayBuffer();
    durations.push(performance.now() - startedAt);
  }
  const maximum = Math.max(...durations);
  console.log(`${endpoint}: max ${maximum.toFixed(0)} ms across ${samplesPerEndpoint} requests`);
  if (maximum > thresholdMs) {
    throw new Error(`${endpoint} exceeded the ${thresholdMs} ms requirement.`);
  }
}

async function main() {
  for (const endpoint of endpoints) {
    await checkEndpoint(endpoint);
  }
  console.log(`All endpoint samples completed within ${thresholdMs} ms.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
