import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestRepo } from '@farsight/parsers';
import { buildIndex, setFreshnessMeta, stepCoverage, evidenceText } from '@farsight/core';

test('a coverage report stamped before a committed source edit carries both commits on its cell', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'farsight-report-change-')));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const commit = () => {
    git('add', '.');
    git('-c', 'user.name=Example', '-c', 'user.email=dev@example.com', 'commit', '-qm', 'fix: update order');
    return git('rev-parse', 'HEAD');
  };
  try {
    mkdirSync(join(root, 'src'));
    mkdirSync(join(root, 'coverage'));
    writeFileSync(join(root, '.gitignore'), 'coverage/\n');
    writeFileSync(
      join(root, 'farsight.config.json'),
      JSON.stringify({ tests: { unit: { runner: 'vitest', coverage: 'coverage/final.json' } } }),
    );
    const source = join(root, 'src/orders.ts');
    writeFileSync(source, "export function placeOrder() { return 'draft'; }\n");
    git('init', '-q');
    const ranOn = commit();
    const initial = await ingestRepo(root, { repoName: 'shop' });
    const report: Record<string, unknown> = {
      [source]: {
        path: source,
        fnMap: {
          '0': {
            name: 'placeOrder',
            decl: { start: { line: 1 }, end: { line: 1 } },
            loc: { start: { line: 1 }, end: { line: 1 } },
          },
        },
        f: { '0': 1 },
        statementMap: { '0': { start: { line: 1 }, end: { line: 1 } } },
        s: { '0': 1 },
      },
    };
    report.farsight = { sourceDigest: initial.meta!.sourceDigest, commit: ranOn };
    const save = () => writeFileSync(join(root, 'coverage/final.json'), JSON.stringify(report));
    const cell = async () => {
      const fragment = await ingestRepo(root, { repoName: 'shop' });
      assert.ok(
        fragment.edges.some((e) => e.kind === 'covers' && e.meta?.evidence === 'observed'),
        JSON.stringify(fragment.meta?.tests),
      );
      const index = buildIndex(fragment.nodes, fragment.edges);
      setFreshnessMeta(index, {
        commit: git('rev-parse', 'HEAD'),
        sync: 2,
        repos: { shop: { files: fragment.meta!.files, sourceHash: fragment.meta!.sourceHash } },
        tests: { shop: fragment.meta!.tests! },
      });
      return stepCoverage(index, fragment.nodes.find((n) => n.name === 'placeOrder')!.id)!;
    };
    save();
    assert.equal((await cell()).freshness!.state, 'current');
    writeFileSync(source, "export function placeOrder() { return 'submitted'; }\n");
    const codeAt = commit();
    const older = await cell();
    assert.equal(older.freshness!.state, 'stale');
    assert.match(
      evidenceText(older.verdict.word),
      new RegExp(`ran on commit ${ranOn.slice(0, 7)}.*code is at commit ${codeAt.slice(0, 7)}`),
    );
    delete report.farsight;
    save();
    const unknown = await cell();
    assert.equal(unknown.freshness!.state, 'no-digest');
    assert.doesNotMatch(evidenceText(unknown.verdict.word), /stale/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
