import { isKindOf, primaryType } from '../../src/model/classify.ts';
import { elementId, endpoints, graphOf, type SpdxDocument } from '../../src/model/document.ts';
import { str, type JsonObject } from '../../src/model/json.ts';
import { relationshipRule } from '../../src/model/relationship-rules.ts';

// The SPDX 3.0.1 model names these ends in the text of the type only.
const ENDS: Readonly<Record<string, readonly [from: string, to: string]>> = {
  expandsTo: ['software_SoftwareArtifact', 'software_SoftwareArtifact'],
  packagedBy: ['software_SoftwareArtifact', 'software_SoftwareArtifact'],
  patchedBy: ['Element', 'software_SoftwareArtifact'],
};

// The base score of CVSS 3.1, section 7.1 of its specification.
export function baseScore(vector: string): number {
  const metrics = Object.fromEntries(vector.split('/').map((part) => part.split(':')));
  const changed = metrics['S'] === 'C';
  const weight = (metric: string, weights: Record<string, number>): number => weights[metrics[metric] ?? ''] ?? NaN;
  const loss = { H: 0.56, L: 0.22, N: 0 };
  const base = 1 - (1 - weight('C', loss)) * (1 - weight('I', loss)) * (1 - weight('A', loss));
  const impact = changed ? 7.52 * (base - 0.029) - 3.25 * (base - 0.02) ** 15 : 6.42 * base;
  const exploitability = 8.22 * weight('AV', { N: 0.85, A: 0.62, L: 0.55, P: 0.2 }) * weight('AC', { L: 0.77, H: 0.44 })
    * weight('PR', changed ? { N: 0.85, L: 0.68, H: 0.5 } : { N: 0.85, L: 0.62, H: 0.27 }) * weight('UI', { N: 0.85, R: 0.62 });
  if (impact <= 0) return 0;
  const score = Math.min((changed ? 1.08 : 1) * (impact + exploitability), 10);
  return Math.ceil(Number((score * 10).toFixed(4))) / 10;
}

const HASH_LENGTH: Readonly<Record<string, number>> = { sha1: 40, sha256: 64, sha512: 128 };

