/**
 * I tipi di pezzo che la scena sa disegnare, coi nomi in inglese per l'esempio. Nell'app da cui
 * viene (pescare.app) questo modulo conteneva anche i campi dell'editor; qui serve solo il nome
 * da mostrare e il riconoscimento della canna fissa.
 */

/** Il nome di ogni tipo di pezzo. */
export const NOMI = {
  canna: 'Rod',
  filo: 'Line',
  nodo: 'Knot',
  fermo: 'Float stop',
  perlina: 'Bead',
  girella: 'Swivel',
  moschettone: 'Snap',
  galleggiante: 'Float',
  piombini: 'Split shots',
  piombo: 'Sinker',
  amo: 'Baited hook',
  bracciolo: 'Snood',
  minnow: 'Minnow',
  jig: 'Metal jig',
  testina: 'Jig head',
  totanara: 'Squid jig',
  polpara: 'Octopus jig',
};

/** La canna fissa (senza mulinello). */
export const cannaFissa = (campi) => campi.tipo === 'canna-fissa';

/** Il nome che il pezzo mostra: quello scritto o quello del suo tipo. */
export const etichetta = (pezzo) => pezzo.etichetta || NOMI[pezzo.tipo] || pezzo.tipo;
