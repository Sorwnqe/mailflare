import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import Database from 'better-sqlite3';
import {build} from 'esbuild';

const {outputFiles} = await build({
  entryPoints:['src/lib/backups/export.ts'], bundle:true, platform:'node',
  format:'esm', write:false, tsconfig:'tsconfig.json'
});
const {exportDatabaseRecords} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
const {migrations} = JSON.parse(readFileSync('src/lib/migrations/bundle.json','utf8'));

test('pre-deploy backup works across old schemas and still rejects missing core tables', async t => {
  const db = new Database(':memory:');
  t.after(() => db.close());
  db.pragma('foreign_keys = OFF');
  const d1 = {prepare(sql) {
    const query = db.prepare(sql);
    let params = [];
    return {
      bind(...values) { params = values; return this; },
      async all() { return {results:query.all(...params)}; },
      async first() { return query.get(...params); }
    };
  }};
  const snapshot = async () => JSON.parse(new TextDecoder().decode(await exportDatabaseRecords(d1))).tables;
  const seen = [];
  for (const migration of migrations) {
    for (const sql of migration.statements) db.exec(sql);
    const n = parseInt(migration.name,10);
    if (n === 92) db.exec("INSERT INTO calendar_event_overrides(id,event_id,occurrence_ms,starts_at,ends_at,created_at,updated_at) VALUES ('example','event',1,2,3,4,5)");
    if ([78,91,92,102].includes(n) || migration === migrations.at(-1)) {
      const tables = await snapshot();
      assert.deepEqual(tables.calendar_event_overrides.map(row => row.id), n < 92 ? [] : ['example']);
      assert.deepEqual(tables.calendar_occurrence_responses, []);
      assert.deepEqual(tables.calendar_invite_tombstones, []);
      seen.push(n);
    }
  }
  assert.deepEqual(seen.slice(0,4), [78,91,92,102]);
  db.exec('DROP TABLE messages');
  await assert.rejects(snapshot, /no such table: messages/);
});
