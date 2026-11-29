/**
 * I pezzi della montatura in 3D, in scala vera (metri), fatti con la geometria di three.js e
 * materiali fisici: niente modelli da scaricare. Le misure vengono da misure-montatura.js: il
 * piombo è grande quanto pesa, l'amo quanto il suo numero, il galleggiante quanto la sua portata.
 *
 * Ogni pezzo ha l'entrata della lenza nell'origine e prosegue lungo -y: chi lo mette in scena
 * (scena-montatura.js) lo gira lungo la lenza. La lenza vera la disegna la scena; qui ci sono
 * solo gli oggetti.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { DENSITA_PIOMBO, grammi, lunghezzaAmo, lunghezzaFilo, misureCanna, numeroDaTesto, raggioPiombo } from './misure-montatura.js';

const v = (x, y, z = 0) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------------------
// Texture disegnate su canvas, una volta sola e condivise (userData.shared: non si liberano).

const cacheTexture = new Map();

function texture(chiave, larghezza, altezza, disegna, { colore = true, ripeti = true, capovolta = true } = {}) {
  if (cacheTexture.has(chiave)) return cacheTexture.get(chiave);
  const tela = document.createElement('canvas');
  tela.width = larghezza;
  tela.height = altezza;
  disegna(tela.getContext('2d'), larghezza, altezza);
  const t = new THREE.CanvasTexture(tela);
  t.colorSpace = colore ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (ripeti) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.flipY = capovolta;
  t.anisotropy = 4;
  t.userData.shared = true;
  cacheTexture.set(chiave, t);

  return t;
}

const css = (colore) => `#${new THREE.Color(colore).getHexString()}`;

/** Rumore a macchie, in scala di grigi: per ruvidità e rilievo (piombo, roccia). */
function rumore(chiave, { macchie = 2500, chiaro = 0.5, contrasto = 0.35, grana = 1 } = {}) {
  return texture(chiave, 256, 256, (c, l, a) => {
    const base = Math.round(chiaro * 255);
    c.fillStyle = `rgb(${base},${base},${base})`;
    c.fillRect(0, 0, l, a);
    for (let i = 0; i < macchie; i++) {
      const g = Math.round(Math.min(255, Math.max(0, base + (Math.random() - 0.5) * 2 * contrasto * 255)));
      c.fillStyle = `rgba(${g},${g},${g},${0.25 + Math.random() * 0.5})`;
      c.beginPath();
      c.arc(Math.random() * l, Math.random() * a, (0.5 + Math.random() * 2.5) * grana, 0, Math.PI * 2);
      c.fill();
    }
  }, { colore: false });
}

function texturaSughero() {
  return texture('sughero', 256, 128, (c, l, a) => {
    c.fillStyle = '#c39a6b';
    c.fillRect(0, 0, l, a);
    for (let i = 0; i < 1600; i++) {
      const chiaro = Math.random() > 0.5;
      c.fillStyle = chiaro ? `rgba(232,200,150,${0.25 + Math.random() * 0.35})` : `rgba(95,62,32,${0.2 + Math.random() * 0.45})`;
      c.beginPath();
      c.ellipse(Math.random() * l, Math.random() * a, 0.6 + Math.random() * 2.4, 0.5 + Math.random() * 1.6, Math.random() * Math.PI, 0, Math.PI * 2);
      c.fill();
    }
  });
}

/** Anelli lungo un tubo (u è la lunghezza): il verme, il gamberetto. */
function texturaAnelli(chiave, chiaro, scuro, passo = 9) {
  return texture(chiave, 512, 16, (c, l, a) => {
    c.fillStyle = css(chiaro);
    c.fillRect(0, 0, l, a);
    for (let x = 0; x < l; x += passo) {
      c.fillStyle = `${css(scuro)}aa`;
      c.fillRect(x, 0, 2, a);
    }
  });
}

/** Livrea di un pesce fatto al tornio: u gira intorno al corpo; dorso colorato, fianchi argento, ventre chiaro. */
function texturaLivrea(dorso) {
  return texture(`livrea-${dorso}`, 256, 256, (c, l, a) => {
    const fondo = new THREE.Color();
    const argento = new THREE.Color(0xd9dee4);
    const ventre = new THREE.Color(0xf6f1ea);
    const scuro = new THREE.Color(dorso);
    for (let x = 0; x < l; x++) {
      const d = Math.cos(2 * Math.PI * (x / l - 0.75));
      if (d > 0.35) fondo.copy(argento).lerp(scuro, Math.min(1, (d - 0.35) / 0.35));
      else if (d > -0.4) fondo.copy(argento);
      else fondo.copy(argento).lerp(ventre, Math.min(1, (-d - 0.4) / 0.3));
      c.fillStyle = `#${fondo.getHexString()}`;
      c.fillRect(x, 0, 1, a);
    }
    c.strokeStyle = 'rgba(40,60,80,0.18)';
    for (let i = -a; i < l + a; i += 10) {
      c.beginPath();
      c.moveTo(i, 0);
      c.lineTo(i + a, a);
      c.moveTo(i, a);
      c.lineTo(i + a, 0);
      c.stroke();
    }
  });
}

/** Fasce lungo v, dall'alto (v = 0) in basso: [[fino a v, colore]]. */
function texturaFasce(chiave, fasce) {
  return texture(chiave, 16, 256, (c, l, a) => {
    let da = 0;
    for (const [fino, colore] of fasce) {
      c.fillStyle = css(colore);
      c.fillRect(0, da * a, l, (fino - da) * a + 1);
      da = fino;
    }
  }, { capovolta: false });
}

// ---------------------------------------------------------------------------
// Materiali: nuovi per ogni pezzo, così si possono illuminare quando è selezionato.

