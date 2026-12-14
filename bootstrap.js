const activeImports = new Set();
const venueAliases = [
  ['NeurIPS', /\b(?:neurips|nips|(?:advances in )?neural information processing systems)\b/i],
  ['ICLR', /\b(?:iclr|international conference on learning representations)\b/i],
  ['ICML', /\b(?:icml|international conference on machine learning)\b/i],
  ['AAAI', /\b(?:aaai|association for the advancement of artificial intelligence)\b/i],
  ['CVPR', /\b(?:cvpr|conference on computer vision and pattern recognition)\b/i],
  ['ICCV', /\b(?:iccv|international conference on computer vision)\b/i],
  ['ECCV', /\b(?:eccv|european conference on computer vision)\b/i],
  ['EMNLP', /\b(?:emnlp|empirical methods in natural language processing)\b/i],
  ['ACL', /\b(?:acl|annual meeting of the association for computational linguistics)\b/i],
  ['AISTATS', /\b(?:aistats|artificial intelligence and statistics)\b/i],
  ['IJCAI', /\b(?:ijcai|international joint conference on artificial intelligence)\b/i],
  ['KDD', /\b(?:kdd|knowledge discovery and data mining)\b/i],
  ['UAI', /\b(?:uai|uncertainty in artificial intelligence)\b/i],
  ['COLT', /\b(?:colt|conference on learning theory)\b/i],
  ['ACML', /\b(?:acml|asian conference on machine learning)\b/i],
  ['CoRL', /\b(?:corl|conference on robot learning)\b/i],
  ['L4DC', /\b(?:l4dc|learning for dynamics and control)\b/i],
  ['CLeaR', /\bconference on causal learning and reasoning\b/i],
  ['MLHC', /\b(?:mlhc|machine learning for healthcare)\b/i],
];

const pmlrOrigin = 'https://proceedings.mlr.press';
const excludedVenue = /\b(?:workshops?|findings|companion|doctoral consortium|demo track)\b/i;
let pmlrVolumeIndex;
let originalAutoRecognize;
let originalRecognize;
let enabled = false;

function install() {}
function uninstall() {}

function startup() {
  const service = Zotero.RecognizeDocument;
  originalAutoRecognize = service.autoRecognizeItems;
  originalRecognize = service._recognize;
  if (typeof originalAutoRecognize !== 'function' || typeof originalRecognize !== 'function') return;
  enabled = true;
  service.autoRecognizeItems = autoRecognize;
  service._recognize = recognize;
}

function shutdown() {
  enabled = false;
  activeImports.clear();
  pmlrVolumeIndex = undefined;
  if (!originalAutoRecognize || !originalRecognize) return;
  const service = Zotero.RecognizeDocument;
  if (service.autoRecognizeItems === autoRecognize) service.autoRecognizeItems = originalAutoRecognize;
  if (service._recognize === recognize) service._recognize = originalRecognize;
}

async function autoRecognize(items) {
  const added = [];
  for (const item of items) {
    if (item?.isPDFAttachment() && item.isTopLevelItem()
      && item.attachmentLinkMode === Zotero.Attachments.LINK_MODE_IMPORTED_FILE
      && item.libraryID === Zotero.Libraries.userLibraryID && !activeImports.has(item.id)) {
      activeImports.add(item.id);
      added.push(item.id);
    }
  }
  try {
    return await originalAutoRecognize.call(this, items);
  } finally {
    for (const id of added) activeImports.delete(id);
  }
}

async function recognize(attachment) {
  if (!activeImports.has(attachment.id)) return originalRecognize.call(this, attachment);

  let parent;
  let nativeError;
  try {
    parent = await originalRecognize.call(this, attachment);
  } catch (error) {
    nativeError = error;
  }

  try {
    if (enabled && !attachment.deleted && !attachment.parentID) {
      let pdfData;
      const readPdf = () => pdfData ??= Zotero.PDFWorker.getRecognizerData(attachment.id, true)
        .catch(error => {
          Zotero.debug(`Conference PDF metadata: could not read the first page (${error.name})`);
          return null;
        });
      const match = await findPublication(attachment, parent, readPdf);
      if (match && (!match.venue || matchesPdfEdition(await readPdf(), match))
        && enabled && !attachment.deleted && !attachment.parentID) {
        return await applyPublication(attachment.libraryID, parent, match);
      }
    }
  } catch (error) {
    Zotero.logError(error);
  }
  if (nativeError) throw nativeError;
  return parent;
}

