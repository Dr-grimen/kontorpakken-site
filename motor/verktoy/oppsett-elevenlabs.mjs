#!/usr/bin/env node
// Setter opp Erik hos ElevenLabs, uten å ringe noen:
//   1. hemmeligheten «kontorpakken_kall_nokkel» (verdien KALL_NOKKEL fra motor/.env) som verktøyet bruker i Authorization
//   2. webhook-verktøyet «kontorpakken_utringing_resultat» -> POST <vert>/api/kall/utringing-resultat
//   3. agenten «Kontorpakken – Erik» (kjerne/utringing.js byggSalsAgent): oppdateres hvis id-en står i wrangler.toml
//   4. skriver ELEVENLABS_UTRINGING_VERKTOY_ID og ELEVENLABS_UTRINGING_AGENT_ID i wrangler.toml, og lister numrene
// Rører ikke UTRINGING_PA. Bruk: node verktoy/oppsett-elevenlabs.mjs [--vert https://kontorpakken-motor.pages.dev]
import { krev, json } from './_env.mjs';
import { lesVars, skrivVars } from './_toml.mjs';
import { byggSalsAgent, RESULTATER, ONSKER, MAKS } from '../kjerne/utringing.js';
import { API, GYLDIG_ID } from '../kjerne/elevenlabs.js';