const MATERIALI = {
  nichel: () => new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 1, roughness: 0.22 }),
  nichelNero: () => new THREE.MeshStandardMaterial({ color: 0x34383e, metalness: 1, roughness: 0.28 }),
  bronzo: () => new THREE.MeshStandardMaterial({ color: 0x8a6a3a, metalness: 1, roughness: 0.3 }),
  ottone: () => new THREE.MeshStandardMaterial({ color: 0xc09a5c, metalness: 1, roughness: 0.25 }),
  acciaio: () => new THREE.MeshStandardMaterial({ color: 0xe1e4e8, metalness: 1, roughness: 0.12 }),
  alluminio: () => new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.9, roughness: 0.38 }),
  /** Piombo: grigio opaco, con macchie di ossido e piccole imperfezioni della fusione. */
  piombo: () => {
    const macchie = rumore('piombo', { macchie: 3200, chiaro: 0.55, contrasto: 0.4 });
    return new THREE.MeshStandardMaterial({ color: 0x8d9097, metalness: 0.55, roughness: 0.62, roughnessMap: macchie, bumpMap: macchie, bumpScale: 0.6 });
  },
  carbonio: () => new THREE.MeshPhysicalMaterial({ color: 0x1b2631, metalness: 0.25, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06 }),
  gomma: () => new THREE.MeshStandardMaterial({ color: 0x1e1f22, metalness: 0, roughness: 0.85 }),
  grafite: () => new THREE.MeshPhysicalMaterial({ color: 0x2a2d33, metalness: 0.5, roughness: 0.35, clearcoat: 0.7 }),
  ceramica: () => new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.2, roughness: 0.12 }),
  sughero: () => new THREE.MeshStandardMaterial({ map: texturaSughero(), roughness: 0.92, metalness: 0 }),
  verniciato: (colore) => new THREE.MeshPhysicalMaterial({ color: colore, metalness: 0, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.06 }),
  fluo: (colore) => new THREE.MeshPhysicalMaterial({ color: colore, emissive: colore, emissiveIntensity: 0.3, roughness: 0.4, clearcoat: 0.8 }),
  plastica: () => new THREE.MeshPhysicalMaterial({ color: 0xf4f7f8, metalness: 0, roughness: 0.05, transmission: 0.9, thickness: 0.002, ior: 1.45, transparent: true }),
  silicone: (colore) => new THREE.MeshPhysicalMaterial({ color: colore, metalness: 0, roughness: 0.38, transmission: 0.4, thickness: 0.01, ior: 1.4, sheen: 0.5, sheenColor: 0xffffff }),
  filo: (colore, opacita = 1) => new THREE.MeshPhysicalMaterial({ color: colore, roughness: 0.25, clearcoat: 0.6, transparent: opacita < 1, opacity: opacita }),
};

/** I fili: colore e trasparenza, per la lenza in scena e per il filo sulla bobina. */
export const FILI = {
  nylon: { colore: 0xe9f1ee, opacita: 0.85, spessore: 1.4 },
  pe: { colore: 0x5c8a3c, opacita: 1, spessore: 1.6 },
  fluoro: { colore: 0xf2c9d4, opacita: 0.75, spessore: 1.4 },
  shock: { colore: 0xf0dc7a, opacita: 0.9, spessore: 2.2 },
};

/** I colori scritti a parole: "rosa", "arancio fluo"… */
const COLORI = [
  [/ros[ae]|fucsia|pink/, 0xf06c9b], [/aranc|orange/, 0xf0782f], [/ross|red/, 0xd8332f], [/giall|yellow/, 0xf3c623],
  [/verd|green|chartreuse/, 0x7ac143], [/blu|azzurr|blue/, 0x2f6fd8], [/viol|purple/, 0x8a4fd1], [/marron|brown/, 0x7a4b2a],
  [/bianc|white|perla/, 0xf1efe8], [/ner[oa]|black/, 0x222326], [/sardin|argent|silver/, 0x51708a],
];

const coloreDaTesto = (testo, predefinito) => COLORI.find(([regola]) => regola.test(String(testo ?? '').toLowerCase()))?.[1] ?? predefinito;

// ---------------------------------------------------------------------------
// Forme.

function mesh(geometria, materiale) {
  const m = new THREE.Mesh(geometria, materiale);
  m.castShadow = true;
  m.receiveShadow = true;

  return m;
}

/** Un cilindro da un punto all'altro, che può assottigliarsi (raggio in `da` e in `a`). */
function asta(da, a, raggio, materiale, raggioFine = raggio, radiali = 18) {
  const direzione = new THREE.Vector3().subVectors(a, da);
  const m = mesh(new THREE.CylinderGeometry(raggioFine, raggio, direzione.length(), radiali, 1), materiale);
  m.position.copy(da).addScaledVector(direzione, 0.5);
  m.quaternion.setFromUnitVectors(v(0, 1), direzione.normalize());

  return m;
}

function tubo(punti, raggio, materiale, { chiuso = false, segmenti = 64, radiali = 10, tensione = 0.5 } = {}) {
  const curva = new THREE.CatmullRomCurve3(punti, chiuso, 'catmullrom', tensione);

  return mesh(new THREE.TubeGeometry(curva, segmenti, raggio, radiali, chiuso), materiale);
}

