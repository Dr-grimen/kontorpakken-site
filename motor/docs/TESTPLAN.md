# Testplan: slik skrur Sondre på alt og tester (skrive 1.12.2026)

Alt er bygd og lagt ut. Ingenting ringer eller sender før stega under er gjort, i denne rekkjefølgja.

## 0. Det som framleis manglar (eitt av dei krev innlogging, eitt krev tillating)
1. **Nye Kontorpakken-sider:** logg inn på legacy.domene.no i Chrome-fana, så lastar Claude opp dei nye sidene (index, vilkår, personvern, oppsett, takk, .htaccess). Dei ligg klare i `~/qat20/.dev/opplasting/`.
2. **E-postsvareren sin innboks:** i same cPanel-økt: Zone Editor -> legg til MX for `svar.dataindokalo.site`: prioritet 10 `inbound1.sendinblue.com`, prioritet 20 `inbound2.sendinblue.com`. Og hos Brevo (dashbordet, innlogga): Transactional -> Settings -> Inbound parsing / Webhooks -> ny inbound-webhook for domenet `svar.dataindokalo.site` med adressa Claude gir (ho inneheld ein nøkkel, difor ikkje i chat).
3. **Nummer til Erik:** `node verktoy/oppsett-nummer.mjs` (ca. 1 USD/mnd). Vart stoppa av tillatingsmodusen tre gonger: skriv `/permissions` i meldingsfeltet, vel modusen der du får spørsmål, og trykk «Tillat».
4. **Stripe-namn:** betalingssida viser «Qat20» som seljar. Endrast i Stripe-dashbordet: Settings -> Business -> Public details -> «Indokalo AS».

## 1. Skru på
- `UTRINGING_PA = "ja"` i `motor/wrangler.toml`, så `node verktoy/rull-ut.mjs`. Då kan Erik og kundane sine Ringarar ringe.

## 2. Test 1: Erik ringer deg (5 min)
- Opne https://kontorpakken-motor.pages.dev/oversyn, logg inn med passordet du valde.
- «Erik ringer ut»: legg inn ditt eige nummer og eit firmanamn, trykk Ring. Erik ringer frå det nye nummeret.
- Sei at du vil ha e-post med lenke, og gi ei adresse. Etter samtalen: rada får utfallet, og knappen «Send e-post med lenke» sender pitch-e-posten.
- Ikkje nøgd med det Erik seier? Manuset ligg i `kjerne/utringing.js` (byggSalsGrunntekst). Endre, køyr `node verktoy/oppsett-elevenlabs.mjs`, ferdig.

## 3. Test 2: ei heil bestilling (10 min)
- Gå til dataindokalo.site, trykk «Bestill Begge», betal med kort (du kan refundere i Stripe etterpå).
- Du får velkomst-e-post + kvittering. Fyll ut oppsett-skjemaet frå lenka.
- I oversynet: kunden står som «Oppsett mottatt». Skriv instruks, vel «Klar (aktiv)», Lagre. Då blir Ringeren til kunden laga hos ElevenLabs, og kunden får klar-e-posten med E-postsvarar-adressa.
- «Ringeren for kundene»: vel kunden, legg inn ditt nummer og «minne om befaring torsdag kl 10», Ring. Kunden (du) får e-post med utfallet etterpå.
- Vidaresend ein e-post til svar-…-adressa frå klar-e-posten. Innan eit par minutt kjem eit utkast til svar til adressa du gav i oppsettet. (Krev steg 0.2.)

## 4. Test 3: qat20
- qat20.com: ny framside. Bestilling går som før via «Kom i gang».

## Kostnad når alt er på
- Telnyx-nummer ca. 1 USD/mnd + ca. 0,3–0,9 kr/min utgåande. ElevenLabs-minutt på kontoen sin plan. Brevo og Cloudflare: gratisnivå.
