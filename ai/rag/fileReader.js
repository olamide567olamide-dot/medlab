const fs = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');
const { normalizeCategory } = require('./normalize');

const maximumFileBytes = 20 * 1024 * 1024;
const supportedExtensions = new Set(['.csv', '.json', '.xlsx']);

function parseCsv(input) {
  const text = input.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ',') {
      row.push(field);
      field = '';
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field);
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += character;
    }
  }
  if (quoted) throw new Error('CSV contains an unclosed quoted field.');
  row.push(field);
  if (row.some((cell) => cell !== '')) rows.push(row);
  if (rows.length < 2) return [];

  const headers = rows[0].map((header) => String(header).trim());
  if (headers.some((header) => !header)) throw new Error('CSV headers must not be empty.');
  return rows.slice(1).map((cells) => Object.fromEntries(
    headers.map((header, index) => [header, cells[index] || ''])
  ));
}

function findEndOfCentralDirectory(buffer) {
  const minimum = Math.max(0, buffer.length - 22 - 65535);
  for (let index = buffer.length - 22; index >= minimum; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) return index;
  }
  throw new Error('Excel workbook is not a valid .xlsx ZIP archive.');
}

function readZipXmlEntries(buffer) {
  if (buffer.length > maximumFileBytes) throw new Error('Excel workbook exceeds the 20 MB import limit.');
  const endOffset = findEndOfCentralDirectory(buffer);
  const diskNumber = buffer.readUInt16LE(endOffset + 4);
  const centralDisk = buffer.readUInt16LE(endOffset + 6);
  const entries = buffer.readUInt16LE(endOffset + 10);
  const centralSize = buffer.readUInt32LE(endOffset + 12);
  const centralOffset = buffer.readUInt32LE(endOffset + 16);
  if (diskNumber !== 0 || centralDisk !== 0 || entries > 5000
    || centralOffset + centralSize > endOffset) {
    throw new Error('Excel workbook uses unsupported ZIP features.');
  }

  const output = new Map();
  let position = centralOffset;
  let totalUncompressed = 0;
  for (let index = 0; index < entries; index += 1) {
    if (buffer.readUInt32LE(position) !== 0x02014b50) {
      throw new Error('Excel workbook has a malformed ZIP directory.');
    }
    const flags = buffer.readUInt16LE(position + 8);
    const method = buffer.readUInt16LE(position + 10);
    const compressedSize = buffer.readUInt32LE(position + 20);
    const uncompressedSize = buffer.readUInt32LE(position + 24);
    const nameLength = buffer.readUInt16LE(position + 28);
    const extraLength = buffer.readUInt16LE(position + 30);
    const commentLength = buffer.readUInt16LE(position + 32);
    const localOffset = buffer.readUInt32LE(position + 42);
    const nameStart = position + 46;
    const name = buffer.toString('utf8', nameStart, nameStart + nameLength);
    position = nameStart + nameLength + extraLength + commentLength;

    if (name.startsWith('/') || name.split('/').includes('..')) {
      throw new Error('Excel workbook contains an unsafe archive path.');
    }
    if (uncompressedSize > 5 * 1024 * 1024) {
      throw new Error('An Excel workbook entry exceeds the 5 MB import limit.');
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > 40 * 1024 * 1024) {
      throw new Error('Excel workbook expands beyond the 40 MB import limit.');
    }
    const isNeeded = name === 'xl/workbook.xml'
      || name === 'xl/_rels/workbook.xml.rels'
      || name === 'xl/sharedStrings.xml'
      || /^xl\/worksheets\/[A-Za-z0-9._-]+\.xml$/.test(name);
    if (!isNeeded) continue;
    if ((flags & 1) !== 0 || (method !== 0 && method !== 8)) {
      throw new Error('Excel workbook uses encrypted or unsupported compression.');
    }
    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error('Excel workbook has a malformed local ZIP entry.');
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    const data = method === 0
      ? compressed
      : zlib.inflateRawSync(compressed, { maxOutputLength: 5 * 1024 * 1024 });
    if (data.length !== uncompressedSize) {
      throw new Error('Excel workbook entry has an invalid uncompressed size.');
    }
    output.set(name, data.toString('utf8'));
  }
  return output;
}

function decodeXml(value) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function xmlAttribute(attributes, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = attributes.match(new RegExp(`(?:^|\\s)${escaped}="([^"]*)"`));
  return match ? decodeXml(match[1]) : '';
}