const arg = (n, std) => { const i = process.argv.indexOf(`--${n}`); return i > -1 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : std; };
const VERT = arg('vert', 'https://kontorpakken-motor.pages.dev').replace(/\/+$/, '');
const HEMMELIGHET_NAVN = 'kontorpakken_kall_nokkel';
const VERKTOY_NAVN = 'kontorpakken_utringing_resultat';
const { ELEVENLABS_API_KEY, KALL_NOKKEL } = krev(['ELEVENLABS_API_KEY', 'KALL_NOKKEL']);
const hoder = { 'xi-api-key': ELEVENLABS_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' };

async function el(metode, sti, kropp) {
  const r = await json(`${API}${sti}`, { method: metode, headers: hoder, body: kropp === undefined ? undefined : JSON.stringify(kropp) });
  if (!r.ok) throw new Error(`ElevenLabs ${metode} ${sti}: ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`);
  return r.data;
}

const { secrets = [] } = await el('GET', '/v1/convai/secrets');
let hemmelighet = secrets.find((s) => s?.name === HEMMELIGHET_NAVN);
if (!hemmelighet) {
  hemmelighet = await el('POST', '/v1/convai/secrets', { type: 'new', name: HEMMELIGHET_NAVN, value: `Bearer ${KALL_NOKKEL}` });
  console.log(`  hemmelighet ${HEMMELIGHET_NAVN}: laget`);
} else console.log(`  hemmelighet ${HEMMELIGHET_NAVN}: finnes (må ha samme verdi som KALL_NOKKEL i motor/.env)`);
const secretId = hemmelighet.secret_id;

const verktoy = {
  type: 'webhook',
  name: VERKTOY_NAVN,
  description: 'Sender utfallet av samtalen til Kontorpakken før du legger på. Bruk det alltid én gang mot slutten av samtalen, også når bedriften sier nei. Svaret sier hva du kan si videre.',
  response_timeout_secs: 15,
  api_schema: {
    url: `${VERT}/api/kall/utringing-resultat`,
    method: 'POST',
    request_headers: { Authorization: { secret_id: secretId } },
    request_body_schema: {
      type: 'object',
      description: 'Utfallet av salgssamtalen. Ingen samtaletekst, bare hva bedriften ønsker.',
      required: ['resultat'],
      properties: {
        utringing_id: { type: 'string', dynamic_variable: 'utringing_id' },
        samtale_id: { type: 'string', dynamic_variable: 'system__conversation_id' },
        resultat: { type: 'string', enum: [...RESULTATER], description: 'interessert = vil ha lenke eller samtale. ikke_interessert = sa nei. ring_tilbake = ba om å bli ringt en annen gang. ikke_svar = ingen tok telefonen. ukjent = alt annet.' },
        onsker: { type: 'string', enum: [...ONSKER], description: 'lenke = e-post med lenke til dataindokalo.site. samtale = Sondre ringer. ingen = ingenting.' },
        epost: { type: 'string', description: 'E-postadressen bedriften oppga, hvis de vil ha lenke. Les den opp igjen før du sender.' },
        notat: { type: 'string', description: `Høyst ${MAKS.notat} tegn: når de vil bli ringt, eller en kort grunn. Aldri kortnummer eller personopplysninger.` },
      },
    },
  },
};
const { tools = [] } = await el('GET', '/v1/convai/tools');
let verktoyId = tools.find((t) => t?.tool_config?.name === VERKTOY_NAVN)?.id;
if (verktoyId) {
  await el('PATCH', `/v1/convai/tools/${verktoyId}`, { tool_config: verktoy });
  console.log(`  verktøy ${VERKTOY_NAVN}: oppdatert (${verktoyId})`);
} else {
  verktoyId = (await el('POST', '/v1/convai/tools', { tool_config: verktoy })).id;
  console.log(`  verktøy ${VERKTOY_NAVN}: laget (${verktoyId})`);
}

// Verktøyet kundenes Ringer bruker: samme hemmelighet, annet endepunkt.
const RINGER_NAVN = 'kontorpakken_ringer_resultat';
const ringerVerktoy = {
  type: 'webhook',
  name: RINGER_NAVN,
  description: 'Sender utfallet av samtalen til bedriften før du legger på. Bruk det alltid én gang mot slutten av samtalen, også når personen ikke vil snakke.',
  response_timeout_secs: 15,
  api_schema: {
    url: `${VERT}/api/kall/ringer-resultat`,
    method: 'POST',
    request_headers: { Authorization: { secret_id: secretId } },
    request_body_schema: {
      type: 'object',
      description: 'Utfallet av samtalen. Ingen samtaletekst, bare utfallet og et kort notat.',
      required: ['resultat'],
      properties: {
        ringing_id: { type: 'string', dynamic_variable: 'ringing_id' },
        samtale_id: { type: 'string', dynamic_variable: 'system__conversation_id' },
        resultat: { type: 'string', enum: ['bekreftet', 'avkreftet', 'ring_tilbake', 'beskjed', 'ikke_svar', 'ukjent'], description: 'bekreftet = personen bekreftet det du ringte om. avkreftet = sa nei eller avlyste. ring_tilbake = vil bli ringt igjen. beskjed = la igjen en beskjed eller et spørsmål. ikke_svar = ingen tok telefonen. ukjent = alt annet.' },
        notat: { type: 'string', description: 'Høyst 300 tegn: hva personen sa, spørsmål de hadde, når de vil bli ringt. Aldri kortnummer.' },
      },
    },
  },
};
let ringerId = tools.find((t) => t?.tool_config?.name === RINGER_NAVN)?.id;
if (ringerId) {
  await el('PATCH', `/v1/convai/tools/${ringerId}`, { tool_config: ringerVerktoy });
  console.log(`  verktøy ${RINGER_NAVN}: oppdatert (${ringerId})`);
} else {
  ringerId = (await el('POST', '/v1/convai/tools', { tool_config: ringerVerktoy })).id;
  console.log(`  verktøy ${RINGER_NAVN}: laget (${ringerId})`);
}
skrivVars({ ELEVENLABS_RINGER_VERKTOY_ID: ringerId });

const vars = lesVars();
const agentOppsett = byggSalsAgent({ ...vars, ELEVENLABS_UTRINGING_VERKTOY_ID: verktoyId });
let agentId = vars.ELEVENLABS_UTRINGING_AGENT_ID;
if (agentId && GYLDIG_ID.test(agentId)) {
  await el('PATCH', `/v1/convai/agents/${agentId}`, agentOppsett);
  console.log(`  agent «Kontorpakken – Erik»: oppdatert (${agentId})`);
} else {
  agentId = (await el('POST', '/v1/convai/agents/create', agentOppsett)).agent_id;
  console.log(`  agent «Kontorpakken – Erik»: laget (${agentId})`);
}
skrivVars({ ELEVENLABS_UTRINGING_VERKTOY_ID: verktoyId, ELEVENLABS_UTRINGING_AGENT_ID: agentId });

const tlf = await el('GET', '/v1/convai/phone-numbers');
const numre = Array.isArray(tlf) ? tlf : tlf?.phone_numbers || [];
console.log(`Numre hos ElevenLabs (til ELEVENLABS_UTRINGING_NUMMER_ID): ${numre.map((n) => `${n.phone_number_id} = ${n.phone_number} (${n.label || ''})`).join(' | ') || 'ingen'}`);
console.log(`Nå i wrangler.toml: ELEVENLABS_UTRINGING_NUMMER_ID = "${lesVars().ELEVENLABS_UTRINGING_NUMMER_ID}". UTRINGING_PA er ikke rørt.`);