const clean = value => String(value ?? '').replace(/<[^>]*>/g, '').trim();
const normalized = value => clean(value).normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const lookupTitle = value => clean(value).normalize('NFC')
  .replace(/\u00ad\s*/g, '').replace(/[\u2010\u2011]/g, '-')
  .replace(/([\p{L}\p{N}]-)\s+(?=[\p{L}\p{N}])/gu, '$1').replace(/\s+/g, ' ');
const normalizedTitle = value => normalized(lookupTitle(value));
const compactTitle = value => lookupTitle(value).toLowerCase().replace(/\s/g, '').replace(/\.$/, '');
const yearFrom = value => String(value ?? '').match(/\b(?:19|20)\d{2}\b/)?.[0];
const cleanDoi = value => clean(value).match(/^10\.\d{4,9}\/\S+$/i)?.[0];

function conferenceName(acronym, ...labels) {
  const combined = [acronym, ...labels].filter(Boolean).join(' ');
  if (excludedVenue.test(combined)) return null;
  const known = venueAliases.find(([, pattern]) => pattern.test(combined));
  if (known) return known[0];
  const short = clean(acronym).replace(/\s*(?:19|20)\d{2}$/, '');
  return /^(?=.*[A-Z])[A-Z][A-Z0-9&+.-]{1,15}$/.test(short) ? short : null;
}

