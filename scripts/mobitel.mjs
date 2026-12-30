/**
 * Pjesme za mobitel: u mapu `Za mobitel` složi **točno ono što mobitel još
 * nema**, pa se sve iz nje samo povuče.
 *
 * Što mobitel ima, ne pamti se nego pita njega samoga (`electron/mobitel.mjs`),
 * po imenima datoteka: zapis se raziđe čim se na mobitelu nešto obriše ili se
 * kopiranje prekine na pola, a mapa na mobitelu ne laže.
 *
 * Svaka snimka nosi sve o sebi: naslov, izvođača i omot, a u oznaci `LUCIFY`
 * cijeli svoj redak iz popisa. Zato je svejedno povuče li se jedna ili sve, i
 * uz njih ne mora ići nikakav popis.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { putovi } from "./glazba-zbirka.mjs";
import { argumentiOznake, imeZaDatoteku } from "./izvezi.mjs";
import { nadiFfmpeg, pokreni } from "./preuzimac-alati.mjs";

/** Koliko se snimaka slaže odjednom. Posao je prepisivanje, pa ga ograničava disk. */
const ODJEDNOM = 4;

/** Ime po kojemu se uspoređuje: Windows zna sakriti nastavak, a slovo s kvačicom se da zapisati dvojako. */
export const istoIme = (/** @type {string} */ ime) =>
  ime
    .normalize("NFC")
    .toLowerCase()
    .replace(/\.uklonjeno$/, "")
    .replace(/\.(mp3|json)$/, "");

/**
 * Ime datoteke za svaku pjesmu. Dvije s istim naslovom dobiju i oznaku, a ne
 * redni broj: broj bi se promijenio čim dođe treća, pa bi mobitel pod istim
 * imenom imao drugu pjesmu.
 *
 * @param {any[]} pjesme
 * @returns {Map<string, string>} oznaka → ime
 */
export function imena(pjesme) {
  const osnova = (/** @type {any} */ p) =>
    imeZaDatoteku([p.izvodac, p.naslov].filter(Boolean).join(" - ")) || p.id;
  /** @type {Map<string, number>} */
  const koliko = new Map();
  for (const p of pjesme) {
    const o = istoIme(osnova(p));
    koliko.set(o, (koliko.get(o) || 0) + 1);
  }
  return new Map(
    pjesme.map((p) => {
      const o = osnova(p);
      return [p.id, (koliko.get(istoIme(o)) || 0) > 1 ? o + " [" + p.id + "].mp3" : o + ".mp3"];
    }),
  );
}

/** Zapis uz zbirku: što je složeno i koji popisi idu na mobitel. @param {string} korijen */
const zapisPut = (korijen) => join(korijen, ".lucify-mobitel.json");

/** @param {string} korijen @returns {{ slozeno?: Record<string, string>, popisi?: string[] | null }} */
function procitajZapis(korijen) {
  try {
    return JSON.parse(readFileSync(zapisPut(korijen), "utf8")) || {};
  } catch {
    return {};
  }
}

/** @param {string} korijen @param {{ slozeno?: Record<string, string>, popisi?: string[] | null }} novo */
function zapisi(korijen, novo) {
  writeFileSync(zapisPut(korijen), JSON.stringify({ ...procitajZapis(korijen), ...novo }, null, 1) + "\n", "utf8");
}

/** Popisi koji idu na mobitel, po oznaci; `null` je cijela zbirka. @param {string} korijen */
export function odabraniPopisi(korijen) {
  const p = procitajZapis(korijen).popisi;
  return Array.isArray(p) && p.length ? p : null;
}

/** @param {string} korijen @param {string[] | null} popisi */
export const odaberiPopise = (korijen, popisi) => zapisi(korijen, { popisi: popisi && popisi.length ? popisi : null });

/**
 * @param {object} o
 * @param {string} o.korijen mapa u kojoj stoji `Glazba/Zvuk`
 * @param {string} o.kamo mapa `Za mobitel`
 * @param {Iterable<string>} o.naMobitelu imena datoteka koje mobitel već ima
 * @param {{ liste?: any[], jezici?: Record<string, string>, poredak?: string[] } | null} o.stanje vlastiti popisi i premještene pjesme
 * @param {(n: { gotovo: number, ukupno: number }) => void} [o.naNapredak]
 * @returns {Promise<{ novih: number, ukupno: number, popisi: boolean, greske: string[] }>}
 */