/** I punti di un profilo [[raggio, y]] lisciato con una curva. */
function puntiProfilo(profilo, campioni = 48) {
  return new THREE.SplineCurve(profilo.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(campioni).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
}

function tornio(profilo, materiale, { segmenti = 48, campioni = 48, liscio = true } = {}) {
  const punti = liscio ? puntiProfilo(profilo, campioni) : profilo.map(([r, y]) => new THREE.Vector2(r, y));

  return mesh(new THREE.LatheGeometry(punti, segmenti), materiale);
}

/** Il volume del solido al tornio di un profilo (in unità al cubo). */
function volumeTornio(profilo) {
  const punti = puntiProfilo(profilo, 96);
  let volume = 0;
  for (let i = 1; i < punti.length; i++) {
    const r = (punti[i].x + punti[i - 1].x) / 2;
    volume += Math.PI * r * r * Math.abs(punti[i].y - punti[i - 1].y);
  }

  return volume;
}

function anello(centro, raggio, spessore, materiale, rotazione = null) {
  const m = mesh(new THREE.TorusGeometry(raggio, spessore, 10, 28), materiale);
  m.position.copy(centro);
  if (rotazione) m.rotation.set(...rotazione);

  return m;
}

function sfera(centro, raggio, materiale, scala = [1, 1, 1]) {
  const m = mesh(new THREE.SphereGeometry(raggio, 32, 20), materiale);
  m.position.copy(centro);
  m.scale.set(...scala);

  return m;
}

function spire(yAlto, yBasso, raggio, giri, spessore, materiale) {
  const punti = [];
  const passi = giri * 16;
  for (let i = 0; i <= passi; i++) {
    const t = i / passi;
    const angolo = t * giri * Math.PI * 2;
    punti.push(v(Math.cos(angolo) * raggio, yAlto + (yBasso - yAlto) * t, Math.sin(angolo) * raggio));
  }

  return tubo(punti, spessore, materiale, { segmenti: passi * 2, radiali: 6 });
}

/**
 * Un tubo che si assottiglia lungo una curva: raggio(t) per t da t0 a t1. Per la canna, che si
 * piega e si stringe dal calcio alla vetta.
 */
export function tuboRastremato(curva, raggio, materiale, { t0 = 0, t1 = 1, segmenti = 120, radiali = 20 } = {}) {
  const posizioni = [];
  const normali = [];
  const uv = [];
  const indici = [];
  const asse = new THREE.Vector3();
  const n = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (let i = 0; i <= segmenti; i++) {
    const t = t0 + (t1 - t0) * (i / segmenti);
    const centro = curva.getPoint(t);
    asse.copy(curva.getTangent(t)).normalize();
    n.crossVectors(asse, Math.abs(asse.z) > 0.9 ? v(1, 0) : v(0, 0, 1)).normalize();
    b.crossVectors(asse, n).normalize();
    const r = raggio(t);
    for (let j = 0; j <= radiali; j++) {
      const angolo = (j / radiali) * Math.PI * 2;
      const dir = n.clone().multiplyScalar(Math.cos(angolo)).addScaledVector(b, Math.sin(angolo));
      posizioni.push(centro.x + dir.x * r, centro.y + dir.y * r, centro.z + dir.z * r);
      normali.push(dir.x, dir.y, dir.z);
      uv.push(j / radiali, i / segmenti);
    }
  }
  for (let i = 0; i < segmenti; i++) {
    for (let j = 0; j < radiali; j++) {
      const a = i * (radiali + 1) + j;
      const c = a + radiali + 1;
      indici.push(a, c, a + 1, c, c + 1, a + 1);
    }
  }
  const geometria = new THREE.BufferGeometry();
  geometria.setAttribute('position', new THREE.Float32BufferAttribute(posizioni, 3));
  geometria.setAttribute('normal', new THREE.Float32BufferAttribute(normali, 3));
  geometria.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometria.setIndex(indici);

  return mesh(geometria, materiale);
}

/** Un gruppo disegnato in unità comode, portato in metri: `lunghezza` unità diventano `metri`. */
function inScala(gruppo, unita, metri) {
  const fuori = new THREE.Group();
  gruppo.scale.setScalar(metri / unita);
  fuori.add(gruppo);

  return fuori;
}

// ---------------------------------------------------------------------------
// Ami ed esche.

/**
 * Un amo con l'occhiello in (0, 0): gambo giù, curva verso +x, punta in su con l'ardiglione.
 * In unità: lungo 2,9, largo 1,8.
 */
function amoUnita(materiale = MATERIALI.nichelNero(), { occhiello = true } = {}) {
  const gruppo = new THREE.Group();
  const spessore = 0.06;
  if (occhiello) gruppo.add(anello(v(0, -0.13), 0.13, spessore * 0.8, materiale, [0, Math.PI / 2, 0]));
  const curva = [v(0, -0.26), v(0, -1.2), v(0, -2)];
  for (let i = 1; i <= 8; i++) {
    const angolo = Math.PI + (i / 8) * Math.PI;
    curva.push(v(0.9 + Math.cos(angolo) * 0.9, -2 + Math.sin(angolo) * 0.9));
  }
  curva.push(v(1.8, -1.5));
  gruppo.add(tubo(curva, spessore, materiale, { tensione: 0.2, segmenti: 80, radiali: 8 }));
  gruppo.add(asta(v(1.8, -1.5), v(1.8, -1.12), spessore, materiale, 0.004, 8));
  gruppo.add(asta(v(1.8, -1.3), v(1.66, -1.54), spessore * 0.7, materiale, 0.004, 6));

  return gruppo;
}

const AMO_UNITA = 2.9;

/** L'esca sull'amo, dalla parola scritta: verme (predefinito), gamberetto, pesce, cozza, pane. */
function esca(testo, lunghezzaAmo) {
  const parola = String(testo ?? '').toLowerCase();
  const gruppo = new THREE.Group();
  // L'esca segue l'amo e lo supera un po'; sugli ami piccoli resta spessa almeno quanto un bibi.
  const s = (lunghezzaAmo / AMO_UNITA) * 1.1;
  const spessore = (r) => Math.max(r * s, 0.0011);

  if (/pane|pastell|mollica/.test(parola)) {
    gruppo.add(sfera(v(0.9 * s, -2.1 * s), 0.75 * s, new THREE.MeshStandardMaterial({ color: 0xf1e7cf, roughness: 1, bumpMap: rumore('pane', { macchie: 4000, contrasto: 0.5 }), bumpScale: 2 })));
  } else if (/cozz|mitil|muscol/.test(parola)) {
    gruppo.add(sfera(v(0.9 * s, -2.1 * s), 0.8 * s, new THREE.MeshPhysicalMaterial({ color: 0xe58a3a, roughness: 0.45, clearcoat: 0.6, sheen: 0.6, sheenColor: 0xffd0a0 }), [1.2, 0.8, 0.7]));
  } else if (/gamber|mazzancoll|camaron/.test(parola)) {
    const corpo = [];
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.15 + (i / 10) * Math.PI * 1.1;
      corpo.push(v(0.9 * s + Math.cos(a) * 1.1 * s, -1.9 * s - Math.sin(a) * 1.1 * s, 0));
    }
    const carapace = new THREE.MeshPhysicalMaterial({ map: texturaAnelli('gambero', 0xe9b8a2, 0xb76a52, 22), roughness: 0.3, transmission: 0.3, thickness: 0.004, clearcoat: 1 });
    gruppo.add(tubo(corpo, 0.32 * s, carapace, { segmenti: 60, radiali: 12 }));
    for (const lato of [1, -1]) gruppo.add(asta(corpo[0], corpo[0].clone().add(v(-1.6 * s, 1.2 * s, lato * 0.4 * s)), 0.03 * s, carapace, 0.01 * s, 4));
  } else if (/sard|acciug|alic|pesce|filett|trancio|calamar|totan|seppi/.test(parola)) {
    const striscia = mesh(new RoundedBoxGeometry(0.9 * s, 3.4 * s, 0.25 * s, 3, 0.1 * s), new THREE.MeshPhysicalMaterial({ map: texturaLivrea(/calamar|totan|seppi/.test(parola) ? 0xf2e6dc : 0x3c5f7a), roughness: 0.3, metalness: 0.3, clearcoat: 1, iridescence: 0.5 }));
    striscia.position.set(0.2 * s, -1.6 * s, 0.1 * s);
    striscia.rotation.z = 0.15;
    gruppo.add(striscia);
  } else {
    const punti = [[-0.55, -2.5], [-0.75, -1.7], [-0.55, -0.9], [-0.05, -0.35], [0.1, -0.9], [-0.04, -1.5], [0.1, -2.1], [0.32, -2.7], [0.9, -2.95], [1.45, -2.65], [1.62, -2.2]].map(([x, y]) => v(x * s, y * s, 0.01 * s));
    // La coda pende: due punti in più verso il basso, come un verme vero.
    punti.unshift(v(-0.4 * s, -4.4 * s, 0.05 * s), v(-0.6 * s, -3.6 * s, 0.02 * s));
    const pelle = new THREE.MeshPhysicalMaterial({ map: texturaAnelli('verme', 0xa9563f, 0x7b3a2b), roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.3, sheen: 0.4, sheenColor: 0xffc9b5 });
    gruppo.add(tubo(punti, spessore(0.18), pelle, { segmenti: 140, radiali: 12 }));
  }

  return gruppo;
}

/** Un amo vero, con l'esca se c'è: { gruppo, lunghezza }. */
function amoVero(lunghezza, testoEsca, { conEsca = true } = {}) {
  const gruppo = new THREE.Group();
  gruppo.add(inScala(amoUnita(), AMO_UNITA, lunghezza));
  if (conEsca) gruppo.add(esca(testoEsca, lunghezza));

  return gruppo;
}

