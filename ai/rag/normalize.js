const { createHash } = require('node:crypto');

const categoryAliases = new Map([
  ['condition', 'conditions'],
  ['conditions', 'conditions'],
  ['disease', 'conditions'],
  ['diseases', 'conditions'],
  ['symptom', 'symptoms'],
  ['symptoms', 'symptoms'],
  ['lab', 'lab_tests'],
  ['labs', 'lab_tests'],
  ['lab_test', 'lab_tests'],
  ['lab_tests', 'lab_tests'],
  ['laboratory', 'lab_tests'],
  ['laboratory_test', 'lab_tests'],
  ['medicine', 'medicines'],
  ['medicines', 'medicines'],
  ['medication', 'medicines'],
  ['medications', 'medicines'],
  ['drug', 'medicines'],
  ['drugs', 'medicines'],
  ['guideline', 'guidelines'],
  ['guidelines', 'guidelines'],
  ['nursing', 'nursing_content'],
  ['nursing_content', 'nursing_content'],
  ['public_health', 'public_health_content'],
  ['public_health_content', 'public_health_content'],
  ['publichealth', 'public_health_content']
]);

const metadataKeys = new Set([
  'id', 'external_id', 'source_id', 'record_id', 'category', 'type', 'record_type',
  'source', 'source_name', 'source_url', 'url', 'license', 'licence', 'version',
  'date_retrieved', 'retrieved_at', 'retrieval_date', 'evidence_level', 'reviewer',
  'reviewed_at', 'review_date', 'date_reviewed', 'status', 'discipline', 'disciplines',
  'country', 'country_region', 'country_regions', 'region', 'locale', 'language',
  'title', 'name', 'condition_name', 'symptom_name', 'test_name', 'medicine_name',
  'body', 'content', 'text', 'description', 'summary'
]);

function keyName(value) {
  return String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function getValue(record, names) {
  const entries = new Map(Object.entries(record).map(([key, value]) => [keyName(key), value]));
  for (const name of names) {
    const value = entries.get(name);
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return null;
}

function textValue(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function listValue(value) {
  if (Array.isArray(value)) return value.map(textValue).filter(Boolean);
  const text = textValue(value);
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed.map(textValue).filter(Boolean);
  } catch {
    return text.split(/[|;\n,]/).map((part) => part.trim()).filter(Boolean);
  }
  return [text];
}

function normalizeCategory(value) {
  return categoryAliases.get(keyName(value)) || null;
}

function dateOnly(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  const text = textValue(value);
  if (!text) return null;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
}

function dateTime(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const text = textValue(value);
  if (!text) return null;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function sourceUrl(value) {
  const input = textValue(value);
  if (!input) return null;
  try {
    const parsed = new URL(input);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function createBody(record) {
  const explicit = getValue(record, ['body', 'content', 'text', 'description', 'summary']);
  if (explicit) return textValue(explicit);

  return Object.entries(record)
    .filter(([key, value]) => !metadataKeys.has(keyName(key))
      && value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${key.trim()}: ${textValue(value)}`)
    .join('\n');
}

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

function normalizeRecord(input, inferredCategory) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Each knowledge record must be a JSON object.');
  }
  const category = normalizeCategory(
    getValue(input, ['category', 'type', 'record_type']) || inferredCategory
  );
  if (!category) {
    throw new Error('Knowledge record category is missing or unsupported.');
  }

  const title = textValue(getValue(input, [
    'title', 'name', 'condition_name', 'symptom_name', 'test_name', 'medicine_name'
  ]));
  if (!title) throw new Error('Knowledge record title or name is required.');

  const externalId = textValue(getValue(input, ['external_id', 'source_id', 'record_id', 'id'])) || null;
  const body = createBody(input);
  const payload = JSON.parse(JSON.stringify(input));
  const source = textValue(getValue(input, ['source', 'source_name'])) || null;
  const url = sourceUrl(getValue(input, ['source_url', 'url']));
  const license = textValue(getValue(input, ['license', 'licence'])) || null;
  const version = textValue(getValue(input, ['version'])) || null;
  const retrievedDate = dateOnly(getValue(input, ['date_retrieved', 'retrieved_at', 'retrieval_date']));
  const reviewer = textValue(getValue(input, ['reviewer'])) || null;
  const reviewedAt = dateTime(getValue(input, ['reviewed_at', 'review_date', 'date_reviewed']));
  const requestedStatus = textValue(getValue(input, ['status'])).toLowerCase();
  let status = ['draft', 'review', 'published', 'archived'].includes(requestedStatus)
    ? requestedStatus
    : 'draft';

  if (status === 'published'
    && (!source || !url || !license || !version || !retrievedDate || !reviewer || !reviewedAt)) {
    status = 'review';
  }

  const rawDisciplines = listValue(getValue(input, ['disciplines', 'discipline']))
    .map((item) => item.toLowerCase());
  const disciplines = rawDisciplines.some((item) => ['all', 'global'].includes(item))
    ? []
    : [...new Set(rawDisciplines)];
  const rawCountryRegions = listValue(getValue(input, ['country_regions', 'country_region', 'country', 'region']));
  const countryRegions = rawCountryRegions.some((item) => ['all', 'global'].includes(item.toLowerCase()))
    ? []
    : [...new Set(rawCountryRegions)];
  const locale = textValue(getValue(input, ['locale', 'language'])).toLowerCase() || 'en';
  const sourceKey = digest(JSON.stringify([
    category,
    externalId || '',
    source || '',
    url || '',
    title.toLowerCase(),
    version || ''
  ]));
  const contentHash = digest(JSON.stringify([category, title, body, payload]));

  return {
    sourceKey,
    externalId,
    category,
    title,
    body,
    payload,
    disciplines: [...new Set(disciplines)],
    countryRegions: [...new Set(countryRegions)],
    locale,
    source,
    sourceUrl: url,
    license,
    version,
    dateRetrieved: retrievedDate,
    evidenceLevel: textValue(getValue(input, ['evidence_level'])) || null,
    reviewer,
    reviewedAt,
    status,
    contentHash
  };
}

function splitPassages(value, { maximumLength = 1200, overlap = 120 } = {}) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!text) return [];
  const passages = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + maximumLength, text.length);
    if (end < text.length) {
      const boundary = text.lastIndexOf(' ', end);
      if (boundary > start + Math.floor(maximumLength * 0.6)) end = boundary;
    }
    passages.push(text.slice(start, end).trim());
    if (end === text.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return passages;
}

module.exports = {
  normalizeCategory,
  normalizeRecord,
  splitPassages,
  dateOnly,
  dateTime,
  sourceUrl
};
