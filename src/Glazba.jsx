import {
  Suspense,
  lazy,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ChevronDown,
  Clock,
  Disc3,
  Download,
  FolderInput,
  Heart,
  Globe,
  Library,
  ListPlus,
  Link2,
  ListMusic,
  MoreHorizontal,
  PanelRight,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Smartphone,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import * as svirac from "./glazba-svirac.mjs";
import { KORIJEN, mmss, odbroj } from "./glazba-svirac.mjs";
import { ANDROID, NA_UREDAJU, pratiMapu, ukloniPjesmu, zbirkaUredaja } from "./glazba-izvor.mjs";
import { premjestiPolicu, slozi, spojiListe, spojiStanje, stoOdlazi } from "./glazba-liste.mjs";
import { odrediJezike } from "./glazba-mape.mjs";
import { adresaSnimke } from "./glazba-veze.mjs";
import Retci from "./Retci.jsx";
import Slika from "./Slika.jsx";
import Znak from "./Znak.jsx";
import { jezikStanje, pjesama, prevoditelj } from "./jezik.mjs";
import "./glazba.css";

/**
 * Okvir za dodavanje pjesme dolazi tek kad zatreba, i samo ondje gdje iza
 * njega stoji preuzimač: onaj iz `scripts/preuzimac.mjs` na razvojnom
 * poslužitelju i u namjenskoj aplikaciji, koja yt-dlp i ffmpeg nosi uza se, i
 * onaj iz `glazba-preuzimac-android.mjs` u aplikaciji za Android. Na objavljenoj
 * stranici toga nema, ni programa ni mape u koju bi se snimka spremila, pa
 * ondje nema ni tipke.
 */
/* Namjenska aplikacija ima zbirku u mapi koju čovjek bira, a ne uz projekt,
   pa joj savjeti o `npm` naredbama ne znače ništa. */
const NAMJENSKA = import.meta.env.MODE === "namjenska";

/* Razred stoji na korijenu, a ne na samom Lucifyju, i upisuje se odmah, a ne
   iz prikaza: traka mora biti povlačna i dok se zbirka tek otvara, jer se
   inače prozor dotad ne bi dao pomaknuti. */
if (NAMJENSKA && typeof document !== "undefined") {
  document.documentElement.classList.add("uprozoru");
}
/* Ista provjera kao `NA_UREDAJU`, samo okrenuta, i zato izvedena odande a ne
   napisana drugi put: gdje god ima poslužitelja koji zna preuzeti pjesmu, ima i
   poslužitelja koji je zna poslužiti. Iznimka je aplikacija za Android: ondje
   poslužitelja nema, a preuzima se svejedno, jer yt-dlp i ffmpeg nosi sama. */
const PREUZIMAC = !NA_UREDAJU || ANDROID;

/* Namjenska aplikacija za Windows. Sam program ne stoji uz objavljenu stranicu
   na GitHub Pagesu: instalacija je stotinjak megabajta, pa `izdanje/` nije ni u
   gitu. Izdanja zato stoje među GitHub Releases, a odavde vodi samo poveznica.
   Gradi se s `npm run pakiraj`, a objavljuje kao GitHub Release. */
const IZDANJA = "https://github.com/Latinicus-Admin-Leo/Lucify/releases/latest";

/* Uvoz stoji iza te provjere, a ne samo prikaz, jer Vite i `import.meta.env.DEV`
   i `import.meta.env.MODE` u buildu zamijeni doslovnim vrijednostima, pa u
   objavljenom buildu cijela grana i s njom sam `import()` ispadnu van. Tako se
   u `dist/` ne pojavi ni datoteka koja se ondje nikad ne bi otvorila. `any` je
   zato što TypeScript inače prigovara na komponentu koja može biti `null`, a u
   toj se grani nikad ne prikazuje. */
const Dodaj = /** @type {any} */ (
  PREUZIMAC ? lazy(() => import("./GlazbaDodaj.jsx")) : null
);

/* Okvir s poveznicama stoji svugdje, i na objavljenom Lucifyju. Nastao je kad
   ondje zbirke još nije bilo, kao jedini način da popis stigne na mobitel;
   otkad je zbirka ondje, on je i dalje jedini način da se iz nje izađe van, na
   sam YouTube. */
const Poveznice = lazy(() => import("./GlazbaPoveznice.jsx"));

/* Uvoz zbirke s uređaja, obrnuto od preuzimača: stoji **samo** ondje gdje
   poslužitelja nema, jer se ondje zbirka ne dohvaća nego nosi. Uz `npm run dev`
   i u namjenskoj aplikaciji uvoziti nema što, pa i ovaj `import()` ispada iz
   izlaza. */
const Uvoz = /** @type {any} */ (
  NA_UREDAJU ? lazy(() => import("./GlazbaUvoz.jsx")) : null
);

/**
 * Lucify: zbirka snimaka i svirač, u izgledu posuđenom od glazbenih
 * programa. Prije je bila alat unutar školske mape Lucijankice i ondje je imala
 * tipku „Natrag na bilješke”; ovdje je sama sebi stranica, pa te tipke nema.
 *
 * Zbirka dolazi s dvaju mjesta, a odluka o tome stoji u `glazba-izvor.mjs`.
 * Ondje gdje iza Lucifyja stoji poslužitelj, dolazi s adrese `/glazba/`, iz
 * mape `Glazba/Zvuk/`; ondje gdje ga nema, dakle na mobitelu, iz IndexedDB, u
 * koji ju je ostavio uvoz.
 *
 * Ta mapa nije u gitu, jer su snimke tuđe autorsko djelo. Zato se popis
 * **dohvaća**, a ne uvozi: da ga se uvozilo, build bi pao ondje gdje zbirke
 * nema, umjesto da Lucify jednostavno kaže da je prazna.
 */

/* Ključevi nose staro ime namjerno, kao i u Lucijankici: preimenovati ih
   značilo bi izgubiti srca i vlastite popise onima koji ih ondje već imaju. */
const KLJUC_SRCA = "lucijanka.glazba.srca";
const KLJUC_LISTE = "lucijanka.glazba.liste";
/* Popisi koje je Lucify nekad sam složio iz imena mape s koje su pjesme ušle
   (npr. „Auto”). U zbirci stoje samo dvije glavne mape, pa se takvi popisi
   više ne slažu, a stari se pri otvaranju izbace. Popisi koje je čovjek
   složio sam imaju drukčiju oznaku i ostaju. */
const SIJANI_POPIS = "lista-mapa-";
/* Pjesme koje je čovjek premjestio iz jedne glavne mape u drugu. Pamte se po
   uređaju, kao i srca, a pobjeđuju ono što piše u popisu. */
const KLJUC_JEZICI = "lucijanka.glazba.jezici";
/* Vlastita imena triju stalnih polica (srca i dviju glavnih mapa), kad ih je
   čovjek preimenovao. Vlastiti popisi ime nose sami. */
const KLJUC_NAZIVI = "lucijanka.glazba.nazivi";
/* Redoslijed polica u zbirci, kad ih je čovjek sam složio povlačenjem. Prazan
   znači zadani red. */
const KLJUC_POREDAK = "lucijanka.glazba.poredak";
/* Širine lijevoga i desnoga stupca. One su stvar zaslona, a ne zbirke, pa ne
   idu u datoteku uz zbirku nego ostaju samo u `localStorage`. */
const KLJUC_SIRINE = "lucijanka.glazba.sirine";
/* Kad su složeni popisi s računala koji su zadnji put stigli kroz mapu. Isti se
   ne spajaju dvaput, da se ono što je na mobitelu maknuto ne vraća samo. */
const KLJUC_POPISI = "lucijanka.glazba.popisiIzMape";

/* Mjere stupaca. Zbirka povučena ispod `USKA_PRAG` skupi se u uski stupac sa
   samim omotima, kao u glazbenim programima; glavni stupac pritom uvijek
   zadrži barem `GLAVNO_NAJMANJE`. */
const LIJEVO = 292;
const DESNO = 328;
const USKA = 72;
const USKA_PRAG = 170;
const LIJEVO_NAJMANJE = 220;
const DESNO_NAJMANJE = 260;
const STUPAC_NAJVISE = 520;
const GLAVNO_NAJMANJE = 420;

/* Dvije glavne mape zbirke. Treća, „Sve pjesme”, ne stoji u zbirci nego samo
   iza gornje tražilice, jer se traži po svemu. */
const HRVATSKE = "hrvatske";
const OSTALE = "ostale";
/* Uz njih još jedna glavna mapa, samo za zvukove igre Blunt Force Lab (`jezik: "bfl"`):
   pucnji i čahure da ne iskaču usred pjesama kad se „Sve ostale” pusti
   nasumce. Stoji u zbirci samo dok u njoj ičega ima. */
const BFL = "bfl";
/* I još jedna, za glazbu igre (pjesme, ne zvukovi): `jezik: "bflglazba"`, mapa „BFL glazba”.
   Isto kao zvukovi: stoji u zbirci samo dok u njoj ičega ima. */
const BFL_GLAZBA = "bflglazba";

/* Slaganje glagola s brojem: „1 pjesma ostaje”, „3 pjesme ostaju”, „5 pjesama
   ostaje”. Imenicu slaže `pjesama()`, a ovo samo ono oko nje. */
/** @param {number} n */
const jednina = (n) => n % 10 === 1 && n % 100 !== 11;
/** @param {number} n */
const malo = (n) => n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14);

/**
 * Širina lijevoga ili desnoga stupca, omeđena. Zbirka uža od praga skoči u
 * uski stupac, a nijedan stupac ne smije glavnomu uzeti više nego što mu
 * ostavlja `GLAVNO_NAJMANJE`, ni više od trećine prozora, koliko mu dopušta i
 * CSS.
 *
 * @param {"lijevo" | "desno"} strana @param {number} v
 * @param {number} druga širina drugoga stupca, ili 0 kad ga nema
 */
function omediSirinu(strana, v, druga) {
  if (strana === "lijevo" && v < USKA_PRAG) return USKA;
  const najmanje = strana === "lijevo" ? LIJEVO_NAJMANJE : DESNO_NAJMANJE;
  const prozor = typeof window === "undefined" ? 1600 : window.innerWidth;
  /* 32 su rubovi sadržaja i dva razmaka između stupaca. */
  const najvise = Math.min(STUPAC_NAJVISE, prozor * 0.34, prozor - 32 - GLAVNO_NAJMANJE - druga);
  return Math.round(Math.max(najmanje, Math.min(najvise, v)));
}

/** @param {string} k @param {any} zadano */
function ucitaj(k, zadano) {
  try {
    const s = localStorage.getItem(k);
    return s ? JSON.parse(s) : zadano;
  } catch {
    return zadano;
  }
}

/** @param {string} k @param {any} v */
function spremi(k, v) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* privatni prozor */
  }
}

/** Ukupno trajanje, riječima. @param {number} s */
function koliko(s) {
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return (h ? h + " h " : "") + m + " min";
}

/** @param {number} n @param {string} jedan @param {string} dva @param {string} pet */
function padez(n, jedan, dva, pet) {
  const z = n % 100;
  if (z > 10 && z < 20) return pet;
  const j = n % 10;
  if (j === 1) return jedan;
  if (j >= 2 && j <= 4) return dva;
  return pet;
}

/** Ponuđena trajanja mjerača vremena, u minutama. */
const MJERILA = [5, 15, 30, 45, 60, 90];

/** Trajanje mjerača riječima: „30 minuta”, „1 sat i 30 minuta”. @param {number} m */
function trajanjeRijecju(m, jezik) {
  const h = Math.floor(m / 60);
  const o = m % 60;
  const sati = h ? h + " " + (jezik === "en" ? (h === 1 ? "hour" : "hours") : padez(h, "sat", "sata", "sati")) : "";
  const minute = o ? o + " " + (jezik === "en" ? (o === 1 ? "minute" : "minutes") : padez(o, "minuta", "minute", "minuta")) : "";
  if (sati && minute) return sati + (jezik === "en" ? " and " : " i ") + minute;
  return sati || minute;
}