/** Un'ancoretta (tre ami) appesa per l'anellino in (0, 0); in unità, lunga 2,9. */
function ancorettaUnita() {
  const gruppo = new THREE.Group();
  const materiale = MATERIALI.nichelNero();
  gruppo.add(anello(v(0, -0.13), 0.13, 0.05, MATERIALI.nichel(), [0, Math.PI / 2, 0]));
  gruppo.add(asta(v(0, -0.25), v(0, -1.9), 0.07, materiale));
  for (let i = 0; i < 3; i++) {
    const braccio = amoUnita(materiale, { occhiello: false });
    braccio.scale.setScalar(0.7);
    braccio.position.y = -0.55;
    braccio.rotation.y = (i * Math.PI * 2) / 3;
    gruppo.add(braccio);
  }

  return gruppo;
}

// ---------------------------------------------------------------------------
// Artificiali: disegnati in orizzontale (naso in x = 0, coda verso +x, dorso verso +y) e poi
// girati in modo che la coda vada lungo -y, dietro la lenza.

function artificiale(gruppo, unita, metri) {
  const girato = new THREE.Group();
  gruppo.rotation.z = -Math.PI / 2;
  girato.add(gruppo);

  return inScala(girato, unita, metri);
}

function corpoOrizzontale(profilo, materiale, { y = 0, larghezza = 0.6, segmenti = 64 } = {}) {
  const corpo = tornio(profilo, materiale, { segmenti, campioni: 64 });
  corpo.rotation.z = -Math.PI / 2;
  const gruppo = new THREE.Group();
  gruppo.add(corpo);
  gruppo.position.y = y;
  gruppo.scale.z = larghezza;

  return gruppo;
}

function occhi(gruppo, x, y, z, raggio = 0.14) {
  for (const lato of [1, -1]) {
    gruppo.add(sfera(v(x, y, z * lato), raggio, MATERIALI.verniciato(0xe0b02a), [1, 1, 0.5]));
    gruppo.add(sfera(v(x, y, (z + raggio * 0.4) * lato), raggio * 0.55, MATERIALI.verniciato(0x0d0d0f), [1, 1, 0.4]));
  }
}

function minnow(campi) {
  const g = new THREE.Group();
  g.add(anello(v(0.02, 0), 0.1, 0.03, MATERIALI.nichel(), [0, Math.PI / 2, 0]));
  const livrea = new THREE.MeshPhysicalMaterial({ map: texturaLivrea(coloreDaTesto(campi.modello, 0x1f5470)), metalness: 0.45, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04, iridescence: 0.6, iridescenceIOR: 1.6 });
  g.add(corpoOrizzontale([[0, 0], [0.35, 0.2], [0.6, 0.7], [0.72, 1.5], [0.7, 2.6], [0.56, 3.8], [0.36, 4.9], [0.2, 5.6], [0, 6]], livrea, { y: -0.35, larghezza: 0.55 }));
  occhi(g, 0.75, -0.2, 0.27);
  const paletta = mesh(new RoundedBoxGeometry(1.1, 0.05, 0.62, 2, 0.02), MATERIALI.plastica());
  paletta.position.set(-0.32, -0.85, 0);
  paletta.rotation.z = -0.95;
  g.add(paletta);
  for (const x of [2.2, 4.6]) {
    g.add(anello(v(x, -1.05), 0.09, 0.025, MATERIALI.nichel(), [0, Math.PI / 2, 0]));
    const ancora = ancorettaUnita();
    ancora.scale.setScalar(0.45);
    ancora.position.set(x, -1.12, 0);
    g.add(ancora);
  }
  const metri = (numeroDaTesto(campi.lunghezza, 9) || 9) / 100;

  return { gruppo: artificiale(g, 6, metri), lunghezza: metri };
}

function jig(pezzo) {
  const g = new THREE.Group();
  g.add(anello(v(-0.05, 0), 0.13, 0.035, MATERIALI.nichel(), [0, Math.PI / 2, 0]));
  const sagoma = new THREE.Shape();
  sagoma.moveTo(0, -0.05);
  sagoma.quadraticCurveTo(2.4, 0.55, 4.5, 0.4);
  sagoma.quadraticCurveTo(5.1, 0.25, 5.0, -0.2);
  sagoma.quadraticCurveTo(2.8, -0.85, 0.5, -0.65);
  sagoma.quadraticCurveTo(0, -0.55, 0, -0.05);
  const corpo = mesh(new THREE.ExtrudeGeometry(sagoma, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.08, bevelSegments: 4, curveSegments: 24 }), new THREE.MeshPhysicalMaterial({ color: 0xdfe4ea, metalness: 1, roughness: 0.12, iridescence: 0.45, iridescenceIOR: 1.5, iridescenceThicknessRange: [150, 420] }));
  corpo.position.z = -0.09;
  g.add(corpo);
  occhi(g, 0.55, -0.25, 0.24, 0.12);
  g.add(tubo([v(5.0, -0.2), v(5.25, -0.5), v(5.35, -0.85)], 0.035, MATERIALI.verniciato(0xe9e2c9)));
  const assist = amoUnita();
  assist.scale.setScalar(0.4);
  assist.position.set(5.35, -0.85, 0);
  g.add(assist);
  // Un jig d'acciaio e piombo è lungo circa 7 cm a 30 g.
  const metri = 0.07 * Math.cbrt(grammi(pezzo, 30) / 30);

  return { gruppo: artificiale(g, 5.4, metri), lunghezza: metri };
}

function testina(pezzo) {
  const c = pezzo.campi;
  const g = new THREE.Group();
  g.add(anello(v(0.35, 0.05), 0.12, 0.035, MATERIALI.nichel()));
  g.add(sfera(v(0.4, -0.5), 0.58, MATERIALI.verniciato(0xc8312b)));
  occhi(g, 0.62, -0.38, 0.42, 0.13);
  const morbido = MATERIALI.silicone(coloreDaTesto(c.siliconico, 0x9fd16a));
  const corpo = corpoOrizzontale([[0.42, 0], [0.55, 0.3], [0.62, 1.2], [0.52, 2.2], [0.3, 3.0], [0.16, 3.5], [0.14, 3.7]], morbido, { y: -0.45, larghezza: 0.62 });
  corpo.position.x = 0.85;
  g.add(corpo);
  const coda = mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.12, 32), morbido);
  coda.position.set(4.75, -0.45, 0);
  coda.rotation.z = Math.PI / 2;
  coda.scale.set(1, 1, 0.75);
  g.add(coda);
  g.add(asta(v(2.85, -0.1), v(2.85, 0.38), 0.05, MATERIALI.nichelNero(), 0.005));
  const metri = (numeroDaTesto(c.siliconico, 7) || 7) / 100 + raggioPiombo(grammi(pezzo, 10)) * 2;

  return { gruppo: artificiale(g, 5.35, metri), lunghezza: metri };
}

