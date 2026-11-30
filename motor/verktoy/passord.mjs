#!/usr/bin/env node
// Lar Sondre velge passord til oversynet i en dialogboks (aldri i chatten), og skriver bare hashen (PBKDF2) i
// motor/.env som ADMIN_PASSORD_HASH. Legg ut etterpå (verktoy/rull-ut.mjs) for at det skal gjelde.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, chmodSync, existsSync } from 'node:fs';
import { lagPassordHash } from '../kjerne/okt.js';
import { ENV_FIL } from './_env.mjs';

function sporr(tekst) {
  const script = `display dialog ${JSON.stringify(tekst)} with title "Kontorpakken – oversyn" default answer "" with hidden answer buttons {"Avbryt", "OK"} default button "OK" giving up after 150\nreturn text returned of result`;
  return execFileSync('osascript', ['-e', script], { encoding: 'utf8' }).trim();
}

const en = sporr('Velg et passord til oversynet (minst 10 tegn). Det blir ikke vist noe sted.');
if (en.length < 10) { console.error('Passordet må ha minst 10 tegn. Ingenting er endret.'); process.exit(1); }
const to = sporr('Skriv passordet en gang til.');
if (en !== to) { console.error('Passordene var ikke like. Ingenting er endret.'); process.exit(1); }
const hash = await lagPassordHash(en);
const linjer = (existsSync(ENV_FIL) ? readFileSync(ENV_FIL, 'utf8').split('\n') : []).filter((l) => l && !l.startsWith('ADMIN_PASSORD_HASH='));
linjer.push(`ADMIN_PASSORD_HASH=${hash}`);
writeFileSync(ENV_FIL, linjer.join('\n') + '\n');
chmodSync(ENV_FIL, 0o600);
console.log('Passordet er satt (hashen ligger i motor/.env). Kjør verktoy/rull-ut.mjs for at det skal gjelde i skyen.');
