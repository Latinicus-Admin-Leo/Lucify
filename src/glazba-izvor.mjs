/**
 * Odakle zbirka dolazi.
 *
 * Lucify živi na tri mjesta i zbirka mu na svako stiže drukčije. Na
 * `npm run dev` i u namjenskoj aplikaciji iza njega stoji poslužitelj, pa
 * snimka dolazi s adrese `/glazba/`, kao i dosad. Na objavljenoj stranici
 * poslužitelja nema, pa snimka dolazi iz **samoga uređaja**, iz IndexedDB, gdje
 * ju je ostavio uvoz.
 *
 * Ta se razlika drži ovdje, na jednome mjestu, a ne po sviraču i prikazu.
 * Svirač pita „koja je adresa ove pjesme”, dobije nisku i s njome radi isto što
 * je radio i prije; je li to putanja na poslužitelju ili `blob:` iz baze, njega
 * se ne tiče.
 */

export const KORIJEN = import.meta.env.BASE_URL || "/";

/**
 * Gdje god ima poslužitelja koji zna preuzeti pjesmu, ima i poslužitelja koji
 * je zna poslužiti; gdje ga nema, nema ni jednoga ni drugoga. Zato je ovo ista
 * provjera kao `PREUZIMAC` u `Glazba.jsx`, samo okrenuta, i zato je ondje
 * izvedena odavde, a ne napisana drugi put.
 */
export const NA_UREDAJU = !(import.meta.env.DEV || import.meta.env.MODE === "namjenska");

/**
 * Lucify kao aplikacija za Android (`npm run build:android`). Zbirka mu stoji na
 * uređaju, isto kao objavljenoj stranici, pa je `NA_UREDAJU` i ovdje istina.
 * Razlika je jedna, ali velika: uza nj stoje yt-dlp i ffmpeg, pa pjesmu preuzme
 * sam, bez poslužitelja i bez računala.
 */
export const ANDROID = import.meta.env.MODE === "android";

/**
 * Spremište se uvozi tek kad zatreba, i samo ondje gdje se doista koristi.
 * Uvjet je doslovna vrijednost u buildu, pa u namjenskoj aplikaciji cijela ova
 * grana, a s njom i `glazba-spremiste.mjs`, ispadne iz izlaza.
 */
/** @type {Promise<typeof import("./glazba-spremiste.mjs")> | null} */
let ucitano = null;
function spremiste() {
  if (!ucitano) ucitano = import("./glazba-spremiste.mjs");
  return ucitano;
}

/**
 * Mapa s pjesmama, samo na Androidu. Uvozi se jednom, pri otvaranju zbirke, i
 * ostaje ovdje, da adresa omota stigne bez čekanja.
 *
 * @type {typeof import("./glazba-mapa-android.mjs") | null}
 */
let mapa = null;
async function otvoriMapu() {
  if (!ANDROID) return null;
  if (!mapa) mapa = await import("./glazba-mapa-android.mjs");
  await mapa.ucitaj();
  return mapa;
}

/* ---------- snimke ---------- */

/**
 * Adresa s koje se pjesma pušta.
 *
 * Na uređaju se za svako puštanje stvara nova `blob:` adresa, jer stara vrijedi
 * dok se ne poništi, a poništava je svirač čim prijeđe na sljedeću: držati sto
 * pedeset otvorenih značilo bi držati i sto pedeset snimaka.
 *
 * @param {any} p
 * @returns {Promise<string>}
 */
export async function zvukAdresa(p) {
  if (!p) return "";
  if (!NA_UREDAJU) return KORIJEN + "glazba/" + p.datoteka;
  if (ANDROID && mapa && mapa.nadi(p.id)) return mapa.zvuk(p.id);
  const { zvukZa } = await spremiste();
  const snimka = await zvukZa(p.id);
  return snimka ? URL.createObjectURL(snimka) : "";
}

/** Poništi adresu s koje se više ne svira. @param {string} adresa */
export function pustiAdresu(adresa) {
  if (adresa && adresa.slice(0, 5) === "blob:") {
    try {
      URL.revokeObjectURL(adresa);
    } catch {
      /* već je otišla */
    }
  }
}

/* ---------- omoti ---------- */