async function requestMetadata(base, parameters = {}, accept = 'application/json', responseType = 'json') {
  const query = Object.entries(parameters)
    .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`).join('&');
  const url = query ? `${base}?${query}` : base;
  try {
    const response = await Zotero.HTTP.request('GET', url, {
      responseType, timeout: 6500, errorDelayMax: 6500, noRetryOnThrottle: true, headers: { Accept: accept },
    });
    return response.response ?? null;
  } catch (error) {
    Zotero.debug(`Conference PDF metadata: lookup failed (${error.name})`);
    return null;
  }
}

function crossrefAuthors(record) {
  return (record.author ?? []).filter(author => author.family || author.name).map(author => author.family
    ? { firstName: author.given ?? '', lastName: author.family, creatorType: 'author' }
    : { lastName: author.name, fieldMode: 1, creatorType: 'author' });
}

async function crossrefWork(doi) {
  const result = await requestMetadata(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
  const record = result?.message;
  return cleanDoi(record?.DOI)?.toLowerCase() === doi.toLowerCase() ? record : null;
}

function crossrefType(record) {
  if (record?.type === 'proceedings-article') return 'conferencePaper';
  if (record?.type !== 'journal-article') return null;
  // AAAI deposits articles in its conference proceedings as journal articles.
  const aaaiProceedings = /^10\.1609\/aaai\./i.test(record.DOI ?? '')
    && normalized(record['container-title']?.[0]) === 'proceedings of the aaai conference on artificial intelligence';
  return aaaiProceedings ? 'conferencePaper' : 'journalArticle';
}

function fromCrossref(record) {
  if (crossrefType(record) !== 'conferencePaper') return null;
  const event = record.event ?? {};
  const venue = conferenceName(event.acronym, event.name, event.theme, record['container-title']?.[0]);
  const eventYear = event.start?.['date-parts']?.[0]?.[0];
  const publicationYear = (record.published ?? record.issued)?.['date-parts']?.[0]?.[0];
  const year = yearFrom(event.acronym) ?? yearFrom(eventYear) ?? yearFrom(publicationYear);
  if (!venue || !year) return null;
  return {
    title: clean(record.title?.[0]), venue, year, doi: record.DOI,
    authors: crossrefAuthors(record),
  };
}

function crossrefPublicationDate(record) {
  for (const field of ['published-online', 'published-print', 'published', 'issued']) {
    const [year, month, day] = record[field]?.['date-parts']?.[0] ?? [];
    if (!yearFrom(year)) continue;
    const parts = [String(year)];
    if (Number.isInteger(month) && month >= 1 && month <= 12) {
      parts.push(String(month).padStart(2, '0'));
      if (Number.isInteger(day) && day >= 1 && day <= 31) parts.push(String(day).padStart(2, '0'));
    }
    return parts.join('-');
  }
}

function arxivDoi(parent, doi, url) {
  if (doi && !/^10\.48550\/arxiv\./i.test(doi)) return null;
  const id = (doi?.slice('10.48550/arXiv.'.length)
    ?? url.match(/^https?:\/\/(?:www\.|export\.)?arxiv\.org\/(?:abs|pdf)\/([^?#]+)/i)?.[1]
    ?? clean(parent?.getField('archiveID')).match(/^arxiv:\s*(\S+)$/i)?.[1])
    ?.replace(/\.pdf$/i, '').replace(/v\d+$/i, '');
  return /^(?:\d{4}\.\d{4,5}|[a-z][a-z.-]*\/\d{7})$/i.test(id ?? '') ? `10.48550/arXiv.${id}` : null;
}

async function lookupPublishedVersion(preprint, original, arxiv) {
  let identifiers;
  if (arxiv) {
    const result = await requestMetadata(`https://api.datacite.org/dois/${encodeURIComponent(preprint.doi)}`);
    identifiers = result?.data?.attributes?.relatedIdentifiers
      ?.filter(link => link.relatedIdentifierType === 'DOI' && ['IsPreprintOf', 'IsVersionOf'].includes(link.relationType))
      .map(link => link.relatedIdentifier) ?? [];
  } else {
    identifiers = original?.relation?.['is-preprint-of']
      ?.filter(link => link['id-type'] === 'doi').map(link => link.id) ?? [];
  }
  const dois = new Set(identifiers.map(id => cleanDoi(id)?.toLowerCase())
    .filter(id => id && id !== preprint.doi.toLowerCase()));
  if (dois.size !== 1) return null;
  const [doi] = dois;
  const record = await crossrefWork(doi);
  if (!record) return null;

  const title = clean(record.title?.[0]);
  const date = crossrefPublicationDate(record);
  const fields = {
    date, url: `https://doi.org/${doi}`,
    volume: record.volume, issue: record.issue, pages: record.page ?? record['article-number'],
  };
  if (crossrefType(record) === 'journalArticle') {
    const publicationTitle = clean(record['container-title']?.[0]);
    if (!title || !date || !publicationTitle) return null;
    return { title, doi, authors: crossrefAuthors(record), preprint, fields: { ...fields, publicationTitle } };
  }
  const match = fromCrossref(record);
  return match && title ? { ...match, preprint, fields } : null;
}

