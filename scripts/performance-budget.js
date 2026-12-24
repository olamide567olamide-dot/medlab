const fs = require('node:fs');

const reportPath = process.argv[2] || '.lighthouse-after.json';
const budget = JSON.parse(fs.readFileSync('performance-budget.json', 'utf8')).slow3G;
const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
const failures = [];
const lcp = report.audits['largest-contentful-paint']?.numericValue ?? Infinity;
const tbt = report.audits['total-blocking-time']?.numericValue ?? Infinity;
const cls = report.audits['cumulative-layout-shift']?.numericValue ?? Infinity;
const bytes = report.audits['total-byte-weight']?.numericValue ?? Infinity;
const score = report.categories?.performance?.score ?? 0;

if (lcp > budget.largestContentfulPaintMs) failures.push(`LCP ${lcp.toFixed(0)}ms > ${budget.largestContentfulPaintMs}ms`);
if (tbt > budget.totalBlockingTimeMs) failures.push(`TBT ${tbt.toFixed(0)}ms > ${budget.totalBlockingTimeMs}ms`);
if (cls > budget.cumulativeLayoutShift) failures.push(`CLS ${cls} > ${budget.cumulativeLayoutShift}`);
if (bytes > budget.totalByteWeightBytes) failures.push(`Transfer ${bytes} bytes > ${budget.totalByteWeightBytes}`);
if (score < budget.performanceScore) failures.push(`Performance score ${score} < ${budget.performanceScore}`);

if (failures.length) {
  console.error(`Slow-3G performance budget failed:\n- ${failures.join('\n- ')}`);
  process.exitCode = 1;
} else {
  console.log(`Slow-3G performance budget passed (performance ${score}, LCP ${lcp.toFixed(0)}ms).`);
}
