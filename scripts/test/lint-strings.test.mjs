import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

function lint(files, entries = {}) {
  const root = mkdtempSync(join(tmpdir(), 'farsight-lint-strings-'));
  const write = (path, source) => {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, source);
  };
  try {
    mkdirSync(join(root, 'node_modules'));
    symlinkSync(
      dirname(createRequire(import.meta.url).resolve('eslint/package.json')),
      join(root, 'node_modules/eslint'),
      'junction',
    );
    write('package.json', JSON.stringify({ type: 'module' }));
    write(
      'packages/core/dist/strings.js',
      `export const STRINGS = ${JSON.stringify({
        'map.head.title': { hud: 'Journey', professional: 'Journey' },
        'map.legend.title': { hud: 'Legend', professional: 'Legend' },
        ...entries,
      })};\n`,
    );
    write('packages/server/public/viewer.html', '');
    for (const [path, source] of Object.entries(files)) write(`packages/server/public/app/${path}`, source);
    mkdirSync(join(root, 'scripts'), { recursive: true });
    copyFileSync(new URL('../lint-strings.mjs', import.meta.url), join(root, 'scripts/lint-strings.mjs'));
    const result = spawnSync(process.execPath, ['scripts/lint-strings.mjs'], { cwd: root, encoding: 'utf8' });
    assert.ifError(result.error);
    return { status: result.status, output: result.stdout + result.stderr };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const realShapes = [
  [
    'command prose with its pragma on the closing call line',
    'lib/copy-doors.js',
    `return out(
  mcp('describe_node', { node_id: id }),
  curl(origin, '/api/deps/where?package=' + encodeURIComponent(name)),
  'farsight deps where ' + shellQuote(name),
); // str:ok a command line, not prose
`,
  ],
  [
    'source prose with its pragma on the closing object line',
    'lib/map-lanes-model.js',
    `const counts = {
  built: {
    n: built,
    source: SRC + ' → stages by screen · state',
  }, // str:ok a Counted's source: where the number was read, for the tip's from line
};
`,
  ],
  [
    'region label with its catalog call on the next line',
    'surfaces/map.js',
    `return (
  '<div class="map-jhead" hidden role="region" aria-label="' +
  esc(t('map.head.title')) +
  '"></div>'
);
`,
  ],
  [
    'dialog label with its catalog call on the next line',
    'surfaces/map.js',
    `return (
  '<div class="map-legend" hidden role="dialog" aria-label="' +
  esc(t('map.legend.title')) +
  '"></div>'
);
`,
  ],
];

for (const [name, path, source] of realShapes) {
  test(`RULE 1 permits ${name}`, () => {
    const result = lint({ [path]: source });
    assert.equal(result.status, 0, result.output);
  });
}

test('RULE 5 checks the Map’s business partial-walk badge namespace', () => {
  const key = 'map.biz.walkCut.declaredActions';
  const bad = lint(
    { 'noop.js': 'const a = 1;' },
    { [key]: { hud: '{n} walk cuts', professional: '{n} walk cuts', define: 'An incomplete reading.' } },
  );
  assert.equal(bad.status, 1);
  assert.match(bad.output, /RULE5 map\.biz\.walkCut\.declaredActions.*cut/);
  const good = lint(
    { 'noop.js': 'const a = 1;' },
    {
      [key]: {
        hud: '{n} actions it offers were not read',
        professional: '{n} actions it offers were not read',
        define: 'Unread declared actions.',
      },
    },
  );
  assert.equal(good.status, 0, good.output);
});

test('RULE 1 permits a pragma on a following block boundary', () => {
  const result = lint({
    'shell.js': `const label = {
  text: 'A raw chrome message',
} // str:ok retained source text
`,
  });
  assert.equal(result.status, 0, result.output);
});

for (const [name, source, line = 1] of [
  ['untranslated prose', "const label = 'A raw chrome message';\n"],
  ['a catalog call in the next statement', "const label = 'A raw chrome message';\nt('map.head.title');\n"],
  ['a pragma in the next statement', "const label = 'A raw chrome message';\nconst count = 1; // str:ok a count\n"],
  ['a catalog call after a blank line', "const label = 'A raw chrome message' +\n\n  t('map.head.title');\n"],
  ['a pragma after a blank line', "const label = 'A raw chrome message' +\n\n  ''; // str:ok a command\n"],
  [
    'a catalog call beyond the eight-line bound',
    "const label = 'A raw chrome message' +\n" + '  // continuation\n'.repeat(7) + "  t('map.head.title');\n",
  ],
  [
    'a catalog call after a completed block without a semicolon',
    "if (label === 'A raw chrome message') {} // unrelated comment\nel.title = t('map.head.title');\n",
  ],
  [
    'a catalog call inside a block whose head contains prose',
    "if (label === 'A raw chrome message') { // unrelated comment\n  el.title = t('map.head.title');\n}\n",
  ],
  [
    'a catalog call inside an else-if body',
    "if (ready) {\n} else if (label === 'A raw chrome message') {\n  el.title = t('map.head.title');\n}\n",
    2,
  ],
  [
    'a catalog call in a function body after a prose default parameter',
    "function render(label = 'A raw chrome message') {\n  el.title = t('map.head.title');\n}\n",
  ],
  [
    'a catalog call after a multiline prose default parameter',
    "function render(\n  label = 'A raw chrome message',\n) {\n  el.title = t('map.head.title');\n}\n",
    2,
  ],
  [
    'a catalog call after a prose case label',
    "switch (label) {\n  case 'A raw chrome message': // unrelated comment\n    el.title = t('map.head.title');\n}\n",
    2,
  ],
  [
    'a catalog call beyond a default label',
    "switch (label) {\n  case 'x':\n    el.title = 'A raw chrome message'\n  default:\n    el.title = t('map.head.title');\n}\n",
    3,
  ],
  [
    'a catalog call after a completed block containing a quoted URL',
    "if (label === 'A raw chrome message' && origin === 'https://example.test') {}\nel.title = t('map.head.title');\n",
  ],
]) {
  test(`RULE 1 still rejects ${name}`, () => {
    const result = lint({ 'shell.js': source });
    assert.equal(result.status, 1, result.output);
    assert.ok(result.output.includes(`RULE1 shell.js:${line} raw prose literal outside t():`), result.output);
  });
}

test('RULE 5 rejects a forced technical evidence label in a lens-sensitive printer', () => {
  for (const source of [
    'const text = evidenceText(ev, false);',
    'const text = evidenceText(evidenceWord(f), false);',
    'const text = evidenceText(\n ev,\n false\n);',
  ]) {
    const bad = lint({ 'lib/test-chip.js': source });
    assert.equal(bad.status, 1, bad.output);
    assert.match(bad.output, /RULE5/);
  }
  for (const source of [
    'const text = evidenceText(ev);',
    "const text = evidenceText(ev) + (other(false) ? '' : '');",
    'const text = evidenceText(ev, false); // str:ok professional-export: CSV is technical.',
  ]) {
    const good = lint({ 'lib/test-chip.js': source });
    assert.equal(good.status, 0, good.output);
  }
});

test('business evidence templates reject test headings, case names and count placeholders', () => {
  for (const [key, word] of [
    ['tour.biz.verdict', 'Tests: {word}.'],
    ['tour.biz.handoff.proof', '{word} — {count} {scope}{runs}.'],
    ['ask.biz.proves.head', '{name}: {word} — {count} tests.'],
    ['ask.biz.row.case', '{name} — {status}'],
  ]) {
    const result = lint({ 'noop.js': 'const a = 1;' }, { [key]: { hud: word, professional: word } });
    assert.equal(result.status, 1, key);
    assert.match(result.output, /RULE5/);
  }
  assert.equal(
    lint(
      { 'noop.js': 'const a = 1;' },
      {
        'tour.biz.verdict': { hud: '{word}.', professional: '{word}.' },
        'tests.biz.verdict': { hud: '{word} · {status}', professional: '{word} · {status}' },
        'count.unit.cases': { hud: '{n} tests', professional: '{n} test cases' },
      },
    ).status,
    0,
  );
});

test('business proof guards include role/gate/journey keys and print-site concatenations', () => {
  for (const key of ['roles.biz.proof', 'gate.biz.proof', 'journey.biz.tests.proof', 'map.biz.proof']) {
    const result = lint(
      { 'proof.js': 'const x = 1;' },
      { [key]: { hud: '{word} {count} {test}', professional: '{word} {count} {test}' } },
    );
    assert.equal(result.status, 1, key);
    assert.match(result.output, /RULE5/);
  }
  const role = {
    'roles.proof': { hud: 'proven by {test}', professional: 'proven by {test}', define: 'A technical case title.' },
  };
  const rawName = lint(
    { 'proof.js': "function proof(row) { if (biz()) return fill(t('roles.proof'), { test: row.name }); }" },
    role,
  );
  assert.equal(rawName.status, 1);
  assert.match(rawName.output, /RULE5/);
  const rawCount = lint({
    'proof.js': "function proof(facts) { return biz() ? countedHtml(facts.counted.tests) : ''; }",
  });
  assert.equal(rawCount.status, 1);
  assert.match(rawCount.output, /RULE5/);
  assert.equal(
    lint({ 'proof.js': 'function proof(facts) { if (business && facts) return countWords(facts.verdict.runs); }' })
      .status,
    1,
  );
  const technical = lint(
    {
      'proof.js':
        "function proof(row) { return fill(t('roles.proof'), { test: row.name }); } // str:ok technical-proof: the business caller uses core's verdict.\nfunction summary(facts) { return biz() ? countedHtml(facts.counted.actions) : countedHtml(facts.counted.tests); }",
    },
    role,
  );
  assert.equal(technical.status, 0, technical.output);
});
