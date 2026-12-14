import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../bootstrap.js', import.meta.url), 'utf8');
const extracted = 'PGRF-NET: A PROTOTYPE-GUIDEDRELATIONAL FUSIONNETWORK FORDIAGNOSTICMULTIVARIATE TIME-SERIESANOMALYDETECTION';
const official = 'PGRF-Net: A Prototype-Guided Relational Fusion Network for Diagnostic Multivariate Time-Series Anomaly Detection';
const published = 'Published as a conference paper at ICLR 2026';

async function recognize({ lines = [published], title = extracted, author = 'Jahoon Jeong',
  candidate = official, venue = 'ICLR', year = '2026' } = {}) {
  const fields = { title, date: '2026' };
  const parent = {
    itemType: 'journalArticle',
    getField: name => fields[name] ?? '',
    getCreators: () => [{ firstName: 'Jahoon', lastName: 'Jeong' }],
    setType(type) { this.itemType = type; },
    setField(name, value) { fields[name] = value; },
    async saveTx() { this.saved = true; },
  };
  const block = lines.map(line => line.split(' ').map(word => Object.assign([0], { 13: word })));
  const data = { pages: [[0, 0, [block]]] };
  const queries = [];
  const plugin = vm.createContext({ URL, Zotero: { ItemTypes: { getID: type => type } } });
  vm.runInContext(source, plugin);
  plugin.requestMetadata = async (url, { query }) => {
    if (url === 'https://api.crossref.org/works') return { message: { items: [] } };
    assert.equal(url, 'https://sparql.dblp.org/sparql');
    queries.push(query);
    const row = {
      paper: { value: 'https://dblp.org/rec/conf/iclr/JeongY26' },
      title: { value: candidate + '.' }, name: { value: author }, ordinal: { value: '1' },
      venue: { value: venue }, year: { value: year },
    };
    return { results: { bindings: [row] } };
  };
  const match = await plugin.findPublication({}, parent, async () => data);
  if (match && plugin.matchesPdfEdition(data, match)) await plugin.applyPublication(1, parent, match);
  return { parent, fields, queries };
}

test('DBLP lookup and local validation tolerate lost word boundaries in published PDFs', async () => {
  const { parent, fields, queries } = await recognize();
  assert.match(queries[0], /signatureDblpName "Jahoon Jeong"/);
  assert.match(queries[0], /FILTER\(\?ordinal = 1\)/);
  assert.match(queries[0], /REPLACE\(LCASE\(STR\(\?title\)\), " ", ""\)/);
  assert.ok(queries[0].includes(JSON.stringify(official.toLowerCase().replaceAll(' ', '') + '.')));
  assert.equal(parent.itemType, 'conferencePaper');
  assert.deepEqual(fields, { title: official, date: '2026', conferenceName: 'ICLR', proceedingsTitle: 'ICLR' });
});

test('repairs mixed-case titles with missing spaces', async () => {
  const { fields } = await recognize({ title: official.replace('Fusion Network', 'FusionNetwork') });
  assert.equal(fields.title, official);
});

for (const [label, options] of Object.entries({
  'no header': { lines: [] },
  'review draft': { lines: ['Under review as a conference paper at ICLR 2026'] },
  'workshop footer': { lines: [published, 'ICLR 2026 Workshop'] },
  'different first author': { author: 'Hyunsoo Yoon' },
  'different title': { candidate: official.replace('Diagnostic', 'Predictive') },
  'different venue': { venue: 'ICML' },
  'different year': { year: '2025' },
})) {
  test('preserves native result for ' + label, async () => {
    const { parent, fields } = await recognize(options);
    assert.equal(parent.saved, undefined);
    assert.equal(parent.itemType, 'journalArticle');
    assert.deepEqual(fields, { title: extracted, date: '2026' });
  });
}
