const fs = require('node:fs');
const path = require('node:path');
const { run } = require('node:test');
const { spec } = require('node:test/reporters');

async function executeTests() {
  const files = [
    path.join(__dirname, 'ledger.test.js'),
    path.join(__dirname, 'nlu-and-conversation.test.js'),
    path.join(__dirname, 'api-and-browser.test.js'),
    path.join(__dirname, 'audit-e2e.test.js'),
  ];

  const collected = [];
  const stream = run({ files });

  stream.on('test:pass', (event) => {
    if (event.nesting === 1) {
      collected.push({
        suite: event.file ? path.basename(event.file) : 'test',
        name: event.name,
        status: 'pass',
        durationMs: Math.round(event.details?.duration_ms || 0),
        error: null,
      });
    }
  });

  stream.on('test:fail', (event) => {
    if (event.nesting === 1) {
      collected.push({
        suite: event.file ? path.basename(event.file) : 'test',
        name: event.name,
        status: 'fail',
        durationMs: Math.round(event.details?.duration_ms || 0),
        error: event.details?.error?.message || 'Test failed',
      });
    }
  });

  stream.compose(spec).pipe(process.stdout);

  await new Promise((resolve) => {
    stream.on('end', resolve);
  });

  const passed = collected.filter((t) => t.status === 'pass').length;
  const failed = collected.filter((t) => t.status === 'fail').length;
  const report = {
    ranAt: new Date().toISOString(),
    summary: {
      total: collected.length,
      passed,
      failed,
    },
    tests: collected,
  };

  fs.writeFileSync(path.join(__dirname, 'last-results.json'), JSON.stringify(report, null, 2), 'utf8');

  if (failed > 0 || collected.length === 0) {
    process.exitCode = 1;
  }
}

executeTests();