export async function pripremi({ korijen, kamo, naMobitelu, stanje, naNapredak }) {
  const { zbirka, popisPut } = putovi(korijen);
  const jezici = (stanje && stanje.jezici) || {};
  const odabrani = odabraniPopisi(korijen);
  /* Popisi idu redom kojim stoje u zbirci, a ne kojim su nastali. */
  const poredak = (stanje && stanje.poredak) || [];
  const mjesto = (/** @type {string} */ id) => (poredak.includes(id) ? poredak.indexOf(id) : poredak.length);
  const uzeti = ((stanje && stanje.liste) || [])
    .filter((l) => !odabrani || odabrani.includes(l.id))
    .sort((a, b) => mjesto(a.id) - mjesto(b.id));
  const samo = odabrani ? new Set(uzeti.flatMap((l) => l.pjesme)) : null;
  /* Zvukovi igre ne idu: to su pucnji od jedne sekunde, a ne glazba. */
  const pjesme = JSON.parse(readFileSync(popisPut, "utf8"))
    .pjesme.map((/** @type {any} */ p) => ({ ...p, jezik: jezici[p.id] || p.jezik }))
    .filter((/** @type {any} */ p) => !samo || samo.has(p.id))
    .filter((/** @type {any} */ p) => p.jezik !== "bfl" && existsSync(join(zbirka, p.datoteka)));

  const ima = new Set([...naMobitelu].map(istoIme));
  const poId = imena(pjesme);
  const trebaju = pjesme.filter((/** @type {any} */ p) => !ima.has(istoIme(/** @type {string} */ (poId.get(p.id)))));

  /* Popisi idu samo kad su drukčiji od onih koji su već ondje. Sažetak stoji u
     imenu, pa se i to vidi iz same mape na mobitelu. */
  const ids = new Set(pjesme.map((/** @type {any} */ p) => p.id));
  const liste = uzeti
    .map((l) => ({ id: l.id, naslov: l.naslov, pjesme: l.pjesme.filter((/** @type {string} */ id) => ids.has(id)) }))
    .filter((l) => l.pjesme.length);
  const sazetak = createHash("sha1").update(JSON.stringify(liste)).digest("hex").slice(0, 8);
  const popisIme = "Popisi " + sazetak + ".json";
  const saPopisima = liste.length > 0 && !ima.has(istoIme(popisIme));

  mkdirSync(kamo, { recursive: true });
  const alat = trebaju.length ? await nadiFfmpeg(korijen) : null;
  if (trebaju.length && !alat) throw new Error("ffmpeg se ne nalazi, a bez njega se oznake ne mogu upisati.");

  /* Ono što je mobitel u međuvremenu dobio odlazi, da u mapi ostane samo novo.
     Diraju se samo datoteke koje je složio ovaj posao, po zapisu o njima. */
  const zapis = procitajZapis(korijen).slozeno || {};
  /* Otisak kaže je li već složena snimka i dalje ona prava. */
  const otisak = (/** @type {any} */ p) => createHash("sha1").update(JSON.stringify(p)).digest("hex").slice(0, 12);
  const zeljeno = new Map(trebaju.map((/** @type {any} */ p) => [poId.get(p.id), otisak(p)]));
  /** @type {Record<string, string>} */
  const slozeno = {};
  const tu = new Set(readdirSync(kamo));
  for (const [ime, o] of Object.entries(zapis)) {
    if (!tu.has(ime)) continue;
    if (zeljeno.get(ime) === o) slozeno[ime] = o;
    else rmSync(join(kamo, ime), { force: true });
  }
  const spremiZapis = () => zapisi(korijen, { slozeno });

  if (saPopisima) {
    writeFileSync(join(kamo, popisIme), JSON.stringify({ vrijeme: Date.now(), liste }), "utf8");
    slozeno[popisIme] = "popisi";
  }
  spremiZapis();

  const red = trebaju.filter((/** @type {any} */ p) => !slozeno[/** @type {string} */ (poId.get(p.id))]);
  const ukupno = red.length;
  /** @type {string[]} */
  const greske = [];
  let gotovo = 0;
  const radi = async (/** @type {number} */ broj) => {
    for (let p = red.shift(); p; p = red.shift()) {
      const ime = /** @type {string} */ (poId.get(p.id));
      const omot = p.omot ? join(zbirka, p.omot) : "";
      const privremena = join(kamo, ".slaze-se-" + broj + ".mp3");
      const { datoteka: _d, omot: _o, ispravljeno: _i, ...redak } = p;
      const oznaka = JSON.stringify({ ...redak, izvezeno: Date.now() });
      try {
        const args = argumentiOznake({
          ulaz: join(zbirka, p.datoteka),
          omot: omot && existsSync(omot) ? omot : "",
          p,
          izlaz: privremena,
        });
        args.splice(-1, 0, "-metadata", "LUCIFY=" + oznaka);
        await pokreni({ cmd: /** @type {any} */ (alat).cmd, args: [.../** @type {any} */ (alat).args, ...args] });
        /* Pod pravim imenom stoji samo cijela snimka: prekinuta ostane skrivena. */
        renameSync(privremena, join(kamo, ime));
        slozeno[ime] = otisak(p);
      } catch (e) {
        rmSync(privremena, { force: true });
        greske.push(ime + ": " + (e && /** @type {any} */ (e).message ? /** @type {any} */ (e).message : String(e)));
      }
      gotovo += 1;
      if (naNapredak) naNapredak({ gotovo, ukupno });
    }
  };
  await Promise.all(Array.from({ length: ODJEDNOM }, (_, i) => radi(i)));
  spremiZapis();
  return { novih: trebaju.length - greske.length, ukupno: pjesme.length, popisi: saPopisima, greske };
}
