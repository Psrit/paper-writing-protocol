import { readFileSync } from 'node:fs';

const [input, ...options] = process.argv.slice(2);
const fields = ['title', 'author', 'container-title', 'year', 'volume', 'issue', 'page', 'article-number', 'DOI', 'arxiv'];
const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase()
  .replace(/[–—−]/gu, '-').replace(/\s*-\s*/gu, '-').replace(/\s+/gu, ' ').trim();
const doi = value => normalize(value).replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/u, '');
const year = record => record.year ?? record.issued?.['date-parts']?.[0]?.[0];
const fieldValue = (record, field) => {
  if (field === 'year') return year(record);
  if (field === 'DOI') return doi(record.DOI ?? record.doi);
  if (field === 'arxiv') return normalize(record.arxiv);
  const value = record[field];
  return typeof value === 'string' || typeof value === 'number' ? value : undefined;
};
const initials = value => normalize(value).match(/\p{L}+/gu)?.map(part => part[0]).join('') ?? '';
const compatibleGiven = (left, right) => {
  const a = normalize(left), b = normalize(right);
  if (a === b) return true;
  const abbreviated = value => /^[\p{L}](?:[.\s-]*[\p{L}])?\.?$/u.test(value)
    || /^(?:\p{L}\.?\s+)+\p{L}\.?$/u.test(value);
  return (abbreviated(a) || abbreviated(b)) && initials(a) === initials(b);
};
const authorMatch = (a, b) => a.length === b.length && a.every((person, index) => {
  const other = b[index];
  if (person.literal || other.literal) return normalize(person.literal) === normalize(other.literal);
  return Boolean(person.family && other.family)
    && normalize(person.family) === normalize(other.family)
    && compatibleGiven(person.given, other.given);
});

async function lookup(record) {
  const id = fieldValue(record, 'DOI');
  const arxivDoi = id.startsWith('10.48550/arxiv.') ? id.slice('10.48550/arxiv.'.length) : '';
  const arxiv = fieldValue(record, 'arxiv') || arxivDoi;
  if (id && !arxivDoi) {
    if (!/^10\.\d{4,}\/\S+$/u.test(id)) return { reason: 'invalid-doi' };
    const source = 'https://api.crossref.org/works/' + encodeURIComponent(id);
    const response = await fetch(source, { signal: AbortSignal.timeout(12_000) });
    if (!response.ok) return { source, reason: 'crossref-http-' + response.status };
    const work = (await response.json()).message;
    if (!work || doi(work.DOI) !== id) return { source, reason: 'unexpected-identifier' };
    return { source, record: { ...work, title: work.title?.[0],
      'container-title': work['container-title']?.[0] },
      relatedUpdates: work['update-to'] ?? [], relations: work.relation ?? {} };
  }
  if (arxiv) {
    if (!/^(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z-]+)?\/\d{7})(?:v[1-9]\d*)?$/u.test(arxiv))
      return { reason: 'invalid-arxiv-id' };
    // arXiv preprints have DataCite DOIs. This record describes the unversioned preprint.
    if (/v\d+$/u.test(arxiv)) return { reason: 'versioned-arxiv-id-requires-manual-source' };
    const mappedDoi = '10.48550/arXiv.' + arxiv;
    const source = 'https://api.datacite.org/dois/' + encodeURIComponent(mappedDoi);
    const response = await fetch(source, { signal: AbortSignal.timeout(12_000) });
    if (!response.ok) return { source, reason: 'datacite-http-' + response.status };
    const work = (await response.json()).data?.attributes;
    if (!work || doi(work.doi) !== doi(mappedDoi)) return { source, reason: 'unexpected-identifier' };
    return { source, record: { arxiv: fieldValue(record, 'arxiv') || undefined, DOI: id || undefined, title: work.titles?.[0]?.title,
      year: work.publicationYear, 'container-title': work.publisher?.name ?? work.publisher,
      author: work.creators?.map(person => person.familyName
        ? { family: person.familyName, given: person.givenName } : { literal: person.name }) } };
  }
  return { reason: 'identifier-missing-manual-source-needed' };
}

try {
  if (!input || options.some(option => option !== '--offline'))
    throw Error('Usage: node verify-references.mjs citations.json [--offline]');
  const entries = JSON.parse(readFileSync(input, 'utf8').replace(/^\uFEFF/u, ''));
  if (!Array.isArray(entries) || !entries.length) throw Error('Expected a nonempty citation array.');
  const ids = new Set();
  const results = [];
  for (const entry of entries) {
    const { id, metadata, evidence } = entry;
    if (typeof id !== 'string' || !id.trim() || ids.has(id) || !metadata || Array.isArray(metadata)
        || typeof metadata !== 'object') throw Error('Expected unique id and metadata object.');
    ids.add(id);
    let lookupResult;
    if (evidence) {
      if (typeof evidence.source !== 'string' || !evidence.source.trim() || !evidence.record
          || typeof evidence.record !== 'object' || Array.isArray(evidence.record))
        throw Error('Evidence requires source and record.');
      lookupResult = { ...evidence, method: 'supplied-evidence' };
    } else if (options.includes('--offline')) {
      lookupResult = { reason: 'offline-no-supplied-evidence' };
    } else {
      try { lookupResult = await lookup(metadata); }
      catch (error) { lookupResult = { reason: 'network-or-response-error', detail: error.message }; }
      lookupResult.method = 'online-registry';
    }
    const { record, ...provenance } = lookupResult;
    const differences = [], missing = [], compared = [];
    if (record) {
      for (const field of fields) {
        const actual = field === 'author' ? metadata.author : fieldValue(metadata, field);
        const expected = field === 'author' ? record.author : fieldValue(record, field);
        const present = value => field === 'author'
          ? Array.isArray(value) && value.length > 0
          : normalize(value) !== '';
        const required = ['title', 'author', 'year'].includes(field)
          || (metadata.type === 'article-journal' && field === 'container-title');
        if (!present(actual) || !present(expected)) {
          if (required || present(actual) || (present(expected) && field !== 'DOI'))
            missing.push({ field, draft: !present(actual), source: !present(expected) });
          continue;
        }
        compared.push(field);
        const matches = field === 'author' ? authorMatch(actual, expected)
          : normalize(actual) === normalize(expected);
        if (!matches) differences.push({ field, draft: actual, source: expected });
      }
    }
    results.push({ id, status: differences.length ? 'mismatch'
      : !record || missing.length ? 'unverified' : 'verified',
    compared, differences, missing, ...provenance });
  }
  console.log(JSON.stringify({ checkedAt: new Date().toISOString(), results,
    manualReview: ['claim support', 'version applicability', 'retractions and corrections'] }, null, 2));
  process.exitCode = results.some(item => item.status !== 'verified') ? 1 : 0;
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