/**
 * Omoti s uređaja otvaraju se jedan po jedan, kad ih prikaz zatraži. Mali,
 * smanjeni za redak popisa, ostaju otvoreni; velikih se drži tek nekoliko, jer
 * je svaki raspakiran tri i pol megabajta.
 *
 * @type {Map<string, string>}
 */
const mali = new Map();
/** @type {Map<string, string>} */
const veliki = new Map();
const NAJVISE_VELIKIH = 8;
/** Mjera maloga omota, u točkama: za sličicu od 40 do 48 točaka na gustom zaslonu. */
const MJERA_MALOGA = 144;
/** @type {Map<string, Promise<string>>} */
const uDohvatu = new Map();

/** Poslije novoga uvoza stare adrese više ne vrijede. */
export function zatvoriOmote() {
  for (const a of [...mali.values(), ...veliki.values()]) pustiAdresu(a);
  mali.clear();
  veliki.clear();
  uDohvatu.clear();
}

/**
 * Adresa omota ako je već poznata, bez čekanja; inače prazno, pa je dohvati
 * `dohvatiOmot`. Gdje ima poslužitelja, poznata je uvijek.
 *
 * @param {string} [ime] ime kakvo stoji u popisu, `omoti/ETxmCCsMoD0.jpg`
 * @param {boolean} [velik]
 */
export function omotAdresa(ime, velik = false) {
  if (!ime) return "";
  if (!NA_UREDAJU) return KORIJEN + "glazba/" + ime;
  if (ANDROID && mapa && ime.startsWith("mapa/")) return mapa.omot(ime, velik);
  return (velik ? veliki : mali).get(ime) || "";
}

/** Slika smanjena i izrezana u kvadrat, kakva stoji u popisu. @param {Blob} slika @returns {Promise<Blob>} */
async function smanji(slika) {
  const b = await createImageBitmap(slika);
  const s = Math.min(b.width, b.height);
  const c = Math.min(MJERA_MALOGA, s);
  const platno = document.createElement("canvas");
  platno.width = c;
  platno.height = c;
  const k = /** @type {CanvasRenderingContext2D} */ (platno.getContext("2d"));
  k.imageSmoothingQuality = "high";
  k.drawImage(b, (b.width - s) / 2, (b.height - s) / 2, s, s, 0, 0, c, c);
  b.close();
  return new Promise((vrati) => platno.toBlob((x) => vrati(x || slika), "image/jpeg", 0.84));
}

/** @param {string} ime @param {boolean} velik */
async function otvoriOmot(ime, velik) {
  const { omotZa } = await spremiste();
  const slika = await omotZa(ime);
  if (!slika) return "";
  return URL.createObjectURL(velik ? slika : await smanji(slika).catch(() => slika));
}

/** @param {string} ime @param {boolean} [velik] @returns {Promise<string>} */
export function dohvatiOmot(ime, velik = false) {
  const odmah = omotAdresa(ime, velik);
  if (odmah || !ime) return Promise.resolve(odmah);
  const kljuc = (velik ? "v:" : "m:") + ime;
  const vec = uDohvatu.get(kljuc);
  if (vec) return vec;
  /** @type {Promise<string>} */
  const posao = otvoriOmot(ime, velik)
    .catch(() => "")
    .then((a) => {
      /* Dok se slika otvarala, uvoz je mogao zatvoriti sve stare. */
      if (uDohvatu.get(kljuc) !== posao) {
        pustiAdresu(a);
        return "";
      }
      uDohvatu.delete(kljuc);
      if (!a) return "";
      (velik ? veliki : mali).set(ime, a);
      if (veliki.size > NAJVISE_VELIKIH) {
        const [najstariji, stara] = [...veliki][0];
        veliki.delete(najstariji);
        pustiAdresu(stara);
      }
      return a;
    });
  uDohvatu.set(kljuc, posao);
  return posao;
}

/* ---------- uklanjanje ---------- */

/**
 * Pjesma van iz zbirke, skroz: snimka s diska ili iz uređaja, a ne samo iz
 * pogleda. Gdje ima poslužitelja, briše on; gdje ga nema, briše se iz baze.
 *
 * @param {string} id
 * @returns {Promise<void>} pukne s porukom koja se smije pokazati
 */