async function lookupDblp({ title, firstAuthor, allowJoinedWords }) {
  const candidates = [...new Set([title, lookupTitle(title)].flatMap(value => {
    const base = value.replace(/\.$/, '');
    return [base, `${base}.`];
  }))];
  // Limit the case-insensitive title comparison to one author's first-author
  // records. With a native parent item, only its first author needs checking.
  // Small caps in some PDFs lose word boundaries. Keep punctuation and
  // restrict this comparison to the indexed first author's papers.
  const joined = compactTitle(title);
  const joinedFilter = allowJoinedWords
    ? ` || REPLACE(LCASE(STR(?title)), " ", "") IN (${JSON.stringify(joined)}, ${JSON.stringify(joined + '.')})`
    : '';
  const indexedAuthor = firstAuthor ? `
      ?signature dblp:signatureDblpName ${JSON.stringify(firstAuthor)} .
      FILTER(?ordinal = 1)
      FILTER(LCASE(STR(?title)) IN (${candidates.map(value => JSON.stringify(value.toLowerCase())).join(', ')})${joinedFilter})` : '';
  const exactTitles = `VALUES ?title { ${candidates.map(value => JSON.stringify(value)).join(' ')} }`;
  const fetchRows = async titleFilter => {
    const query = `PREFIX dblp: <https://dblp.org/rdf/schema#>
    SELECT ?paper ?title ?venue ?year ?name ?ordinal WHERE {
      ${titleFilter}
      ?paper a dblp:Inproceedings ; dblp:title ?title ; dblp:publishedIn ?venue ;
        dblp:yearOfPublication ?published ; dblp:hasSignature ?signature .
      OPTIONAL { ?paper dblp:yearOfEvent ?eventYear }
      BIND(COALESCE(?eventYear, ?published) AS ?year)
      ?signature a dblp:AuthorSignature ; dblp:signatureDblpName ?name ; dblp:signatureOrdinal ?ordinal .
    } LIMIT 160`;
    const response = await requestMetadata('https://sparql.dblp.org/sparql', { query }, 'application/sparql-results+json');
    return response?.results?.bindings ?? [];
  };
  let rows = indexedAuthor ? await fetchRows(indexedAuthor) : [];
  if (!rows.length) rows = await fetchRows(exactTitles);
  if (rows.length >= 160) return [];
  const records = new Map();
  for (const row of rows) {
    const id = row.paper?.value;
    const venue = conferenceName(row.venue?.value);
    const year = yearFrom(row.year?.value);
    if (!id?.startsWith('https://dblp.org/rec/conf/') || !venue || !year) continue;
    if (!records.has(id)) records.set(id, { title: row.title?.value, venue, year, authors: [] });
    const author = namedAuthor(clean(row.name?.value).replace(/\s+\d{4}$/, ''));
    const ordinal = Number(row.ordinal?.value);
    if (author && Number.isInteger(ordinal) && ordinal > 0 && ordinal <= 150) {
      records.get(id).authors[ordinal - 1] = author;
    }
  }
  return [...records.values()].filter(record => record.authors[0]).map(record => ({
    ...record, authors: record.authors.filter(Boolean),
  }));
}

function namedAuthor(name) {
  const parts = clean(name).split(/\s+/);
  const lastName = parts.pop();
  return lastName ? { firstName: parts.join(' '), lastName, creatorType: 'author' } : null;
}

function matchesIdentity(record, identity) {
  if (!record?.authors[0] || !identity.matchesAuthor(record.authors[0])) return false;
  if (normalizedTitle(record.title) === normalizedTitle(identity.title)) return true;
  return identity.allowJoinedWords && compactTitle(record.title) === compactTitle(identity.title);
}

function chooseMatch(records, identity) {
  const matches = records.filter(record => matchesIdentity(record, identity));
  if (!matches.length || new Set(matches.map(({ venue, year }) => `${venue}:${year}`)).size !== 1) return null;
  return matches[0];
}

function readPageLines(data) {
  const lines = [];
  function visit(part) {
    if (!Array.isArray(part)) return;
    if (typeof part[0]?.[13] === 'string' && typeof part[0]?.[0] === 'number') {
      lines.push(part.map(word => word[13]).filter(Boolean).join(' '));
      return;
    }
    for (const child of part) visit(child);
  }
  visit(data?.pages?.[0]?.[2]);
  return lines;
}

function publishedHeading(lines) {
  return lines.slice(0, 6).join(' ').match(
    /\bpublished as a conference paper at\s+([a-z][a-z0-9+&.-]*)\s+((?:19|20)\d{2})\b/i,
  );
}

function matchesPdfEdition(data, match) {
  const lines = readPageLines(data);
  // Explicit front-page workshop footers refer to the attached version, even
  // when the same authors and title later appear in main-track proceedings.
  const marginLines = [...lines.slice(0, 6), ...lines.slice(-8)];
  if (marginLines.some(line => /\bworkshop\b/i.test(line) && yearFrom(line)
    && venueAliases.some(([, pattern]) => pattern.test(line)))) return false;
  const heading = publishedHeading(lines);
  return !heading || (normalized(conferenceName(heading[1]) ?? heading[1]) === normalized(match.venue)
    && heading[2] === match.year);
}

