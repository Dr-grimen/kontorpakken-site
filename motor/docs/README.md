# Kontorpakken-motoren

Motoren bak dataindokalo.site. Egen tjeneste, uavhengig av qat20.com. Skrevet 30. november 2026, pakkene byttet 1. desember 2026.

Kontorpakken selger KI-ansatte: **Ringeren** (en KI som ringer for bedriften, 1 490 kr/mnd), **E-postsvareren** (utkast til svar på e-poster bedriften videresender, 990 kr/mnd) og **Begge** (1 990 kr/mnd). Telefonsvarer (KI som tar telefonen når det ringer) er qat20.com sitt produkt, og nettsiden lenker dit.

## Ringeren for kundene

Når Sondre setter en kunde med Ringeren til «Klar», lages kundens egen agent hos ElevenLabs (`kjerne/ringer.js byggRingerAgent`, bygd fra oppsettet: om, åpningstider, annet). Sondre legger personene kunden vil ha ringt i lista «Ringeren for kundene» i oversynet (kunde, telefon, navn, hva den skal si) og trykker «Ring». Samtalen går ut fra Kontorpakkens nummer. Agenten sender utfallet med verktøyet `kontorpakken_ringer_resultat` -> `/api/kall/ringer-resultat`, og kunden får e-post med utfallet (`ringingUtfallEpost`) til adressen i oppsettet (beskjedTil). Samme hovedbryter `UTRINGING_PA`.

## E-postsvareren

Når en kunde med E-postsvareren blir «Klar», får den adressen `svar-<kode>@svar.dataindokalo.site` (står i klar-e-posten). Kunden videresender e-poster dit. Brevo tar imot (MX for svar.dataindokalo.site -> inbound1/inbound2.sendinblue.com) og kaller `POST /api/kall/epost-inn?n=<KALL_NOKKEL>`. Motoren lager et utkast med Cloudflare Workers AI (`kjerne/epostsvar.js`, modell llama-3.3-70b) ut fra oppsettet og sender utkastet til kunden (`utkastEpost`). Avsenderen får aldri noe fra oss. Oppsett: `node verktoy/oppsett-epost-inn.mjs` (Brevo-nøkkelen vår har ikke lov til webhooks: gjøres i Brevo-dashbordet) og MX-postene i cPanel Zone Editor.

## Hva den gjør

| Steg | Hva skjer | Hvor |
|---|---|---|
| Bestilling | «Bestill»-knappen på dataindokalo.site går til `/bestill/<pakke>` (.htaccess) -> `GET /api/bestill?pakke=…` -> Stripe sin betalingsside (abonnement, kort) | `functions/api/bestill.js`, `kjerne/stripe.js` |
| Betalt | Stripe sender `checkout.session.completed` til `/api/stripe/webhook`. Motoren lager kunden, sender velkomst-e-post med lenke til oppsettskjemaet, og varsler Sondre (VARSEL_EPOST) | `kjerne/stripe.js behandleHending` |
| Oppsett | Kunden fyller ut dataindokalo.site/oppsett.html?kode=… -> `POST /api/oppsett`. Kunden får «oppsettet er mottatt», Sondre får alt på e-post og i oversynet | `functions/api/oppsett.js` |
| Klar | Sondre skriver instruksen (hvordan KI-ansatten brukes) og setter status «Klar (aktiv)» i oversynet -> kunden får «klar»-e-posten. For Ringeren også nummeret den ringer fra | `functions/api/oversyn/kunde/[id].js` |
| Hver måned | `invoice.paid` -> kvittering på e-post med lenke til fakturaen (PDF) hos Stripe. `invoice.payment_failed` -> e-post til kunden og Sondre. `customer.subscription.deleted` -> «avsluttet»-e-post | `kjerne/stripe.js` |
| Erik ringer ut | Sondre legger bedrifter i lista og trykker «Ring». Bak bryteren `UTRINGING_PA` (standard «nei») | `kjerne/utringing.js`, `functions/api/oversyn/utringing*` |
| E-post | Alt går gjennom `sendEpost` -> tabellen `utboks` -> Brevo. Feil vises i oversynet og kan sendes på nytt | `kjerne/epost.js` |