function totanara(pezzo) {
  const c = pezzo.campi;
  const g = new THREE.Group();
  g.add(anello(v(-0.05, 0), 0.11, 0.03, MATERIALI.nichel(), [0, Math.PI / 2, 0]));
  const colore = coloreDaTesto(c.colore, 0xf0782f);
  const tessuto = new THREE.MeshPhysicalMaterial({ map: texturaFasce(`totanara-${colore}`, [[0.15, colore], [0.2, 0xffffff], [0.55, colore], [0.6, 0xffffff], [1, colore]]), roughness: 0.85, sheen: 1, sheenColor: 0xffffff, sheenRoughness: 0.5 });
  g.add(corpoOrizzontale([[0, 0], [0.32, 0.25], [0.55, 0.9], [0.62, 2.2], [0.55, 3.8], [0.36, 4.8], [0.22, 5.2]], tessuto, { y: -0.2, larghezza: 0.75 }));
  occhi(g, 0.8, 0, 0.38, 0.16);
  g.add(sfera(v(0.9, -0.75), 0.32, MATERIALI.piombo(), [1.6, 0.6, 0.9]));
  for (const segno of [1, -1]) {
    const pinna = mesh(new RoundedBoxGeometry(1.1, 0.04, 0.42, 2, 0.015), MATERIALI.verniciato(colore));
    pinna.position.set(1.9, -0.2 + segno * 0.68, 0);
    pinna.rotation.z = segno * 0.75;
    g.add(pinna);
  }
  for (const [raggio, quanti, avanti] of [[0.55, 10, 0.9], [0.32, 8, 0.7]]) {
    for (let i = 0; i < quanti; i++) {
      const angolo = (i / quanti) * Math.PI * 2;
      g.add(asta(v(5.2, -0.2), v(5.2 + avanti, -0.2 + Math.cos(angolo) * raggio, Math.sin(angolo) * raggio), 0.022, MATERIALI.acciaio(), 0.006, 6));
    }
  }
  // Taglia 3,0 = circa 10 cm di corpo.
  const metri = numeroDaTesto(c.taglia, 3) * 0.033 * (6.1 / 5.2);

  return { gruppo: artificiale(g, 6.1, metri), lunghezza: metri };
}

function polpara(pezzo) {
  const g = new THREE.Group();
  g.add(anello(v(0, -0.15), 0.15, 0.04, MATERIALI.nichel()));
  g.add(tornio([[0.1, -0.25], [0.75, -0.5], [0.98, -1.2], [1, -2.4], [0.95, -3.0]], MATERIALI.verniciato(0xf3eee2)));
  g.add(asta(v(0, -2.95), v(0, -3.9), 1.15, MATERIALI.piombo(), 1.0, 32));
  for (let i = 0; i < 8; i++) {
    const angolo = (i / 8) * Math.PI * 2;
    const d = (r, y) => v(Math.cos(angolo) * r, y, Math.sin(angolo) * r);
    g.add(tubo([d(0.6, -3.85), d(0.85, -4.7), d(1.1, -5.4), d(1.45, -5.45), d(1.6, -5.05)], 0.04, MATERIALI.acciaio(), { segmenti: 32, radiali: 6 }));
    g.add(asta(d(1.6, -5.05), d(1.62, -4.8), 0.04, MATERIALI.acciaio(), 0.004, 6));
  }
  const metri = 0.12 * Math.cbrt(grammi(pezzo, 150) / 150);

  return { gruppo: inScala(g, 5.5, metri), lunghezza: metri, assetto: 'fondo' };
}

// ---------------------------------------------------------------------------
// Piombi.

/**
 * Oliva scorrevole: un uovo col foro passante, le estremità appena spianate. Grande quanto pesa:
 * 30 g sono 2,4 cm di lunghezza per 1,5 di diametro.
 */
function oliva(peso) {
  const volume = peso / DENSITA_PIOMBO / 1e6;
  const raggio = Math.cbrt((3 * volume) / (4 * Math.PI * 1.6));
  const semiAltezza = raggio * 1.6;
  const foro = raggio * 0.16;
  const punti = [];
  // Dal foro in alto, giù lungo il fianco, al foro in basso, e su dentro il foro.
  const passi = 40;
  punti.push(new THREE.Vector2(foro, semiAltezza * 0.94));
  for (let i = 0; i <= passi; i++) {
    const a = Math.acos(0.94) + (i / passi) * (Math.PI - 2 * Math.acos(0.94));
    punti.push(new THREE.Vector2(Math.max(foro, Math.sin(a) * raggio), Math.cos(a) * semiAltezza));
  }
  punti.push(new THREE.Vector2(foro, -semiAltezza * 0.94));
  punti.push(new THREE.Vector2(foro * 0.98, -semiAltezza * 0.94), new THREE.Vector2(foro * 0.98, semiAltezza * 0.94));
  const corpo = mesh(new THREE.LatheGeometry(punti, 40), MATERIALI.piombo());
  corpo.position.y = -semiAltezza * 0.94;
  const gruppo = new THREE.Group();
  gruppo.add(corpo);
  // La linea della fusione, appena in rilievo.
  const bava = mesh(new THREE.TorusGeometry(raggio * 0.995, raggio * 0.025, 6, 48), MATERIALI.piombo());
  bava.rotation.y = Math.PI / 2;
  bava.scale.set(1, 1.6, 1);
  bava.position.y = -semiAltezza * 0.94;
  gruppo.add(bava);

  return { gruppo, lunghezza: semiAltezza * 1.88 };
}

/** Piramide: quattro facce con gli spigoli smussati e l'occhiello di filo d'acciaio annegato in cima. */
function piramide(peso) {
  const volume = peso / DENSITA_PIOMBO / 1e6;
  // Tronco di piramide quadrata alto quanto la base: V ≈ 0,4·b³.
  const base = Math.cbrt(volume / 0.4);
  const altezza = base * 1.05;
  const geometria = new THREE.CylinderGeometry(base * 0.1, base * 0.72, altezza, 4, 3);
  const corpo = mesh(geometria, MATERIALI.piombo());
  corpo.material.flatShading = true;
  corpo.rotation.y = Math.PI / 4;
  // Spigoli un po' smussati: le facce si gonfiano appena verso l'esterno.
  const posizione = geometria.attributes.position;
  for (let i = 0; i < posizione.count; i++) {
    const p = v(posizione.getX(i), posizione.getY(i), posizione.getZ(i));
    const orizzontale = Math.hypot(p.x, p.z);
    if (orizzontale > 1e-6) {
      const gonfia = 1 + 0.04 * Math.sin(((p.y / altezza) + 0.5) * Math.PI);
      posizione.setXYZ(i, p.x * gonfia, p.y, p.z * gonfia);
    }
  }
  geometria.computeVertexNormals();
  const occhiello = base * 0.11;
  corpo.position.y = -occhiello * 1.6 - altezza / 2;
  const gruppo = new THREE.Group();
  gruppo.add(corpo);
  gruppo.add(anello(v(0, -occhiello * 0.9), occhiello, occhiello * 0.16, MATERIALI.acciaio()));
  // La base, appena concava, scura di fondale.
  const fondo = mesh(new THREE.PlaneGeometry(base * 1.4, base * 1.4), MATERIALI.piombo());
  fondo.rotation.set(Math.PI / 2, 0, Math.PI / 4);
  fondo.position.y = corpo.position.y - altezza / 2 + 0.0005;
  gruppo.add(fondo);

  return { gruppo, lunghezza: occhiello * 1.6 + altezza, assetto: 'dritto' };
}