function pdfIdentity(attachment, originalTitle, data) {
  if (!data) return null;
  const firstPage = normalized((data.pages?.[0]?.[2] ?? []).flat(Infinity)
    .filter(value => typeof value === 'string').join(' '));
  const namedTitle = attachment.attachmentFilename.replace(/\.pdf$/i, '')
    .replace(/^[\[(]?(?:[\w]+[-_ ]+)?(?:19|20)\d{2}[\])]?[-_ ]+/i, '')
    .replace(/[-_ ]+paper[-_ ]+conference$/i, '').replace(/[-_]+/g, ' ').trim();
  const title = [originalTitle, data.metadata?.title, data.metadata?.Title, data.info?.Title, namedTitle]
    .find(value => normalized(value).split(' ').length >= 4
      && firstPage.replace(/ /g, '').includes(normalized(value).replace(/ /g, '')));
  if (!title) return null;
  return {
    title,
    matchesAuthor: author => {
      const name = normalized(`${author.firstName ?? ''} ${author.lastName}`);
      return Boolean(name && firstPage.replace(/ /g, '').includes(name.replace(/ /g, '')));
    },
  };
}

function pmlrPaperPath(url, base) {
  if (!url) return null;
  try {
    const parsed = new URL(url, base);
    if (parsed.origin !== pmlrOrigin && parsed.origin !== 'http://proceedings.mlr.press') return null;
    return /^\/v[1-9]\d{0,3}\/[\w.-]+\.html$/.test(parsed.pathname) ? parsed.pathname : null;
  } catch {
    return null;
  }
}

async function pmlrVolumePaths(volume, title) {
  if (pmlrVolumeIndex?.volume !== volume) {
    const base = `${pmlrOrigin}/v${volume}/`;
    const page = await requestMetadata(base, {}, 'text/html', 'document');
    if (!page) return [];
    const papers = new Map();
    for (const paper of page.querySelectorAll('.paper')) {
      const name = normalizedTitle(paper.querySelector('.title')?.textContent);
      const path = [...paper.querySelectorAll('.links a[href]')]
        .map(link => pmlrPaperPath(link.getAttribute('href'), base))
        .find(path => path?.startsWith(`/v${volume}/`));
      if (!name || !path) continue;
      if (!papers.has(name)) papers.set(name, new Set());
      papers.get(name).add(path);
    }
    if (!papers.size) return [];
    pmlrVolumeIndex = { volume, papers };
  }
  return [...(pmlrVolumeIndex.papers.get(normalizedTitle(title)) ?? [])];
}

