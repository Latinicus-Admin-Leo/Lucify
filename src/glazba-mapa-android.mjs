/**
 * Mapa s pjesmama na Androidu: što se s računala povuče u nju, to svira.
 *
 * Par je dodatku `LucifyMapaPlugin.java`, koji mapu čita i pamti što je u njoj.
 * Ovdje se iz njegovih redaka slože pjesme kakve ostatak Lucifyja zna, i adrese
 * s kojih sviraju. Ništa se ne uvozi i ne prepisuje u bazu.
 *
 * Uvozi se samo uz `ANDROID`, iz `glazba-izvor.mjs`.
 */

import { Capacitor, registerPlugin } from "@capacitor/core";

/** @type {any} */
const domaca = registerPlugin("LucifyMapa");

/** Koliko često se mapa pogleda dok je Lucify otvoren, u milisekundama. */
const RAZMAK = 10000;
/** Koliko prvi pogled čeka, da se Lucify najprije nacrta. */
const PRVI_POGLED = 1200;

/** @type {Map<string, any>} */
let poId = new Map();
/** @type {any[]} */
let pjesme = [];
/** @type {any} */
let popisi = null;
let omoti = "";
/** @type {Promise<void> | null} */
let ucitano = null;

/** Put na uređaju kao adresa koju preglednik zna otvoriti. @param {string} put */
const adresa = (put) => Capacitor.convertFileSrc(put.split("/").map(encodeURIComponent).join("/"));

/** @param {any} o */
function primi(o) {
  omoti = o.omoti || omoti;
  popisi = o.popisi || null;
  /* Ista snimka dvaput u mapi (kopirana pod drugim imenom) jedna je pjesma. */
  poId = new Map();
  for (const x of o.pjesme || []) {
    if (!x.id || poId.has(x.id)) continue;
    poId.set(x.id, {
      ...x,
      razdoblje: x.razdoblje || "",
      biljeska: x.biljeska || "",
      yt: x.yt || "",
      izvorniNaslov: x.izvorniNaslov || x.naslov,
      izvodac: x.izvodac || "Nepoznat izvođač",
      omot: x.slika ? "mapa/" + x.slika : "",
    });
  }
  pjesme = [...poId.values()];
}

/** Ono što je mapa imala zadnji put, odmah, bez pregledavanja. */
export function ucitaj() {
  if (!ucitano) {
    ucitano = domaca
      .stanje()
      .then(primi)
      .catch(() => {});
  }
  return /** @type {Promise<void>} */ (ucitano);
}

export const dajPjesme = () => pjesme;

/** Popisi s računala i kad su složeni. @returns {{ vrijeme: number, liste: any[] } | null} */
export const dajPopise = () => popisi;

/** @param {string} id */
export const nadi = (id) => poId.get(id) || null;

/** Po oznaci ili po snimci s YouTubea. @param {string} oznaka */
export const nadiSnimku = (oznaka) =>
  poId.get(oznaka) || pjesme.find((p) => p.yt === oznaka) || null;

/** @param {string} id */
export function zvuk(id) {
  const p = poId.get(id);
  return p ? adresa(p.put) : "";
}

/** @param {string} ime „mapa/<ključ>” @param {boolean} veliki */
export const omot = (ime, veliki) =>
  adresa(omoti + "/" + ime.slice("mapa/".length) + (veliki ? "-v.jpg" : "-m.jpg"));

/** @param {string} id */
export async function ukloni(id) {
  const p = poId.get(id);
  if (!p) return;
  await domaca.ukloni({ put: p.put });
  poId.delete(id);
  pjesme = pjesme.filter((x) => x.id !== id);
}

/**
 * Prati mapu dok je Lucify na zaslonu: odmah, kad god se vrati u prvi plan, i
 * svakih deset sekunda, pa pjesme stižu same dok se s računala još kopira.
 *
 * @param {(gotovo: boolean) => void} naPromjenu `gotovo` kad u mapi više nema nepročitanoga
 * @returns {() => void} odjava
 */
export function prati(naPromjenu) {
  let ziv = true;
  let radi = false;
  const pogledaj = async () => {
    if (!ziv || radi || document.visibilityState === "hidden") return;
    radi = true;
    try {
      await ucitaj();
      let jos = true;
      while (ziv && jos) {
        const o = await domaca.pregledaj();
        jos = !!o.jos;
        if (o.promjena) {
          primi(o);
          if (ziv) naPromjenu(!jos);
        }
      }
    } catch {
      /* Mapa se trenutačno ne da čitati; idući pogled pokuša opet. */
    } finally {
      radi = false;
    }
  };
  const prvi = setTimeout(pogledaj, PRVI_POGLED);
  const sat = setInterval(pogledaj, RAZMAK);
  document.addEventListener("visibilitychange", pogledaj);
  return () => {
    ziv = false;
    clearTimeout(prvi);
    clearInterval(sat);
    document.removeEventListener("visibilitychange", pogledaj);
  };
}