/** Pera: una goccia di piombo con la girella d'ottone annegata in cima. */
function pera(peso) {
  const profilo = [[0.06, 0], [0.16, -0.25], [0.34, -0.8], [0.52, -1.4], [0.62, -1.85], [0.6, -2.2], [0.44, -2.5], [0.2, -2.64], [0, -2.66]];
  const volume = peso / DENSITA_PIOMBO / 1e6;
  const scala = Math.cbrt(volume / volumeTornio(profilo));
  const g = new THREE.Group();
  const girella = 0.35;
  g.add(anello(v(0, -0.08), 0.08, 0.025, MATERIALI.ottone()));
  g.add(tornio([[0.03, -0.16], [0.06, -0.2], [0.065, -0.3], [0.04, -0.36]], MATERIALI.ottone()));
  const corpo = tornio(profilo, MATERIALI.piombo(), { segmenti: 40 });
  corpo.position.y = -girella;
  g.add(corpo);
  g.scale.setScalar(scala);
  const fuori = new THREE.Group();
  fuori.add(g);

  return { gruppo: fuori, lunghezza: (2.66 + girella) * scala };
}

/** Pallini spaccati a scalare: il più grosso in alto. Il peso totale si divide 4 : 3 : 2 : 1. */
function piombini(pezzo) {
  const totale = grammi(pezzo, 1.5);
  const gruppo = new THREE.Group();
  let y = 0;
  for (const parte of [0.4, 0.3, 0.2, 0.1]) {
    const r = raggioPiombo(totale * parte);
    y -= r + 0.012;
    const pallino = sfera(v(0, y), r, MATERIALI.piombo(), [1, 0.92, 1]);
    // La fessura in cui passa il filo, schiacciata dalla pinza.
    const fessura = mesh(new THREE.TorusGeometry(r * 1.002, r * 0.05, 4, 32), MATERIALI.piombo());
    fessura.rotation.y = Math.PI / 2;
    pallino.add(fessura);
    gruppo.add(pallino);
    y -= r;
  }

  return { gruppo, lunghezza: -y };
}

// ---------------------------------------------------------------------------
// Galleggiante, girelle, minuterie.

/** Galleggiante a goccia: corpo di balsa verniciato, antenna con la punta fluo, deriva in carbonio. */
function galleggiante(pezzo) {
  const portata = grammi(pezzo, 3);
  const corpoProfilo = [[0.07, 0], [0.25, -0.4], [0.55, -1.1], [0.85, -1.8], [1, -2.5], [0.94, -3.05], [0.66, -3.45], [0.3, -3.62], [0, -3.65]];
  // Il corpo galleggia circa 2,2 cm³ per grammo di portata, più il suo peso.
  const scala = Math.cbrt(((2.2 * portata + 1) / 1e6) / volumeTornio(corpoProfilo));
  const antenna = 4.2;
  const deriva = 3.2;
  const g = new THREE.Group();
  g.add(anello(v(0, -0.12), 0.1, 0.03, MATERIALI.acciaio()));
  g.add(asta(v(0, -0.22), v(0, -1.4), 0.09, MATERIALI.fluo(0xff4b1f)));
  g.add(sfera(v(0, -0.22), 0.09, MATERIALI.fluo(0xff4b1f)));
  g.add(asta(v(0, -1.4), v(0, -antenna - 0.1), 0.085, MATERIALI.verniciato(0xf4f1ea)));
  const vernice = new THREE.MeshPhysicalMaterial({ map: texturaFasce('galleggiante', [[0.42, 0xff5a1f], [0.48, 0xf6f3ee], [1, 0x1f3a2c]]), roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 });
  const corpo = tornio(corpoProfilo, vernice);
  corpo.position.y = -antenna;
  g.add(corpo);
  const fineCorpo = -antenna - 3.6;
  g.add(asta(v(0, fineCorpo), v(0, fineCorpo - deriva), 0.06, MATERIALI.carbonio()));
  g.add(anello(v(0, fineCorpo - deriva - 0.14), 0.12, 0.03, MATERIALI.acciaio()));
  g.scale.setScalar(scala);
  const fuori = new THREE.Group();
  fuori.add(g);
  const lunghezza = (-(fineCorpo - deriva - 0.26)) * scala;

  // A galla resta fuori l'antenna e un dito di corpo.
  return { gruppo: fuori, lunghezza, assetto: 'verticale', pelo: (antenna + 0.5) * scala };
}

function girella(campi) {
  const s = new THREE.Group();
  const metallo = MATERIALI.nichelNero();
  s.add(anello(v(0, -0.26), 0.26, 0.055, metallo));
  s.add(tornio([[0.08, -0.51], [0.2, -0.66], [0.24, -1.16], [0.2, -1.66], [0.08, -1.81]], MATERIALI.ottone()));
  s.add(anello(v(0, -2.06), 0.26, 0.055, metallo, [0, Math.PI / 2, 0]));
  let unita = 2.32;
  if (campi.tipo === 'tre_vie') {
    s.add(asta(v(0.2, -1.16), v(0.45, -1.16), 0.07, MATERIALI.ottone()));
    s.add(anello(v(0.7, -1.16), 0.24, 0.05, metallo));
  }
  if (campi.tipo === 'moschettone') {
    s.add(tubo([v(0, -2.31), v(0.2, -2.51), v(0.24, -3.36), v(0, -3.61), v(-0.24, -3.36), v(-0.2, -2.51)], 0.04, MATERIALI.nichel(), { chiuso: true }));
    unita = 3.65;
  }
  // Una girella n. 10 è lunga circa 1,5 cm; la micro 8 mm.
  const metri = (campi.tipo === 'micro' ? 0.008 : 0.015) * (unita / 2.32);

  return { gruppo: inScala(s, unita, metri), lunghezza: metri };
}

function moschettone() {
  const s = new THREE.Group();
  s.add(tubo([v(0, 0), v(0.18, -0.15), v(0.28, -1.0), v(0.28, -2.4), v(0.1, -3.0), v(-0.1, -3.0), v(-0.28, -2.4), v(-0.28, -1.0), v(-0.18, -0.15)], 0.045, MATERIALI.nichel(), { chiuso: true }));
  s.add(tubo([v(-0.28, -0.8), v(-0.05, -1.4), v(0.26, -2.0)], 0.035, MATERIALI.nichel()));

  return { gruppo: inScala(s, 3, 0.022), lunghezza: 0.022 };
}

