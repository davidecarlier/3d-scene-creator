/**
 * Le misure vere dei pezzi, in metri e grammi, per disegnarli in scala nella scena 3D. Vengono
 * dai campi del pezzo e, per i pezzi arrivati da una tecnica, dalla nota ("50–80 cm", "n. 8–14",
 * "1–6 g"). Dove manca tutto, una misura tipica.
 */
import { cannaFissa } from './pezzi.js';

/** Densità del piombo, g/cm³. */
export const DENSITA_PIOMBO = 11.3;

const NUMERO = String.raw`\d+(?:[.,]\d+)?`;
const INTERVALLO = String.raw`(${NUMERO})(?:\s*[–-]\s*(${NUMERO}))?`;

const comeNumero = (testo) => Number(String(testo).replace(',', '.'));

/** La media di "5,0–6,0" o il valore di "4,2". */
function mediaIntervallo(primo, secondo) {
  return secondo ? (comeNumero(primo) + comeNumero(secondo)) / 2 : comeNumero(primo);
}

/** Tutti i testi del pezzo in cui cercare una misura: i campi e la nota. */
const testi = (pezzo, ...chiavi) => [...chiavi.map((k) => pezzo.campi?.[k]), pezzo.nota].filter((t) => t !== undefined && t !== null && t !== '').map(String);

/** Una lunghezza in metri: "1,5 m", "50–80 cm", "40cm", "4,2" (metri). */
export function lunghezzaDaTesto(testo, { senzaUnita = 'm', richiediUnita = false } = {}) {
  const regola = new RegExp(`${INTERVALLO}\\s*(cm|mm|m)?(?![a-z])`, 'gi');
  let trovata = null;
  for (const [, primo, secondo, unita] of String(testo).matchAll(regola)) {
    // "0,18 mm" è un diametro: le lunghezze sono in metri o centimetri.
    if (unita?.toLowerCase() === 'mm' || (richiediUnita && !unita)) continue;
    const valore = mediaIntervallo(primo, secondo);
    // Senza unità, "40" su un bracciolo sono centimetri: nessun pezzo è lungo più di 10 m.
    const quale = (unita ?? (valore > 10 ? 'cm' : senzaUnita)).toLowerCase();
    trovata = quale === 'cm' ? valore / 100 : valore;
    if (unita) break;
  }

  return trovata;
}

/** Un peso in grammi: il campo peso, o "30–100 g" nella nota. */
export function grammi(pezzo, predefinito) {
  if (Number.isFinite(pezzo.campi?.peso)) return pezzo.campi.peso;
  for (const testo of testi(pezzo)) {
    const trovato = testo.match(new RegExp(`${INTERVALLO}\\s*g\\b`, 'i'));
    if (trovato) return mediaIntervallo(trovato[1], trovato[2]);
  }

  return predefinito;
}

/** La lunghezza di un filo o di un bracciolo, in metri. */
export function lunghezzaFilo(pezzo, predefinita) {
  // Nel campo un numero da solo è in metri; nella nota serve l'unità ("0,18" è il diametro).
  const metri = (pezzo.campi?.lunghezza ? lunghezzaDaTesto(pezzo.campi.lunghezza) : null) ?? (pezzo.nota ? lunghezzaDaTesto(pezzo.nota, { richiediUnita: true }) : null);

  return metri ? Math.min(30, Math.max(0.05, metri)) : predefinita;
}

/**
 * La lunghezza di un amo in metri (dall'occhiello al fondo della curva). Gli ami crescono col
 * numero che scende: n. 20 è un amo da 4 mm, n. 1 da 3 cm, poi 1/0, 2/0… sempre più grandi.
 */
export function lunghezzaAmo(pezzo) {
  let misura = null;
  for (const testo of testi(pezzo, 'misura')) {
    const trovata = testo.match(/(\d+)\s*\/\s*0/) ?? testo.match(new RegExp(`(?:n\\.?\\s*)?${INTERVALLO}`));
    if (trovata) {
      misura = trovata[0].includes('/') ? -Number(trovata[1]) + 1 : Math.round(mediaIntervallo(trovata[1], trovata[2]));
      break;
    }
  }
  const numero = misura ?? 8;

  return numero >= 1 ? 0.032 * 0.9 ** (numero - 1) : 0.032 + 0.006 * (1 - numero);
}

/** Canna: lunghezza in metri e taglia del mulinello. */
export function misureCanna(campi) {
  const fissa = cannaFissa(campi);
  const lunghezza = lunghezzaDaTesto(campi.lunghezza ?? '') ?? (fissa ? 5 : 3);
  const taglia = (String(campi.mulinello ?? '').match(new RegExp(INTERVALLO)) ?? []).slice(1);

  return {
    fissa,
    lunghezza: Math.min(8, Math.max(1.5, lunghezza)),
    mulinello: taglia[0] ? mediaIntervallo(taglia[0], taglia[1]) : 3000,
  };
}

/** Raggio in metri di una sfera di piombo di quel peso. */
export const raggioPiombo = (pesoGrammi) => Math.cbrt((3 * pesoGrammi / DENSITA_PIOMBO) / (4 * Math.PI)) / 100;

/** Un numero da un testo libero ("2.5", "taglia 3,0"), o il predefinito. */
export function numeroDaTesto(testo, predefinito) {
  const trovato = String(testo ?? '').match(new RegExp(INTERVALLO));

  return trovato ? mediaIntervallo(trovato[1], trovato[2]) : predefinito;
}