/** Miče kvačice, da upisano „zlocin” pronađe „zločin”. @param {string} s */
function fold(s) {
  return String(s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();
}

/** Ton boje iz imena, da svaka polica ima svoju, a uvijek istu. @param {string} s */
function ton(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}

/**
 * Inline stil s vlastitim CSS varijablama. TypeScript u `style` prima samo
 * poznata svojstva, a `--ton` i `--posto` to nisu, pa se prolazi kroz `any`.
 *
 * @param {Record<string, string | number>} v
 * @returns {import("react").CSSProperties}
 */
function stil(v) {
  return /** @type {any} */ (v);
}

/** @param {{ slika?: string, ime: string, mozaik?: string[], klasa?: string, velik?: boolean }} props */
function Omot({ slika, ime, mozaik, klasa, velik }) {
  const boje = stil({ "--ton": ton(ime), "--ton2": (ton(ime) + 40) % 360 });
  if (slika) {
    return (
      <div className={"gomot " + (klasa || "")} style={boje}>
        <Slika ime={slika} veliki={velik} />
      </div>
    );
  }
  if (mozaik && mozaik.length >= 4) {
    return (
      <div className={"gomot mozaik " + (klasa || "")} style={boje}>
        {mozaik.slice(0, 4).map((s, i) => (
          <Slika key={i} ime={s} veliki={velik} />
        ))}
      </div>
    );
  }
  /* Za mozaik trebaju četiri omota. Popis s jednom ili dvjema pjesmama uzima
     prvi omot koji ima, jer je i to bolje od početnoga slova. */
  if (mozaik && mozaik.length) {
    return (
      <div className={"gomot " + (klasa || "")} style={boje}>
        <Slika ime={mozaik[0]} veliki={velik} />
      </div>
    );
  }
  return (
    <div className={"gomot slova " + (klasa || "")} style={boje}>
      {ime.trim().charAt(0).toUpperCase() || "?"}
    </div>
  );
}

/**
 * Klizač za vrijeme i za glasnoću. Postotak ispune ide kroz CSS varijablu, jer
 * se traka lijevo od ručice ne da obojiti samim CSS-om.
 *
 * @param {{ vrijednost: number, najvise: number, naPromjenu: (v: number) => void,
 *           oznaka: string, razred?: string, korak?: number }} props
 */
function Klizac({ vrijednost, najvise, naPromjenu, oznaka, razred, korak }) {
  const posto = najvise > 0 ? (vrijednost / najvise) * 100 : 0;
  return (
    <input
      type="range"
      className={"gklizac " + (razred || "")}
      min={0}
      max={najvise || 1}
      step={korak || 1}
      value={vrijednost}
      aria-label={oznaka}
      style={stil({ "--posto": posto + "%" })}
      onChange={(e) => naPromjenu(Number(e.target.value))}
      /* Pušten klizač ne zadržava fokus. Da ga zadrži, strelice i razmaknica
         poslije bi pomicale njega, a ne pjesmu, a preglednik bi mu na prvu
         tipku nacrtao obrub. */
      onPointerUp={(e) => e.currentTarget.blur()}
    />
  );
}

/* Tri sitna dijela koja otkucavaju. Svaki gleda puno stanje svirača za sebe, a
   Lucify samo `svirac.glavno()`, pa četiri otkucaja u sekundi crtaju dva broja
   i jednu traku, a ne cijeli popis. */

/** Vrijeme u pjesmi i traka po kojoj se premotava. @param {{ t: (s: string) => string }} props */
function Vrijeme({ t }) {
  const { vrijeme, trajanje } = useSyncExternalStore(svirac.prati, svirac.stanje, svirac.stanje);
  return (
    <div className="gcrta">
      <span>{mmss(vrijeme)}</span>
      <Klizac
        vrijednost={Math.min(vrijeme, trajanje)}
        najvise={trajanje}
        oznaka={t("Mjesto u pjesmi")}
        naPromjenu={(v) => svirac.premotaj(v)}
      />
      <span>{mmss(trajanje)}</span>
    </div>
  );
}

/**
 * Velika tipka „Ponavljaj ovu pjesmu”: jedan pritisak i pjesma se vrti dok se
 * ne pritisne opet.
 *
 * @param {{ t: (s: string) => string, ukljuceno: boolean }} props
 */
function PonoviPjesmu({ t, ukljuceno }) {
  return (
    <button
      type="button"
      className="gponovipjesmu"
      aria-pressed={ukljuceno}
      onClick={() => svirac.prebaciPonavljanjePjesme()}
    >
      <Repeat1 size={18} aria-hidden="true" />
      <span>{ukljuceno ? t("Pjesma se ponavlja") : t("Ponavljaj ovu pjesmu")}</span>
    </button>
  );
}

/** Utišavanje i glasnoća. @param {{ t: (s: string) => string }} props */
function Glasnoca({ t }) {
  const { glasnoca, tiho } = useSyncExternalStore(svirac.prati, svirac.stanje, svirac.stanje);
  return (
    <div className="gdesno">
      <button
        type="button"
        className="gikona"
        aria-label={tiho ? t("Uključi zvuk") : t("Utišaj")}
        onClick={() => svirac.prigusi()}
      >
        {tiho || glasnoca === 0 ? (
          <VolumeX size={18} aria-hidden="true" />
        ) : glasnoca < 0.5 ? (
          <Volume1 size={18} aria-hidden="true" />
        ) : (
          <Volume2 size={18} aria-hidden="true" />
        )}
      </button>
      <Klizac
        razred="gglasnoca"
        vrijednost={tiho ? 0 : glasnoca * 100}
        najvise={100}
        oznaka={t("Glasnoća")}
        naPromjenu={(v) => svirac.postaviGlasnocu(v / 100)}
      />
    </div>
  );
}

/** Koliko mjerač još daje, uz sat na alatkama. @param {{ t: (s: string) => string }} props */
function MjeracOdbroj({ t }) {
  const { mjerac } = useSyncExternalStore(svirac.prati, svirac.stanje, svirac.stanje);
  if (!mjerac) return null;
  return <span>{mjerac.kraj ? t("do kraja pjesme") : odbroj(mjerac.ostalo)}</span>;
}

/* Četiri stupca koja poskakuju dok nešto svira: u retku pjesme i uz popis u
   zbirci s kojega svira. */
function Stupci() {
  return (
    <span className="gsviraju" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

/**
 * Jedan redak popisa.
 *
 * Zaseban je i pamćen (`memo`) jer ih u zbirci ima pet stotina, a gotovo svaka
 * promjena u Lucifyju — otvoren izbornik, srce na jednoj pjesmi, sljedeća
 * pjesma — tiče se jednoga ili dvaju. Bez toga bi se svaki put crtali svi.
 * Zato su i sve funkcije koje prima stalne, a o retku samom govore mu brojevi i
 * zastavice, a ne cijelo stanje.
 *
 * `mjesto` je mjesto pjesme u polici, prije poretka i tražilice. Ista pjesma u
 * vlastitom popisu smije stajati dvaput, pa se po samoj oznaci ne bi znalo
 * koju od njih izbornik miče.
 *
 * @param {{ p: any, i: number, mjesto: number, jeSada: boolean, tece: boolean, srcem: boolean,
 *           otvoren: boolean, mreza: boolean, t: (s: string) => string,
 *           naPusti: (i: number, jeSada: boolean) => void, naSrce: (id: string) => void,
 *           naJelovnik: (e: any, id: string, mjesto: number) => void }} props
 */
function RedakPjesme({ p, i, mjesto, jeSada, tece, srcem, otvoren, mreza, t, naPusti, naSrce, naJelovnik }) {
  return (
    <div
      data-pjesma={p.id}
      className={"gredak pjesma" + (jeSada ? " sada" : "") + (tece ? " gtece" : "")}
      onDoubleClick={() => naPusti(i, false)}
      /* Na dodir dvostrukoga klika nema, pa redak ondje pušta jednim dodirom,
         kako to na telefonu i inače ide. Pitamo `hover: none`, a ne širinu
         zaslona: dodir je ono što ovdje doista odlučuje. Dodir na tipku ili
         poveznicu u retku ostaje njihov, da srce i izbornik rade svoje. */
      onClick={(e) => {
        if (!window.matchMedia("(hover: none)").matches) return;
        if (/** @type {HTMLElement} */ (e.target).closest("button, a")) return;
        naPusti(i, false);
      }}
    >
      <button
        type="button"
        className="gbroj"
        aria-label={t("Pusti ") + p.naslov}
        onClick={() => naPusti(i, jeSada)}
      >
        <span className="gbrojka">{i + 1}</span>
        {tece ? <Stupci /> : null}
        <span className="gznak" aria-hidden="true">
          {tece ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
        </span>
      </button>

      <span className="naslov">
        <Omot ime={p.naslov} slika={p.omot} />
        <span>
          <b>{p.naslov}</b>
          <span>{p.izvodac}</span>
        </span>
      </span>

      <span className="stupac">
        {p.razdoblje ? (
          p.razdoblje
        ) : p.yt && mreza ? (
          <a
            className="gizvor"
            href={"https://www.youtube.com/watch?v=" + p.yt}
            target="_blank"
            rel="noreferrer noopener"
          >
            YouTube
          </a>
        ) : p.yt ? (
          /* Bez mreže ostaje natpis, ali ne i poveznica: pjesma i dalje svira,
             a klik bi vodio u prazan zaslon. */
          <span className="gizvor nema">YouTube</span>
        ) : p.mapa ? (
          /* Pjesma iz mape s računala, kojoj snimka na YouTubeu nije nađena.
             Prije je ovdje pisalo samo „Datoteka”, pa se nije znalo zašto. */
          t("Iz mape") + " " + p.mapa
        ) : (
          t("Datoteka")
        )}
      </span>

      <span className="dodano">{p.dodano}</span>

      <span className="kraj">
        <button
          type="button"
          className={"gsrce" + (srcem ? " puno" : "")}
          aria-label={srcem ? t("Makni iz srca") : t("Označi srcem")}
          aria-pressed={srcem}
          onClick={() => naSrce(p.id)}
        >
          <Heart size={15} fill={srcem ? "currentColor" : "none"} />
        </button>
        {mmss(p.trajanje)}
        <button
          type="button"
          className="gvise"
          aria-label={t("Više o pjesmi")}
          aria-expanded={otvoren ? "true" : "false"}
          onClick={(e) => naJelovnik(e, p.id, mjesto)}
        >
          <MoreHorizontal size={16} aria-hidden="true" />
        </button>
      </span>
    </div>
  );
}
const Redak = memo(RedakPjesme);

export default function Glazba() {
  /* Jezik stoji izvan Reacta, kao i svirač: traže ga i ostali okviri, a mijenja
     se rijetko. Odavde se samo gleda i prebacuje. */
  const jezik = useSyncExternalStore(jezikStanje.prati, jezikStanje.stanje, jezikStanje.stanje);
  const t = useMemo(() => prevoditelj(jezik), [jezik]);

  const [zbirka, setZbirka] = useState(/** @type {any} */ (null));
  const [ucitavam, setUcitavam] = useState(true);

  const [srca, setSrca] = useState(/** @type {() => string[]} */ (() => ucitaj(KLJUC_SRCA, [])));
  const [liste, setListe] = useState(
    /** @type {() => { id: string, naslov: string, pjesme: string[] }[]} */
    (() =>
      ucitaj(KLJUC_LISTE, []).filter(
        (/** @type {any} */ l) => !String(l && l.id).startsWith(SIJANI_POPIS),
      )),
  );

  const [jezici, setJezici] = useState(
    /** @type {() => Record<string, string>} */ (() => ucitaj(KLJUC_JEZICI, {})),
  );
  const [nazivi, setNazivi] = useState(
    /** @type {() => Record<string, string>} */ (() => ucitaj(KLJUC_NAZIVI, {})),
  );
  const [poredakPolica, setPoredakPolica] = useState(
    /** @type {() => string[]} */ (
      () => {
        const v = ucitaj(KLJUC_POREDAK, []);
        return Array.isArray(v) ? v : [];
      }
    ),
  );
  /* Polica koja se povlači i ona nad kojom trenutno stoji, s time ide li
     ispred nje ili iza. */
  const [vucemPolicu, setVucemPolicu] = useState(/** @type {string | null} */ (null));
  const [nadPolicom, setNadPolicom] = useState(
    /** @type {{ id: string, iza: boolean } | null} */ (null),
  );
  /* Pjesma koja je već u popisu u koji se dodaje. Tada se pita, kao u
     glazbenim programima, a ne preskače šutke: ista pjesma dvaput u popisu
     zna biti baš ono što se hoće. */
  const [vecUPopisu, setVecUPopisu] = useState(
    /** @type {{ lista: string, pjesma: string } | null} */ (null),
  );
  const [sirine, setSirine] = useState(() => {
    const s = ucitaj(KLJUC_SIRINE, null);
    const broj = (/** @type {any} */ v, /** @type {number} */ zadano) =>
      typeof v === "number" && Number.isFinite(v) ? v : zadano;
    return { lijevo: broj(s && s.lijevo, LIJEVO), desno: broj(s && s.desno, DESNO) };
  });
  const sadrzajRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  /* Polica koja se preimenuje, briše ili prazni. `sPjesmama` je kvačica u
     okviru za brisanje vlastitoga popisa. */
  const [preimenujZa, setPreimenujZa] = useState(
    /** @type {{ id: string, vrsta: string, ime: string } | null} */ (null),
  );
  const [brisiPolicu, setBrisiPolicu] = useState(
    /** @type {{ id: string, vrsta: string, naslov: string, odlaze: string[], ostaju: string[] } | null} */ (null),
  );
  const [sPjesmama, setSPjesmama] = useState(false);
  const [brisemPolicu, setBrisemPolicu] = useState(/** @type {{ gotovo: number, ukupno: number } | null} */ (null));
  const [greskaPolice, setGreskaPolice] = useState("");

  const [otvoreno, setOtvoreno] = useState({ vrsta: "mapa", id: HRVATSKE });
  /* Polica koja je bila otvorena prije gornje tražilice. Traži se po cijeloj
     zbirci, a kad se tražilica isprazni, vraća se ondje gdje se bilo. */
  const prijeTrazenja = useRef(/** @type {{ vrsta: string, id: string } | null} */ (null));
  const glavnoRef = useRef(/** @type {HTMLElement | null} */ (null));
  /* Mjesto popisa i visina retka, iz `Retci.jsx`. */
  const mjeraRedaka = useRef(/** @type {{ vrh: () => number, visina: number } | null} */ (null));
  /* Kad je čovjek zadnji put sam pomicao popis. Dok ga pomiče, sljedeća pjesma
     ne smije ga odvući natrag na sebe. */
  const rucnoPomaknuto = useRef(0);
  const [zaUkloniti, setZaUkloniti] = useState(/** @type {any} */ (null));
  const [uklanjam, setUklanjam] = useState(false);
  const [greskaUklanjanja, setGreskaUklanjanja] = useState("");
  /* Ima li mreže. Zbirka je na uređaju i svira bez nje, ali poveznica na
     YouTube bez mreže vodi u prazan zaslon preglednika, pa je onda nema.
     Sluša se i poslije, a ne samo pri otvaranju: mreža ode i vrati se, a
     Lucify ostaje otvoren. */
  const [mreza, setMreza] = useState(
    () => typeof navigator === "undefined" || navigator.onLine !== false,
  );
  const [trazi, setTrazi] = useState("");
  const [traziZbirku, setTraziZbirku] = useState("");
  /* Zbirka se otvara na popisima, jer se odande i kreće u slušanje.
     Police po izvođačima nastaju same i ima ih desetak, pa bi na „Sve”
     vlastiti popisi bili zatrpani među njima. */
  const [filtar, setFiltar] = useState("liste");
  const [poredak, setPoredak] = useState("dodano");
  /* Smjer poretka. „Nedavno dodano” znači najnovije na vrhu, pa je početno silazno. */
  const [silazno, setSilazno] = useState(true);

  /* Sviranje ne stoji ovdje nego u `glazba-svirac.mjs`, izvan Reacta i izvan
     Lucifyja, jer glazba mora svirati i kad se Lucify zatvori, a React
     bi pri zatvaranju odnio i zvuk i red čekanja. Odavde se ono samo gleda i
     prebacuje, kao i mjerač vremena, koji inače ne bi imao tko otkucavati. */
  const { red, na, sada, svira, mijesaj, ponovi, imaMjerac, mjeracKraj, izvor } =
    useSyncExternalStore(svirac.prati, svirac.glavno, svirac.glavno);
  /* Ovdje stoji i mjesto na kojem se izbornik otvara, jer je `fixed`. `gore`
     znači da visi s gornje strane gumba, pa mu se mjesto zadaje odozdo. */
  const [mjeracOtvoren, setMjeracOtvoren] = useState(
    /** @type {{ x: number, y: number, visina: number, gore: boolean } | null} */ (null),
  );
  const [vlastito, setVlastito] = useState("20");

  /* Ploča „Sad svira” stoji otvorena samo ondje gdje za nju ima vlastiti
     stupac. Na užem zaslonu ona prekriva popis, pa se otvara tek na zahtjev. */
  const [panel, setPanel] = useState(
    () => typeof window === "undefined" || window.innerWidth >= 1280,
  );
  const [zbirkaOtvorena, setZbirkaOtvorena] = useState(false);
  /* Na mobitelu je zbirka ladica izvan zaslona. Ne slaže se dok se prvi put ne
     otvori, da Lucify pri otvaranju ne crta ono što se ne vidi. */
  const [crtajZbirku, setCrtajZbirku] = useState(
    () => typeof window === "undefined" || window.innerWidth > 1000,
  );
  useEffect(() => {
    if (crtajZbirku) return undefined;
    if (zbirkaOtvorena) setCrtajZbirku(true);
    const naMjeru = () => {
      if (window.innerWidth > 1000) setCrtajZbirku(true);
    };
    window.addEventListener("resize", naMjeru);
    return () => window.removeEventListener("resize", naMjeru);
  }, [crtajZbirku, zbirkaOtvorena]);
  const [dodajOtvoren, setDodajOtvoren] = useState(false);
  /* Poveznica podijeljena iz YouTubea, na Androidu. Ide u polje okvira. */
  const [podijeljeno, setPodijeljeno] = useState("");
  const [vezeOtvorene, setVezeOtvorene] = useState(false);
  const [uvozOtvoren, setUvozOtvoren] = useState(false);
  /* Na mobitelu je svirač skupljen u karticu nad donjom trakom, a dodirom se
     otvara preko cijeloga zaslona. Na stolnom računalu te razlike nema: ondje
     svirač uvijek stoji u traci pri dnu, pa se ovo stanje ne koristi. */
  const [puniSvirac, setPuniSvirac] = useState(false);
  const [jelovnik, setJelovnik] = useState(/** @type {any} */ (null));
  /* Kad se otvara novi popis, ovdje stoji ono što u njega odmah ide. */
  const [noviPopisZa, setNoviPopisZa] = useState(/** @type {string[] | null} */ (null));
  const [novoIme, setNovoIme] = useState("");

  const otvorenoNaZadnjoj = useRef(false);

  /* Popis se dohvaća pri otvaranju, ali i nakon svakoga preuzimanja, pa stoji
     u zasebnoj funkciji. Tako nova pjesma uđe u „Sve pjesme” odmah, bez
     osvježavanja stranice. */
  const ucitajPopis = useCallback(
    () =>
      /* Dva izvora, ista dalja obrada. Gdje ima poslužitelja, popis je datoteka
         koja se dohvaća; gdje ga nema, popis je ono što je uvoz ostavio na
         uređaju, uz ono što stoji u mapi s pjesmama. */
      (NA_UREDAJU
        ? zbirkaUredaja()
        : fetch(KORIJEN + "glazba/popis.json", { cache: "no-cache" }).then((o) =>
            o.ok ? o.json() : Promise.reject(new Error(String(o.status))),
          )
      )
        .then((p) => {
          /* Popis složen prije nego što su postojale dvije glavne mape nema
             `jezik`, pa se pogodi ovdje, istim pravilom kao na poslužitelju. */
          if (p && Array.isArray(p.pjesme)) odrediJezike(p.pjesme);
          setZbirka(p);
          /* Svirač dobiva isti popis, jer bez njega ne zna ni gdje je koja
             datoteka ni koja je sljedeća. Odatle se vraća i zadnja pjesma iz
             prošloga posjeta, jer se tek s popisom zna koja je. */
          const pjesme = (p && p.pjesme) || [];
          svirac.postaviZbirku(pjesme);
          /* Lucify se otvara ondje gdje je zadnja pjesma svirala, a ne uvijek
             na istoj mapi. Samo jednom: poslije toga čovjek ide kamo hoće. */
          if (!otvorenoNaZadnjoj.current && pjesme.length) {
            otvorenoNaZadnjoj.current = true;
            const { sada: zadnja, izvor: odakle } = svirac.glavno();
            if (zadnja) {
              const j = ucitaj(KLJUC_JEZICI, {})[zadnja.id] || zadnja.jezik;
              const mapa = j === "hr" ? HRVATSKE : j === BFL || j === BFL_GLAZBA ? j : OSTALE;
              setOtvoreno({ vrsta: "", id: odakle && odakle !== "sve" ? odakle : mapa });
            }
          }
          const stigli = p && p.popisi;
          if (stigli && stigli.vrijeme > ucitaj(KLJUC_POPISI, 0)) {
            spremi(KLJUC_POPISI, stigli.vrijeme);
            setListe((l) => spojiListe(l, stigli.liste));
          }
          setUcitavam(false);
        })
        .catch(() => setUcitavam(false)),
    [],
  );

  useEffect(() => {
    ucitajPopis();
  }, [ucitajPopis]);

  /* Pjesme povučene s računala uđu same, i dok je Lucify otvoren. */
  useEffect(() => {
    if (!ANDROID) return undefined;
    return pratiMapu(ucitajPopis, () => {
      const { sada: zadnja } = svirac.glavno();
      return zadnja ? zadnja.id : "";
    });
  }, [ucitajPopis]);

  /* Na Androidu se Lucifyju poveznica dade podijeliti iz YouTubea („Dijeli” →
     Lucify). Tada se odmah otvori „Dodaj pjesmu”, s poveznicom u polju, pa je
     ostao samo jedan dodir. Uvoz stoji iza `ANDROID`, pa ga drugdje nema. */
  useEffect(() => {
    if (!ANDROID) return undefined;
    let odjava = () => {};
    let ziv = true;
    import("./glazba-preuzimac-android.mjs").then(({ naPodijeljeno }) => {
      if (!ziv) return;
      odjava = naPodijeljeno((tekst) => {
        setPodijeljeno(tekst);
        setDodajOtvoren(true);
      });
    });
    return () => {
      ziv = false;
      odjava();
    };
  }, []);

  useEffect(() => spremi(KLJUC_SRCA, srca), [srca]);
  useEffect(() => spremi(KLJUC_LISTE, liste), [liste]);
  useEffect(() => spremi(KLJUC_JEZICI, jezici), [jezici]);
  useEffect(() => spremi(KLJUC_NAZIVI, nazivi), [nazivi]);
  useEffect(() => spremi(KLJUC_POREDAK, poredakPolica), [poredakPolica]);
  useEffect(() => spremi(KLJUC_SIRINE, sirine), [sirine]);

  /* Gdje iza Lucifyja stoji poslužitelj, srca, popisi i premještene pjesme
     stoje i u datoteci uz zbirku (`scripts/stanje.mjs`), jer `localStorage`
     namjenske aplikacije zna nestati sam. Dok datoteka ne stigne, ne piše se u
     nju ništa: inače bi prazan `localStorage` stigao prvi i nju ispraznio.
     „nema” znači da se piše samo u `localStorage`: na uređaju, ili kad
     poslužitelj za stanje ne zna. */
  const [disk, setDisk] = useState(NA_UREDAJU ? "nema" : "ceka");
  useEffect(() => {
    if (NA_UREDAJU) return undefined;
    let ziv = true;
    fetch(KORIJEN + "stanje", { cache: "no-store" })
      .then((o) => (o.ok ? o.json() : Promise.reject(new Error(String(o.status)))))
      .then((/** @type {any} */ o) => {
        if (!ziv) return;
        const s = spojiStanje(o && o.stanje, {
          srca: ucitaj(KLJUC_SRCA, []),
          liste: ucitaj(KLJUC_LISTE, []),
          jezici: ucitaj(KLJUC_JEZICI, {}),
          nazivi: ucitaj(KLJUC_NAZIVI, {}),
          poredak: (() => {
            const v = ucitaj(KLJUC_POREDAK, []);
            return Array.isArray(v) ? v : [];
          })(),
        });
        setSrca(s.srca);
        setListe(s.liste.filter((l) => !String(l && l.id).startsWith(SIJANI_POPIS)));
        setJezici(s.jezici);
        setNazivi(s.nazivi);
        setPoredakPolica(s.poredak);
        setDisk("spreman");
      })
      .catch(() => {
        if (ziv) setDisk("nema");
      });
    return () => {
      ziv = false;
    };
  }, []);

  /* Zapisi idu jedan za drugim, a ne usporedo, da stariji ne stigne iza
     novijega i ne prepiše ga. Svaka promjena ide odmah: srce ili pjesma u
     popisu rijetka su, a odgoda bi se izgubila zatvaranjem prozora. */
  const redZapisa = useRef(/** @type {Promise<unknown>} */ (Promise.resolve()));
  useEffect(() => {
    if (disk !== "spreman") return;
    const tijelo = JSON.stringify({ srca, liste, jezici, nazivi, poredak: poredakPolica });
    redZapisa.current = redZapisa.current
      .then(() =>
        fetch(KORIJEN + "stanje", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: tijelo,
          keepalive: tijelo.length < 60000,
        }),
      )
      .catch(() => {
        /* Nije zapisano ovaj put; sljedeća promjena nosi cijelo stanje iznova. */
      });
  }, [disk, srca, liste, jezici, nazivi, poredakPolica]);

  /* Zeleni obrub fokusa pokazuje se samo onomu tko se kreće tipkom Tab. Prije
     se palio i mišem: klik na gumb ili klizač, pa razmaknica ili strelica, i
     preglednik bi zaključio da se radi tipkovnicom, pa oko gumba nacrtao
     obrub koji nitko nije tražio. */
  useEffect(() => {
    const korijen = document.documentElement;
    /** @param {KeyboardEvent} e */
    const naTipku = (e) => {
      if (e.key === "Tab") korijen.classList.add("gtipkovnica");
    };
    const naMis = () => korijen.classList.remove("gtipkovnica");
    document.addEventListener("keydown", naTipku, true);
    document.addEventListener("pointerdown", naMis, true);
    return () => {
      document.removeEventListener("keydown", naTipku, true);
      document.removeEventListener("pointerdown", naMis, true);
    };
  }, []);

  /* Glasnoća, nasumično i ponavljanje pamte se u samom sviraču, jer se ondje i
     mijenjaju. */

  /* Dok je Lucify otvoren, stranica ispod njega ne smije se pomicati. */
  useEffect(() => {
    const osvjezi = () => setMreza(navigator.onLine !== false);
    window.addEventListener("online", osvjezi);
    window.addEventListener("offline", osvjezi);
    return () => {
      window.removeEventListener("online", osvjezi);
      window.removeEventListener("offline", osvjezi);
    };
  }, []);

  useEffect(() => {
    const prije = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prije;
    };
  }, []);

  /** @type {Map<string, any>} */
  const poId = useMemo(() => {
    const m = new Map();
    for (const p of (zbirka && zbirka.pjesme) || []) m.set(p.id, p);
    return m;
  }, [zbirka]);

  const sve = useMemo(() => (zbirka && zbirka.pjesme) || [], [zbirka]);
  /* Srca kao skup, jer ih pita svaki od pet stotina redaka. */
  const srcaSkup = useMemo(() => new Set(srca), [srca]);

  /* ---------- zbirka u lijevom stupcu ---------- */

  /** Kojoj glavnoj mapi pjesma pripada: što je čovjek premjestio, pa što piše u popisu. */
  const glavnaMapa = useCallback(
    (/** @type {any} */ p) => {
      const j = jezici[p.id] || p.jezik;
      return j === "hr" ? HRVATSKE : j === BFL ? BFL : j === BFL_GLAZBA ? BFL_GLAZBA : OSTALE;
    },
    [jezici],
  );

  const police = useMemo(() => {
    /** @type {{ id: string, naslov: string, vrsta: string, pjesme: string[] }[]} */
    const out = [
      { id: "srca", naslov: nazivi.srca || t("Označeno srcem"), vrsta: "srca", pjesme: srca },
      {
        id: HRVATSKE,
        naslov: nazivi[HRVATSKE] || t("Hrvatske pjesme"),
        vrsta: "mapa",
        pjesme: sve.filter((p) => glavnaMapa(p) === HRVATSKE).map((p) => p.id),
      },
      {
        id: OSTALE,
        naslov: nazivi[OSTALE] || t("Sve ostale pjesme"),
        vrsta: "mapa",
        pjesme: sve.filter((p) => glavnaMapa(p) === OSTALE).map((p) => p.id),
      },
      { id: "sve", naslov: t("Sve pjesme"), vrsta: "sve", pjesme: sve.map((p) => p.id) },
    ];
    const zvukovi = sve.filter((p) => glavnaMapa(p) === BFL).map((p) => p.id);
    if (zvukovi.length) {
      out.splice(3, 0, { id: BFL, naslov: nazivi[BFL] || t("BFL zvukovi"), vrsta: "mapa", pjesme: zvukovi });
    }
    const glazba = sve.filter((p) => glavnaMapa(p) === BFL_GLAZBA).map((p) => p.id);
    if (glazba.length) {
      out.splice(3, 0, { id: BFL_GLAZBA, naslov: nazivi[BFL_GLAZBA] || t("BFL glazba"), vrsta: "mapa", pjesme: glazba });
    }
    for (const l of liste) out.push({ ...l, vrsta: "lista" });
    for (const p of (zbirka && zbirka.police) || []) out.push({ ...p, vrsta: "izvodac" });
    return slozi(out, poredakPolica);
  }, [srca, sve, liste, zbirka, t, glavnaMapa, nazivi, poredakPolica]);

  const viđene = useMemo(() => {
    const n = fold(traziZbirku.trim());
    return police.filter((p) => {
      /* „Sve pjesme” su samo ono što gornja tražilica pretražuje. U zbirci
         stoje dvije glavne mape, a ne i treća koja je obje zajedno. */
      if (p.vrsta === "sve") return false;
      if (filtar === "liste" && p.vrsta === "izvodac") return false;
      if (filtar === "izvodaci" && p.vrsta !== "izvodac") return false;
      return !n || fold(p.naslov).includes(n);
    });
  }, [police, traziZbirku, filtar]);

  /* Omoti za sličice u zbirci. Računaju se jednom po promjeni zbirke, a ne pri
     svakom prikazu: „Sve ostale pjesme” imaju tristo pjesama. */
  const omotiPolica = useMemo(() => {
    /** @type {Map<string, string[]>} */
    const m = new Map();
    for (const p of police) {
      /** @type {string[]} */
      const prve = [];
      for (const id of p.pjesme) {
        const x = poId.get(id);
        /* Pjesma koja u popisu stoji dvaput ne daje mozaiku dva ista omota. */
        if (x && x.omot && !prve.includes(x.omot)) prve.push(x.omot);
        if (prve.length >= 4) break;
      }
      m.set(p.id, prve);
    }
    return m;
  }, [police, poId]);

  const polica = useMemo(() => {
    const nadena = police.find((p) => p.id === otvoreno.id);
    if (nadena) return nadena;
    /* Nema li više te police, otvara se glavna mapa u kojoj ičega ima. Po
       mjestu se ne traži, jer police mogu biti presložene. */
    return (
      police.find((p) => p.vrsta === "mapa" && p.pjesme.length) ||
      /** @type {any} */ (police.find((p) => p.id === HRVATSKE))
    );
  }, [police, otvoreno]);

  /* Koji popis u zbirci svira: onaj s kojega je red pušten, a ako je pušten
     izvan zbirke (tražilicom, iz „Još od izvođača”), glavna mapa pjesme. */
  const policaKojaSvira = useMemo(() => {
    if (!sada) return "";
    if (izvor && izvor !== "sve" && police.some((p) => p.id === izvor)) return izvor;
    return glavnaMapa(sada);
  }, [sada, izvor, police, glavnaMapa]);

  /**
   * Pjesme otvorene police, poredane i pretražene, i uz svaku njezino mjesto u
   * polici (`mjesta`), jer ista pjesma u popisu smije stajati i dvaput.
   */
  const { prikazane, mjesta } = useMemo(() => {
    if (!polica) return { prikazane: [], mjesta: [] };
    let lista = polica.pjesme
      .map((id, k) => ({ p: poId.get(id), k }))
      .filter((x) => x.p);
    const n = fold(trazi.trim());
    if (n) lista = lista.filter((x) => fold(x.p.naslov + " " + x.p.izvodac).includes(n));
    /* Smjer množi samo glavnu usporedbu, a naslov ostaje razrješivač i uvijek
       ide od A do Ž. Da se cijeli popis na kraju okretao, iste bi se datume
       poredalo unatrag, pa bi se pri svakom okretu ispremiješale i one pjesme
       koje se poretkom uopće ne razlikuju. Zadnji razrješivač je mjesto u
       polici, za pjesmu koja u njoj stoji dvaput. */
    const smjer = silazno ? -1 : 1;
    const poNaslovu = (a, b) => a.p.naslov.localeCompare(b.p.naslov, "hr") || a.k - b.k;
    if (poredak === "naslov")
      lista.sort((a, b) => smjer * a.p.naslov.localeCompare(b.p.naslov, "hr") || a.k - b.k);
    else if (poredak === "trajanje")
      lista.sort((a, b) => smjer * (a.p.trajanje - b.p.trajanje) || poNaslovu(a, b));
    else
      lista.sort(
        (a, b) => smjer * String(a.p.dodano).localeCompare(String(b.p.dodano)) || poNaslovu(a, b),
      );
    return { prikazane: lista.map((x) => x.p), mjesta: lista.map((x) => x.k) };
  }, [polica, poId, trazi, poredak, silazno]);

  /* Ključ retka: oznaka pjesme, a za njezino drugo pojavljivanje u istom
     popisu oznaka s brojem, jer React ne trpi dva ista ključa. */
  const kljucevi = useMemo(() => {
    /** @type {Map<string, number>} */
    const vidjeno = new Map();
    return prikazane.map((p) => {
      const n = (vidjeno.get(p.id) || 0) + 1;
      vidjeno.set(p.id, n);
      return n === 1 ? p.id : p.id + "~" + n;
    });
  }, [prikazane]);

  /* Koji redak svira. Stoji li pjesma u popisu dvaput, zeleni se samo onaj s
     kojega je puštena: red je pušten s ove police i na tom mjestu stoji ona.
     Inače, ili kad je popis u međuvremenu drukčije poredan, prvi. */
  const sadaRedak = useMemo(() => {
    if (!sada) return -1;
    if (izvor === polica.id && red[na] === sada.id && prikazane[na] && prikazane[na].id === sada.id) {
      return na;
    }
    return prikazane.findIndex((p) => p.id === sada.id);
  }, [sada, izvor, polica.id, red, na, prikazane]);

  const trajanjePolice = useMemo(
    () => prikazane.reduce((s, p) => s + (p.trajanje || 0), 0),
    [prikazane],
  );

  const mozaik = useMemo(
    () =>
      [...new Set(prikazane.map((p) => p.omot).filter(Boolean))].slice(0, 4),
    [prikazane],
  );

  /* ---------- sviranje ---------- */

  /* Puštanje i pomicanje po redu rade se ravno u sviraču. Ovdje ostaje samo
     ono što svirač ne može znati: koji je popis otvoren, pa se odatle uzima
     prva pjesma kad se pritisne „pusti”, a još ništa ne svira. */
  const { pusti, pomakni } = svirac;

  const prekidac = useCallback(() => {
    if (!sada) {
      if (prikazane.length) pusti(prikazane.map((p) => p.id), 0, polica.id);
      return;
    }
    svirac.prekidac();
  }, [sada, prikazane, pusti, polica.id]);

  /* Za retke: pusti i-tu pjesmu otvorene police, ili zaustavi ako je baš ona. */
  const pustiRedak = useCallback(
    (/** @type {number} */ i, /** @type {boolean} */ jeSada) => {
      if (jeSada) svirac.prekidac();
      else pusti(prikazane.map((x) => x.id), i, polica.id);
    },
    [prikazane, pusti, polica.id],
  );

  const otvoriJelovnik = useCallback((/** @type {any} */ e, /** @type {string} */ id, /** @type {number} */ mjesto) => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    /* Izbornik ima i dno, pa se uz donji rub prozora otvara prema gore. */
    const gore = window.innerHeight - r.bottom < 330;
    setJelovnik((j) =>
      j && j.id === id && j.mjesto === mjesto
        ? null
        : {
            id,
            mjesto,
            x: Math.min(r.left, window.innerWidth - 240),
            y: gore ? window.innerHeight - r.top + 6 : r.bottom + 6,
            gore,
          },
    );
  }, []);

  /* ---------- pjesma koja svira ostaje na vidiku ---------- */

  /**
   * Redak pjesme koja svira, ako je u otvorenom popisu.
   * @param {"odmah" | "glatko"} kako @param {boolean} samoAkoNijeVidljiv
   */
  const pokaziSviranu = useCallback(
    (kako, samoAkoNijeVidljiv) => {
      const okvir = glavnoRef.current;
      const mjera = mjeraRedaka.current;
      if (!okvir || !mjera || sadaRedak < 0) return;
      /* Računa se po mjestu u popisu, a ne po samom retku: njega u stranici
         nema dok je izvan pogleda. */
      const o = okvir.getBoundingClientRect();
      const vrh = mjera.vrh() + sadaRedak * mjera.visina;
      if (samoAkoNijeVidljiv) {
        /* Gore stoji zaglavlje stupaca, a dolje na mobitelu svirač. */
        const dno = Math.min(o.bottom, window.innerHeight) - 8;
        if (vrh >= o.top + 44 && vrh + mjera.visina <= dno) return;
      }
      const cilj = Math.max(0, okvir.scrollTop + vrh - o.top - (o.height - mjera.visina) / 2);
      if (kako === "odmah") {
        okvir.scrollTop = cilj;
        return;
      }
      okvir.scrollTo({ top: cilj, behavior: "smooth" });
      /* Glatko klizanje preglednik zna i preskočiti, u prozoru koji se ne crta
         ili kad je pomak dug, pa ako popis nije stigao, skače se odmah. */
      setTimeout(() => {
        if (Date.now() - rucnoPomaknuto.current < 1000) return;
        if (Math.abs(okvir.scrollTop - cilj) > 4) okvir.scrollTop = cilj;
      }, 900);
    },
    [sadaRedak],
  );

  /* Otvori li se popis u kojem svira ono što svira, popis se otvara na njoj. */
  useLayoutEffect(() => {
    if (ucitavam) return;
    pokaziSviranu("odmah", false);
    // Samo pri otvaranju police; sljedeća pjesma ima svoj učinak ispod.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [polica.id, ucitavam]);

  /* Kad krene sljedeća, popis je prati, osim dok ga čovjek sam pomiče. */
  const sadaId = sada ? sada.id : "";
  useEffect(() => {
    if (!sadaId || Date.now() - rucnoPomaknuto.current < 4000) return;
    pokaziSviranu("glatko", true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sadaId]);

  useEffect(() => {
    /** @param {KeyboardEvent} e */
    const naTipku = (e) => {
      const c = /** @type {HTMLElement} */ (e.target);
      const upisuje = c && (c.tagName === "INPUT" || c.tagName === "TEXTAREA" || c.isContentEditable);
      if (e.key === "Escape") {
        if (zaUkloniti) {
          if (!uklanjam) setZaUkloniti(null);
        } else if (brisiPolicu) {
          if (!brisemPolicu) setBrisiPolicu(null);
        } else if (vecUPopisu) setVecUPopisu(null);
        else if (preimenujZa) setPreimenujZa(null);
        else if (noviPopisZa !== null) setNoviPopisZa(null);
        else if (jelovnik) setJelovnik(null);
        else if (mjeracOtvoren) setMjeracOtvoren(null);
        else if (zbirkaOtvorena) setZbirkaOtvorena(false);
        return;
      }
      if (upisuje) return;
      if (e.key === " ") {
        e.preventDefault();
        prekidac();
      } else if (e.key === "ArrowRight") {
        svirac.pomakZa(5);
      } else if (e.key === "ArrowLeft") {
        svirac.pomakZa(-5);
      }
    };
    document.addEventListener("keydown", naTipku);
    return () => document.removeEventListener("keydown", naTipku);
  }, [prekidac, jelovnik, mjeracOtvoren, zbirkaOtvorena, noviPopisZa, zaUkloniti, uklanjam, brisiPolicu, brisemPolicu, preimenujZa, vecUPopisu]);

  useEffect(() => {
    if (!jelovnik) return;
    const zatvori = () => setJelovnik(null);
    window.addEventListener("click", zatvori);
    window.addEventListener("resize", zatvori);
    return () => {
      window.removeEventListener("click", zatvori);
      window.removeEventListener("resize", zatvori);
    };
  }, [jelovnik]);

  /* Izbornik mjerača zatvara se klikom bilo gdje drugdje. Sam izbornik klik
     zaustavlja, pa preživi klik po sebi. */
  useEffect(() => {
    if (!mjeracOtvoren) return;
    const zatvori = () => setMjeracOtvoren(null);
    window.addEventListener("click", zatvori);
    window.addEventListener("resize", zatvori);
    return () => {
      window.removeEventListener("click", zatvori);
      window.removeEventListener("resize", zatvori);
    };
  }, [mjeracOtvoren]);

  /* Otvoren svirač na mobitelu pokriva cijeli zaslon, pa se zatvara i tipkom
     natrag na uređaju, a ne samo strelicom dolje. Zapis u povijesti je lažan:
     ne mijenja adresu, nego samo daje toj tipki što zatvoriti. */
  useEffect(() => {
    if (!puniSvirac) return undefined;
    /** @param {KeyboardEvent} e */
    const naTipku = (e) => {
      if (e.key === "Escape") setPuniSvirac(false);
    };
    const naNatrag = () => setPuniSvirac(false);
    window.history.pushState({ svirac: true }, "");
    window.addEventListener("popstate", naNatrag);
    document.addEventListener("keydown", naTipku);
    return () => {
      window.removeEventListener("popstate", naNatrag);
      document.removeEventListener("keydown", naTipku);
      /* Ako se svirač zatvorio strelicom, lažni zapis treba maknuti sam, da
         tipka natrag ne troši jedan pritisak na prazno. */
      if (window.history.state && window.history.state.svirac) window.history.back();
    };
  }, [puniSvirac]);

  /** Novo odbrojavanje. @param {number} minuta */
  const postaviMjerac = useCallback((minuta) => {
    svirac.postaviMjerac(minuta);
    setMjeracOtvoren(null);
  }, []);

  /* ---------- popisi koje radi korisnik ---------- */

  /**
   * Novi popis se otvara vlastitim okvirom, a ne kroz `window.prompt`, jer taj
   * zaustavi cijelu stranicu i izgleda kao poruka preglednika, a ne kao dio
   * Lucifyja.
   * @param {string[]} [pocetne]
   */
  const zatraziPopis = useCallback((pocetne) => {
    setNoviPopisZa(pocetne || []);
    setNovoIme(t("Moj popis"));
  }, [t]);

  const napraviPopis = useCallback(() => {
    const naslov = novoIme.trim();
    if (!naslov || noviPopisZa === null) return;
    const id = "lista-" + Date.now().toString(36);
    setListe((l) => [...l, { id, naslov, pjesme: noviPopisZa }]);
    setOtvoreno({ vrsta: "lista", id });
    setNoviPopisZa(null);
  }, [novoIme, noviPopisZa]);

  /* Na kraj popisa, i kad je pjesma već u njemu: je li to ono što se hoće,
     pita se prije, iz izbornika. */
  const uPopis = useCallback((idListe, idPjesme) => {
    setListe((l) =>
      l.map((x) => (x.id === idListe ? { ...x, pjesme: [...x.pjesme, idPjesme] } : x)),
    );
  }, []);

  /**
   * Van iz popisa, ali ne i iz zbirke.
   *
   * Miče se samo iz **vlastitih popisa**, jer su oni ono što je čovjek složio i
   * smije rasložiti. Glavne mape i police po izvođačima nisu popisi nego pogled
   * na zbirku, pa se odande pjesma ne miče nego **uklanja** — skroz, sa
   * snimkom, vidi `ukloni` ispod.
   *
   * Miče se samo ono jedno pojavljivanje na kojem je izbornik otvoren. Ako se
   * popis u međuvremenu promijenio pa na tom mjestu više nije ta pjesma, miče
   * se njezino prvo pojavljivanje.
   *
   * @param {string} idListe @param {string} idPjesme @param {number} mjesto
   */
  const izPopisa = useCallback((idListe, idPjesme, mjesto) => {
    setListe((l) =>
      l.map((x) => {
        if (x.id !== idListe) return x;
        const k = x.pjesme[mjesto] === idPjesme ? mjesto : x.pjesme.indexOf(idPjesme);
        if (k < 0) return x;
        return { ...x, pjesme: [...x.pjesme.slice(0, k), ...x.pjesme.slice(k + 1)] };
      }),
    );
  }, []);

  const srce = useCallback((id) => {
    setSrca((s) => (s.includes(id) ? s.filter((x) => x !== id) : [id, ...s]));
  }, []);

  /** Iz jedne glavne mape u drugu. @param {any} p */
  const premjesti = useCallback(
    (p) => {
      const u = glavnaMapa(p) === HRVATSKE ? "drugi" : "hr";
      setJezici((j) => {
        const novi = { ...j };
        /* Vraćena na ono što piše u popisu, pjesma iz ovoga zapisa ispada. */
        if ((p.jezik || "drugi") === u) delete novi[p.id];
        else novi[p.id] = u;
        return novi;
      });
    },
    [glavnaMapa],
  );

  /**
   * Pjesma van iz zbirke, sa snimkom.
   *
   * Nije isto što i „Makni iz ovog popisa”: ondje pjesma ostaje u zbirci, a
   * ovdje odlazi s diska, odnosno s mobitela, i oslobađa mjesto. Zato traži
   * potvrdu, a natrag se vraća samo ponovnim dodavanjem poveznice.
   */
  const ukloni = useCallback(async () => {
    const p = zaUkloniti;
    if (!p || uklanjam) return;
    setUklanjam(true);
    setGreskaUklanjanja("");
    /* Svirač je pušta prije brisanja, da poslužitelj ne briše datoteku koju
       element još čita. */
    svirac.izbaci(p.id);
    try {
      await ukloniPjesmu(p.id);
    } catch (e) {
      setGreskaUklanjanja(e && e.message ? String(e.message) : t("Pjesma se nije dala ukloniti."));
      setUklanjam(false);
      return;
    }
    setSrca((s) => s.filter((x) => x !== p.id));
    setListe((l) => l.map((x) => ({ ...x, pjesme: x.pjesme.filter((y) => y !== p.id) })));
    setJezici((j) => {
      if (!(p.id in j)) return j;
      const novi = { ...j };
      delete novi[p.id];
      return novi;
    });
    await ucitajPopis();
    setUklanjam(false);
    setZaUkloniti(null);
  }, [zaUkloniti, uklanjam, ucitajPopis, t]);

  /* ---------- police: preimenovanje, brisanje, pražnjenje ---------- */

  /**
   * Izbornik police, desnim klikom (na mobitelu dugim dodirom). Stoji u istom
   * stanju kao izbornik pjesme, pa ga zatvaraju isti klik i isti Escape.
   * @param {any} e @param {{ id: string, vrsta: string }} p
   */
  const otvoriJelovnikPolice = useCallback((e, p) => {
    if (p.vrsta === "sve") return;
    e.preventDefault();
    e.stopPropagation();
    const gore = window.innerHeight - e.clientY < 240;
    setJelovnik({
      id: "polica:" + p.id,
      polica: { id: p.id, vrsta: p.vrsta },
      x: Math.min(e.clientX, window.innerWidth - 240),
      y: gore ? window.innerHeight - e.clientY : e.clientY,
      gore,
    });
  }, []);

  /**
   * Polica na novo mjesto: povučena mišem na drugu, ili iz izbornika za jedno
   * mjesto gore ili dolje. Red se uvijek pamti za sve police, pa i one koje
   * trenutni filtar skriva, da se ne izgube kad se filtar promijeni.
   * @param {string} id @param {string} cilj @param {boolean} iza
   */
  const pomakniPolicu = useCallback(
    (id, cilj, iza) => {
      setPoredakPolica(premjestiPolicu(police.map((x) => x.id), id, cilj, iza));
    },
    [police],
  );

  /**
   * Povlačenje ruba između stupaca, kao u glazbenim programima. Dok se vuče,
   * širina ide ravno u CSS varijablu, a u stanje tek kad se pusti: inače bi se
   * pri svakom pomaku miša iznova crtao cijeli Lucify, s pet stotina redaka.
   * @param {any} e @param {"lijevo" | "desno"} strana
   */
  const vuciRub = useCallback(
    (e, strana) => {
      if (e.button !== 0) return;
      const okvir = sadrzajRef.current;
      if (!okvir) return;
      e.preventDefault();
      const rucka = /** @type {HTMLElement} */ (e.currentTarget);
      rucka.setPointerCapture(e.pointerId);
      const pocetak = e.clientX;
      const bila = sirine[strana];
      let nova = bila;
      const druga = strana === "lijevo" ? (panel ? sirine.desno : 0) : sirine.lijevo;
      document.documentElement.classList.add("gvucerub");
      /** @param {PointerEvent} ev */
      const pomak = (ev) => {
        const d = strana === "lijevo" ? ev.clientX - pocetak : pocetak - ev.clientX;
        nova = omediSirinu(strana, bila + d, druga);
        okvir.style.setProperty("--" + strana, nova + "px");
        if (strana === "lijevo") okvir.classList.toggle("uska", nova <= USKA);
      };
      const kraj = () => {
        rucka.removeEventListener("pointermove", pomak);
        rucka.removeEventListener("pointerup", kraj);
        rucka.removeEventListener("pointercancel", kraj);
        document.documentElement.classList.remove("gvucerub");
        setSirine((s) => ({ ...s, [strana]: nova }));
      };
      rucka.addEventListener("pointermove", pomak);
      rucka.addEventListener("pointerup", kraj);
      rucka.addEventListener("pointercancel", kraj);
    },
    [sirine, panel],
  );

  /** Rub strelicama, za tipkovnicu. @param {any} e @param {"lijevo" | "desno"} strana */
  const rubTipkom = useCallback(
    (e, strana) => {
      const korak = e.key === "ArrowRight" ? 24 : e.key === "ArrowLeft" ? -24 : 0;
      if (!korak) return;
      e.preventDefault();
      e.stopPropagation();
      const druga = strana === "lijevo" ? (panel ? sirine.desno : 0) : sirine.lijevo;
      setSirine((s) => {
        const d = strana === "lijevo" ? korak : -korak;
        let v = s[strana] + d;
        /* Zbirka između uske i najmanje pune širine ne staje: strelica je
           prebaci s jedne na drugu. */
        if (strana === "lijevo" && d < 0 && s.lijevo <= LIJEVO_NAJMANJE) v = USKA;
        if (strana === "lijevo" && d > 0 && s.lijevo <= USKA) v = LIJEVO_NAJMANJE;
        return { ...s, [strana]: omediSirinu(strana, v, druga) };
      });
    },
    [sirine, panel],
  );

  /** Izvorno ime stalne police, ono koje vrijedi kad vlastitoga nema. @param {string} id */
  const izvornoIme = useCallback(
    (id) =>
      id === "srca"
        ? t("Označeno srcem")
        : id === HRVATSKE
          ? t("Hrvatske pjesme")
          : id === BFL
            ? t("BFL zvukovi")
            : id === BFL_GLAZBA
              ? t("BFL glazba")
              : t("Sve ostale pjesme"),
    [t],
  );

  const preimenuj = useCallback(() => {
    const r = preimenujZa;
    if (!r) return;
    const ime = r.ime.trim();
    if (r.vrsta === "lista") {
      if (!ime) return;
      setListe((l) => l.map((x) => (x.id === r.id ? { ...x, naslov: ime } : x)));
    } else {
      /* Prazno ili izvorno ime briše vlastito, pa polica opet prati jezik. */
      setNazivi((n) => {
        const novi = { ...n };
        if (ime && ime !== izvornoIme(r.id)) novi[r.id] = ime;
        else delete novi[r.id];
        return novi;
      });
    }
    setPreimenujZa(null);
  }, [preimenujZa, izvornoIme]);

  /** @param {{ id: string, vrsta: string, naslov: string, pjesme: string[] }} p */
  const zatraziBrisanjePolice = useCallback(
    (p) => {
      const { odlaze, ostaju } = stoOdlazi(p, liste, srca);
      setSPjesmama(false);
      setGreskaPolice("");
      setBrisiPolicu({
        id: p.id,
        vrsta: p.vrsta,
        naslov: p.naslov,
        /* Samo ono što u zbirci doista stoji; popis zna pamtiti i uklonjeno. */
        odlaze: odlaze.filter((id) => poId.has(id)),
        ostaju,
      });
    },
    [liste, srca, poId],
  );

  /**
   * Brisanje vlastitoga popisa, ili pražnjenje srca i glavnih mapa.
   *
   * Vlastiti popis nestaje, a pjesme s njim samo kad je kvačica označena.
   * Glavna mapa ostaje, a iz zbirke odlazi sve u njoj što nije u nekom popisu
   * ili u srcima. Srca se samo isprazne: pjesme su i dalje u glavnim mapama.
   * Pjesme odlaze jedna po jedna, istim putem kao „Ukloni iz zbirke”.
   */
  const obrisiPolicu = useCallback(async () => {
    const b = brisiPolicu;
    if (!b || brisemPolicu) return;
    const zaBrisati = b.vrsta === "srca" || (b.vrsta === "lista" && !sPjesmama) ? [] : b.odlaze;
    setGreskaPolice("");
    setBrisemPolicu({ gotovo: 0, ukupno: zaBrisati.length });

    /** @type {Set<string>} */
    const obrisane = new Set();
    let greska = "";
    for (const id of zaBrisati) {
      svirac.izbaci(id);
      try {
        await ukloniPjesmu(id);
        obrisane.add(id);
      } catch (e) {
        greska = e && /** @type {any} */ (e).message ? String(/** @type {any} */ (e).message) : t("Pjesma se nije dala ukloniti.");
        break;
      }
      setBrisemPolicu({ gotovo: obrisane.size, ukupno: zaBrisati.length });
    }

    const bez = (/** @type {string[]} */ niz) => niz.filter((x) => !obrisane.has(x));
    setSrca((s) => (b.vrsta === "srca" ? [] : bez(s)));
    /* Popis se ne briše ako je koja pjesma zapela: ostaje, s onim što nije otišlo. */
    setListe((l) =>
      l
        .filter((x) => greska || !(b.vrsta === "lista" && x.id === b.id))
        .map((x) => ({ ...x, pjesme: bez(x.pjesme) })),
    );
    if (obrisane.size) {
      setJezici((j) => {
        const novi = { ...j };
        for (const id of obrisane) delete novi[id];
        return novi;
      });
      await ucitajPopis();
    }
    setBrisemPolicu(null);

    if (greska) {
      setGreskaPolice(greska);
      setBrisiPolicu((x) => x && { ...x, odlaze: bez(x.odlaze) });
      return;
    }
    if (b.vrsta === "lista" && otvoreno.vrsta === "lista" && otvoreno.id === b.id) {
      setOtvoreno({ vrsta: "mapa", id: HRVATSKE });
    }
    setBrisiPolicu(null);
  }, [brisiPolicu, brisemPolicu, sPjesmama, ucitajPopis, t, otvoreno]);

  /* ---------- prikaz ---------- */

  /* Okvir za dodavanje stoji u svim trima granama prikaza, jer se pjesma
     dodaje i kad je zbirka prazna. Nije grid ćelija nego `position: fixed`, pa
     ne pomiče ništa ispod sebe. */
  const okvirDodaj =
    PREUZIMAC && dodajOtvoren ? (
      <Suspense fallback={null}>
        <Dodaj
          pocetneVeze={podijeljeno}
          naZatvori={() => {
            setDodajOtvoren(false);
            setPodijeljeno("");
          }}
          naDodano={ucitajPopis}
          naPusti={(id) => pusti([id], 0, "")}
        />
      </Suspense>
    ) : null;

  const okvirVeze = vezeOtvorene ? (
    <Suspense fallback={null}>
      <Poveznice pjesme={sve} naZatvori={() => setVezeOtvorene(false)} />
    </Suspense>
  ) : null;

  /* Uvoz mijenja zbirku pod rukom, pa se po njegovu zatvaranju popis čita
     iznova, isto kao poslije preuzimanja. S datotekom s računala stignu i
     vlastiti popisi, a njih drži ova stranica, pa se ovdje i spajaju. */
  const okvirUvoz =
    NA_UREDAJU && uvozOtvoren ? (
      <Suspense fallback={null}>
        <Uvoz
          ukupno={sve.length}
          naZatvori={() => setUvozOtvoren(false)}
          naUvezeno={(/** @type {any} */ r) => {
            const stigle = ((r && r.liste) || []).filter(
              (/** @type {any} */ l) => !String(l.id).startsWith(SIJANI_POPIS),
            );
            if (stigle.length) setListe((l) => spojiListe(l, stigle));
            ucitajPopis();
          }}
        />
      </Suspense>
    ) : null;

  /** Tipka koja taj okvir otvara. @param {string} [razred] */
  const tipkaDodaj = (razred) =>
    PREUZIMAC ? (
      <button
        type="button"
        className={"gdodajtipka" + (razred ? " " + razred : "")}
        aria-label={t("Dodaj pjesmu")}
        onClick={() => setDodajOtvoren(true)}
      >
        <ListPlus size={17} aria-hidden="true" />
        <span>{t("Dodaj pjesmu")}</span>
      </button>
    ) : null;

  /** Njezin par na uređaju: ondje se zbirka ne preuzima nego unosi. @param {string} [razred] */
  const tipkaUvoz = (razred) =>
    NA_UREDAJU ? (
      <button
        type="button"
        className={"gdodajtipka" + (razred ? " " + razred : "")}
        aria-label={t("Zbirka na uređaju")}
        onClick={() => setUvozOtvoren(true)}
      >
        <FolderInput size={17} aria-hidden="true" />
        <span>{t("Zbirka")}</span>
      </button>
    ) : null;

  if (ucitavam) {
    return (
      <div className="glazba">
        <div />
        <div className="gporuka">
          <p>{t("Otvaram zbirku…")}</p>
        </div>
        <div />
        {okvirDodaj}
        {okvirUvoz}
        {okvirVeze}
      </div>
    );
  }

  const uska = sirine.lijevo <= USKA;
  const razredi =
    "gsadrzaj" + (panel ? " spanelom" : "") + (zbirkaOtvorena ? " szbirkom" : "") + (uska ? " uska" : "");

  /** Natpis vrste police, iznad naslova i ispod njega u zbirci. @param {string} vrsta */
  const vrstaPolice = (vrsta) =>
    vrsta === "izvodac" ? t("Izvođač") : vrsta === "mapa" || vrsta === "sve" ? t("Mapa") : t("Popis");

  /* Naslov stupca kojim se popis poreda. Obična funkcija, a ne komponenta,
     jer bi React komponentu opisanu unutar Lucifyja pri svakom prikazu
     smatrao novom vrstom i odmontirao je, kao što je opisano i uz izbornik
     bilježaka. Prije je poredak birao `<select>`, koji otvara popis
     operacijskoga sustava, bijel i četvrtast, pa je iz Lucifyja iskakao.
     @param {string} id @param {string} ime @param {string} [razred] */
  const zaglavlje = (id, ime, razred) => {
    const on = poredak === id;
    return (
      <button
        type="button"
        className={"gporedaj" + (razred ? " " + razred : "") + (on ? " on" : "")}
        aria-label={t("Poredaj po: ") + ime + (on && !silazno ? ", od najmanjega" : "")}
        onClick={() => {
          if (on) setSilazno((v) => !v);
          else {
            setPoredak(id);
            /* Naslov se prvi put očekuje od A do Ž, a datum i trajanje od
               najvećega, jer „nedavno dodano” znači najnovije na vrhu. */
            setSilazno(id !== "naslov");
          }
        }}
      >
        <span>{ime}</span>
        {on ? (
          <ChevronDown size={13} className={silazno ? undefined : "gore"} aria-hidden="true" />
        ) : null}
      </button>
    );
  };

  return (
    <div className="glazba">
      <div className="gvrh">
        {/* Znak stoji lijevo od svega, kao u svakom sviraču, i ne pomiče se
            sa suženjem zaslona: tipka za zbirku iskoči desno od njega. */}
        <div className="gznak">
          <Znak mjera={24} />
          <b>Lucify</b>
        </div>
        {/* Jelovnik namjenske aplikacije. Otkad prozor nema sustavske
            naslovne trake, nema ni retka s jelovnikom, pa je ovo jedina vrata
            mapi zbirke koja se ne otvaraju Altom. Otvara ga prozor, a ne
            stranica: ona samo pokuca na vlastiti poslužitelj. */}
        {NAMJENSKA ? (
          <button
            type="button"
            className="gikona gjelovniktipka"
            aria-label={t("Jelovnik")}
            onClick={() => {
              fetch("/jelovnik", { method: "POST" }).catch(() => {
                /* Nema li poslužitelja, nema ni jelovnika; Alt i dalje radi. */
              });
            }}
          >
            <MoreHorizontal size={19} aria-hidden="true" />
          </button>
        ) : null}
        <button
          type="button"
          className="gikona zbirkatipka"
          aria-label={t("Zbirka")}
          onClick={() => setZbirkaOtvorena((v) => !v)}
        >
          <ListMusic size={19} aria-hidden="true" />
        </button>
        <label className="gtrazi">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={trazi}
            placeholder={t("Što želiš slušati?")}
            aria-label={t("Traži po zbirci")}
            autoComplete="off"
            onChange={(e) => {
              const upisano = e.target.value;
              setTrazi(upisano);
              if (upisano.trim()) {
                /* Traži se po cijeloj zbirci, a zapamti se odakle se krenulo. */
                if (otvoreno.id !== "sve") prijeTrazenja.current = otvoreno;
                setOtvoreno({ vrsta: "sve", id: "sve" });
              } else if (prijeTrazenja.current) {
                setOtvoreno(prijeTrazenja.current);
                prijeTrazenja.current = null;
              }
            }}
          />
        </label>
        <div className="desno">
          {/* Jezik: dvije riječi, pa nema izbornika nego tipka koja ih
              izmjenjuje. Piše ono na što se prelazi, a ne ono što je sada, jer
              se u tipku gleda kad se hoće drugo. */}
          <button
            type="button"
            className="gikona gjeziktipka"
            aria-label={jezik === "hr" ? "Switch to English" : "Prebaci na hrvatski"}
            title={jezik === "hr" ? "Switch to English" : "Prebaci na hrvatski"}
            onClick={() => jezikStanje.postavi(jezikStanje.drugi())}
          >
            <span aria-hidden="true">{jezik === "hr" ? "EN" : "HR"}</span>
            <Globe size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="gdodajtipka"
            aria-label={t("Poveznice")}
            onClick={() => setVezeOtvorene(true)}
          >
            <Link2 size={17} aria-hidden="true" />
            <span>{t("Poveznice")}</span>
          </button>
          {tipkaDodaj()}
          {tipkaUvoz()}
          {/* Pripremi nove pjesme i otvori dva prozora: povuku se iz jednoga u
              drugi, i to je cijeli prijenos na mobitel (`electron/mobitel.mjs`). */}
          {NAMJENSKA ? (
            <button
              type="button"
              className="gdodajtipka"
              aria-label={t("Na mobitel")}
              onClick={() => {
                fetch("/mobitel", { method: "POST" }).catch(() => {});
              }}
            >
              <Smartphone size={17} aria-hidden="true" />
              <span>{t("Na mobitel")}</span>
            </button>
          ) : null}
          {/* Samo na objavljenoj stranici: ondje se pjesma ne može preuzeti
              poveznicom, jer iza stranice nema ni yt-dlpa ni ffmpega. Zbirka se
              ondje unosi gotova, a slaže je namjenska aplikacija. Tko je već u
              njoj, ili na `npm run dev`, nema što preuzimati. */}
          {!PREUZIMAC ? (
            <a
              className="gdodajtipka"
              href={IZDANJA}
              target="_blank"
              rel="noreferrer"
              aria-label={t("Lucify za računalo")}
            >
              <Download size={17} aria-hidden="true" />
              <span>{t("Za računalo")}</span>
            </a>
          ) : null}
          <button
            type="button"
            className="gikona gplocatipka"
            aria-pressed={panel}
            aria-label={t("Ploča sa strane")}
            onClick={() => setPanel((v) => !v)}
          >
            <PanelRight size={19} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        className={razredi}
        ref={sadrzajRef}
        style={stil({ "--lijevo": sirine.lijevo + "px", "--desno": sirine.desno + "px" })}
      >
        <div
          className="gzastor"
          onClick={() => {
            setZbirkaOtvorena(false);
            setPanel(false);
          }}
        />

        {/* Rubovi između stupaca, koji se vuku mišem. Stoje u razmaku među
            stupcima, a ne u samim stupcima, jer ovi imaju vlastiti klizač pa bi
            rub s njima i klizio. Dvoklik vraća zadanu širinu. */}
        <div
          className="grub lijevi"
          role="separator"
          aria-orientation="vertical"
          aria-label={t("Širina zbirke")}
          aria-valuenow={sirine.lijevo}
          tabIndex={0}
          onPointerDown={(e) => vuciRub(e, "lijevo")}
          onKeyDown={(e) => rubTipkom(e, "lijevo")}
          onDoubleClick={() => setSirine((s) => ({ ...s, lijevo: LIJEVO }))}
        />
        {panel ? (
          <div
            className="grub desni"
            role="separator"
            aria-orientation="vertical"
            aria-label={t("Širina ploče sa strane")}
            aria-valuenow={sirine.desno}
            tabIndex={0}
            onPointerDown={(e) => vuciRub(e, "desno")}
            onKeyDown={(e) => rubTipkom(e, "desno")}
            onDoubleClick={() => setSirine((s) => ({ ...s, desno: DESNO }))}
          />
        ) : null}

        <nav className="gzbirka" aria-label={t("Zbirka")}>
          <div className="gzglava">
            {/* U uskom stupcu glava je samo tipka koja zbirku opet raširi. */}
            <button
              type="button"
              className="gprosiri"
              aria-label={t("Raširi zbirku")}
              title={t("Raširi zbirku")}
              onClick={() => setSirine((s) => ({ ...s, lijevo: LIJEVO }))}
            >
              <Library size={20} aria-hidden="true" />
            </button>
            <ListMusic size={18} aria-hidden="true" />
            <span className="gzime">{t("Tvoja zbirka")}</span>
            <button
              type="button"
              className="novi"
              aria-label={t("Novi popis")}
              onClick={() => zatraziPopis()}
            >
              <Plus size={18} aria-hidden="true" />
            </button>
          </div>

          <div className="gfiltar">
            {[
              ["sve", t("Sve")],
              ["liste", t("Popisi")],
              ["izvodaci", t("Izvođači")],
            ].map(([id, ime]) => (
              <button
                key={id}
                type="button"
                className="gcip"
                aria-pressed={filtar === id}
                onClick={() => setFiltar(id)}
              >
                {ime}
              </button>
            ))}
          </div>

          <div className="gzpretraga">
            <input
              type="search"
              value={traziZbirku}
              placeholder={t("Traži u zbirci")}
              aria-label={t("Traži u zbirci")}
              autoComplete="off"
              onChange={(e) => setTraziZbirku(e.target.value)}
            />
          </div>

          <div className="gpopis">
            {(crtajZbirku ? viđene : []).map((p) => {
              const prve = omotiPolica.get(p.id) || [];
              const ovdjeSvira = p.id === policaKojaSvira;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={
                    "gstavka" +
                    (ovdjeSvira ? " svira" : "") +
                    (vucemPolicu === p.id ? " vuce" : "") +
                    (nadPolicom && nadPolicom.id === p.id && vucemPolicu !== p.id
                      ? nadPolicom.iza
                        ? " nad-iza"
                        : " nad-ispred"
                      : "")
                  }
                  aria-current={p.id === polica.id ? "true" : undefined}
                  title={uska ? p.naslov : undefined}
                  /* Police se slažu povlačenjem, kao u glazbenim programima. Na
                     dodir povlačenja nema, pa ondje isto rade „Pomakni gore” i
                     „Pomakni dolje” iz izbornika, na dugi dodir. */
                  draggable
                  onDragStart={(e) => {
                    setVucemPolicu(p.id);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", p.naslov);
                  }}
                  onDragOver={(e) => {
                    if (!vucemPolicu) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    const r = e.currentTarget.getBoundingClientRect();
                    const iza = e.clientY > r.top + r.height / 2;
                    if (!nadPolicom || nadPolicom.id !== p.id || nadPolicom.iza !== iza) {
                      setNadPolicom({ id: p.id, iza });
                    }
                  }}
                  onDrop={(e) => {
                    if (!vucemPolicu) return;
                    e.preventDefault();
                    const r = e.currentTarget.getBoundingClientRect();
                    pomakniPolicu(vucemPolicu, p.id, e.clientY > r.top + r.height / 2);
                    setVucemPolicu(null);
                    setNadPolicom(null);
                  }}
                  onDragEnd={() => {
                    setVucemPolicu(null);
                    setNadPolicom(null);
                  }}
                  onContextMenu={(e) => otvoriJelovnikPolice(e, p)}
                  onClick={() => {
                    setOtvoreno({ vrsta: p.vrsta, id: p.id });
                    setTrazi("");
                    prijeTrazenja.current = null;
                    setZbirkaOtvorena(false);
                  }}
                >
                  <Omot ime={p.naslov} mozaik={p.vrsta === "izvodac" ? prve.slice(0, 1) : prve} />
                  <span>
                    <b>{p.naslov}</b>
                    <span>
                      {vrstaPolice(p.vrsta)} &middot; {p.pjesme.length}{" "}
                      {pjesama(p.pjesme.length, jezik)}
                    </span>
                  </span>
                  {/* Isti stupci kao u retku pjesme, uz popis s kojega svira. */}
                  {ovdjeSvira && svira ? <Stupci /> : null}
                </button>
              );
            })}
            {crtajZbirku && viđene.length === 0 ? <p className="gprazno">{t("Ništa pod tim imenom.")}</p> : null}
          </div>
        </nav>

        <main
          className="gglavno"
          ref={glavnoRef}
          onWheel={() => {
            rucnoPomaknuto.current = Date.now();
          }}
          onTouchMove={() => {
            rucnoPomaknuto.current = Date.now();
          }}
        >
          <header className="gzaglavlje" style={stil({ "--ton": ton(polica.naslov) })}>
            <Omot
              velik
              ime={polica.naslov}
              mozaik={polica.vrsta === "izvodac" ? mozaik.slice(0, 1) : mozaik}
            />
            <div className="gnatpisi">
              <div className="vrsta">{vrstaPolice(polica.vrsta)}</div>
              <h1>{polica.naslov}</h1>
              <div className="mjere">
                <b>Lucify</b>
                <span className="tocka">&middot;</span>
                {prikazane.length} {pjesama(prikazane.length, jezik)}
                {trajanjePolice ? (
                  <>
                    <span className="tocka">&middot;</span>
                    {koliko(trajanjePolice)}
                  </>
                ) : null}
              </div>
            </div>
          </header>

          <div className="galatke">
            <button
              type="button"
              className="gpusti"
              aria-label={svira ? t("Zaustavi") : t("Pusti")}
              disabled={!prikazane.length}
              onClick={() => {
                const isti = sada && prikazane.some((p) => p.id === sada.id) && red.length;
                if (isti) prekidac();
                else if (prikazane.length) pusti(prikazane.map((p) => p.id), 0, polica.id);
              }}
            >
              {svira ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" />}
            </button>
            <button
              type="button"
              className="gikona"
              aria-pressed={mijesaj}
              aria-label={t("Nasumično")}
              onClick={() => {
                svirac.postaviMijesaj(!mijesaj);
              }}
            >
              <Shuffle size={22} aria-hidden="true" />
            </button>

            {/* Mjerač vremena stoji uz desni rub alatki, jer se ne dira pri
                svakoj pjesmi nego jednom, na početku slušanja. */}
            <div className="gmjerac">
              <button
                type="button"
                className={"gikona" + (imaMjerac ? " gtraje" : "")}
                aria-expanded={!!mjeracOtvoren}
                aria-label={t("Mjerač vremena")}
                title={t("Zaustavi glazbu nakon zadanog vremena")}
                onClick={(e) => {
                  e.stopPropagation();
                  if (mjeracOtvoren) {
                    setMjeracOtvoren(null);
                    return;
                  }
                  /* Izbornik se ravna po desnom rubu gumba, jer i gumb stoji uz
                     desni rub. Najveća visina računa se odmah, pa na niskom
                     prozoru izbornik dobije vlastiti klizač umjesto da mu zadnji
                     redak ostane ispod ruba zaslona.
                     Ako je ispod tijesno, a iznad ima više mjesta, visi s gornje
                     strane gumba. Tada se mjesto zadaje odozdo, pa se visina
                     izbornika ne mora znati unaprijed, a ona ovisi o tome je li
                     mjerač postavljen. */
                  const r = e.currentTarget.getBoundingClientRect();
                  const ispod = window.innerHeight - r.bottom - 18;
                  const iznad = r.top - 18;
                  const gore = ispod < 260 && iznad > ispod;
                  setMjeracOtvoren({
                    x: Math.max(8, r.right - 232),
                    y: gore ? window.innerHeight - r.top + 6 : r.bottom + 6,
                    visina: gore ? iznad : ispod,
                    gore,
                  });
                }}
              >
                <Clock size={22} aria-hidden="true" />
                <MjeracOdbroj t={t} />
              </button>

              {mjeracOtvoren ? (
                <div
                  className="gjelovnik gmjerilo"
                  style={{
                    left: mjeracOtvoren.x,
                    top: mjeracOtvoren.gore ? "auto" : mjeracOtvoren.y,
                    bottom: mjeracOtvoren.gore ? mjeracOtvoren.y : "auto",
                    maxHeight: mjeracOtvoren.visina,
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <h6>{t("Zaustavi glazbu nakon")}</h6>
                  {MJERILA.map((m) => (
                    <button key={m} type="button" onClick={() => postaviMjerac(m)}>
                      {trajanjeRijecju(m, jezik)}
                    </button>
                  ))}
                  <button
                    type="button"
                    aria-current={mjeracKraj ? "true" : undefined}
                    onClick={() => {
                      svirac.mjeracDoKraja();
                      setMjeracOtvoren(null);
                    }}
                  >
                    {t("Do kraja pjesme")}
                  </button>
                  <hr />
                  {/* Vlastito vrijeme, jer šest ponuđenih trajanja ne pogađa
                      svaki put ono koliko se doista kani slušati. */}
                  <form
                    className="gvlastito"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const n = Math.round(Number(vlastito));
                      if (n > 0) postaviMjerac(Math.min(n, 600));
                    }}
                  >
                    <input
                      type="number"
                      min="1"
                      max="600"
                      inputMode="numeric"
                      value={vlastito}
                      aria-label={t("Vlastito vrijeme u minutama")}
                      onChange={(e) => setVlastito(e.target.value)}
                    />
                    <span>min</span>
                    <button type="submit">{t("Postavi")}</button>
                  </form>
                  {imaMjerac ? (
                    <>
                      <hr />
                      <button
                        type="button"
                        onClick={() => {
                          svirac.ugasiMjerac();
                          setMjeracOtvoren(null);
                        }}
                      >
                        {t("Isključi mjerač")}
                      </button>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          <div className="gtablica">
            <div className="gredak gzaglavljeredka">
              <span className="gbroj">#</span>
              {zaglavlje("naslov", t("Naslov"))}
              <span className="stupac">{t("Razdoblje i izvor")}</span>
              {zaglavlje("dodano", t("Dodano"), "dodano")}
              {zaglavlje("trajanje", t("Trajanje"), "kraj")}
            </div>

            <Retci broj={prikazane.length} mjera={mjeraRedaka}>
              {(i) => {
                const p = prikazane[i];
                const jeSada = i === sadaRedak;
                return (
                  <Redak
                    key={kljucevi[i]}
                    p={p}
                    i={i}
                    mjesto={mjesta[i]}
                    jeSada={jeSada}
                    tece={jeSada && svira}
                    srcem={srcaSkup.has(p.id)}
                    otvoren={!!jelovnik && jelovnik.id === p.id && jelovnik.mjesto === mjesta[i]}
                    mreza={mreza}
                    t={t}
                    naPusti={pustiRedak}
                    naSrce={srce}
                    naJelovnik={otvoriJelovnik}
                  />
                );
              }}
            </Retci>

            {prikazane.length === 0 ? (
              trazi.trim() ? (
                <p className="gprazno">{t("Ništa za „") + trazi.trim() + "”."}</p>
              ) : sve.length ? (
                <p className="gprazno">{t("U ovom popisu još nema ničega.")}</p>
              ) : (
                /* Prazna zbirka objašnjava se ovdje, unutar popisa, a ne preko
                   cijeloga zaslona: gornja traka mora ostati vidljiva, jer na
                   objavljenoj stranici u njoj stoje „Poveznice”, a one su ondje
                   jedino što je od zbirke ostalo. */
                <div className="gporuka gpraznozbirka">
                  {NAMJENSKA ? (
                    <>
                      <p>
                        Zbirka je prazna. Snimke stoje u mapi zbirke, koja se otvara iz
                        jelovnika: <b>Lucify &rarr; Otvori mapu zbirke</b>. Ondje se mogu i
                        samo prekopirati, a Lucify ih pokupi pri idućem otvaranju.
                      </p>
                      <p>
                        {t("Najlakše ide poveznicom s YouTubea, tipkom")} <b>{t("Dodaj pjesmu")}</b> gore.
                      </p>
                    </>
                  ) : ANDROID ? (
                    /* Na Androidu nema ni mape ni `npm` naredbi: pjesma ulazi
                       poveznicom, dijeljenjem iz YouTubea ili uvozom s računala. */
                    <>
                      <p>{t("Zbirka je prazna, jer je na ovom uređaju još nema.")}</p>
                      <p>
                        {t("Najlakše ide poveznicom s YouTubea, tipkom")} <b>{t("Dodaj pjesmu")}</b>,{" "}
                        {t("ili iz same aplikacije YouTube: Dijeli → Lucify.")}
                      </p>
                      <p>
                        {t("S računala: spoji mobitel USB-om, u Lucifyju na računalu stisni „Na mobitel” i povuci pjesme.")}
                      </p>
                      <p className="gpraznotipke">
                        {tipkaDodaj()}
                        {tipkaUvoz()}
                      </p>
                    </>
                  ) : PREUZIMAC ? (
                    <>
                      <p>
                        {t("Zbirka je prazna. Snimke stoje u")} <code>Glazba/Zvuk/</code>, a ta mapa
                        nije u gitu, jer je glazba tuđe autorsko djelo.
                      </p>
                      <p>
                        <code>npm run glazba -- --uvezi &quot;putanja/do/mape&quot;</code>
                      </p>
                      <p>{t("Ili jednu po jednu, tipkom")} <b>{t("Dodaj pjesmu")}</b> gore.</p>
                    </>
                  ) : (
                    <>
                      <p>
                        Zbirka je prazna, jer je na ovom uređaju još nema. Glazba ne dolazi
                        odavde: snimke su tuđe autorsko djelo, pa ne idu ni u git ni na
                        objavljenu stranicu. Zbirku nosi sam uređaj, i unese se jednom.
                      </p>
                      <p>
                        {t("Mapu slaže Lucify za računalo, naredbom")} <code>npm run izvezi</code>.
                        Prenesi je na ovaj uređaj i otvori <b>{t("Zbirka")}</b> gore.
                      </p>
                      <p className="gpraznotipke">
                        {tipkaUvoz()}
                        <button
                          type="button"
                          className="gdodajtipka"
                          onClick={() => setVezeOtvorene(true)}
                        >
                          <Link2 size={17} aria-hidden="true" />
                          <span>{t("Otvori poveznice")}</span>
                        </button>
                        <a className="gdodajtipka" href={IZDANJA} target="_blank" rel="noreferrer">
                          <Download size={17} aria-hidden="true" />
                          <span>{t("Lucify za računalo")}</span>
                        </a>
                      </p>
                    </>
                  )}
                </div>
              )
            ) : null}
          </div>
        </main>

        {panel ? (
          <aside className="gpanel" aria-label={t("Sad svira")}>
            <div className="gvrhploce">
              <h2>{t("Sad svira")}</h2>
            </div>
            {sada ? (
              <>
                <Omot ime={sada.naslov} slika={sada.omot} klasa="veliki" velik />
                <div className="gime">{sada.naslov}</div>
                <div className="izvodac">{sada.izvodac}</div>
                <PonoviPjesmu t={t} ukljuceno={ponovi === "jedna"} />

                {sada.razdoblje || sada.biljeska ? (
                  <div className="gkartica">
                    <h3>{t("Uz slušanje")}</h3>
                    {sada.razdoblje ? <span className="rub">{sada.razdoblje}</span> : null}
                    {sada.biljeska ? <p>{sada.biljeska}</p> : null}
                  </div>
                ) : null}

                <div className="gkartica">
                  <h3>{t("Zapis")}</h3>
                  <p>{sada.izvorniNaslov}</p>
                  {sada.yt && mreza ? (
                    <p style={{ marginTop: 8 }}>
                      <a
                        className="gizvor"
                        href={"https://www.youtube.com/watch?v=" + sada.yt}
                        target="_blank"
                        rel="noreferrer noopener"
                      >
                        {t("Otvori izvornik na YouTubeu")}
                      </a>
                    </p>
                  ) : null}
                </div>

                {(() => {
                  const jos = sve
                    .filter((x) => x.izvodac === sada.izvodac && x.id !== sada.id)
                    .slice(0, 5);
                  if (!jos.length) return null;
                  return (
                    <div className="gkartica">
                      <h3>Još od {sada.izvodac}</h3>
                      <div className="gjos">
                        {jos.map((x) => (
                          <button
                            key={x.id}
                            type="button"
                            onClick={() => pusti([x.id, ...jos.filter((y) => y.id !== x.id).map((y) => y.id)], 0, "")}
                          >
                            <Omot ime={x.naslov} slika={x.omot} />
                            <span>
                              <b>{x.naslov}</b>
                              <span>{mmss(x.trajanje)}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </>
            ) : (
              <p className="gprazno">{t("Ništa ne svira. Odaberi pjesmu s popisa.")}</p>
            )}
          </aside>
        ) : null}
      </div>

      <div
        className={"gsvirac" + (puniSvirac ? " puni" : "") + (sada ? "" : " prazan")}
        style={stil({ "--ton": sada ? ton(sada.naslov) : 210 })}
      >
        {/* Samo na mobitelu: kartica se dodiruje da se svirač otvori preko
            cijeloga zaslona. Tipka pokriva omot i natpis, ali ne i srce ni
            puštanje — oni nad njom imaju svoj sloj. */}
        {sada ? (
          <button
            type="button"
            className="gotvorisvirac"
            aria-label={t("Otvori svirač")}
            onClick={() => setPuniSvirac(true)}
          />
        ) : null}

        <div className="gpunivrh">
          <button
            type="button"
            className="gikona gspusti"
            aria-label={t("Zatvori svirač")}
            onClick={() => setPuniSvirac(false)}
          >
            <ChevronDown size={24} aria-hidden="true" />
          </button>
          <span className="gpunislog">{t("Sad svira")}</span>
        </div>

        <div className="gsada">
          {sada ? (
            <>
              <Omot ime={sada.naslov} slika={sada.omot} velik={puniSvirac} />
              <span className="tekst">
                <b>{sada.naslov}</b>
                <span>{sada.izvodac}</span>
              </span>
              <button
                type="button"
                className={"gsrce" + (srca.includes(sada.id) ? " puno" : "")}
                aria-label={srca.includes(sada.id) ? t("Makni iz srca") : t("Označi srcem")}
                aria-pressed={srca.includes(sada.id)}
                onClick={() => srce(sada.id)}
              >
                <Heart size={16} fill={srca.includes(sada.id) ? "currentColor" : "none"} />
              </button>
            </>
          ) : null}
        </div>

        <div className="gsredina">
          <div className="gtipke">
            <button
              type="button"
              className="gikona"
              aria-pressed={mijesaj}
              aria-label={t("Nasumično")}
              onClick={() => {
                svirac.postaviMijesaj(!mijesaj);
              }}
            >
              <Shuffle size={17} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="gikona"
              aria-label={t("Prethodna")}
              disabled={!red.length}
              onClick={() => pomakni(-1)}
            >
              <SkipBack size={18} fill="currentColor" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="gsvira"
              aria-label={svira ? t("Zaustavi") : t("Pusti")}
              onClick={prekidac}
            >
              {svira ? (
                <Pause size={17} fill="currentColor" />
              ) : (
                <Play size={17} fill="currentColor" />
              )}
            </button>
            <button
              type="button"
              className="gikona"
              aria-label={t("Sljedeća")}
              disabled={!red.length}
              onClick={() => pomakni(1)}
            >
              <SkipForward size={18} fill="currentColor" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="gikona"
              aria-pressed={ponovi !== "ne"}
              aria-label={
                ponovi === "ne"
                  ? t("Ponavljanje isključeno")
                  : ponovi === "sve"
                    ? t("Ponavljaj popis")
                    : t("Ponavljaj pjesmu")
              }
              onClick={() => svirac.sljedecePonavljanje()}
            >
              {ponovi === "jedna" ? (
                <Repeat1 size={17} aria-hidden="true" />
              ) : (
                <Repeat size={17} aria-hidden="true" />
              )}
            </button>
          </div>

          <Vrijeme t={t} />
        </div>

        {/* Samo u otvorenom sviraču na mobitelu; na računalu stoji u ploči „Sad svira”. */}
        {sada ? <PonoviPjesmu t={t} ukljuceno={ponovi === "jedna"} /> : null}

        <Glasnoca t={t} />
      </div>

      {/* Donja traka postoji samo na mobitelu, gdje se za zbirku i svirač
          nema gdje drugdje uhvatiti: zbirka je ondje ladica, a svirač kartica.
          Tri odredišta su tri stvari koje Lucify doista ima, pa traka ne
          obećava sobe kojih nema. */}
      <nav className="gtraka" aria-label={t("Glavno kretanje")}>
        <button
          type="button"
          className={"gtrakatipka" + (zbirkaOtvorena ? " on" : "")}
          aria-current={zbirkaOtvorena ? "page" : undefined}
          onClick={() => {
            setPuniSvirac(false);
            setZbirkaOtvorena(true);
          }}
        >
          <Library size={21} aria-hidden="true" />
          <span>{t("Zbirka")}</span>
        </button>
        <button
          type="button"
          className={"gtrakatipka" + (!zbirkaOtvorena && !puniSvirac ? " on" : "")}
          aria-current={!zbirkaOtvorena && !puniSvirac ? "page" : undefined}
          onClick={() => {
            setPuniSvirac(false);
            setZbirkaOtvorena(false);
          }}
        >
          <ListMusic size={21} aria-hidden="true" />
          <span>{t("Popis")}</span>
        </button>
        <button
          type="button"
          className={"gtrakatipka" + (puniSvirac ? " on" : "")}
          aria-current={puniSvirac ? "page" : undefined}
          disabled={!sada}
          onClick={() => {
            setZbirkaOtvorena(false);
            setPuniSvirac(true);
          }}
        >
          <Disc3 size={21} aria-hidden="true" />
          <span>{t("Sad svira")}</span>
        </button>
      </nav>

      {noviPopisZa !== null ? (
        <div className="gokvir" onClick={() => setNoviPopisZa(null)}>
          <form
            className="gkutija"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              napraviPopis();
            }}
          >
            <h2>{t("Novi popis")}</h2>
            <label htmlFor="gnovoime">{t("Kako se zove?")}</label>
            <input
              id="gnovoime"
              value={novoIme}
              autoFocus
              maxLength={60}
              onChange={(e) => setNovoIme(e.target.value)}
            />
            {noviPopisZa.length ? (
              <p className="uz">
                U njega odmah ide {noviPopisZa.length}{" "}
                {pjesama(noviPopisZa.length, jezik)}.
              </p>
            ) : null}
            <div className="gdno">
              <button type="button" className="blijedo" onClick={() => setNoviPopisZa(null)}>
                {t("Odustani")}
              </button>
              <button type="submit" className="glavna" disabled={!novoIme.trim()}>
                {t("Napravi")}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {okvirDodaj}
      {okvirUvoz}
      {okvirVeze}

      {jelovnik && jelovnik.polica ? (
        <div
          className="gjelovnik"
          style={{
            left: jelovnik.x,
            top: jelovnik.gore ? "auto" : jelovnik.y,
            bottom: jelovnik.gore ? jelovnik.y : "auto",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {(() => {
            const p = police.find((x) => x.id === jelovnik.polica.id);
            if (!p) return null;
            /* Gore i dolje za jedno mjesto među onima koje se vide, jer se
               samo ondje vidi i da se pomaknulo. */
            const vidljive = viđene.map((x) => x.id);
            const k = vidljive.indexOf(p.id);
            const imeIzvodaca = p.vrsta === "izvodac";
            return (
              <>
                <button
                  type="button"
                  disabled={k <= 0}
                  onClick={() => {
                    pomakniPolicu(p.id, vidljive[k - 1], false);
                    setJelovnik(null);
                  }}
                >
                  {t("Pomakni gore")}
                </button>
                <button
                  type="button"
                  disabled={k < 0 || k >= vidljive.length - 1}
                  onClick={() => {
                    pomakniPolicu(p.id, vidljive[k + 1], true);
                    setJelovnik(null);
                  }}
                >
                  {t("Pomakni dolje")}
                </button>
                {poredakPolica.length ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPoredakPolica([]);
                      setJelovnik(null);
                    }}
                  >
                    {t("Vrati početni redoslijed")}
                  </button>
                ) : null}
                {imeIzvodaca ? null : (
                  <>
                    <hr />
                    <button
                      type="button"
                      onClick={() => {
                        setPreimenujZa({ id: p.id, vrsta: p.vrsta, ime: p.naslov });
                        setJelovnik(null);
                      }}
                    >
                      {t("Preimenuj…")}
                    </button>
                    <hr />
                    <button
                      type="button"
                      className="gopasno"
                      disabled={p.vrsta !== "lista" && !p.pjesme.length}
                      onClick={() => {
                        zatraziBrisanjePolice(p);
                        setJelovnik(null);
                      }}
                    >
                      {p.vrsta === "lista" ? t("Obriši popis…") : t("Isprazni…")}
                    </button>
                  </>
                )}
              </>
            );
          })()}
        </div>
      ) : jelovnik ? (
        <div
          className="gjelovnik"
          style={{
            left: jelovnik.x,
            top: jelovnik.gore ? "auto" : jelovnik.y,
            bottom: jelovnik.gore ? jelovnik.y : "auto",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              srce(jelovnik.id);
              setJelovnik(null);
            }}
          >
            {srcaSkup.has(jelovnik.id) ? t("Makni iz srca") : t("Označi srcem")}
          </button>
          <hr />
          <h6>{t("Dodaj u popis")}</h6>
          {liste.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => {
                if (l.pjesme.includes(jelovnik.id)) setVecUPopisu({ lista: l.id, pjesma: jelovnik.id });
                else uPopis(l.id, jelovnik.id);
                setJelovnik(null);
              }}
            >
              {l.naslov}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              zatraziPopis([jelovnik.id]);
              setJelovnik(null);
            }}
          >
            {t("Novi popis…")}
          </button>
          {otvoreno.vrsta === "lista" ? (
            <>
              <hr />
              <button
                type="button"
                onClick={() => {
                  izPopisa(otvoreno.id, jelovnik.id, jelovnik.mjesto);
                  setJelovnik(null);
                }}
              >
                {t("Makni iz ovog popisa")}
              </button>
            </>
          ) : null}
          {poId.get(jelovnik.id) ? (
            <>
              <hr />
              {/* Zvuk igre ne seli se među pjesme. */}
              {glavnaMapa(poId.get(jelovnik.id)) !== BFL ? (
                <button
                  type="button"
                  onClick={() => {
                    premjesti(poId.get(jelovnik.id));
                    setJelovnik(null);
                  }}
                >
                  {glavnaMapa(poId.get(jelovnik.id)) === HRVATSKE
                    ? t("Premjesti u Sve ostale pjesme")
                    : t("Premjesti u Hrvatske pjesme")}
                </button>
              ) : null}
              {poId.get(jelovnik.id).yt && mreza ? (
                <a
                  href={"https://www.youtube.com/watch?v=" + poId.get(jelovnik.id).yt}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {t("Otvori na YouTubeu")}
                </a>
              ) : null}
              <hr />
              <button
                type="button"
                className="gopasno"
                onClick={() => {
                  setGreskaUklanjanja("");
                  setZaUkloniti(poId.get(jelovnik.id));
                  setJelovnik(null);
                }}
              >
                {t("Ukloni iz zbirke…")}
              </button>
            </>
          ) : null}
        </div>
      ) : null}

      {vecUPopisu
        ? (() => {
            const l = liste.find((x) => x.id === vecUPopisu.lista);
            const p = poId.get(vecUPopisu.pjesma);
            if (!l) return null;
            return (
              <div className="gokvir" onClick={() => setVecUPopisu(null)}>
                <div
                  className="gkutija"
                  role="alertdialog"
                  aria-labelledby="gvecnaslov"
                  onClick={(e) => e.stopPropagation()}
                >
                  <h2 id="gvecnaslov">{t("Već je u popisu")}</h2>
                  <p className="uz">
                    {jezik === "en"
                      ? (p ? "“" + p.naslov + "” is" : "This song is") + " already in “" + l.naslov + "”."
                      : (p ? "„" + p.naslov + "” već stoji" : "Ta pjesma već stoji") + " u popisu „" + l.naslov + "”."}
                  </p>
                  <div className="gdno">
                    <button type="button" className="blijedo" onClick={() => setVecUPopisu(null)}>
                      {t("Ne dodaj")}
                    </button>
                    <button
                      type="button"
                      className="glavna"
                      autoFocus
                      onClick={() => {
                        uPopis(vecUPopisu.lista, vecUPopisu.pjesma);
                        setVecUPopisu(null);
                      }}
                    >
                      {t("Ipak dodaj")}
                    </button>
                  </div>
                </div>
              </div>
            );
          })()
        : null}

      {preimenujZa ? (
        <div className="gokvir" onClick={() => setPreimenujZa(null)}>
          <form
            className="gkutija"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              preimenuj();
            }}
          >
            <h2>{t("Preimenuj")}</h2>
            <label htmlFor="gpreimenuj">{t("Kako se zove?")}</label>
            <input
              id="gpreimenuj"
              value={preimenujZa.ime}
              autoFocus
              maxLength={60}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setPreimenujZa({ ...preimenujZa, ime: e.target.value })}
            />
            {preimenujZa.vrsta !== "lista" ? (
              <p className="uz">
                {t("Prazno vraća izvorno ime:")} {izvornoIme(preimenujZa.id)}
              </p>
            ) : null}
            <div className="gdno">
              <button type="button" className="blijedo" onClick={() => setPreimenujZa(null)}>
                {t("Odustani")}
              </button>
              <button
                type="submit"
                className="glavna"
                disabled={preimenujZa.vrsta === "lista" && !preimenujZa.ime.trim()}
              >
                {t("Spremi")}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {brisiPolicu ? (
        <div className="gokvir" onClick={() => (brisemPolicu ? null : setBrisiPolicu(null))}>
          <div
            className="gkutija gukloni"
            role="alertdialog"
            aria-labelledby="gbrisinaslov"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="gbrisinaslov">
              {brisiPolicu.vrsta === "lista" ? t("Obrisati popis?") : t("Isprazniti policu?")}
            </h2>
            <p>
              <b>{brisiPolicu.naslov}</b>
            </p>
            {brisiPolicu.vrsta === "lista" ? (
              <>
                <p className="uz">
                  {jezik === "en"
                    ? "The playlist goes. Its songs stay in the collection unless you tick the box below."
                    : "Popis nestaje. Pjesme iz njega ostaju u zbirci, osim ako ne označiš ispod."}
                </p>
                {brisiPolicu.odlaze.length ? (
                  <label className="gkvacica">
                    <input
                      type="checkbox"
                      checked={sPjesmama}
                      disabled={!!brisemPolicu}
                      onChange={(e) => setSPjesmama(e.target.checked)}
                    />
                    <span>
                      {jezik === "en"
                        ? "Also delete the " + brisiPolicu.odlaze.length + " " + pjesama(brisiPolicu.odlaze.length, jezik) + " that are in no other playlist and not in favourites"
                        : "Obriši i " + brisiPolicu.odlaze.length + " " +
                          (jednina(brisiPolicu.odlaze.length)
                            ? "pjesmu koja nije"
                            : pjesama(brisiPolicu.odlaze.length, jezik) + " koje nisu") +
                          " ni u jednom drugom popisu ni u srcima"}
                    </span>
                  </label>
                ) : (
                  <p className="uz">
                    {jezik === "en"
                      ? "Every song in it is also in another playlist or in favourites, so none would be deleted."
                      : "Svaka pjesma iz njega je i u nekom drugom popisu ili u srcima, pa se ne bi obrisala nijedna."}
                  </p>
                )}
                {sPjesmama && brisiPolicu.odlaze.length ? (
                  <p className="uz guklonigreska">
                    {NA_UREDAJU
                      ? t("Snimke se brišu s ovog uređaja i ne dade ih se vratiti, osim ponovnim dodavanjem.")
                      : t("Snimke se brišu s diska i ne dade ih se vratiti, osim ponovnim dodavanjem.")}
                  </p>
                ) : null}
              </>
            ) : brisiPolicu.vrsta === "srca" ? (
              <p className="uz">
                {jezik === "en"
                  ? "All " + (brisiPolicu.odlaze.length + brisiPolicu.ostaju.length) + " favourites are removed. The songs stay in the collection."
                  : "Miču se sva srca (" + (brisiPolicu.odlaze.length + brisiPolicu.ostaju.length) + "). Pjesme ostaju u zbirci."}
              </p>
            ) : (
              <>
                <p className="uz">
                  {jezik === "en"
                    ? brisiPolicu.odlaze.length + " " + pjesama(brisiPolicu.odlaze.length, jezik) + " will be deleted " + (NA_UREDAJU ? "from this device" : "from disk") + ". The shelf itself stays, empty."
                    : (NA_UREDAJU ? "S ovog uređaja " : "S diska ") +
                      (malo(brisiPolicu.odlaze.length) ? "se brišu " : "se briše ") +
                      brisiPolicu.odlaze.length + " " + pjesama(brisiPolicu.odlaze.length, jezik) +
                      ". Sama polica ostaje, prazna."}
                </p>
                {brisiPolicu.ostaju.length ? (
                  <p className="uz">
                    {jezik === "en"
                      ? brisiPolicu.ostaju.length + " stay, because they are in your playlists or favourites."
                      : (malo(brisiPolicu.ostaju.length) ? "Ostaju " : "Ostaje ") +
                        brisiPolicu.ostaju.length + " " + pjesama(brisiPolicu.ostaju.length, jezik) +
                        (jednina(brisiPolicu.ostaju.length) ? ", jer je" : ", jer su") +
                        " u tvojim popisima ili u srcima."}
                  </p>
                ) : null}
                {brisiPolicu.odlaze.length ? (
                  <p className="uz guklonigreska">
                    {t("Ne dade ih se vratiti, osim ponovnim dodavanjem.")}
                  </p>
                ) : null}
              </>
            )}
            {greskaPolice ? <p className="guklonigreska">{greskaPolice}</p> : null}
            <div className="gdno">
              <button
                type="button"
                className="blijedo"
                disabled={!!brisemPolicu}
                onClick={() => setBrisiPolicu(null)}
              >
                {t("Odustani")}
              </button>
              <button
                type="button"
                className="glavna opasno"
                disabled={!!brisemPolicu || (brisiPolicu.vrsta === "mapa" && !brisiPolicu.odlaze.length)}
                onClick={obrisiPolicu}
              >
                {brisemPolicu
                  ? brisemPolicu.ukupno
                    ? t("Brišem") + " " + brisemPolicu.gotovo + "/" + brisemPolicu.ukupno + "…"
                    : t("Brišem…")
                  : brisiPolicu.vrsta === "lista"
                    ? t("Obriši")
                    : t("Isprazni")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {zaUkloniti ? (
        <div className="gokvir" onClick={() => (uklanjam ? null : setZaUkloniti(null))}>
          <div
            className="gkutija gukloni"
            role="alertdialog"
            aria-labelledby="gukloninaslov"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="gukloniglava">
              <Omot ime={zaUkloniti.naslov} slika={zaUkloniti.omot} />
              <div>
                <h2 id="gukloninaslov">{t("Ukloniti iz zbirke?")}</h2>
                <b>{zaUkloniti.naslov}</b>
                <span>{zaUkloniti.izvodac}</span>
              </div>
            </div>
            <p className="uz">
              {NA_UREDAJU
                ? t("Snimka se briše s ovog uređaja i oslobađa mjesto. Nestaje i iz srca i iz svih popisa.")
                : t("Snimka se briše s diska i oslobađa mjesto. Nestaje i iz srca i iz svih popisa.")}
            </p>
            <p className="uz">
              {NA_UREDAJU
                ? t("Natrag se vraća samo iznova: poveznicom u Lucifyju na računalu, pa uvozom cijele zbirke.")
                : t("Natrag se vraća samo iznova, poveznicom, tipkom „Dodaj pjesmu”.")}
            </p>
            {zaUkloniti.yt ? (
              /* Poveznica stoji odmah ovdje, jer je upravo ona ono što će
                 trebati da se pjesma vrati. */
              <input
                className="gukloniveza"
                readOnly
                value={adresaSnimke(zaUkloniti.yt)}
                aria-label={t("Poveznica na snimku")}
                onFocus={(e) => e.currentTarget.select()}
              />
            ) : null}
            {greskaUklanjanja ? <p className="guklonigreska">{greskaUklanjanja}</p> : null}
            <div className="gdno">
              <button
                type="button"
                className="blijedo"
                disabled={uklanjam}
                onClick={() => setZaUkloniti(null)}
              >
                {t("Odustani")}
              </button>
              <button type="button" className="glavna opasno" disabled={uklanjam} autoFocus onClick={ukloni}>
                {uklanjam ? t("Uklanjam…") : t("Ukloni")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