function nodo(filo) {
  const s = new THREE.Group();
  const { colore, opacita } = FILI[filo] ?? FILI.nylon;
  s.add(spire(0, -1, 0.09, 7, 0.035, MATERIALI.filo(colore, opacita)));

  return { gruppo: inScala(s, 1, 0.008), lunghezza: 0.008 };
}

function fermo(campi) {
  const s = new THREE.Group();
  if (/gomma|stopper/i.test(campi.tipo ?? '')) {
    s.add(tornio([[0.06, 0], [0.22, -0.1], [0.26, -0.5], [0.22, -0.9], [0.06, -1]], MATERIALI.gomma()));
  } else {
    s.add(spire(-0.2, -0.8, 0.07, 5, 0.035, MATERIALI.verniciato(0xff7a1a)));
    s.add(tubo([v(0.06, -0.5), v(0.35, -0.4), v(0.6, -0.45)], 0.025, MATERIALI.verniciato(0xff7a1a)));
    s.add(tubo([v(-0.06, -0.5), v(-0.35, -0.6), v(-0.6, -0.55)], 0.025, MATERIALI.verniciato(0xff7a1a)));
  }

  return { gruppo: inScala(s, 1, 0.005), lunghezza: 0.005 };
}

function perlina() {
  const gruppo = new THREE.Group();
  gruppo.add(sfera(v(0, -0.003), 0.003, new THREE.MeshPhysicalMaterial({ color: 0xd8262c, roughness: 0.1, clearcoat: 1, transmission: 0.3, thickness: 0.004, emissive: 0x5a0508, emissiveIntensity: 0.5 })));

  return { gruppo, lunghezza: 0.006 };
}

/** Il bracciolo: solo il nodo sulla trave. Il ramo con l'amo lo aggiunge la scena, di traverso. */
function bracciolo(pezzo) {
  const gruppo = new THREE.Group();
  gruppo.add(sfera(v(0, -0.003), 0.0018, MATERIALI.filo(FILI.fluoro.colore, 0.9), [1, 2.2, 1]));

  return {
    gruppo,
    lunghezza: 0.008,
    ramo: { lunghezza: lunghezzaFilo(pezzo, 0.4), amo: amoVero(lunghezzaAmo(pezzo), pezzo.campi.esca, { conEsca: Boolean(pezzo.campi.esca || pezzo.nota) }) },
  };
}

// ---------------------------------------------------------------------------
// La canna, piegata dalla lenza, col mulinello e gli anelli.

/**
 * Un mulinello a bobina fissa in unità di 1 cm, con il piede sul portamulinello in (0, 0): x
 * verso la vetta, y verso la canna, z di lato. La bobina è carica del filo in bobina.
 */
function mulinello(filo) {
  const g = new THREE.Group();
  const grafite = MATERIALI.grafite();
  const metallo = MATERIALI.nichel();
  // Piede e gambo.
  g.add(mesh(new RoundedBoxGeometry(4.2, 0.35, 1.2, 2, 0.15), metallo).translateY(-0.2));
  g.add(asta(v(-0.4, -0.3), v(-0.8, -4.8), 0.45, grafite, 0.6));
  // Corpo con gli ingranaggi.
  const corpo = mesh(new RoundedBoxGeometry(5.2, 4.6, 3.6, 4, 1.2), grafite);
  corpo.position.set(-1.2, -7, 0);
  g.add(corpo);
  // Bobina col filo: sta ferma, gira il rotore intorno a lei.
  const { colore, opacita } = FILI[filo] ?? FILI.nylon;
  g.add(asta(v(3.6, -7.2), v(4.0, -7.2), 2.45, metallo, 2.45, 40));
  g.add(asta(v(4.0, -7.2), v(6.0, -7.2), 2.25, MATERIALI.filo(colore, Math.max(0.95, opacita)), 2.25, 40));
  g.add(asta(v(6.0, -7.2), v(6.4, -7.2), 2.5, metallo, 2.3, 40));
  // Rotore con l'archetto e il rullino guidafilo, sul suo asse (x, in y = -7,2): gira quando si recupera.
  const rotore = new THREE.Group();
  rotore.position.set(0, -7.2, 0);
  rotore.add(asta(v(1.2, 0), v(3.6, 0), 2.5, grafite, 2.7, 40));
  const archetto = [];
  for (let i = 0; i <= 16; i++) {
    const a = Math.PI * (i / 16);
    archetto.push(v(4.9 + Math.sin(a) * 1.4, Math.cos(a) * 3.1, Math.sin(a) * 0.4 - 0.2));
  }
  rotore.add(tubo(archetto, 0.12, metallo, { segmenti: 40, radiali: 6 }));
  rotore.add(anello(v(4.9, 3.1, 0), 0.3, 0.12, metallo, [Math.PI / 2, 0, 0]));
  g.add(rotore);
  // Manovella dal lato, col pomello, sul suo perno (asse z): gira quando si recupera.
  const manovella = new THREE.Group();
  manovella.position.set(-1.2, -7, 2);
  manovella.add(asta(v(0, 0), v(0, 0, 0.8), 0.45, metallo));
  const gomito = v(0.4, -4.5, 1.1);
  manovella.add(asta(v(0, 0, 0.8), gomito, 0.28, metallo));
  manovella.add(asta(gomito, gomito.clone().add(v(0, 0, 1.8)), 0.55, MATERIALI.gomma(), 0.5));
  g.add(manovella);

  return { gruppo: g, uscita: v(6.3, -4.9), rotore, manovella };
}

/**
 * La canna in posa: il calcio in `calcio`, inclinata di `angolo` sull'orizzontale verso +x, piegata
 * in punta (`flessione`, in frazioni della lunghezza). Restituisce il gruppo, la vetta e il
 * percorso del filo dalla bobina alla vetta, in coordinate del mondo.
 */
