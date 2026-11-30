// Setter navnet kundene ser på Stripe sin betalingsside til «Indokalo AS» (selskapet som selger), og viser hva det var.
import { krev, json, skjema } from './_env.mjs';
import { STRIPE_API } from '../kjerne/stripe.js';
const { STRIPE_SECRET_KEY } = krev(['STRIPE_SECRET_KEY']);
const hoder = { Authorization: `Bearer ${STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' };
const for_ = await json(`${STRIPE_API}/v1/account`, { headers: hoder });
console.log('Før:', for_.data.business_profile?.name, '|', for_.data.settings?.dashboard?.display_name, '| statement', for_.data.settings?.payments?.statement_descriptor);
const r = await json(`${STRIPE_API}/v1/account`, { method: 'POST', headers: hoder, body: skjema({ business_profile: { name: 'Indokalo AS' }, settings: { dashboard: { display_name: 'Indokalo AS' } } }) });
console.log('Svar:', r.status, r.ok ? `${r.data.business_profile?.name} | ${r.data.settings?.dashboard?.display_name}` : JSON.stringify(r.data?.error || r.data).slice(0, 300));
