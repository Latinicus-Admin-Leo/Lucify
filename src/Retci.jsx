import { useLayoutEffect, useRef, useState } from "react";

/** Visina retka, ista kao `.gredak.pjesma` u `glazba.css`. */
const VISINA = 54;
/** Koliko redaka iznad i ispod zaslona stoji spremno, da brz potez ne pokaže prazno. */
const ZALIHA = 6;
/** Raspon se pomiče u koracima, da se pri klizanju ne crta za svaki redak posebno. */
const KORAK = 6;
/** Koliko redaka ide u prvi prikaz, dok se okvir još ne zna izmjeriti. */
const POCETNO = 24;

/**
 * Popis u kojem postoje samo retci koji se vide.
 *
 * Prije je u stranici stajao svaki, i njih stotine: preglednik nevidljive
 * doduše nije crtao, ali ih je React svejedno morao složiti, a to je na mobitelu
 * zapinjalo. Ostatak popisa drži samo prazan prostor, pa je klizač jednako dug
 * kao prije.
 *
 * @param {{ broj: number,
 *           mjera: { current: { vrh: () => number, visina: number } | null },
 *           children: (i: number) => any }} props
 *   `mjera` prima mjesto popisa i visinu retka, po kojima se klizi do pjesme koje u stranici možda nema.
 */
export default function Retci({ broj, mjera, children }) {
  const kutija = useRef(/** @type {HTMLDivElement | null} */ (null));
  const [raspon, setRaspon] = useState({ od: 0, do: POCETNO });

  useLayoutEffect(() => {
    const k = kutija.current;
    /* Okvir se traži odavde, a ne kroz `ref` odozgo: pri prvom prikazu ovaj
       učinak ide prije nego što roditelj svoj `ref` uopće dobije. */
    const o = k && k.closest("main");
    if (!o || !k) return undefined;
    mjera.current = { visina: VISINA, vrh: () => k.getBoundingClientRect().top };

    let kadar = 0;
    const izracunaj = () => {
      kadar = 0;
      const proslo = o.getBoundingClientRect().top - k.getBoundingClientRect().top;
      const prvi = Math.floor(proslo / VISINA) - ZALIHA;
      const od = Math.min(
        Math.max(0, Math.floor(prvi / KORAK) * KORAK),
        Math.max(0, broj - POCETNO),
      );
      const vidljivih = Math.ceil(o.clientHeight / VISINA / KORAK) * KORAK;
      const doKraja = od + vidljivih + 2 * ZALIHA + KORAK;
      setRaspon((r) => (r.od === od && r.do === doKraja ? r : { od, do: doKraja }));
    };
    const naPomak = () => {
      if (!kadar) kadar = requestAnimationFrame(izracunaj);
    };
    izracunaj();
    o.addEventListener("scroll", naPomak, { passive: true });
    window.addEventListener("resize", naPomak);
    return () => {
      if (kadar) cancelAnimationFrame(kadar);
      o.removeEventListener("scroll", naPomak);
      window.removeEventListener("resize", naPomak);
    };
  }, [mjera, broj]);

  const od = Math.min(raspon.od, broj);
  const doKraja = Math.min(Math.max(raspon.do, od), broj);
  const retci = [];
  for (let i = od; i < doKraja; i += 1) retci.push(children(i));
  return (
    <div ref={kutija} style={{ paddingTop: od * VISINA, paddingBottom: (broj - doKraja) * VISINA }}>
      {retci}
    </div>
  );
}
