// The facts of SPDX 3 in Rust, from the generated facts of the source. usage: node schema.mjs   (check.mjs compares)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CLASS_PARENTS, REFERENCE_KEYS } from '../src/model/schema-facts.generated.ts';

const list = (names) => `&[${names.map((name) => JSON.stringify(name)).join(', ')}]`;
export const path = fileURLToPath(new URL('spdx3-rs/src/schema.rs', import.meta.url));
export const text = `//! Facts of the SPDX 3.0.1 model. Generated, not edited by hand.

/// The properties whose value refers to an element.
pub const REFERENCE_KEYS: &[&str] = &[
${REFERENCE_KEYS.map((key) => `    ${JSON.stringify(key)},\n`).join('')}];

/// Each class with its direct superclasses.
pub const CLASSES: &[(&str, &[&str])] = &[
${CLASS_PARENTS.map(([name, parents]) => `    (${JSON.stringify(name)}, ${list(parents)}),\n`).join('')}];
`;
if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(path, text);
