// De tre pakkene. Månedspris i kroner uten mva. (Indokalo AS er ikke mva-registrert). Kontorpakken selger KI-ansatte som
// ringer og svarer på e-post for små bedrifter. Telefonsvarer (KI som tar telefonen når det ringer) er qat20.com.
export const PAKKER = Object.freeze({
  ringer: Object.freeze({
    id: 'ringer', navn: 'Ringeren', prisKr: 1490, minutter: 300, ringer: true, epost: false,
    kort: 'En KI som ringer for dere: påminnelser, bekreftelser og oppfølging av tilbud og forespørsler. 300 minutter samtaler i måneden.',
  }),
  epost: Object.freeze({
    id: 'epost', navn: 'E-postsvareren', prisKr: 990, minutter: 0, ringer: false, epost: true,
    kort: 'En KI som skriver svar på e-postene dere får, ut fra det dere har fortalt om bedriften. Dere ser over og sender.',
  }),
  begge: Object.freeze({
    id: 'begge', navn: 'Begge', prisKr: 1990, minutter: 300, ringer: true, epost: true,
    kort: 'Ringeren og E-postsvareren sammen, satt opp for samme bedrift.',
  }),
});
export const PAKKE_IDER = Object.freeze(Object.keys(PAKKER));
export const PRIS_ID = /^price_[A-Za-z0-9]{8,64}$/;

export function pakke(id) {
  return (typeof id === 'string' && PAKKER[id]) || null;
}

export function harRinger(id) {
  return pakke(id)?.ringer === true;
}

export function harEpost(id) {
  return pakke(id)?.epost === true;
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
