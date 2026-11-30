// De tre pakkene. Månedspris i kroner uten mva. (Indokalo AS er ikke mva-registrert). Kontorpakken selger KI-ansatte:
// en Ringer som ringer for bedriften, og en Kontoragent laget for én bestemt jobb. Ikke telefonsvarer (det er qat20).
export const PAKKER = Object.freeze({
  ringer: Object.freeze({
    id: 'ringer', navn: 'Ringeren', prisKr: 1490, minutter: 300,
    kort: 'En KI som ringer for dere: påminnelser, bekreftelser og oppfølging av tilbud og forespørsler. 300 minutter samtaler i måneden.',
  }),
  agent: Object.freeze({
    id: 'agent', navn: 'Kontoragenten', prisKr: 2490, minutter: 0,
    kort: 'En KI-ansatt laget for én bestemt jobb hos dere: svare på e-post, skrive tilbud, fylle ut skjema eller følge opp. Vi lager den, dere bruker den.',
  }),
  begge: Object.freeze({
    id: 'begge', navn: 'Begge', prisKr: 3490, minutter: 300,
    kort: 'Ringeren og Kontoragenten sammen, satt opp for samme bedrift.',
  }),
});
export const PAKKE_IDER = Object.freeze(Object.keys(PAKKER));
export const PRIS_ID = /^price_[A-Za-z0-9]{8,64}$/;

export function pakke(id) {
  return (typeof id === 'string' && PAKKER[id]) || null;
}

// Stripe-pris-id-en for pakken, fra wrangler.toml (STRIPE_PRIS_RINGER osv.). Tom når den ikke er satt.
export function stripePrisId(env, id) {
  if (!pakke(id)) return '';
  const v = env?.[`STRIPE_PRIS_${id.toUpperCase()}`];
  return typeof v === 'string' && PRIS_ID.test(v.trim()) ? v.trim() : '';
}

export function pakkeFraPris(env, prisId) {
  for (const id of PAKKE_IDER) if (stripePrisId(env, id) && stripePrisId(env, id) === prisId) return id;
  return '';
}