export function modelloCanna(campi, filo, { calcio, angolo, flessione }) {
  const { fissa, lunghezza: L, mulinello: taglia } = misureCanna(campi);
  const gruppo = new THREE.Group();
  const d = v(Math.cos(angolo), Math.sin(angolo));
  const giu = v(Math.sin(angolo), -Math.cos(angolo));
  const punto = (t) => calcio.clone().addScaledVector(d, L * t).addScaledVector(giu, flessione * L * t ** 3);
  const curva = new (class extends THREE.Curve {
    getPoint(t, destinazione = new THREE.Vector3()) {
      return destinazione.copy(punto(t));
    }
  })();
  const tangente = (t) => curva.getTangent(t).normalize();
  const sotto = (t) => {
    const asse = tangente(t);
    return v(asse.y, -asse.x).normalize();
  };

  const raggioCalcio = fissa ? 0.0085 : 0.0075;
  const raggioVetta = fissa ? 0.0007 : 0.0012;
  const raggio = (t) => raggioVetta + (raggioCalcio - raggioVetta) * (1 - t) ** 1.25;
  const posMulinello = fissa ? 0 : Math.min(0.75, Math.max(0.3, 0.13 * L + 0.05)) / L;
  const fineManico = fissa ? 0.35 / L : posMulinello - 0.03 / L;

  // Calcio di gomma, impugnatura di sughero, fusto in carbonio.
  gruppo.add(tuboRastremato(curva, () => 0.0145, MATERIALI.gomma(), { t0: 0, t1: 0.015 / L, segmenti: 2, radiali: 28 }));
  gruppo.add(tuboRastremato(curva, (t) => 0.0138 - 0.0015 * (t / fineManico), MATERIALI.sughero(), { t0: 0.015 / L, t1: fineManico, segmenti: 16, radiali: 28 }));
  gruppo.add(tuboRastremato(curva, raggio, MATERIALI.carbonio(), { t0: fineManico, t1: 1, segmenti: 160, radiali: 18 }));
  gruppo.add(sfera(punto(1), raggioVetta * 1.6, MATERIALI.verniciato(0xff5a1f)));

  if (fissa) {
    return { gruppo, vetta: punto(1), percorso: [punto(1)], lunghezza: L };
  }

  // Portamulinello e impugnatura anteriore.
  gruppo.add(tuboRastremato(curva, () => 0.0125, MATERIALI.grafite(), { t0: posMulinello - 0.03 / L, t1: posMulinello + 0.09 / L, segmenti: 6, radiali: 24 }));
  gruppo.add(tuboRastremato(curva, (t) => 0.0122 - 0.002 * ((t - posMulinello) * L / 0.2), MATERIALI.sughero(), { t0: posMulinello + 0.09 / L, t1: posMulinello + 0.22 / L, segmenti: 6, radiali: 24 }));

  // Il mulinello sotto la canna: scala con la taglia (3000 = bobina da 4,5 cm).
  const scalaMulinello = 0.01 * Math.cbrt(taglia / 3000);
  const { gruppo: corpoMulinello, uscita, rotore, manovella } = mulinello(filo);
  const base = punto(posMulinello + 0.03 / L).addScaledVector(sotto(posMulinello), raggio(posMulinello) + 0.012);
  corpoMulinello.scale.setScalar(scalaMulinello);
  const asse = tangente(posMulinello);
  const verso = sotto(posMulinello).negate();
  corpoMulinello.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(asse, verso, new THREE.Vector3().crossVectors(asse, verso)));
  corpoMulinello.position.copy(base);
  gruppo.add(corpoMulinello);
  corpoMulinello.updateMatrix();
  const bocca = uscita.clone().applyMatrix4(corpoMulinello.matrix);

  // Gli anelli: più radi verso il calcio, sempre più piccoli verso la vetta.
  const quanti = Math.round(5 + L * 1.1);
  const primo = Math.min(0.42, (posMulinello * L + 0.4 + 0.12 * L) / L);
  const raggioPrimo = Math.max(0.008, 0.024 * Math.cbrt(taglia / 3000) * 0.6);
  const percorso = [bocca];
  for (let i = 0; i < quanti; i++) {
    const f = i / (quanti - 1);
    const t = primo + (0.985 - primo) * f ** 0.85;
    const r = Math.max(0.0022, raggioPrimo * (1 - 0.8 * f ** 0.6));
    const altezza = r * 1.5 + raggio(t) + 0.003;
    const centro = punto(t).addScaledVector(sotto(t), altezza);
    const orientamento = new THREE.Quaternion().setFromUnitVectors(v(0, 0, 1), tangente(t));
    const ghiera = anello(centro, r, Math.max(0.0007, r * 0.09), MATERIALI.nichel());
    ghiera.quaternion.copy(orientamento);
    gruppo.add(ghiera);
    const inserto = anello(centro, r * 0.86, Math.max(0.0005, r * 0.07), MATERIALI.ceramica());
    inserto.quaternion.copy(orientamento);
    gruppo.add(inserto);
    const piede = punto(t).addScaledVector(sotto(t), raggio(t));
    const spessoreZampa = Math.max(0.0005, r * 0.08);
    gruppo.add(asta(piede.clone().addScaledVector(tangente(t), -r * 1.2), centro.clone().addScaledVector(sotto(t), -r), spessoreZampa, MATERIALI.nichel()));
    gruppo.add(asta(piede.clone().addScaledVector(tangente(t), r * 0.6), centro.clone().addScaledVector(sotto(t), -r), spessoreZampa, MATERIALI.nichel()));
    // La legatura colorata intorno al piede.
    gruppo.add(tuboRastremato(curva, (s) => raggio(s) * 1.12, MATERIALI.verniciato(0x8a1c1c), { t0: t - (r * 1.6) / L, t1: t + (r * 0.9) / L, segmenti: 2, radiali: 16 }));
    percorso.push(centro);
  }
  percorso.push(punto(1));

  return { gruppo, vetta: punto(1), percorso, lunghezza: L, poggio: punto(Math.min(0.45, posMulinello + 0.35 / L)), raggioIn: (t) => raggio(t), punto, rotore, manovella };
}

// ---------------------------------------------------------------------------
// Il modello di un pezzo.

/**
 * { gruppo, lunghezza, assetto, pelo?, ramo? } in metri. assetto: 'linea' (segue la lenza),
 * 'verticale' (il galleggiante, sempre dritto), 'dritto' (la piramide, posata sul fondo), 'fondo'
 * (si trascina sul fondo). `filo` è il materiale del filo sopra, per i nodi.
 */
export function modelloPezzo(pezzo, filo = 'nylon') {
  const c = pezzo.campi ?? {};
  let modello;
  switch (pezzo.tipo) {
    case 'nodo':
      modello = nodo(filo);
      break;
    case 'fermo':
      modello = fermo(c);
      break;
    case 'perlina':
      modello = perlina();
      break;
    case 'moschettone':
      modello = moschettone();
      break;
    case 'girella':
      modello = girella(c);
      break;
    case 'galleggiante':
      modello = galleggiante(pezzo);
      break;
    case 'piombini':
      modello = piombini(pezzo);
      break;
    case 'piombo':
      modello = c.forma === 'piramide' ? piramide(grammi(pezzo, 100)) : c.forma === 'pera' ? pera(grammi(pezzo, 80)) : oliva(grammi(pezzo, 30));
      break;
    case 'amo': {
      const lunghezza = lunghezzaAmo(pezzo);
      modello = { gruppo: amoVero(lunghezza, c.esca), lunghezza };
      break;
    }
    case 'bracciolo':
      modello = bracciolo(pezzo);
      break;
    case 'minnow':
      modello = minnow(c);
      break;
    case 'jig':
      modello = jig(pezzo);
      break;
    case 'testina':
      modello = testina(pezzo);
      break;
    case 'totanara':
      modello = totanara(pezzo);
      break;
    case 'polpara':
      modello = polpara(pezzo);
      break;
    default:
      modello = { gruppo: new THREE.Group(), lunghezza: 0 };
  }

  return { assetto: 'linea', ...modello };
}