Oversynet: `https://kontorpakken-motor.pages.dev/oversyn.html` (passord, 12 timers økt).

## Brytere i wrangler.toml

- `UTRINGING_PA` «nei»/«ja»: om Erik får ringe. Ingen samtale går ut mens den er «nei».
- `EPOST_SEND_DISABLED` «nei» = sending på. «ja» = alt blir liggende i utboksen.
- `EPOST_FRA` må være en avsender Brevo har godkjent (ellers blir alt «feil» i utboksen).
- `VARSEL_EPOST`: Sondre sin adresse for beskjed om nye kunder og oppsett.
- `ELEVENLABS_UTRINGING_NUMMER_ID`: nummeret Erik ringer fra (phnum_… hos ElevenLabs). Tomt = kan ikke ringe.

## Verktøy (kjøres fra `motor/`)

- `node verktoy/oppsett-env.mjs` lager `motor/.env` (nøkler fra qat20/.env + nye tilfeldige). Aldri i git.
- `node verktoy/oppsett-stripe.mjs` lager produktene/prisene og webhooken i Stripe, skriver pris-id-ene i wrangler.toml og webhook-hemmeligheten i .env.
- `node verktoy/oppsett-elevenlabs.mjs` lager hemmeligheten, verktøyene (Erik sitt og Ringerens) og agenten «Kontorpakken – Erik», skriver id-ene i wrangler.toml.
- `node verktoy/oppsett-epost-inn.mjs` registrerer Brevo-inbound-webhooken for E-postsvareren (krever en Brevo-nøkkel med webhook-rettighet, ellers dashbordet).
- `node verktoy/oppsett-nummer.mjs [--bare-sjekk]` kjøper et norsk nummer til Erik hos Telnyx på en egen SIP-tilkobling («kontorpakken-erik», taleprofil bare Norge, dagstak 5 USD) og importerer det hos ElevenLabs. Ca. 1 USD/mnd + 1 USD engang. Skriver ELEVENLABS_UTRINGING_NUMMER_ID.
- `node verktoy/stripe-namn.mjs` prøver å sette selgernavnet til «Indokalo AS» (Stripe nekter via API på egen konto: må gjøres i Stripe-dashbordet, Settings -> Business -> Public details).
- `node verktoy/passord.mjs` lar Sondre velge passord til oversynet i en dialogboks (hashen i .env).
- `node verktoy/rull-ut.mjs` legger ut: D1, skjema, migrasjoner, hemmeligheter, Pages. Trenger CLOUDFLARE_* fra ~/bob/.env.
- `node verktoy/status.mjs` viser status uten å skrive ut nøkler.
- `node --test testar/*.test.js` kjører testene (falsk fetch, SQLite i minnet).

## Det som gjenstår / må gjøres av Sondre

1. Legge ut motoren (rull-ut.mjs) og velge passord (passord.mjs). Deretter: sjekk at `/bestill/liten` på nettsiden åpner Stripe.
2. Avsender hos Brevo: `hei@dataindokalo.site` må godkjennes (domeneverifisering med DNS hos domene.no, eller enkeltavsender med en e-postkonto på cPanel). Før det blir alle e-poster «feil» i utboksen.
3. ~~Videresending hei@dataindokalo.site -> Gmail~~ laget 30.11.2026 (domene.no «Epost videresending»).
4. Navnet på Stripe-kontoen vises som «Qat20» på betalingssiden. Vil Sondre ha «Indokalo AS», endres det i Stripe-innstillingene (gjelder begge tjenester).
5. Et eget nummer til Erik (Telnyx, importeres hos ElevenLabs) -> `ELEVENLABS_UTRINGING_NUMMER_ID`.
6. Selve KI-ansatten per kunde (agent hos ElevenLabs for Ringeren, e-post-/dokumentagent for Kontoragenten) lages i dag av Sondre/Claude ut fra oppsettet i oversynet. Automatisk oppsett er neste steg.
