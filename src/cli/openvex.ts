import { isJsonObject, type Json, type JsonObject } from '../model/json.ts';
import type { VexProduct, VexStatement, VexStatus } from '../model/vex.ts';
import validate from './validate-openvex.generated.js';

export class VexError extends Error {}

const CONTEXT = /^https:\/\/openvex\.dev\/ns\/v0\.2\.\d+$/;

export function oneLine(text: string): string {
  return text.replace(/\p{Cc}/gu, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

function str(value: Json | undefined): string {
  return typeof value === 'string' ? value : '';
}

function strings(value: Json | undefined): string[] {
  return Array.isArray(value) ? value.map(str).filter((item) => item !== '') : [];
}

function product(item: JsonObject): VexProduct {
  const identifiers = isJsonObject(item['identifiers']) ? item['identifiers'] : {};
  const id = str(item['@id']);
  const purls = [str(identifiers['purl']), /^pkg:/i.test(id) ? id : ''].filter((purl, at, all) => purl !== '' && all.indexOf(purl) === at);
  return { label: purls[0] ?? id, purls };
}

export function parseOpenVex(text: string, source: string): readonly VexStatement[] {
  let data: Json;
  try {
    data = JSON.parse(text.startsWith('\uFEFF') ? text.slice(1) : text) as Json;
  } catch {
    throw new VexError(`${source}: not JSON`);
  }
  const context = isJsonObject(data) ? data['@context'] : undefined;
  if (typeof context === 'string' && !CONTEXT.test(context)) {
    throw new VexError(`${source}: @context is ${context}, and only OpenVEX 0.2.x (https://openvex.dev/ns/v0.2.<n>) is read`);
  }
  if (!validate(data)) {
    const [failure] = validate.errors ?? [];
    const where = failure?.instancePath.slice(1).replaceAll('/', '.') ?? '';
    throw new VexError(`${source}: not OpenVEX 0.2.x: ${where === '' ? '' : `${where} `}${failure?.message ?? 'is not valid'}`);
  }
  const statements = isJsonObject(data) && Array.isArray(data['statements']) ? data['statements'] : [];
  return statements.filter(isJsonObject).map((item, at): VexStatement => {
    const named = isJsonObject(item['vulnerability']) ? item['vulnerability'] : {};
    if (str(named['name']) === '') throw new VexError(`${source}: not OpenVEX 0.2.x: statements.${at}.vulnerability.name is empty`);
    const products = Array.isArray(item['products']) ? item['products'].filter(isJsonObject).map(product) : [];
    return {
      source,
      vulnerability: str(named['name']),
      aliases: strings(named['aliases']),
      status: item['status'] as VexStatus,
      products: products.length > 0 ? products : [{ label: '', purls: [] }],
      justification: str(item['justification']),
      details: [str(item['status_notes']), str(item['impact_statement']), str(item['action_statement'])].filter((line) => line !== ''),
    };
  });
}
