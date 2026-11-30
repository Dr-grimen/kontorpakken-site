#!/usr/bin/env node
// Viser hvordan Kontorpakken-motoren står: wrangler.toml-variabler, hvilke nøkler som finnes i motor/.env (bare navn),
// Stripe-produktene og webhooken for Kontorpakken, og Erik hos ElevenLabs. Skriver aldri ut en nøkkel.
import { lesNokler, json } from './_env.mjs';
import { lesVars } from './_toml.mjs';
import { STRIPE_API } from '../kjerne/stripe.js';
import { API } from '../kjerne/elevenlabs.js';

const vars = lesVars();
const n = lesNokler(['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'BREVO_API_KEY', 'ELEVENLABS_API_KEY', 'KALL_NOKKEL', 'OKT_HEMMELIGHET', 'ADMIN_PASSORD_HASH']);
console.log('wrangler.toml:', JSON.stringify(vars));
console.log('motor/.env har:', Object.keys(n).filter((k) => n[k]).join(', ') || 'ingenting');
if (n.STRIPE_SECRET_KEY) {
  const h = { Authorization: `Bearer ${n.STRIPE_SECRET_KEY}` };
  const pr = await json(`${STRIPE_API}/v1/prices?lookup_keys[]=kontorpakken_liten_690&lookup_keys[]=kontorpakken_middels_1190&lookup_keys[]=kontorpakken_stor_1990&active=true`, { headers: h });
  console.log('Stripe-priser for Kontorpakken:', (pr.data?.data || []).map((p) => `${p.lookup_key}=${p.id} (${p.unit_amount / 100} ${p.currency}/${p.recurring?.interval})`).join(' | ') || 'ingen');
  const wh = await json(`${STRIPE_API}/v1/webhook_endpoints?limit=50`, { headers: h });
  console.log('Stripe-webhooks:', (wh.data?.data || []).map((w) => `${w.url} (${w.status})`).join(' | '));
}
if (n.ELEVENLABS_API_KEY) {
  const h = { 'xi-api-key': n.ELEVENLABS_API_KEY };
  const ag = await json(`${API}/v1/convai/agents?page_size=50`, { headers: h });
  console.log('ElevenLabs-agenter:', (ag.data?.agents || []).map((a) => `${a.name} (${a.agent_id})`).join(' | '));
  const tlf = await json(`${API}/v1/convai/phone-numbers`, { headers: h });
  const numre = Array.isArray(tlf.data) ? tlf.data : tlf.data?.phone_numbers || [];
  console.log('ElevenLabs-numre:', numre.map((x) => `${x.phone_number} = ${x.phone_number_id}`).join(' | ') || 'ingen');
}
