// En liten D1-etterligning over Node sin innebygde SQLite (node:sqlite). Brukes av tester og av den lokale
// utviklingsserveren, så koden vår kjører mot ekte SQL uten Cloudflare og uten avhengigheter.
// Dekker det D1-API-et vi bruker: prepare().bind().first()/all()/run()/raw(), batch() og exec().
// Ved oppstart kjøres skjema.sql og så filene i migrasjonar/ som ikke er kjørt før (samme filer som skyen får).
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MIGRASJONAR = path.join(ROT, 'migrasjonar');
// 0001_kort_navn.sql: fire siffer, så rekkefølgen er den samme sortert som tekst. Navnet havner i SQL i rull-ut.sh.
export const MIGRASJON_NAVN = /^\d{4}_[a-z0-9_]+\.sql$/;

function tilBinding(verdi) {
  // D1 kaster på undefined. Vi gjør det samme, så feilen blir fanget i test og ikke først i skyen.
  if (verdi === undefined) throw new TypeError('D1_TYPE_ERROR: undefined kan ikke bindes til en SQL-setning');
  if (verdi === true) return 1;
  if (verdi === false) return 0;
  // D1 tar ArrayBuffer for BLOB. node:sqlite tar også Uint8Array; en annen visning blir kopiert til Uint8Array.
  if (ArrayBuffer.isView(verdi) && !(verdi instanceof Uint8Array)) return new Uint8Array(verdi.buffer, verdi.byteOffset, verdi.byteLength);
  return verdi;
}

const GIR_RADER = /^\s*(select|with|pragma)\b|\breturning\b/i;

function lagSetning(db, sql, bindinger) {
  return {
    bind(...verdier) {
      return lagSetning(db, sql, verdier.map(tilBinding));
    },
    async first(kolonne) {
      const rad = db.prepare(sql).get(...bindinger);
      if (rad === undefined || rad === null) return null;
      const kopi = { ...rad };
      return kolonne === undefined ? kopi : (kopi[kolonne] ?? null);
    },
    async all() {
      const rader = db.prepare(sql).all(...bindinger).map((rad) => ({ ...rad }));
      return { success: true, results: rader, meta: { changes: 0, rows_read: rader.length } };
    },
    async run() {
      if (GIR_RADER.test(sql)) {
        const rader = db.prepare(sql).all(...bindinger).map((rad) => ({ ...rad }));
        return { success: true, results: rader, meta: { changes: rader.length } };
      }
      const info = db.prepare(sql).run(...bindinger);
      return {
        success: true,
        results: [],
        meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) },
      };
    },
    async raw() {
      return db.prepare(sql).all(...bindinger).map((rad) => Object.values(rad));
    },
  };
}

// Filene i migrasjonar/ i rekkefølge. Et filnavn som ikke følger mønsteret, stopper alt (heller det enn å hoppe over).
export function migrasjonsFiler(mappe = MIGRASJONAR) {
  if (!existsSync(mappe)) return [];
  const navn = readdirSync(mappe).filter((n) => n.endsWith('.sql')).sort();
  for (const n of navn) if (!MIGRASJON_NAVN.test(n)) throw new Error(`Ugyldig navn på migrasjon: ${n} (skal være 0001_navn.sql)`);
  return navn;
}

// Kjører filene som mangler i tabellen migrasjon, hver i sin transaksjon sammen med raden som noterer den.
// Feiler en fil, blir ingenting av den lagret, og ingen senere fil kjøres. -> navnene som ble kjørt nå.
export function kjorMigrasjonar(db, { mappe = MIGRASJONAR, naMs = Date.now() } = {}) {
  db.exec('CREATE TABLE IF NOT EXISTS migrasjon (navn TEXT PRIMARY KEY, kjort TEXT NOT NULL)');
  const kjort = new Set(db.prepare('SELECT navn FROM migrasjon').all().map((r) => r.navn));
  const nye = [];
  for (const navn of migrasjonsFiler(mappe)) {
    if (kjort.has(navn)) continue;
    const sql = readFileSync(path.join(mappe, navn), 'utf8');
    db.exec('BEGIN');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO migrasjon (navn, kjort) VALUES (?, ?)').run(navn, new Date(naMs).toISOString());
      db.exec('COMMIT');
    } catch (feil) {
      db.exec('ROLLBACK');
      throw new Error(`Migrasjonen ${navn} feilet: ${feil.message}`);
    }
    nye.push(navn);
  }
  return nye;
}

// fil: ':memory:' (standard) eller en filsti. medSkjema: kjør skjema.sql og migrasjonar/ ved oppstart.
// migrasjonar: false gir bare skjema.sql (brukes til å prøve en database fra før migrasjonene).
export function lagD1(fil = ':memory:', { medSkjema = true, migrasjonar = true } = {}) {
  const db = new DatabaseSync(fil);
  if (medSkjema) db.exec(readFileSync(path.join(ROT, 'skjema.sql'), 'utf8'));
  const kjorte = medSkjema && migrasjonar ? kjorMigrasjonar(db) : [];
  return {
    // Migrasjonene som ble kjørt da databasen ble åpnet (tom liste når alt var kjørt fra før).
    migrasjonar: kjorte,
    kjorMigrasjonar: (valg) => kjorMigrasjonar(db, valg),
    prepare(sql) {
      return lagSetning(db, sql, []);
    },
    // Som i D1: alle setningene i én transaksjon. Feiler én, blir ingen lagret.
    async batch(setninger) {
      db.exec('BEGIN');
      try {
        const svar = [];
        for (const setning of setninger) svar.push(await setning.run());
        db.exec('COMMIT');
        return svar;
      } catch (feil) {
        db.exec('ROLLBACK');
        throw feil;
      }
    },
    async exec(sql) {
      db.exec(sql);
      return { count: 0, duration: 0 };
    },
    lukk() {
      db.close();
    },
  };
}
