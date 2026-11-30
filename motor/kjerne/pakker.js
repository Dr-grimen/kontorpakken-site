// De tre pakkene. Prisene er månedspris i kroner uten mva. (Indokalo AS er ikke mva-registrert).
export const PAKKER = Object.freeze({
  liten: Object.freeze({ id: 'liten', navn: 'Liten', prisKr: 690, minutter: 100, samtidige: 2 }),
  middels: Object.freeze({ id: 'middels', navn: 'Middels', prisKr: 1190, minutter: 300, samtidige: 2 }),
  stor: Object.freeze({ id: 'stor', navn: 'Stor', prisKr: 1990, minutter: 600, samtidige: 4 }),
});
export const PAKKE_IDER = Object.freeze(Object.keys(PAKKER));
export const PRIS_ID = /^price_[A-Za-z0-9]{8,64}$/;

export function pakke(id) {
  return (typeof id === 'string' && PAKKER[id]) || null;
}

// Stripe-pris-id-en for pakken, fra wrangler.toml (STRIPE_PRIS_LITEN osv.). Tom når den ikke er satt.
export function stripePrisId(env, id) {
  if (!pakke(id)) return '';
  const v = env?.[`STRIPE_PRIS_${id.toUpperCase()}`];
  return typeof v === 'string' && PRIS_ID.test(v.trim()) ? v.trim() : '';
}

export function pakkeFraPris(env, prisId) {
  for (const id of PAKKE_IDER) if (stripePrisId(env, id) && stripePrisId(env, id) === prisId) return id;
  return '';
}
