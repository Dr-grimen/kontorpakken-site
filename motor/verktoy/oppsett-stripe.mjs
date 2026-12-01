#!/usr/bin/env node
// Setter opp Kontorpakken i Stripe (Indokalo AS sin konto), uten å røre qat20 sine produkter:
//   1. produktene «Kontorpakken Liten/Middels/Stor» med månedspris i NOK (lookup_key kontorpakken_<pakke>_<pris>)
//   2. webhook-endepunktet <vert>/api/stripe/webhook med hendelsene i kjerne/stripe.js
//   3. skriver STRIPE_PRIS_* i wrangler.toml og STRIPE_WEBHOOK_SECRET i motor/.env (aldri til skjermen)
// Kjøres på nytt uten dubletter. Bruk: node verktoy/oppsett-stripe.mjs [--vert https://kontorpakken-motor.pages.dev] [--test]
import { readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { krev, lesNokler, json, skjema, ENV_FIL } from './_env.mjs';
import { skrivVars, lesVars } from './_toml.mjs';
import { PAKKER } from '../kjerne/pakker.js';
import { HENDINGAR, STRIPE_API } from '../kjerne/stripe.js';

const arg = (n, std) => { const i = process.argv.indexOf(`--${n}`); return i > -1 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : std; };
const TEST = process.argv.includes('--test');
const VERT = arg('vert', 'https://kontorpakken-motor.pages.dev').replace(/\/+$/, '');
const nokkel = TEST ? krev(['STRIPE_SECRET_KEY_TEST']).STRIPE_SECRET_KEY_TEST : krev(['STRIPE_SECRET_KEY']).STRIPE_SECRET_KEY;
const hoder = { Authorization: `Bearer ${nokkel}`, 'Content-Type': 'application/x-www-form-urlencoded' };

async function stripe(metode, sti, felt) {
  const r = await json(`${STRIPE_API}${sti}`, { method: metode, headers: hoder, body: felt ? skjema(felt) : undefined });
  if (!r.ok) throw new Error(`Stripe ${metode} ${sti}: ${r.status} ${r.data?.error?.code || ''} ${String(r.data?.error?.message || '').slice(0, 120)}`);
  return r.data;
}

const konto = await stripe('GET', '/v1/account');
console.log(`Stripe-konto: ${konto.settings?.dashboard?.display_name || konto.id} (${TEST ? 'TEST' : 'LIVE'})`);

const priser = {};
for (const p of Object.values(PAKKER)) {
  const lookup = `kontorpakken_${p.id}_${p.prisKr}`;
  const finnes = await stripe('GET', `/v1/prices?lookup_keys[]=${lookup}&active=true&limit=1`);
  if (finnes.data?.length) {
    priser[p.id] = finnes.data[0].id;
    console.log(`  ${p.navn}: finnes (${priser[p.id]})`);
    continue;
  }
  const finnesProd = (await stripe('GET', '/v1/products?limit=100&active=true')).data?.find((x) => x.metadata?.produkt === 'kontorpakken' && x.metadata?.pakke === p.id);
  const produkt = finnesProd || await stripe('POST', '/v1/products', {
    name: `Kontorpakken ${p.navn}`,
    description: `${p.kort} Ingen binding.`.slice(0, 250),
    statement_descriptor: 'KONTORPAKKEN',
    metadata: { produkt: 'kontorpakken', pakke: p.id },
  });
  const pris = await stripe('POST', '/v1/prices', {
    product: produkt.id,
    currency: 'nok',
    unit_amount: p.prisKr * 100,
    recurring: { interval: 'month' },
    lookup_key: lookup,
    tax_behavior: 'inclusive',
    metadata: { produkt: 'kontorpakken', pakke: p.id },
  });
  priser[p.id] = pris.id;
  if (finnesProd && finnesProd.name !== `Kontorpakken ${p.navn}`) await stripe('POST', `/v1/products/${produkt.id}`, { name: `Kontorpakken ${p.navn}`, description: `${p.kort} Ingen binding.`.slice(0, 250) });
  console.log(`  ${p.navn}: ${finnesProd ? 'fantes produkt' : 'laget produkt'} ${produkt.id}, ny pris ${pris.id} (${p.prisKr} kr/mnd)`);
}

const url = `${VERT}/api/stripe/webhook`;
const alle = await stripe('GET', '/v1/webhook_endpoints?limit=50');
let endepunkt = (alle.data || []).find((w) => w.url === url);
const envNa = lesNokler(['STRIPE_WEBHOOK_SECRET']);
if (endepunkt) {
  const mangler = HENDINGAR.filter((h) => !(endepunkt.enabled_events || []).includes(h));
  if (mangler.length) {
    endepunkt = await stripe('POST', `/v1/webhook_endpoints/${endepunkt.id}`, { enabled_events: [...HENDINGAR] });
    console.log(`  webhook: oppdatert hendelsene (${endepunkt.id})`);
  } else console.log(`  webhook: finnes (${endepunkt.id})`);
  if (!envNa.STRIPE_WEBHOOK_SECRET) console.log('  OBS: STRIPE_WEBHOOK_SECRET mangler i motor/.env, og Stripe viser den bare ved opprettelse. Slett endepunktet i Stripe og kjør igjen, eller lim den inn i motor/.env.');
} else {
  endepunkt = await stripe('POST', '/v1/webhook_endpoints', { url, enabled_events: [...HENDINGAR], description: 'Kontorpakken-motoren' });
  const linjer = readFileSync(ENV_FIL, 'utf8').split('\n').filter((l) => l && !l.startsWith('STRIPE_WEBHOOK_SECRET='));
  linjer.push(`STRIPE_WEBHOOK_SECRET=${endepunkt.secret}`);
  writeFileSync(ENV_FIL, linjer.join('\n') + '\n');
  chmodSync(ENV_FIL, 0o600);
  console.log(`  webhook: laget ${endepunkt.id} -> ${url} (hemmeligheten er skrevet i motor/.env)`);
}

if (!TEST) {
  skrivVars({ STRIPE_PRIS_RINGER: priser.ringer, STRIPE_PRIS_EPOST: priser.epost, STRIPE_PRIS_BEGGE: priser.begge });
  console.log('Pris-id-ene er skrevet i wrangler.toml [vars].');
} else {
  console.log(`Test-priser (ikke skrevet i wrangler.toml): ${JSON.stringify(priser)}`);
}
console.log(`Vars nå: ${JSON.stringify((({ STRIPE_PRIS_RINGER, STRIPE_PRIS_EPOST, STRIPE_PRIS_BEGGE }) => ({ STRIPE_PRIS_RINGER, STRIPE_PRIS_EPOST, STRIPE_PRIS_BEGGE }))(lesVars()))}`);

// Gamle Kontorpakken-produkter (pakker som ikke finnes lenger) arkiveres, så de ikke kan bestilles ved et uhell.
const alleProd = await stripe('GET', '/v1/products?limit=100&active=true');
const gyldige = new Set(Object.values(PAKKER).map((p) => `kontorpakken_${p.id}_${p.prisKr}`));
for (const prod of alleProd.data || []) {
  if (prod.metadata?.produkt !== 'kontorpakken') continue;
  const pr = await stripe('GET', `/v1/prices?product=${prod.id}&active=true&limit=10`);
  if (!PAKKER[prod.metadata?.pakke]) {
    for (const x of pr.data || []) await stripe('POST', `/v1/prices/${x.id}`, { active: 'false' });
    await stripe('POST', `/v1/products/${prod.id}`, { active: 'false' });
    console.log(`  arkivert gammelt produkt: ${prod.name} (${prod.id})`);
    continue;
  }
  for (const x of pr.data || []) {
    if (x.lookup_key && !gyldige.has(x.lookup_key)) {
      await stripe('POST', `/v1/prices/${x.id}`, { active: 'false' });
      console.log(`  arkivert gammel pris ${x.lookup_key} på ${prod.name}`);
    }
  }
}
