import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeCsvCell,
  isSafeHttpUrl,
  normalizeEvaluationRows,
  normalizeIntakeRows,
  parseCsv,
  toCsv,
} from './csv';

test('parseCsv handles quoted commas, newlines, and escaped double quotes', () => {
  const raw = [
    'id,excerpt,city',
    'PUB-1,"Line one, ""quoted""\nLine two",Bengaluru',
    'PUB-2,Simple text,Pune',
  ].join('\n');

  const { headers, records } = parseCsv(raw);
  assert.deepEqual(headers, ['id', 'excerpt', 'city']);
  assert.equal(records.length, 2);
  assert.equal(records[0].excerpt, 'Line one, "quoted"\nLine two');
  assert.equal(records[1].city, 'Pune');
});

test('normalizeIntakeRows rejects duplicate IDs and overly long excerpts', () => {
  const { items, errors, duplicateIds } = normalizeIntakeRows([
    { id: 'PUB-1', excerpt: 'First valid excerpt' },
    { id: 'PUB-1', excerpt: 'Duplicate ID excerpt' },
    { id: 'PUB-2', excerpt: '' },
    { id: 'PUB-3', excerpt: 'x'.repeat(2501) },
  ], 'public_corpus');

  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'PUB-1');
  assert.deepEqual(duplicateIds, ['PUB-1']);
  assert.equal(errors.length, 3);
});

test('normalizeEvaluationRows detects duplicate item_ids without silently overwriting', () => {
  const { rows, duplicateIds } = normalizeEvaluationRows([
    { item_id: 'EVAL-1', primary_theme: 'quality_or_defect' },
    { item_id: 'EVAL-1', primary_theme: 'switching_or_exit' },
    { item_id: 'EVAL-2', primary_theme: 'repeat_booking_driver' },
  ]);

  assert.equal(rows.length, 2);
  assert.equal(rows[0].primary_theme, 'quality_or_defect');
  assert.deepEqual(duplicateIds, ['EVAL-1']);
});

test('escapeCsvCell applies full OWASP formula protection while preserving plain negative numbers', () => {
  assert.equal(escapeCsvCell('=HYPERLINK("http://evil")'), `"'=HYPERLINK(""http://evil"")"`);
  assert.equal(escapeCsvCell('+1+2'), `'+1+2`);
  assert.equal(escapeCsvCell('-1+1'), `'-1+1`);
  assert.equal(escapeCsvCell(' =SUM(A1:A2)'), `' =SUM(A1:A2)`);
  assert.equal(escapeCsvCell('@SUM(1,2)'), `"'@SUM(1,2)"`);
  assert.equal(escapeCsvCell('-42'), '-42');
  assert.equal(escapeCsvCell('-3.14'), '-3.14');

  const csv = toCsv(['a', 'b'], [{ a: '=CMD()', b: 'normal' }]);
  assert.equal(csv, "a,b\n'=CMD(),normal");
});

test('isSafeHttpUrl allows http/https and blocks javascript/data schemes', () => {
  assert.equal(isSafeHttpUrl('https://example.com/post'), true);
  assert.equal(isSafeHttpUrl('http://example.com/post'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<h1>x</h1>'), false);
  assert.equal(isSafeHttpUrl('not-a-url'), false);
});


test('intake maps research headers and requires explicit provenance', () => {
  const { records } = parseCsv('Item ID,Sanitized source excerpt,Source URL\nSYN-1,Invented example,https://example.invalid');
  const result = normalizeIntakeRows(records, 'synthetic_demo');
  assert.equal(result.items[0].id, 'SYN-1');
  assert.equal(result.items[0].excerpt, 'Invented example');
  assert.equal(result.items[0].provenance, 'synthetic_demo');
  assert.equal(result.items[0].public_url, 'https://example.invalid');
  const alternate = normalizeIntakeRows([{record_id:'SYN-2',source_text:'Fictional'}], 'synthetic_demo');
  assert.equal(alternate.items[0].id, 'SYN-2');
  const conflict = normalizeIntakeRows([{id:'SYN-3',excerpt:'Invented',provenance:'synthetic_demo'}], 'public_corpus');
  assert.equal(conflict.items.length, 0);
  assert.match(conflict.errors[0], /conflicts/);
});


test('evaluation preserves blank cells separately from explicit unknown labels', () => {
 const result = normalizeEvaluationRows([{item_id:'S1',secondary_theme:'',city:'',category:''},{item_id:'S2',secondary_theme:'none',city:'not_stated',category:'not_stated'}]);
 assert.equal(result.rows[0].secondary_theme, '');
 assert.equal(result.rows[0].explicitly_supported_city, '');
 assert.equal(result.rows[0].explicitly_supported_category, '');
 assert.equal(result.rows[1].secondary_theme, 'none');
 assert.equal(result.rows[1].explicitly_supported_city, 'not_stated');
});

test('column mapper suggests aliases, applies custom headers, and detects duplicate excerpt fingerprints', async () => {
  const { suggestColumnMapping, applyColumnMapping } = await import('./csv');
  const raw = [
    'Review ID,Comment Body,Platform Name',
    'R-1,Service was delayed by two hours.,Reddit',
    'R-2,"  service was delayed by two hours. ",Reddit',
    'R-3,,Reddit',
  ].join('\n');

  const { headers, records } = parseCsv(raw);
  const suggested = suggestColumnMapping(headers, 'intake');
  assert.equal(suggested.id, 'Review ID');

  const customMapping = {
    ...suggested,
    excerpt: 'Comment Body',
    source_family: 'Platform Name',
  };
  const mapped = applyColumnMapping(records, customMapping);
  const res = normalizeIntakeRows(mapped, 'public_corpus');

  assert.equal(res.items.length, 2);
  assert.equal(res.skippedRows.length, 1);
  assert.equal(res.skippedRows[0].id, 'R-3');
  assert.deepEqual(res.duplicateExcerptIds, ['R-2']);
});

