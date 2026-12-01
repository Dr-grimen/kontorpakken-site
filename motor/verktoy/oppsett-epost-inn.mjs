// Registrerer Brevo sin inbound-webhook for E-postsvareren: e-post til *@svar.dataindokalo.site -> POST /api/kall/epost-inn.
// Krever at MX for svar.dataindokalo.site peker til inbound1/inbound2.sendinblue.com (cPanel Zone Editor).
import { krev, json } from './_env.mjs';
import { lesVars } from './_toml.mjs';
const VERT = (process.argv[2] || 'https://kontorpakken-motor.pages.dev').replace(/\/+$/, '');
const { BREVO_API_KEY, KALL_NOKKEL } = krev(['BREVO_API_KEY', 'KALL_NOKKEL']);
const domene = lesVars().EPOST_INN_DOMENE || 'svar.dataindokalo.site';
const h = { 'api-key': BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' };
const url = `${VERT}/api/kall/epost-inn?n=${KALL_NOKKEL}`;
const liste = await json('https://api.brevo.com/v3/webhooks?type=inbound', { headers: h });
if (!liste.ok) { console.log(`Brevo GET webhooks: ${liste.status} ${JSON.stringify(liste.data).slice(0, 200)} (nøkkelen har kanskje ikke lov; gjør det i Brevo-dashbordet: Transactional -> Settings -> Inbound parsing)`); process.exit(1); }
const finnes = (Array.isArray(liste.data) ? liste.data : []).find((w) => w.domain === domene);
if (finnes) {
  const r = await json(`https://api.brevo.com/v3/webhooks/${finnes.id}`, { method: 'PUT', headers: h, body: JSON.stringify({ url, description: 'Kontorpakken E-postsvareren' }) });
  console.log(`webhook finnes (${finnes.id}): oppdatert ${r.status}`);
} else {
  const r = await json('https://api.brevo.com/v3/webhooks', { method: 'POST', headers: h, body: JSON.stringify({ type: 'inbound', events: ['inboundEmailProcessed'], url, domain: domene, description: 'Kontorpakken E-postsvareren' }) });
  console.log(`webhook: ${r.ok ? `laget (${r.data?.id})` : `${r.status} ${JSON.stringify(r.data).slice(0, 200)}`}`);
}
console.log(`MX for ${domene} må være: 10 inbound1.sendinblue.com, 20 inbound2.sendinblue.com`);