// What contradicts itself in a document that this project writes, one line for each contradiction.
export function factProblems(doc: SpdxDocument): string[] {
  const problems: string[] = [];
  const graph = graphOf(doc);
  const byId = new Map(graph.map((obj) => [elementId(obj) ?? '', obj]));
  const nameOf = (id: string): string => str(byId.get(id) ?? {}, 'name') || id;
  const is = (id: string, cls: string): boolean => {
    const obj = byId.get(id);
    return cls === 'Element' || obj === undefined || isKindOf(primaryType(obj), cls);
  };
  const pairs = (type: string): [string, string][] => graph.filter((obj) => obj['relationshipType'] === type).flatMap((obj) => {
    const { from, to } = endpoints(obj);
    return from.flatMap((start) => to.map((end): [string, string] => [start, end]));
  });

  for (const type of new Set(graph.map((obj) => str(obj, 'relationshipType')).filter(Boolean))) {
    const rule = relationshipRule(type), [from, to] = ENDS[type] ?? [rule.from, rule.to];
    for (const [start, end] of pairs(type)) if (!is(start, from) || !is(end, to)) problems.push(`${type} does not join ${nameOf(start)} and ${nameOf(end)}`);
  }
  for (const obj of graph.filter((item) => item['type'] === 'security_CvssV3VulnAssessmentRelationship')) {
    const vector = str(obj, 'security_vectorString');
    if (obj['security_score'] !== baseScore(vector)) problems.push(`${vector} has the score ${baseScore(vector)}, not ${String(obj['security_score'])}`);
  }
  const outside = (build: JsonObject, time: string): boolean => time < str(build, 'build_buildStartTime') || time > str(build, 'build_buildEndTime');
  for (const [build, output] of pairs('hasOutput')) {
    const time = str(byId.get(output) ?? {}, 'builtTime'), released = str(byId.get(output) ?? {}, 'releaseTime');
    if (time !== '' && outside(byId.get(build) ?? {}, time)) problems.push(`${nameOf(output)} was built outside its Build`);
    if (released !== '' && released < str(byId.get(build) ?? {}, 'build_buildEndTime')) problems.push(`${nameOf(output)} was released before its Build ended`);
  }
  for (const [build, needed] of pairs('dependsOn').filter(([from, to]) => is(from, 'build_Build') && byId.has(to))) {
    if (str(byId.get(build) ?? {}, 'build_buildStartTime') < str(byId.get(needed) ?? {}, 'build_buildEndTime')) problems.push(`${nameOf(build)} started before ${nameOf(needed)} ended`);
  }

  // A file can generate a file. A package comes from a recipe.
  const madeBy = (type: string): string[][] => graph.filter((obj) => obj['relationshipType'] === type).map((obj) => endpoints(obj).to);
  for (const [recipe, made] of pairs('generates')) {
    if (is(made, 'software_Package') && str(byId.get(recipe) ?? {}, 'software_primaryPurpose') !== 'specification') problems.push(`${nameOf(recipe)} generates ${nameOf(made)} and is no recipe`);
  }
  const generated = madeBy('generates').map((made) => new Set(made));
  for (const output of madeBy('hasOutput')) {
    const recipe = generated.find((made) => output.some((id) => byId.get(id)?.['type'] === 'software_Package' && made.has(id)));
    if (recipe && (recipe.size !== output.length || output.some((id) => !recipe.has(id)))) problems.push(`the Build of ${nameOf(output[0] ?? '')} does not have the output that its recipe generates`);
  }

  const listed = new Map<string, boolean>();
  for (const obj of graph.filter((item) => item['relationshipType'] !== undefined)) {
    const from = endpoints(obj).from.join(' '), type = str(obj, 'relationshipType'), key = `${from} ${type} ${str(obj, 'scope')}`;
    const isComplete = obj['completeness'] === 'complete', earlier = listed.get(key);
    if (earlier !== undefined && (earlier || isComplete)) problems.push(`a second ${type} of ${nameOf(from)} stands beside a complete one`);
    listed.set(key, isComplete || earlier === true);
  }

  const atRuntime = new Set(graph.filter((obj) => obj['relationshipType'] === 'dependsOn' && obj['scope'] === 'runtime').flatMap((obj) => {
    const { from, to } = endpoints(obj);
    return from.flatMap((start) => to.map((end) => `${start} ${end}`));
  }));
  for (const [from, to] of pairs('hasStaticLink')) if (atRuntime.has(`${from} ${to}`)) problems.push(`${nameOf(from)} links ${nameOf(to)} statically and needs it at run time`);
  for (const [from, to] of pairs('hasDynamicLink')) if (!atRuntime.has(`${from} ${to}`)) problems.push(`${nameOf(from)} links ${nameOf(to)} dynamically and does not need it at run time`);

  for (const obj of graph) {
    const hashes = Array.isArray(obj['verifiedUsing']) ? obj['verifiedUsing'] as { algorithm: string; hashValue: string }[] : [];
    for (const { algorithm, hashValue } of hashes) if (!/^[0-9a-f]+$/.test(hashValue) || hashValue.length !== HASH_LENGTH[algorithm]) problems.push(`${nameOf(elementId(obj) ?? '')} has the ${algorithm} ${hashValue}`);
    const version = str(obj, 'software_packageVersion'), purl = str(obj, 'software_packageUrl');
    const versionOfPurl = /@([^?#]+)/.exec(purl)?.[1] ?? version;
    if (!purl.startsWith('pkg:oci/') && decodeURIComponent(versionOfPurl) !== version) problems.push(`${purl} is not version ${version}`);
    const identifiers = Array.isArray(obj['externalIdentifier']) ? obj['externalIdentifier'] as { externalIdentifierType: string; identifier: string }[] : [];
    for (const { externalIdentifierType, identifier } of identifiers) if (externalIdentifierType === 'cpe23' && identifier.split(':')[5] !== version) problems.push(`${identifier} is not version ${version}`);
  }
  return problems;
}