async function lookupPmlr(identity, url, data) {
  const direct = pmlrPaperPath(url);
  const volume = readPageLines(data).join(' ').match(
    /\b(?:PMLR|Proceedings of Machine Learning Research)\s+(?:vol(?:ume)?\.?\s+)?([1-9]\d{0,3})(?=\s*[:,]|\s+(?:19|20)\d{2}\b)/i,
  )?.[1];
  const paths = direct && (!volume || direct.startsWith(`/v${volume}/`))
    ? [direct]
    : volume ? await pmlrVolumePaths(volume, identity.title) : [];
  if (!paths.length || paths.length > 4) return null;
  const records = await Promise.all(paths.map(async path => {
    const paperUrl = pmlrOrigin + path;
    const page = await requestMetadata(paperUrl, {}, 'text/html', 'document');
    if (!page) return null;
    const citation = name => page.querySelector(`meta[name="citation_${name}"]`)?.getAttribute('content');
    const conference = clean(citation('conference_title'));
    const proceedings = clean(citation('inbook_title'));
    if (excludedVenue.test(`${conference} ${proceedings}`)) return null;
    const venue = conferenceName(null, conference, proceedings) ?? conference;
    const year = yearFrom(citation('publication_date'));
    if (citation('publisher') !== 'PMLR' || !venue || !year) return null;
    const authors = [...page.querySelectorAll('meta[name="citation_author"]')]
      .map(meta => namedAuthor(meta.getAttribute('content'))).filter(Boolean);
    const first = citation('firstpage');
    const last = citation('lastpage');
    const pages = first && last && first !== last ? `${first}-${last}` : first;
    return {
      title: citation('title'), venue, year, authors,
      fields: { volume: path.match(/^\/v(\d+)\//)[1], pages, url: paperUrl },
    };
  }));
  const matches = records.filter(record => matchesIdentity(record, identity));
  return matches.length === 1 ? matches[0] : null;
}

async function findPublication(attachment, parent, readPdf) {
  if (parent && !['conferencePaper', 'journalArticle', 'preprint', 'document', 'manuscript'].includes(parent.itemType)) return null;
  const doi = cleanDoi(parent?.getField('DOI'));
  const url = clean(parent?.getField('url'));
  const arxiv = arxivDoi(parent, doi, url);
  const record = doi && !arxiv ? await crossrefWork(doi) : null;
  if (crossrefType(record) === 'journalArticle') return null;
  if (record?.type === 'posted-content' || arxiv) {
    const match = await lookupPublishedVersion({ doi: arxiv ?? doi, url }, record, Boolean(arxiv));
    if (match) return match;
  }

  const title = clean(parent?.getField('title'));
  const first = parent?.getCreators()[0];
  const identity = title && first?.lastName && !first.fieldMode ? {
    title,
    firstAuthor: clean(`${first.firstName ?? ''} ${first.lastName}`),
    matchesAuthor: author => normalized(author.lastName) === normalized(first.lastName)
      && normalized(author.firstName)[0] === normalized(first.firstName)[0],
  } : pdfIdentity(attachment, title, await readPdf());
  if (!identity || normalizedTitle(identity.title).length < 8 || identity.title.length > 500) return null;

  const direct = chooseMatch([fromCrossref(record)], identity);
  if (direct) return direct;
  if (doi && !arxiv && parent.itemType === 'journalArticle' && parent.getField('publicationTitle')) return null;

  const pdf = await readPdf();
  const pmlr = await lookupPmlr(identity, url, pdf);
  if (pmlr) return pmlr;
  const result = await requestMetadata('https://api.crossref.org/works', {
    'query.title': lookupTitle(identity.title), filter: 'type:proceedings-article', rows: '8',
  });
  const candidates = (result?.message?.items ?? []).map(fromCrossref);
  const match = chooseMatch(candidates, identity);
  if (match) return match;
  identity.allowJoinedWords = Boolean(identity.firstAuthor && publishedHeading(readPageLines(pdf)));
  return chooseMatch(await lookupDblp(identity), identity);
}

async function applyPublication(libraryID, parent, match) {
  const type = match.venue ? 'conferencePaper' : 'journalArticle';
  const item = parent ?? new Zotero.Item(type);
  if (!parent) item.libraryID = libraryID;
  else if (item.itemType !== type) item.setType(Zotero.ItemTypes.getID(type));

  if (!parent || match.preprint) {
    item.setField('title', match.venue ? match.title.replace(/\.$/, '') : match.title);
    if (match.authors.length) item.setCreators(match.authors);
    if (match.doi) item.setField('DOI', match.doi);
  }
  if (match.venue) {
    const title = item.getField('title');
    if (lookupTitle(title) !== clean(title) || (title === title.toUpperCase() && title !== title.toLowerCase())
      || (normalizedTitle(title) !== normalizedTitle(match.title) && compactTitle(title) === compactTitle(match.title))) {
      item.setField('title', match.title.replace(/\.$/, ''));
    }
    item.setField('conferenceName', match.venue);
    item.setField('proceedingsTitle', match.venue);
    if (match.preprint || yearFrom(item.getField('date')) !== match.year) item.setField('date', match.year);
  }
  for (const [field, value] of Object.entries(match.fields ?? {})) {
    if (value && (match.preprint || !item.getField(field))) item.setField(field, value);
  }
  if (match.preprint) {
    const extra = item.getField('extra').trimEnd();
    const source = [`Preprint DOI: ${match.preprint.doi}`];
    if (match.preprint.url) source.push(`Preprint URL: ${match.preprint.url}`);
    const additions = source.filter(line => !extra.split(/\r?\n/).includes(line));
    item.setField('extra', [extra, ...additions].filter(Boolean).join('\n'));
  }
  await item.saveTx();
  // The native recognition flow attaches and renames the same PDF using this item.
  return item;
}