function xmlText(xml) {
  return [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
    .map((match) => decodeXml(match[1]))
    .join('');
}

function columnIndex(cellReference) {
  const letters = String(cellReference).match(/^[A-Z]+/i)?.[0].toUpperCase();
  if (!letters) return -1;
  return [...letters].reduce((value, letter) => (value * 26) + letter.charCodeAt(0) - 64, 0) - 1;
}

function columnName(index) {
  return String(index || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function excelDate(value) {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return value;
  const milliseconds = Date.UTC(1899, 11, 30) + (Number(value) * 86_400_000);
  return new Date(milliseconds).toISOString();
}

function rowsFromWorksheet(xml, sharedStrings) {
  const rows = [];
  for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = [];
    for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attributes = cellMatch[1];
      const content = cellMatch[2] || '';
      const index = columnIndex(xmlAttribute(attributes, 'r'));
      if (index < 0 || index > 199) continue;
      const type = xmlAttribute(attributes, 't');
      const value = content.match(/<v>([\s\S]*?)<\/v>/)?.[1] || '';
      let parsed;
      if (type === 's') parsed = sharedStrings[Number(value)] || '';
      else if (type === 'inlineStr') parsed = xmlText(content);
      else if (type === 'b') parsed = value === '1' ? 'true' : 'false';
      else parsed = decodeXml(value);
      cells[index] = parsed;
    }
    if (cells.some((cell) => cell !== undefined && cell !== '')) rows.push(cells);
    if (rows.length > 10001) throw new Error('Excel worksheet exceeds the 10,000 row import limit.');
  }
  if (rows.length < 2) return [];

  const headers = rows[0].map(columnName);
  if (headers.some((header) => !header)) throw new Error('Excel worksheet headers must not be empty.');
  return rows.slice(1).map((cells) => Object.fromEntries(
    headers.map((header, index) => [
      header,
      /^(date_)?retrieved_at$|^date_retrieved$|^reviewed_at$|^review_date$|^date_reviewed$/.test(header)
        ? excelDate(String(cells[index] || ''))
        : String(cells[index] || '')
    ])
  ));
}

function readXlsx(buffer) {
  const entries = readZipXmlEntries(buffer);
  const workbook = entries.get('xl/workbook.xml');
  const relationships = entries.get('xl/_rels/workbook.xml.rels');
  if (!workbook || !relationships) throw new Error('Excel workbook is missing workbook metadata.');

  const relTargets = new Map(
    [...relationships.matchAll(/<Relationship\b([^>]*)\/?>/g)]
      .map((match) => [
        xmlAttribute(match[1], 'Id'),
        xmlAttribute(match[1], 'Target')
      ])
  );
  const sheets = [...workbook.matchAll(/<sheet\b([^>]*)\/?>/g)].map((match) => {
    const name = xmlAttribute(match[1], 'name');
    const relationshipId = xmlAttribute(match[1], 'r:id');
    const target = relTargets.get(relationshipId);
    if (!target || target.includes('..')) return null;
    const entry = target.startsWith('/')
      ? target.slice(1)
      : path.posix.normalize(path.posix.join('xl', target));
    if (!/^xl\/worksheets\/[A-Za-z0-9._-]+\.xml$/.test(entry)) return null;
    return { name, entry };
  }).filter(Boolean);

  const sharedStrings = entries.has('xl/sharedStrings.xml')
    ? [...entries.get('xl/sharedStrings.xml').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)]
      .map((match) => xmlText(match[1]))
    : [];
  return sheets.flatMap(({ name, entry }) => {
    const xml = entries.get(entry);
    if (!xml) return [];
    const category = normalizeCategory(name);
    return rowsFromWorksheet(xml, sharedStrings)
      .map((record) => ({ record, inferredCategory: category, sheet: name }));
  });
}

function recordsFromJson(value, inferredCategory) {
  if (Array.isArray(value)) {
    return value.map((record) => ({ record, inferredCategory }));
  }
  if (!value || typeof value !== 'object') {
    throw new Error('JSON knowledge files must contain an object or array.');
  }
  const collection = value.records || value.data;
  if (Array.isArray(collection)) {
    return collection.map((record) => ({ record, inferredCategory }));
  }
  const categorized = Object.entries(value)
    .filter(([key, records]) => Array.isArray(records) && normalizeCategory(key));
  if (categorized.length) {
    return categorized.flatMap(([category, records]) => (
      records.map((record) => ({ record, inferredCategory: normalizeCategory(category) }))
    ));
  }
  return [{ record: value, inferredCategory }];
}

async function listKnowledgeFiles(directory) {
  const output = [];
  async function visit(current) {
    const entries = await fs.readdir(current, { withFileTypes: true });
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) await visit(fullPath);
      else if (entry.isFile() && supportedExtensions.has(path.extname(entry.name).toLowerCase())) {
        output.push(fullPath);
      }
    }
  }
  await visit(directory);
  return output;
}

async function readKnowledgeFiles(directory) {
  const files = await listKnowledgeFiles(directory);
  const output = [];
  for (const file of files) {
    const extension = path.extname(file).toLowerCase();
    const category = normalizeCategory(path.basename(file, extension));
    const buffer = await fs.readFile(file);
    if (buffer.length > maximumFileBytes) throw new Error('A knowledge file exceeds the 20 MB import limit.');

    let rows;
    if (extension === '.csv') {
      rows = parseCsv(buffer.toString('utf8'))
        .map((record) => ({ record, inferredCategory: category }));
    } else if (extension === '.json') {
      rows = recordsFromJson(JSON.parse(buffer.toString('utf8')), category);
    } else {
      rows = readXlsx(buffer);
      rows = rows.map((row) => ({
        ...row,
        inferredCategory: row.inferredCategory || category
      }));
    }
    output.push(...rows.map((row) => ({ ...row, origin: path.relative(directory, file) })));
  }
  return output;
}

module.exports = {
  parseCsv,
  recordsFromJson,
  readKnowledgeFiles,
  readXlsx,
  readZipXmlEntries,
  rowsFromWorksheet
};
