#!/usr/bin/env node
// Kjøper et norsk nummer til Erik hos Telnyx på en EGEN SIP-tilkobling for Kontorpakken, og importerer det hos
// ElevenLabs som SIP-trunk-nummer for agenten «Kontorpakken – Erik». qat20 sin tilkobling og numre røres ikke.
//   1. utgående taleprofil «kontorpakken-utringing»: bare Norge, dagstak 5 USD
//   2. SIP-tilkoblingen «kontorpakken-erik» (FQDN sip.rtc.elevenlabs.io, TCP) med brukernavn/passord for utgående
//   3. et ledig lokalnummer (retningsnummer 56, Vestland: dokumentgruppen krever adresse i samme område), høyst 2 USD/mnd
//   4. bestilling med dokumentgruppen TELNYX_KRAVGRUPPE_ID, venter til nummeret er aktivt
//   5. import hos ElevenLabs -> ELEVENLABS_UTRINGING_NUMMER_ID i wrangler.toml
// Brukernavn/passord for SIP lagres i motor/.env (TELNYX_SIP_BRUKAR/PASSORD). Ingen nøkler skrives ut.
// Kjøres på nytt uten dubletter. Bruk: node verktoy/oppsett-nummer.mjs [--bare-sjekk]
import { readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { krev, lesNokler, json, ENV_FIL } from './_env.mjs';
import { lesVars, skrivVars } from './_toml.mjs';
import { API as EL_API, GYLDIG_ID } from '../kjerne/elevenlabs.js';
import { normaliserNummer } from '../kjerne/telefon.js';

const BARE_SJEKK = process.argv.includes('--bare-sjekk');
const TELNYX = 'https://api.telnyx.com/v2';
const PROFIL_NAVN = 'kontorpakken-utringing';
const TILKOPLING_NAVN = 'kontorpakken-erik';
const ELEVENLABS_SIP = 'sip.rtc.elevenlabs.io';
const MAKS_MANEDSPRIS_USD = 2;
const RETNINGSNUMMER = '56';
const { TELNYX_API_KEY, ELEVENLABS_API_KEY } = krev(['TELNYX_API_KEY', 'ELEVENLABS_API_KEY']);
const vars = lesVars();
if (!vars.TELNYX_KRAVGRUPPE_ID) throw new Error('TELNYX_KRAVGRUPPE_ID mangler i wrangler.toml');
if (!GYLDIG_ID.test(vars.ELEVENLABS_UTRINGING_AGENT_ID || '')) throw new Error('ELEVENLABS_UTRINGING_AGENT_ID mangler: kjør oppsett-elevenlabs.mjs først');

async function tx(metode, sti, kropp, sok) {
  const url = new URL(`${TELNYX}${sti}`);
  for (const [k, v] of Object.entries(sok || {})) url.searchParams.set(k, v);
  const r = await json(url.href, { method: metode, headers: { Authorization: `Bearer ${TELNYX_API_KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: kropp === undefined ? undefined : JSON.stringify(kropp) });
  if (!r.ok) throw new Error(`Telnyx ${metode} ${sti}: ${r.status} ${JSON.stringify(r.data?.errors?.[0] || r.data).slice(0, 300)}`);
  return r.data;
}
async function el(metode, sti, kropp) {
  const r = await json(`${EL_API}${sti}`, { method: metode, headers: { 'xi-api-key': ELEVENLABS_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' }, body: kropp === undefined ? undefined : JSON.stringify(kropp) });
  if (!r.ok) throw new Error(`ElevenLabs ${metode} ${sti}: ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);
  return r.data;
}
const liste = (d) => (Array.isArray(d) ? d : Array.isArray(d?.data) ? d.data : []);
const objekt = (d) => (d?.data && typeof d.data === 'object' && !Array.isArray(d.data) ? d.data : d);
const tilfeldig = (n, tegn) => { const b = randomBytes(n); let ut = ''; for (let i = 0; i < n; i++) ut += tegn[b[i] % tegn.length]; return ut; };
const sov = (ms) => new Promise((r) => setTimeout(r, ms));

function skrivEnv(nye) {
  const linjer = readFileSync(ENV_FIL, 'utf8').split('\n').filter((l) => l && !Object.keys(nye).some((k) => l.startsWith(`${k}=`)));
  for (const [k, v] of Object.entries(nye)) linjer.push(`${k}=${v}`);
  writeFileSync(ENV_FIL, linjer.join('\n') + '\n');
  chmodSync(ENV_FIL, 0o600);
}

// 0. Finnes nummeret alt?
if (GYLDIG_ID.test(vars.ELEVENLABS_UTRINGING_NUMMER_ID || '')) {
  console.log(`Nummeret er alt satt opp: ${vars.UTRINGING_NUMMER} (${vars.ELEVENLABS_UTRINGING_NUMMER_ID}). Ingenting gjort.`);
  process.exit(0);
}
const gruppe = objekt(await tx('GET', `/requirement_groups/${vars.TELNYX_KRAVGRUPPE_ID}`));
console.log(`Dokumentgruppe: ${gruppe.id} (${gruppe.status})`);

// 1. taleprofil
let profil = liste(await tx('GET', '/outbound_voice_profiles', undefined, { 'filter[name][contains]': PROFIL_NAVN })).find((p) => p?.name === PROFIL_NAVN);
if (!profil && !BARE_SJEKK) {
  profil = objekt(await tx('POST', '/outbound_voice_profiles', { name: PROFIL_NAVN, traffic_type: 'conversational', service_plan: 'global', enabled: true, whitelisted_destinations: ['NO'], daily_spend_limit: '5.00', daily_spend_limit_enabled: true }));
  console.log(`Taleprofil ${PROFIL_NAVN}: laget`);
} else console.log(`Taleprofil ${PROFIL_NAVN}: ${profil ? 'finnes' : 'mangler'}`);
const profilId = profil ? String(profil.id) : '';

// 2. SIP-tilkobling
let tilkopling = liste(await tx('GET', '/fqdn_connections', undefined, { 'filter[connection_name][contains]': TILKOPLING_NAVN })).find((t) => t?.connection_name === TILKOPLING_NAVN);
let ny = false;
if (!tilkopling && !BARE_SJEKK) {
  tilkopling = objekt(await tx('POST', '/fqdn_connections', {
    connection_name: TILKOPLING_NAVN, active: true, transport_protocol: 'TCP',
    inbound: { ani_number_format: '+E.164', dnis_number_format: '+e164', sip_region: 'Europe', codecs: ['G722', 'G711U', 'G711A'] },
    outbound: { localization: 'NO' },
  }));
  ny = true;
  console.log(`SIP-tilkobling ${TILKOPLING_NAVN}: laget`);
} else console.log(`SIP-tilkobling ${TILKOPLING_NAVN}: ${tilkopling ? 'finnes' : 'mangler'}`);
const tilkoplingId = tilkopling ? String(tilkopling.id) : '';
if (tilkoplingId && !BARE_SJEKK) {
  const fqdner = liste(await tx('GET', '/fqdns', undefined, { 'filter[connection_id]': tilkoplingId }));
  if (!fqdner.some((f) => f?.fqdn === ELEVENLABS_SIP)) {
    await tx('POST', '/fqdns', { connection_id: tilkoplingId, fqdn: ELEVENLABS_SIP, port: 5060, dns_record_type: 'a' });
    console.log(`  la til ${ELEVENLABS_SIP}:5060`);
  }
  let sip = lesNokler(['TELNYX_SIP_BRUKAR', 'TELNYX_SIP_PASSORD']);
  if (!sip.TELNYX_SIP_BRUKAR || !sip.TELNYX_SIP_PASSORD || ny) {
    sip = { TELNYX_SIP_BRUKAR: `kontorpakken${tilfeldig(10, 'abcdefghijklmnopqrstuvwxyz0123456789')}`, TELNYX_SIP_PASSORD: tilfeldig(32, 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ') };
    skrivEnv(sip);
    await tx('PATCH', `/fqdn_connections/${tilkoplingId}/fqdn_authentication`, { user_name: sip.TELNYX_SIP_BRUKAR, password: sip.TELNYX_SIP_PASSORD, fqdn_outbound_authentication: 'credential-authentication' });
    console.log('  satte brukernavn/passord for utgående (i motor/.env)');
  }
  if (profilId && (ny || String(tilkopling?.outbound?.outbound_voice_profile_id ?? '') !== profilId)) {
    await tx('PATCH', `/fqdn_connections/${tilkoplingId}`, { outbound: { outbound_voice_profile_id: profilId } });
    console.log('  koblet taleprofilen til');
  }
  skrivVars({ TELNYX_TILKOPLING_ID: tilkoplingId, TELNYX_PROFIL_ID: profilId });
}

// 3. nummer: finnes det alt et nummer på tilkoblingen?
let nummer = '';
if (tilkoplingId) {
  const egne = liste(await tx('GET', '/phone_numbers', undefined, { 'filter[connection_id]': tilkoplingId, 'page[size]': '10' }));
  const aktivt = egne.find((n) => n?.status === 'active' && normaliserNummer(n.phone_number || '').ok);
  if (aktivt) { nummer = aktivt.phone_number; console.log(`Nummer på tilkoblingen alt: ${nummer}`); }
}
if (!nummer) {
  const ledige = liste(await tx('GET', '/available_phone_numbers', undefined, { 'filter[country_code]': 'NO', 'filter[phone_number_type]': 'local', 'filter[national_destination_code]': RETNINGSNUMMER, 'filter[limit]': '20' }));
  const valgt = ledige.find((n) => {
    const nn = normaliserNummer(n?.phone_number || '');
    const k = n?.cost_information || {};
    const pris = Number(k.monthly_cost ?? 0);
    const trekk = Array.isArray(n?.features) ? n.features.map((f) => f?.name) : [];
    return nn.ok && nn.e164 === n.phone_number && !/^5[89]/.test(nn.nasjonalt) && (!k.currency || k.currency === 'USD') && pris <= MAKS_MANEDSPRIS_USD && (!trekk.length || trekk.includes('voice'));
  });
  if (!valgt) throw new Error(`Fant ikke et ledig 56-nummer under ${MAKS_MANEDSPRIS_USD} USD/mnd (${ledige.length} i søket).`);
  console.log(`Ledig nummer: ${valgt.phone_number} (${valgt.cost_information?.monthly_cost ?? '?'} ${valgt.cost_information?.currency ?? 'USD'}/mnd, engang ${valgt.cost_information?.upfront_cost ?? '?'})`);
  if (BARE_SJEKK) { console.log('Bare sjekk: kjøper ikke.'); process.exit(0); }
  const ordre = objekt(await tx('POST', '/number_orders', { phone_numbers: [{ phone_number: valgt.phone_number, requirement_group_id: vars.TELNYX_KRAVGRUPPE_ID }], connection_id: tilkoplingId, customer_reference: 'kontorpakken-erik' }));
  console.log(`Bestilling ${ordre.id}: ${ordre.status}`);
  for (let i = 0; i < 24; i++) {
    const o = objekt(await tx('GET', `/number_orders/${ordre.id}`));
    if (o.status === 'success') { nummer = valgt.phone_number; break; }
    if (['failure', 'cancelled', 'deleted'].includes(o.status)) throw new Error(`Bestillingen endte som ${o.status}`);
    await sov(5000);
  }
  if (!nummer) { console.log('Nummeret er bestilt, men ikke aktivt ennå (Telnyx ser på papirene). Kjør scriptet igjen om en stund.'); process.exit(0); }
  console.log(`Nummeret er aktivt: ${nummer}`);
}

// 4. ElevenLabs-import
const sip = krev(['TELNYX_SIP_BRUKAR', 'TELNYX_SIP_PASSORD']);
const hos = await el('GET', '/v1/convai/phone-numbers?provider=sip_trunk');
let elNummer = liste(hos?.phone_numbers ?? hos).find((n) => n?.phone_number === nummer);
if (elNummer) {
  if (elNummer.assigned_agent?.agent_id !== vars.ELEVENLABS_UTRINGING_AGENT_ID) await el('PATCH', `/v1/convai/phone-numbers/${elNummer.phone_number_id}`, { agent_id: vars.ELEVENLABS_UTRINGING_AGENT_ID });
  console.log(`ElevenLabs: nummeret fantes (${elNummer.phone_number_id})`);
} else {
  elNummer = await el('POST', '/v1/convai/phone-numbers', {
    phone_number: nummer, label: 'Kontorpakken – Erik', provider: 'sip_trunk', agent_id: vars.ELEVENLABS_UTRINGING_AGENT_ID,
    inbound_trunk_config: { media_encryption: 'allowed' },
    outbound_trunk_config: { address: 'sip.telnyx.com', transport: 'tcp', media_encryption: 'allowed', credentials: { username: sip.TELNYX_SIP_BRUKAR, password: sip.TELNYX_SIP_PASSORD } },
  });
  console.log(`ElevenLabs: importert (${elNummer.phone_number_id})`);
}
skrivVars({ ELEVENLABS_UTRINGING_NUMMER_ID: elNummer.phone_number_id, UTRINGING_NUMMER: nummer });
console.log(`Ferdig. Erik ringer fra ${normaliserNummer(nummer).visning} (${elNummer.phone_number_id}). Skrevet i wrangler.toml. UTRINGING_PA er ikke rørt.`);