export async function ukloniPjesmu(id) {
  if (NA_UREDAJU) {
    if (ANDROID && mapa) await mapa.ukloni(id);
    const { ukloni } = await spremiste();
    await ukloni(id);
    return;
  }
  let odgovor;
  try {
    odgovor = await fetch(KORIJEN + "preuzmi/ukloni?id=" + encodeURIComponent(id), { method: "POST" });
  } catch {
    throw new Error("Ne mogu doći do Lucifyjeva poslužitelja.");
  }
  if (!odgovor.ok) {
    const tijelo = await odgovor.json().catch(() => null);
    throw new Error((tijelo && tijelo.greska && tijelo.greska.poruka) || "Pjesma se nije dala ukloniti.");
  }
}

/* ---------- popis ---------- */

/**
 * Popis sveden na ono što je doista na uređaju.
 *
 * Na iPhoneu se mapa ne bira odjednom nego datoteka po datoteka, pa uvoz zna
 * ostati nedovršen. Pjesma koje nema ne smije stajati u popisu: pritisnula bi
 * se i ne bi se dogodilo ništa. Zato ispadaju i one, i njihova mjesta na
 * policama, a polica koja time ostane prazna ispada cijela.
 *
 * @param {any} popis
 */
export async function samoDostupno(popis) {
  if (!NA_UREDAJU || !popis) return popis;
  const { oznakeSnimaka } = await spremiste();
  const ima = await oznakeSnimaka();
  const pjesme = (popis.pjesme || []).filter((/** @type {any} */ p) => ima.has(p.id));
  const police = (popis.police || [])
    .map((/** @type {any} */ p) => ({
      ...p,
      pjesme: (p.pjesme || []).filter((/** @type {string} */ id) => ima.has(id)),
    }))
    .filter((/** @type {any} */ p) => p.pjesme.length);
  return { ...popis, pjesme, police };
}

/** Zbirka iz baze: uvezeno datotekom i preuzeto na samom uređaju. */
async function zbirkaBaze() {
  const { dajPopis } = await spremiste();
  const popis = await dajPopis();
  return popis ? await samoDostupno(popis) : { pjesme: [], police: [] };
}

/**
 * Cijela zbirka ovoga uređaja, spremna za prikaz. Ondje gdje ima poslužitelja
 * vraća `null`, jer je popis tada obična datoteka koju Lucify dohvati sam.
 *
 * Na Androidu su izvora dva: mapa u koju se pjesme povlače s računala, i baza.
 * Ista pjesma na oba mjesta broji se jednom, i vrijedi ona iz mape.
 *
 * @returns {Promise<any>}
 */
export async function zbirkaUredaja() {
  if (!NA_UREDAJU) return null;
  const [m, izBaze] = await Promise.all([otvoriMapu(), zbirkaBaze()]);
  const izMape = m ? m.dajPjesme() : [];
  if (!m || !izMape.length) return izBaze;
  const { police } = await import("./glazba-naslovi.mjs");
  const pjesme = [...izMape, ...izBaze.pjesme.filter((/** @type {any} */ p) => !m.nadi(p.id))];
  const popisi = m.dajPopise();
  return {
    ...izBaze,
    pjesme,
    police: police(pjesme),
    ...(popisi && Array.isArray(popisi.liste) ? { popisi } : {}),
  };
}

/**
 * Javi kad se u mapi nešto promijeni. Kad je pregledana do kraja, iz baze se
 * makne ono što u mapi već stoji: ista snimka dvaput samo zauzima mjesto.
 *
 * @param {() => void} naPromjenu @param {() => string} svira oznaka pjesme koja je u sviraču
 * @returns {() => void} odjava
 */
export function pratiMapu(naPromjenu, svira) {
  if (!ANDROID) return () => {};
  let odjava = () => {};
  let ziv = true;
  otvoriMapu().then((m) => {
    if (!ziv || !m) return;
    odjava = m.prati(async (gotovo) => {
      if (gotovo) {
        const { makniDvojnike } = await spremiste();
        const velicine = new Map(m.dajPjesme().map((p) => [String(p.id), Number(p.velicina) || 0]));
        velicine.delete(svira());
        await makniDvojnike(velicine).catch(() => {});
      }
      naPromjenu();
    });
  });
  return () => {
    ziv = false;
    odjava();
  };
}
