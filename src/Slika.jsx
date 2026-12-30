import { useEffect, useState } from "react";
import { dohvatiOmot, omotAdresa } from "./glazba-izvor.mjs";

/**
 * Omot pjesme. Na uređaju se slika dohvaća tek kad je netko doista crta, a ne
 * sve odjednom pri otvaranju: pet stotina omota prije prvoga prikaza bilo je
 * ono zbog čega se Lucify na mobitelu dugo otvarao.
 *
 * @param {{ ime: string, veliki?: boolean }} props
 */
export default function Slika({ ime, veliki = false }) {
  const [src, setSrc] = useState(() => omotAdresa(ime, veliki));
  useEffect(() => {
    let ziv = true;
    const odmah = omotAdresa(ime, veliki);
    setSrc(odmah);
    if (!odmah) {
      dohvatiOmot(ime, veliki).then((a) => {
        if (ziv) setSrc(a);
      });
    }
    return () => {
      ziv = false;
    };
  }, [ime, veliki]);
  return src ? <img src={src} alt="" loading="lazy" decoding="async" /> : null;
}
