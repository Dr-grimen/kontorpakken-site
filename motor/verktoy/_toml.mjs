// Lese og skrive NAVN = "verdi" under [vars] i wrangler.toml.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MOTOR } from './_env.mjs';

export const TOML_FIL = join(MOTOR, 'wrangler.toml');

export function lesVars(toml = readFileSync(TOML_FIL, 'utf8')) {
  const env = {};
  const linjer = String(toml).split('\n');
  const start = linjer.findIndex((l) => l.trim() === '[vars]');
  if (start === -1) return env;
  for (let i = start + 1; i < linjer.length; i++) {
    if (/^\s*\[/.test(linjer[i])) break;
    const m = linjer[i].match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"([^"]*)"\s*$/);
    if (m) env[m[1]] = m[2];
  }
  return env;
}

export function settVar(toml, navn, verdi) {
  if (!/^[A-Z_][A-Z0-9_]*$/.test(navn)) throw new Error(`ugyldig navn: ${navn}`);
  const v = String(verdi).replace(/["\\\n]/g, '');
  const re = new RegExp(`^(${navn}\\s*=\\s*)"[^"]*"`, 'm');
  if (re.test(toml)) return toml.replace(re, `$1"${v}"`);
  return toml.replace(/\[vars\]\n/, `[vars]\n${navn} = "${v}"\n`);
}

export function skrivVars(endringer) {
  let toml = readFileSync(TOML_FIL, 'utf8');
  for (const [n, v] of Object.entries(endringer)) toml = settVar(toml, n, v);
  writeFileSync(TOML_FIL, toml);
}
