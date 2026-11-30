#!/usr/bin/env node
// Legger motoren ut på Cloudflare Pages (prosjektet kontorpakken-motor) rett fra Macen.
//   1. D1-databasen (lages første gang; id-en skrives i wrangler.toml)   2. skjema.sql + migrasjonar/
//   3. Pages-prosjektet (lages første gang)   4. hemmelighetene fra motor/.env   5. selve utleggingen
// CLOUDFLARE_API_TOKEN og CLOUDFLARE_ACCOUNT_ID leses fra ~/bob/.env (bare de to navnene). Ingen verdi skrives ut.
import { readFileSync, writeFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { MOTOR, lesNokler, json } from './_env.mjs';

const PROSJEKT = 'kontorpakken-motor';
const HEMMELIGHETER = ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'BREVO_API_KEY', 'ELEVENLABS_API_KEY', 'KALL_NOKKEL', 'OKT_HEMMELIGHET', 'ADMIN_PASSORD_HASH'];
const cf = lesNokler(['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'], `${process.env.HOME}/bob/.env`);
if (!cf.CLOUDFLARE_API_TOKEN || !cf.CLOUDFLARE_ACCOUNT_ID) throw new Error('Fant ikke CLOUDFLARE_API_TOKEN/CLOUDFLARE_ACCOUNT_ID i ~/bob/.env');
const API = `https://api.cloudflare.com/client/v4/accounts/${cf.CLOUDFLARE_ACCOUNT_ID}`;
const hoder = { Authorization: `Bearer ${cf.CLOUDFLARE_API_TOKEN}`, 'Content-Type': 'application/json' };
const miljo = { ...process.env, PATH: `${process.env.HOME}/.local/bin:${process.env.PATH}`, CLOUDFLARE_API_TOKEN: cf.CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID: cf.CLOUDFLARE_ACCOUNT_ID };

function wrangler(args, { input, stille = false } = {}) {
  const r = spawnSync('npx', ['--yes', 'wrangler@4', ...args], { cwd: MOTOR, env: miljo, input, encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`wrangler ${args.slice(0, 3).join(' ')} feilet:\n${(r.stderr || r.stdout || '').slice(-1500)}`);
  if (!stille) process.stdout.write((r.stdout || '').split('\n').filter((l) => /https:\/\/|Success|✨|Deployment/.test(l)).join('\n') + '\n');
  return r.stdout || '';
}

console.log(`== 1. D1-database ${PROSJEKT}`);
let db = (await json(`${API}/d1/database?name=${PROSJEKT}`, { headers: hoder })).data?.result?.find((d) => d.name === PROSJEKT);
if (!db) {
  const r = await json(`${API}/d1/database`, { method: 'POST', headers: hoder, body: JSON.stringify({ name: PROSJEKT }) });
  if (!r.data?.success) throw new Error(`kunne ikke lage databasen: ${JSON.stringify(r.data?.errors)}`);
  db = r.data.result;
  console.log(`   laget (${db.uuid})`);
} else console.log(`   finnes (${db.uuid})`);
const tomlFil = join(MOTOR, 'wrangler.toml');
let toml = readFileSync(tomlFil, 'utf8');
if (toml.includes('FYLLES-INN-VED-UTRULLING')) writeFileSync(tomlFil, (toml = toml.replace('FYLLES-INN-VED-UTRULLING', db.uuid)));
if (!toml.includes(db.uuid)) throw new Error(`wrangler.toml peker ikke på databasen ${db.uuid}`);

console.log('== 2. Skjema og migrasjoner');
wrangler(['d1', 'execute', PROSJEKT, '--remote', '--file=skjema.sql', '-y'], { stille: true });
const kjort = wrangler(['d1', 'execute', PROSJEKT, '--remote', '--json', '-y', '--command', 'SELECT navn FROM migrasjon'], { stille: true });
let liste = [];
try {
  const d = JSON.parse(kjort.slice(kjort.indexOf('[')));
  liste = (Array.isArray(d) ? d[0] : d).results.map((r) => r.navn);
} catch {
  throw new Error('fikk ikke lest migrasjonslista');
}
let nye = 0;
for (const navn of readdirSync(join(MOTOR, 'migrasjonar')).filter((f) => f.endsWith('.sql')).sort()) {
  if (!/^\d{4}_[a-z0-9_]+\.sql$/.test(navn)) throw new Error(`ugyldig migrasjonsnavn: ${navn}`);
  if (liste.includes(navn)) continue;
  const mappe = mkdtempSync(join(tmpdir(), 'kp-'));
  const fil = join(mappe, navn);
  writeFileSync(fil, `${readFileSync(join(MOTOR, 'migrasjonar', navn), 'utf8')}\nINSERT OR IGNORE INTO migrasjon (navn, kjort) VALUES ('${navn}', '${new Date().toISOString()}');\n`);
  wrangler(['d1', 'execute', PROSJEKT, '--remote', `--file=${fil}`, '-y'], { stille: true });
  rmSync(mappe, { recursive: true, force: true });
  console.log(`   kjørte ${navn}`);
  nye += 1;
}
console.log(`   ok (${nye} nye)`);

console.log('== 3. Pages-prosjekt');
const p = await json(`${API}/pages/projects/${PROSJEKT}`, { headers: hoder });
if (p.data?.success) console.log('   finnes');
else {
  wrangler(['pages', 'project', 'create', PROSJEKT, '--production-branch', 'main'], { stille: true });
  console.log('   laget');
}

console.log('== 4. Hemmeligheter');
const hem = lesNokler(HEMMELIGHETER);
for (const navn of HEMMELIGHETER) {
  if (!hem[navn]) { console.log(`   mangler i motor/.env: ${navn} (hoppet over)`); continue; }
  wrangler(['pages', 'secret', 'put', navn, '--project-name', PROSJEKT], { input: hem[navn], stille: true });
  console.log(`   satt: ${navn}`);
}

console.log('== 5. Legger ut');
wrangler(['pages', 'deploy', 'nettside', '--project-name', PROSJEKT, '--branch', 'main', '--commit-dirty=true']);
console.log(`Ferdig. Motoren: https://${PROSJEKT}.pages.dev`);
