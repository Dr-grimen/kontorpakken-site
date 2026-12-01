// Sender én prøve-e-post fra hei@dataindokalo.site via Brevo til adressen i argumentet, for å se at avsenderen er godkjent.
import { krev, json } from './_env.mjs';
const til = process.argv[2];
if (!til) throw new Error('bruk: node verktoy/prov-epost.mjs mottaker@adresse');
const { BREVO_API_KEY } = krev(['BREVO_API_KEY']);
const r = await json('https://api.brevo.com/v3/smtp/email', { method: 'POST', headers: { 'api-key': BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ sender: { name: 'Kontorpakken', email: 'hei@dataindokalo.site' }, to: [{ email: til }], subject: 'Prøve fra Kontorpakken', textContent: 'Hei!\n\nDette er en prøve-e-post fra motoren bak dataindokalo.site. Kommer den fram, er avsenderen godkjent hos Brevo.\n\nVennlig hilsen\nSondre, Kontorpakken' }) });
console.log(r.status, JSON.stringify(r.data).slice(0, 200));
