// Leser navngitte nøkler fra motor/.env (aldri hele filen ut, aldri til skjermen). Første gang lager
// verktoy/oppsett-env.mjs filen. Pluss små hjelpere for nettkall.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const MOTOR = join(dirname(fileURLToPath(import.meta.url)), '..');
export const ENV_FIL = join(MOTOR, '.env');

export function lesNokler(navn, fil = ENV_FIL) {
  const ut = {};
  if (!existsSync(fil)) return ut;
  for (const linje of readFileSync(fil, 'utf8').split('\n')) {
    const i = linje.indexOf('=');
    if (i < 1 || linje.startsWith('#')) continue;
    const n = linje.slice(0, i).trim();
    if (navn.includes(n)) ut[n] = linje.slice(i + 1).trim().replace(/^["']|["']$/g, '');
  }
  return ut;
}

export function krev(navn, fil = ENV_FIL) {
  const n = lesNokler(navn, fil);
  const mangler = navn.filter((k) => !n[k]);
  if (mangler.length) throw new Error(`Mangler i ${fil}: ${mangler.join(', ')} (kjør node verktoy/oppsett-env.mjs)`);
  return n;
}

export async function json(url, { method = 'GET', headers = {}, body } = {}) {
  const r = await fetch(url, { method, headers, body });
  const tekst = await r.text();
  let data;
  try {
    data = JSON.parse(tekst);
  } catch {
    data = { tekst: tekst.slice(0, 300) };
  }
  return { status: r.status, ok: r.ok, data };
}

// Stripe tar skjema (x-www-form-urlencoded) med nøstede nøkler som a[b][0][c].
export function skjema(obj, prefix = '', ut = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const nokkel = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((el, i) => (el && typeof el === 'object' ? skjema(el, `${nokkel}[${i}]`, ut) : ut.append(`${nokkel}[${i}]`, String(el))));
    else if (typeof v === 'object') skjema(v, nokkel, ut);
    else ut.append(nokkel, String(v));
  }
  return ut;
}
