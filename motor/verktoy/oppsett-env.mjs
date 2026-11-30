// Lager motor/.env (utenfor git) med det motoren trenger. Henter Stripe-, Brevo- og ElevenLabs-nøklene fra qat20
// sin .env (samme Indokalo-kontoer), og lager nye tilfeldige nøkler for KALL_NOKKEL og OKT_HEMMELIGHET.
// Skriver aldri en verdi til skjermen. Kan kjøres om igjen: det som finnes i motor/.env beholdes.
import { readFileSync, writeFileSync, existsSync, chmodSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { lesNokler, ENV_FIL } from './_env.mjs';

const KILDE = `${process.env.HOME}/qat20/.env`;
const FRA_QAT20 = { STRIPE_SECRET_KEY: 'STRIPE_SECRET_KEY_LIVE', STRIPE_SECRET_KEY_TEST: 'STRIPE_SECRET_KEY_TEST', BREVO_API_KEY: 'BREVO_API_KEY', ELEVENLABS_API_KEY: 'ELEVENLABS_API_KEY', TELNYX_API_KEY: 'TELNYX_API_KEY' };
const NYE = ['KALL_NOKKEL', 'OKT_HEMMELIGHET'];

const har = lesNokler([...Object.keys(FRA_QAT20), ...NYE]);
const kilde = lesNokler(Object.values(FRA_QAT20), KILDE);
const linjer = existsSync(ENV_FIL) ? readFileSync(ENV_FIL, 'utf8').split('\n').filter(Boolean) : [];
let nye = 0;
for (const [navn, fra] of Object.entries(FRA_QAT20)) {
  if (har[navn]) continue;
  if (!kilde[fra]) { console.log(`  fant ikke ${fra} i ${KILDE}`); continue; }
  linjer.push(`${navn}=${kilde[fra]}`);
  nye += 1;
}
for (const navn of NYE) {
  if (har[navn]) continue;
  linjer.push(`${navn}=${randomBytes(32).toString('hex')}`);
  nye += 1;
}
writeFileSync(ENV_FIL, linjer.join('\n') + '\n');
chmodSync(ENV_FIL, 0o600);
console.log(`motor/.env: ${nye} nye nøkler, ${linjer.length} i alt. Navnene: ${linjer.map((l) => l.split('=')[0]).join(', ')}`);
