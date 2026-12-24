const fs = require('node:fs');
const puppeteer = require('puppeteer-core');

async function main() {
  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
    args: ['--no-sandbox']
  });
  const page = await browser.newPage();
  await page.goto(process.argv[2] || 'http://127.0.0.1:3000/index.html', { waitUntil: 'networkidle2' });
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  const result = await page.evaluate(async () => axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag22aa'] }
  }));
  await browser.close();
  const summary = result.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    count: violation.nodes.length
  }));
  const output = process.argv[3] || '.axe-after.json';
  fs.writeFileSync(output, JSON.stringify({ violationCount: summary.length, violations: summary }, null, 2));
  console.log(JSON.stringify({ violationCount: summary.length, violations: summary }, null, 2));
  if (summary.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
