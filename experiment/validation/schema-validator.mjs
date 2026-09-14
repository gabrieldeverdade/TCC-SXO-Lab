import fs from 'node:fs/promises';

function matchesType(value, type) {
  if (type === 'null') return value === null;
  if (type === 'array') return Array.isArray(value);
  if (type === 'integer') return Number.isInteger(value);
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  return typeof value === type;
}

export async function loadRunSchema(path) {
  return JSON.parse(await fs.readFile(path, 'utf8'));
}

export function validateRunRecord(record, schema) {
  const errors = [];
  for (const field of schema.required || []) {
    if (!(field in record)) errors.push(`${field}: required`);
  }
  if (schema.additionalProperties === false) {
    for (const field of Object.keys(record)) {
      if (!(field in schema.properties)) errors.push(`${field}: additional property`);
    }
  }
  for (const [field, value] of Object.entries(record)) {
    const rule = schema.properties[field];
    if (!rule) continue;
    if ('const' in rule && value !== rule.const) errors.push(`${field}: const`);
    if (rule.enum && !rule.enum.some((candidate) => Object.is(candidate, value))) errors.push(`${field}: enum`);
    if (rule.type) {
      const types = Array.isArray(rule.type) ? rule.type : [rule.type];
      if (!types.some((type) => matchesType(value, type))) errors.push(`${field}: type`);
    }
    if (typeof value === 'number') {
      if (rule.minimum !== undefined && value < rule.minimum) errors.push(`${field}: minimum`);
      if (rule.maximum !== undefined && value > rule.maximum) errors.push(`${field}: maximum`);
    }
    if (typeof value === 'string' && rule.minLength && value.length < rule.minLength) errors.push(`${field}: minLength`);
  }
  return errors;
}
