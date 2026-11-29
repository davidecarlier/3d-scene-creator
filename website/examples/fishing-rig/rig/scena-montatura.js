/**
 * La montatura in 3D nell'editor, in scala vera: la canna sul poggiacanna in cima alla scogliera.
 *
 * Si parte a riposo, con la montatura appesa alla vetta fuori dall'acqua. "Lancia" porta la canna
 * indietro e la fa scattare in avanti: la montatura la segue come un pendolo, parte e vola fino in
 * pesca, entra in acqua con uno spruzzo e si assesta dove starebbe davvero (il galleggiante a
 * galla, il piombo sul fondo col finale disteso, l'artificiale a mezz'acqua). "Recupera" gira il
 * mulinello e la riporta alla vetta lungo la lenza.
 *
 * Ogni pezzo ha il suo numero (lo stesso dell'elenco): toccandolo, o toccando il pezzo, la camera
 * vola fin lì, anche sott'acqua.
 *
 * Nata come editor 3D di pescare.app; qui è un esempio di 3d-scene-creator. Gli stili del
 * numerino e del tasto sono in ../index.html.
 */
import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { SceneCreator } from '../../../../src/main';
import { FILI, modelloCanna, modelloPezzo } from './modelli-3d-montatura.js';
import { PIANO_SCOGLIO, creaAmbiente, fondale } from './ambiente-pesca.js';
import { lunghezzaFilo, misureCanna } from './misure-montatura.js';
import { etichetta } from './pezzi.js';

const v = (x, y, z = 0) => new THREE.Vector3(x, y, z);
const GIU = v(0, -1);
const GRAVITA = v(0, -9.81);

/** Il colore dell'accento del sito (--accento), per il pezzo selezionato. */
const ACCENTO = new THREE.Color(0x16898c);

/** Da dove si guarda: la panoramica, e i pezzi da vicino sopra e sotto il pelo dell'acqua. */
const DA_LONTANO = v(0.2, 0.32, 1).normalize();
const DA_VICINO_ARIA = v(0.35, 0.3, 1).normalize();
const DA_VICINO_ACQUA = v(0.4, 0.08, 1).normalize();

const ARTIFICIALI = ['minnow', 'jig', 'testina', 'totanara'];

/** Dove si mette la canna: il calcio sul piano di scoglio. */
const CALCIO = v(-1.7, PIANO_SCOGLIO + 0.016, 0);

/** A riposo: il filo tra la vetta e il primo pezzo, e i fili lunghi, avvolti in parte sul mulinello. */
const CADUTA = 0.35;
const FILO_APPESO = 1;

/** La flessione della canna a riposo: la piega appena il peso della montatura. */
const FLESSIONE_RIPOSO = 0.012;

/** Il lancio, in secondi: indietro, pausa, avanti (si sgancia a metà), e la canna che si ferma. */
const LANCIO = { indietro: 0.5, pausa: 0.12, avanti: 0.23, assesta: 0.8, alto: 65, basso: -18 };
const RILASCIO = LANCIO.indietro + LANCIO.pausa + LANCIO.avanti * Math.sqrt((LANCIO.alto - 20) / (LANCIO.alto - LANCIO.basso));

const morbido = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const frena = (t) => 1 - (1 - t) ** 2;
const tra = (t) => Math.min(1, Math.max(0, t));

/** L'angolo in più della canna durante il lancio, in gradi, al tempo t. */
function angoloLancio(t) {
  const { indietro, pausa, avanti, assesta, alto, basso } = LANCIO;
  if (t < indietro) return alto * morbido(t / indietro);
  if (t < indietro + pausa) return alto;
  if (t < indietro + pausa + avanti) return alto - (alto - basso) * ((t - indietro - pausa) / avanti) ** 2;

  return basso * (1 - frena(tra((t - indietro - pausa - avanti) / assesta)));
}

/**
 * Come si pesca con questa montatura: col galleggiante, a fondo, con l'artificiale o a lenza
 * libera. Decide il pezzo che "tiene" la montatura in acqua e la posa della canna.
 */
function tecnica(terminale) {
  const indice = (prova) => terminale.findIndex(prova);
  let i = indice((p) => p.tipo === 'galleggiante');
  if (i >= 0) return { modo: 'galleggiante', ancora: i, angolo: 32, flessione: 0.035, affonda: 1.1 };
  i = indice((p) => p.tipo === 'piombo' || p.tipo === 'polpara');
  if (i >= 0) return { modo: 'fondo', ancora: i, angolo: 50, flessione: 0.08, affonda: 2.4 };
  i = indice((p) => ARTIFICIALI.includes(p.tipo));
  if (i >= 0) return { modo: 'artificiale', ancora: i, angolo: 28, flessione: 0.05, affonda: 1.5 };

  return { modo: 'libero', ancora: 0, angolo: 34, flessione: 0.025, affonda: 1.2 };
}

/** Una curva fatta di segmenti, misurata in metri: punto e direzione a una distanza s dall'inizio. */
class Percorso {
  constructor() {
    this.punti = [];
    this.distanze = [];
  }

  aggiungi(punto) {
    const ultimo = this.punti.at(-1);
    if (ultimo && ultimo.distanceTo(punto) < 1e-5) return;
    this.distanze.push(ultimo ? this.distanze.at(-1) + ultimo.distanceTo(punto) : 0);
    this.punti.push(punto.clone());
  }

  get lunghezza() {
    return this.distanze.at(-1) ?? 0;
  }

  segmento(s) {
    const d = Math.min(Math.max(0, s), this.lunghezza);
    let i = this.distanze.findIndex((x) => x >= d);
    if (i <= 0) i = 1;

    return { i, f: (d - this.distanze[i - 1]) / (this.distanze[i] - this.distanze[i - 1] || 1) };
  }

  punto(s) {
    const { i, f } = this.segmento(s);

    return this.punti[i - 1].clone().lerp(this.punti[i], f);
  }

  direzione(s) {
    const { i } = this.segmento(s);

    return this.punti[i].clone().sub(this.punti[i - 1]).normalize();
  }

  /** I punti da s0 a s1, compresi quelli in mezzo. */
  tratto(s0, s1) {
    const punti = [this.punto(s0)];
    this.distanze.forEach((d, i) => d > s0 && d < s1 && punti.push(this.punti[i].clone()));
    punti.push(this.punto(s1));

    return punti;
  }
}

/** I punti di un filo che pende tra due punti; in aria non scende sotto il pelo dell'acqua. */
function pendente(da, a, freccia, passi = 24) {
  const punti = [];
  for (let k = 0; k <= passi; k++) {
    const s = k / passi;
    const p = da.clone().lerp(a, s);
    p.y -= freccia * 4 * s * (1 - s);
    if (a.y >= 0 && da.y >= 0) p.y = Math.max(p.y, 0.002);
    punti.push(p);
  }

  return punti;
}

/** n + 1 punti equidistanti lungo una spezzata, per trasformare una forma di lenza in un'altra. */
function ricampiona(punti, n = 12) {
  const percorso = new Percorso();
  punti.forEach((p) => percorso.aggiungi(p));
  if (percorso.punti.length < 2) return Array.from({ length: n + 1 }, () => (punti[0] ?? v(0, 0)).clone());

  return Array.from({ length: n + 1 }, (_, k) => percorso.punto((percorso.lunghezza * k) / n));
}

/** Il materiale del filo che passa nei pezzi: quello dell'ultimo filo sopra. */
function filiSopra(pezzi) {
  let filo = 'nylon';

  return pezzi.map((pezzo) => {
    const sopra = filo;
    if (pezzo.tipo === 'filo') filo = pezzo.campi.materiale ?? 'nylon';

    return sopra;
  });
}

/** Il poggiacanna: un picchetto d'alluminio piantato nello scoglio con la forcella di gomma. */
function poggiacanna(appoggio) {
  const gruppo = new THREE.Group();
  const alluminio = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.9, roughness: 0.38 });
  const gomma = new THREE.MeshStandardMaterial({ color: 0x1e1f22, roughness: 0.85 });
  const cima = appoggio.clone().add(v(0, -0.02, 0));
  const piede = v(cima.x, PIANO_SCOGLIO - 0.05, cima.z);
  const asta = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, cima.y - piede.y, 16), alluminio);
  asta.position.copy(piede).lerp(cima, 0.5);
  gruppo.add(asta);
  for (const lato of [1, -1]) {
    const braccio = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.007, 0.07, 12), gomma);
    braccio.position.copy(cima).add(v(0, 0.025, lato * 0.022));
    braccio.rotation.x = lato * -0.6;
    gruppo.add(braccio);
  }
  gruppo.traverse((parte) => {
    parte.castShadow = true;
    parte.receiveShadow = true;
  });

  return gruppo;
}

/**
 * Crea la scena nel contenitore. onSeleziona(id) quando si tocca un pezzo. Restituisce
 * { aggiorna(montatura, selezionato), inquadra(), distruggi() }.
 */
export function creaScena(contenitore, { onSeleziona }) {
  const scena = new SceneCreator(contenitore, 1, v(6, 5, 14), v(3, 0, 0), { logarithmicDepthBuffer: true, alpha: false });
  scena.camera.fov = 40;
  scena.camera.near = 0.004;
  scena.camera.far = 6000;
  scena.camera.updateProjectionMatrix();
  scena
    .addLighting({
      hemisphere: { sky: 0xcfe3ff, ground: 0x8a7a66, intensity: 0.5 },
      key: { color: 0xfff1de, intensity: 2.6 },
      fill: false,
      shadows: true,
      shadowArea: 9,
      shadowMapSize: 4096,
    })
    .addControls({ enableDamping: true, dampingFactor: 0.1, minDistance: 0.02, maxDistance: 140, maxPolarAngle: Math.PI * 0.97, screenSpacePanning: true, zoomToCursor: true });

  // Cielo e acqua arrivano un attimo dopo (la libreria li carica a parte); l'esposizione adatta
  // al cielo la sceglie lei. Nel frattempo la scena c'è già.
  Promise.all([
    scena.addSky({ elevation: 36, azimuth: 30, turbidity: 3, rayleigh: 1.4, environmentIntensity: 0.35 }),
    scena.addWater({ color: 0x0a5a73, alpha: 0.86, distortion: 1.4, rippleScale: 3.5, speed: 0.55 }),
  ]).catch(() => {
    // Senza cielo e acqua la montatura si vede lo stesso, sullo sfondo del contenitore.
  });

  scena.camera.layers.enable(1);

  // La luce del sole punta sulla zona della canna, così le ombre restano nitide.
  scena.keyLight.target.position.set(1, 0, 0);
  scena.scene.add(scena.keyLight.target);

  // Col dito: in verticale scorre la pagina, in orizzontale gira la scena, con due dita zoom.
  scena.renderer.domElement.style.touchAction = 'pan-y';
  scena.renderer.domElement.setAttribute('aria-hidden', 'true');

  const ambiente = creaAmbiente(scena);

  const montaturaGruppo = new THREE.Group();
  scena.scene.add(montaturaGruppo);
  const effettiGruppo = new THREE.Group();
  scena.scene.add(effettiGruppo);

  /** I modelli già fatti, per chiave: si rifanno solo quelli cambiati. */
  const cacheModelli = new Map();
  let usati = new Set();
  /** Per ogni id di pezzo in scena: { gruppo, etichetta, elemento }. */
  let pezziInScena = new Map();
  let selezionato = null;
  let sopra = null;
  let primaVolta = true;
  let strutturaDisposta = null;

  /** La montatura costruita: canna, pezzi, posa di pesca. */
  let ctx = null;
  /** 'riposo' | 'lancio' | 'pesca' | 'recupero' */
  let stato = 'riposo';
  /** Il passo dell'animazione in corso (lancio o recupero): (delta) => finita? */
  let animazione = null;
  /** In pesca, il galleggiante che ondeggia: il gruppo e la lenza in aria da tenergli agganciata. */
  let onda = null;
  /** Lenze disegnate una volta (in pesca, i braccioli): si buttano quando si rifà la scena. */
  let lineeFisse = [];
  /** Lenze ridisegnate a ogni fotogramma (a riposo, in volo, mentre affonda o si recupera). */
  const lineeMobili = [];
  /** Gli spruzzi in corso. */
  const effetti = [];

  const risoluzione = new THREE.Vector2(contenitore.clientWidth, contenitore.clientHeight);
  const osservatore = new ResizeObserver(() => risoluzione.set(contenitore.clientWidth, contenitore.clientHeight));
  osservatore.observe(contenitore);

  // ---------------------------------------------------------------------------
  // Lenze.

  /** Una lenza disegnata spessa qualche pixel: in scala, 0,2 mm non si vedrebbero. */
  function linea(punti, filo) {
    const { colore, spessore } = FILI[filo] ?? FILI.nylon;
    const geometria = new LineGeometry();
    geometria.setPositions(punti.flatMap((p) => [p.x, p.y, p.z]));
    const l = new Line2(geometria, new LineMaterial({ color: colore, linewidth: spessore, worldUnits: false, resolution: risoluzione }));
    l.userData.sfondo = true;
    l.userData.filo = filo;
    // Le lenze stanno su un livello che l'acqua non riflette: riflesse e increspate sembravano rotte.
    l.layers.set(1);

    return l;
  }

  function buttaLinea(l) {
    l.removeFromParent();
    l.geometry.dispose();
    l.material.dispose();
  }

  /** Ridisegna le lenze mobili: [{ filo, punti }], riusando le linee già fatte. */
  function lenzeMobili(tratti) {
    tratti.forEach((tratto, i) => {
      let l = lineeMobili[i];
      if (l && l.userData.filo !== tratto.filo) {
        buttaLinea(l);
        l = null;
      }
      if (!l) {
        l = linea(tratto.punti, tratto.filo);
        montaturaGruppo.add(l);
        lineeMobili[i] = l;
      } else {
        l.geometry.setPositions(tratto.punti.flatMap((p) => [p.x, p.y, p.z]));
      }
      l.visible = tratto.punti.length > 1;
    });
    for (let i = tratti.length; i < lineeMobili.length; i++) lineeMobili[i].visible = false;
  }

  /**
   * Le lenze che passano per una fila di punti: dalla vetta (con la pancia `freccia`) al primo,
   * poi da un pezzo all'altro, cambiando filo dove comincia un filo nuovo. nodi: [{ punto, filo? }].
   */
  function lenzePerNodi(vetta, nodi, freccia) {
    if (!nodi.length) return [];
    const tratti = [{ filo: ctx.filoBobina, punti: pendente(vetta, nodi[0].punto, freccia) }];
    nodi.slice(1).forEach((nodo, i) => {
      tratti.at(-1).punti.push(nodo.punto);
      if (nodi[i + 1].filo) tratti.push({ filo: nodi[i + 1].filo, punti: [nodo.punto] });
    });

    return tratti;
  }

  /**
   * Le lenze tra la vetta e i nodi mentre passano dalla forma dritta a quella di pesca: ogni tratto
   * (vetta → primo nodo, poi nodo → nodo) è a metà strada, secondo f, tra il segmento attuale e
   * la sua forma finale (`finali`, già ricampionate).
   */
  function lenzeVersoForme(vetta, nodi, finali, f, freccia) {
    const tratti = [];
    let filo = ctx.filoBobina;
    nodi.forEach((nodo, k) => {
      const dritto = k === 0 ? pendente(vetta, nodo.punto, freccia) : [nodi[k - 1].punto, nodo.punto];
      const forma = ricampiona(dritto).map((p, j) => p.lerp(finali[k][j], f));
      if (tratti.at(-1)?.filo === filo) tratti.at(-1).punti.push(...forma.slice(1));
      else tratti.push({ filo, punti: forma });
      if (nodo.filo) filo = nodo.filo;
    });

    return tratti;
  }

  function lenzeFisse(punti, filo, genitore = montaturaGruppo) {
    const l = linea(punti, filo);
    genitore.add(l);
    lineeFisse.push(l);

    return l;
  }

  // ---------------------------------------------------------------------------
  // Spruzzi: goccioline che saltano e ricadono, e un'onda ad anello che si allarga.

  function spruzzo(punto, forza = 1) {
    const quante = 60;
    const posizioni = new Float32Array(quante * 3);
    const velocita = [];
    for (let i = 0; i < quante; i++) {
      const angolo = Math.random() * Math.PI * 2;
      const aperto = 0.4 + Math.random() * 1.2;
      velocita.push(v(Math.cos(angolo) * aperto, (1.8 + Math.random() * 2.4) * forza, Math.sin(angolo) * aperto));
      posizioni.set([punto.x, 0.01, punto.z], i * 3);
    }
    const geometria = new THREE.BufferGeometry();
    geometria.setAttribute('position', new THREE.BufferAttribute(posizioni, 3));
    const gocce = new THREE.Points(geometria, new THREE.PointsMaterial({ color: 0xf2f8fa, size: 0.035, transparent: true, opacity: 0.9, depthWrite: false }));
    const anello = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
    anello.rotation.x = -Math.PI / 2;
    anello.position.set(punto.x, 0.004, punto.z);
    effettiGruppo.add(gocce, anello);
    let eta = 0;
    effetti.push((dt) => {
      eta += dt;
      for (let i = 0; i < quante; i++) {
        velocita[i].addScaledVector(GRAVITA, dt);
        const y = posizioni[i * 3 + 1] + velocita[i].y * dt;
        posizioni[i * 3] += velocita[i].x * dt;
        posizioni[i * 3 + 1] = Math.max(-0.05, y);
        posizioni[i * 3 + 2] += velocita[i].z * dt;
      }
      geometria.attributes.position.needsUpdate = true;
      gocce.material.opacity = 0.9 * (1 - tra(eta / 1.3));
      anello.scale.setScalar(0.08 + eta * 0.9 * forza);
      anello.material.opacity = 0.6 * (1 - tra(eta / 2));
      if (eta < 2) return false;
      effettiGruppo.remove(gocce, anello);
      geometria.dispose();
      gocce.material.dispose();
      anello.geometry.dispose();
      anello.material.dispose();

      return true;
    });
  }

  // ---------------------------------------------------------------------------
  // Modelli e pezzi in scena.

  function modello(chiave, crea) {
    if (!cacheModelli.has(chiave)) cacheModelli.set(chiave, crea());
    usati.add(chiave);

    return cacheModelli.get(chiave);
  }

  /** Libera i modelli rimasti fuori (un peso cambiato, un pezzo tolto). */
  function potaModelli() {
    for (const [chiave, m] of cacheModelli) {
      if (usati.has(chiave)) continue;
      SceneCreator.disposeObject(m.gruppo);
      cacheModelli.delete(chiave);
    }
  }

  /** Toglie tutto quello che è in scena senza buttare i modelli, che si riusano. */
  function svuota() {
    animazione = null;
    togliOnda();
    for (const { etichetta: label } of pezziInScena.values()) scena.removeLabel(label);
    for (const l of [...lineeFisse, ...lineeMobili]) buttaLinea(l);
    lineeFisse = [];
    lineeMobili.length = 0;
    montaturaGruppo.clear();
    pezziInScena = new Map();
  }

  /** Il numerino sopra il pezzo: si tocca per andare a vederlo. Scelto, mostra anche il nome. */
  function creaEtichetta(pezzo, numero) {
    const bottone = document.createElement('button');
    bottone.type = 'button';
    bottone.className = 'rig-label';
    bottone.title = etichetta(pezzo);
    bottone.setAttribute('aria-label', `${numero}. ${etichetta(pezzo)}`);
    const nome = document.createElement('span');
    nome.className = 'rig-label-name';
    nome.textContent = etichetta(pezzo);
    bottone.append(String(numero), nome);
    bottone.addEventListener('pointerdown', (evento) => evento.stopPropagation());
    bottone.addEventListener('pointerup', (evento) => evento.stopPropagation());
    bottone.addEventListener('click', (evento) => {
      evento.stopPropagation();
      onSeleziona(pezzo.id);
    });

    return bottone;
  }

  /**
   * Registra un pezzo: il gruppo (ancora fermo nell'origine) va in scena col suo numerino, al
   * centro del pezzo o nel punto dato (in coordinate del gruppo).
   */
  function registra(pezzo, numero, gruppo, punto = null) {
    gruppo.userData.id = pezzo.id;
    gruppo.updateMatrixWorld(true);
    const centro = punto ?? new THREE.Box3().setFromObject(gruppo).getCenter(new THREE.Vector3());
    montaturaGruppo.add(gruppo);
    const elemento = creaEtichetta(pezzo, numero);
    const label = scena.addLabel(gruppo, elemento, centro);
    pezziInScena.set(pezzo.id, { gruppo, etichetta: label, elemento });
  }

  /** Il bracciolo: il filo che esce di lato dalla trave, con l'amo in fondo (nel riferimento del pezzo). */
  function ramo(gruppo, { lunghezza, amo }) {
    const direzione = v(0.3, -0.45, 1).normalize();
    const fine = direzione.clone().multiplyScalar(lunghezza);
    const punti = [];
    for (let k = 0; k <= 12; k++) {
      const s = k / 12;
      punti.push(fine.clone().multiplyScalar(s).add(v(0, -0.06 * lunghezza * Math.sin(Math.PI * s), 0)));
    }
    lenzeFisse(punti, 'fluoro', gruppo);
    const uncino = amo.clone();
    uncino.position.copy(fine);
    uncino.quaternion.setFromUnitVectors(GIU, direzione);
    gruppo.add(uncino);
  }

  /** Costruisce la montatura: canna (nelle due pose), pezzi, posa di pesca. */
  function costruisci(montatura) {
    svuota();
    usati = new Set();
    const pezzi = montatura.pezzi;
    const fili = filiSopra(pezzi);
    const indiceCanna = pezzi.findIndex((p) => p.tipo === 'canna');
    const canna = pezzi[indiceCanna];
    const primoFilo = pezzi.findIndex((p) => p.tipo === 'filo');
    const inizio = primoFilo >= 0 ? primoFilo + 1 : indiceCanna + 1;
    const terminale = pezzi.slice(inizio);
    const filoBobina = pezzi[primoFilo]?.campi.materiale ?? 'nylon';
    const posa = tecnica(terminale);
    const fissa = misureCanna(canna?.campi ?? {}).fissa;
    const angolo = THREE.MathUtils.degToRad(fissa ? Math.min(posa.angolo, 22) : posa.angolo);

    // La canna nelle due pose: a riposo appena piegata, in pesca caricata dalla montatura.
    const asta = (flessione) => modello(JSON.stringify(['canna', canna?.campi, filoBobina, angolo, flessione]), () => {
      const fatta = modelloCanna(canna?.campi ?? {}, filoBobina, { calcio: CALCIO, angolo, flessione });
      if (fatta.percorso.length > 1) fatta.gruppo.add(linea(fatta.percorso, filoBobina));

      return fatta;
    });
    const aste = { riposo: asta(FLESSIONE_RIPOSO), pesca: asta(posa.flessione) };
    // Il poggiacanna resta fermo quando la canna si alza per lanciare.
    const appoggio = aste.pesca.poggio ?? aste.pesca.punto(Math.min(0.4, 0.6 / aste.pesca.lunghezza));
    montaturaGruppo.add(modello(JSON.stringify(['poggio', appoggio]), () => ({ gruppo: poggiacanna(appoggio) })).gruppo);

    // La canna gira intorno al calcio: un gruppo nel calcio, col modello (in coordinate del mondo) dentro.
    const cannaGruppo = new THREE.Group();
    const supporto = new THREE.Group();
    supporto.position.copy(CALCIO).negate();
    cannaGruppo.add(supporto);
    if (canna) registra(canna, indiceCanna + 1, cannaGruppo, appoggio.clone().sub(CALCIO));
    else montaturaGruppo.add(cannaGruppo);
    cannaGruppo.position.copy(CALCIO);

    // I pezzi in acqua. Il primo filo non c'è: è la lenza madre, lunga quanto serve.
    let sAppeso = 0;
    const voci = terminale.map((pezzo, i) => {
      const voce = { pezzo, s: sAppeso };
      if (pezzo.tipo === 'filo') {
        Object.assign(voce, { filo: pezzo.campi.materiale ?? 'nylon', lunghezza: lunghezzaFilo(pezzo, pezzo.campi.materiale === 'shock' ? 6 : 1) });
        sAppeso += Math.min(voce.lunghezza, FILO_APPESO);

        return voce;
      }
      const m = modello(JSON.stringify([pezzo.tipo, pezzo.campi, pezzo.nota, fili[inizio + i]]), () => modelloPezzo(pezzo, fili[inizio + i]));
      const gruppo = new THREE.Group();
      gruppo.add(m.gruppo);
      if (m.ramo) ramo(gruppo, m.ramo);
      registra(pezzo, inizio + i + 1, gruppo);
      sAppeso += m.lunghezza;

      return Object.assign(voce, { gruppo, lunghezza: m.lunghezza, assetto: m.assetto, pelo: m.pelo });
    });

    ctx = { aste, cannaGruppo, supporto, voci, posa, filoBobina, asta: null };
    ctx.piano = pianoPesca();
  }

  /** Mostra la canna in una delle due pose. */
  function cannaIn(posa) {
    ctx.asta = ctx.aste[posa];
    ctx.supporto.clear();
    ctx.supporto.add(ctx.asta.gruppo);
  }

  /** La vetta adesso, anche mentre la canna si muove. */
  function vetta() {
    ctx.cannaGruppo.updateMatrixWorld(true);

    return ctx.cannaGruppo.localToWorld(ctx.asta.vetta.clone().sub(CALCIO));
  }

  // ---------------------------------------------------------------------------
  // A riposo e in volo: i pezzi in fila lungo una direzione, a partire da un punto.

  /** Mette i pezzi in fila da `origine` lungo `direzione`; restituisce i nodi per le lenze. */
  function inFila(origine, direzione) {
    const q = new THREE.Quaternion().setFromUnitVectors(GIU, direzione);
    const nodi = [{ punto: origine.clone() }];
    for (const voce of ctx.voci) {
      const punto = origine.clone().addScaledVector(direzione, voce.s);
      if (voce.gruppo) {
        voce.gruppo.position.copy(punto);
        voce.gruppo.quaternion.copy(q);
      }
      nodi.push({ punto, filo: voce.filo });
    }

    return nodi;
  }

  /** A riposo la montatura pende dalla vetta e dondola appena nella brezza. */
  function appendi(tempo = 0) {
    const cima = vetta();
    const direzione = v(0.05 * Math.sin(tempo * 1.3), -1, 0.04 * Math.sin(tempo * 0.9 + 1)).normalize();
    lenzeMobili(lenzePerNodi(cima, inFila(cima.clone().addScaledVector(direzione, CADUTA), direzione), 0));
  }

  function mostraRiposo() {
    stato = 'riposo';
    animazione = null;
    togliOnda();
    cannaIn('riposo');
    ctx.cannaGruppo.rotation.z = 0;
    appendi();
    aggiornaBottone();
  }

  // ---------------------------------------------------------------------------
  // In pesca: dove sta ogni pezzo quando la montatura è in acqua.

  function pianoPesca() {
    const { voci, posa } = ctx;
    const T = ctx.aste.pesca.vetta;
    const percorso = new Percorso();
    percorso.aggiungi(T);
    const aggiungi = (punti) => punti.forEach((p) => percorso.aggiungi(p));
    let sAncora = 0;
    let arrivo;
    const ancora = voci[posa.ancora];
    if (posa.modo === 'galleggiante') {
      const x = T.x + 4.5 + ctx.aste.pesca.lunghezza * 0.4;
      const cima = v(x, ancora.pelo, 0.4);
      aggiungi(pendente(T, cima, 0.05 * T.distanceTo(cima), 40));
      sAncora = percorso.lunghezza;
      percorso.aggiungi(v(x, fondale(x, 0.4) + 0.04, 0.4));
      percorso.aggiungi(v(x + 6, fondale(x + 6, 0.4) + 0.04, 0.4));
      arrivo = v(x, 0, 0.4);
    } else if (posa.modo === 'fondo') {
      const x = T.x + 18;
      const z = 0.8;
      const entrata = v(T.x + 9, 0, 0.6);
      aggiungi(pendente(T, entrata, 0.02 * T.distanceTo(entrata), 40));
      // Il piombo posato: l'oliva ci scorre dentro, la piramide sta dritta con l'occhiello in alto.
      const dritto = ancora?.assetto === 'dritto';
      const alto = dritto ? ancora.lunghezza : 0.012;
      percorso.aggiungi(v(x - 1.2, fondale(x - 1.2, z) + alto + 0.05, z));
      percorso.aggiungi(v(x, fondale(x, z) + alto, z));
      sAncora = percorso.lunghezza;
      if (dritto) percorso.aggiungi(v(x, fondale(x, z) + 0.01, z));
      // Dopo il piombo il finale si stende sul fondo, appena sollevato dalla corrente.
      for (let k = 1; k <= 12; k++) {
        const zk = z + k * 0.08;
        percorso.aggiungi(v(x + k * 0.5, fondale(x + k * 0.5, zk) + 0.04 + 0.03 * Math.sin(k), zk));
      }
      arrivo = v(x, 0, z);
    } else if (posa.modo === 'artificiale') {
      const entrata = v(T.x + 4, 0, 0.5);
      aggiungi(pendente(T, entrata, 0.03 * T.distanceTo(entrata), 40));
      const x = T.x + 9;
      const punto = v(x, Math.max(-1.3, fondale(x, 0.5) + 0.5), 0.5);
      percorso.aggiungi(punto);
      sAncora = percorso.lunghezza;
      percorso.aggiungi(punto.clone().add(v(3, -0.4, 0)));
      arrivo = v(x, 0, 0.5);
    } else {
      const entrata = v(T.x + 1.2, 0, 0.3);
      aggiungi(pendente(T, entrata, 0.04 * T.distanceTo(entrata), 40));
      percorso.aggiungi(v(entrata.x, -0.4, 0.3));
      sAncora = percorso.lunghezza;
      percorso.aggiungi(v(entrata.x, fondale(entrata.x, 0.3) + 0.05, 0.3));
      percorso.aggiungi(v(entrata.x + 5, fondale(entrata.x + 5, 0.3) + 0.05, 0.3));
      arrivo = entrata.clone();
    }

    // Le distanze lungo la lenza: prima dell'ancora all'indietro, dopo in avanti.
    const s = new Array(voci.length).fill(sAncora);
    if (voci.length) {
      let d = sAncora;
      for (let i = posa.ancora - 1; i >= 0; i--) {
        d -= voci[i].lunghezza;
        s[i] = Math.max(0, d);
      }
      d = sAncora + voci[posa.ancora].lunghezza;
      for (let i = posa.ancora + 1; i < voci.length; i++) {
        s[i] = d;
        d += voci[i].lunghezza;
      }
    }

    // Dove sta ogni pezzo: girato lungo la lenza (il galleggiante e la piramide restano dritti).
    const pose = voci.map((voce, i) => {
      const quaternione = new THREE.Quaternion();
      if (voce.assetto === 'linea' || voce.assetto === 'fondo') quaternione.setFromUnitVectors(GIU, percorso.direzione(s[i] + 1e-4));

      return { punto: percorso.punto(s[i]), quaternione };
    });
    const fine = voci.length ? s.at(-1) : Math.min(percorso.lunghezza, sAncora + 1);

    return { percorso, s, sAncora, pose, fine, arrivo };
  }

  /** I tratti di lenza in pesca, dal filo in bobina all'ultimo pezzo, da s0 in poi. */
  function trattiPesca(piano, s = piano.s, fine = piano.fine) {
    let filo = ctx.filoBobina;
    let da = 0;
    const tratti = [];
    ctx.voci.forEach((voce, i) => {
      if (!voce.filo) return;
      tratti.push({ da, a: s[i], filo });
      filo = voce.filo;
      da = s[i];
    });
    tratti.push({ da, a: Math.max(da, fine), filo });

    return tratti.filter((t) => t.a - t.da > 1e-4);
  }

  function mostraPesca() {
    stato = 'pesca';
    animazione = null;
    togliOnda();
    cannaIn('pesca');
    ctx.cannaGruppo.rotation.z = 0;
    lenzeMobili([]);
    const piano = ctx.piano;
    ctx.voci.forEach((voce, i) => {
      if (!voce.gruppo) return;
      voce.gruppo.position.copy(piano.pose[i].punto);
      voce.gruppo.quaternion.copy(piano.pose[i].quaternione);
    });

    // A galla il galleggiante ondeggia: lui e tutto quello che ci pende sotto stanno in un gruppo.
    if (ctx.posa.modo === 'galleggiante') {
      onda = { gruppo: new THREE.Group(), base: piano.percorso.punto(piano.sAncora).setY(0), aria: null };
      onda.gruppo.position.copy(onda.base);
      montaturaGruppo.add(onda.gruppo);
      ctx.voci.forEach((voce, i) => voce.gruppo && piano.s[i] >= piano.sAncora && onda.gruppo.attach(voce.gruppo));
    }

    // La lenza: col galleggiante, la parte in aria resta agganciata alla cima e il resto ondeggia.
    for (const tratto of trattiPesca(piano)) {
      if (!onda) {
        lenzeFisse(piano.percorso.tratto(tratto.da, tratto.a), tratto.filo);
        continue;
      }
      if (tratto.da < piano.sAncora) {
        const punti = piano.percorso.tratto(tratto.da, Math.min(tratto.a, piano.sAncora));
        const l = lenzeFisse(punti, tratto.filo);
        if (tratto.a >= piano.sAncora) onda.aria = { linea: l, punti };
      }
      if (tratto.a > piano.sAncora) onda.gruppo.attach(lenzeFisse(piano.percorso.tratto(Math.max(tratto.da, piano.sAncora), tratto.a), tratto.filo));
    }
    aggiornaBottone();
  }

  /** Toglie il gruppo che ondeggia, rimettendo i pezzi dove sono, e le lenze della pesca. */
  function togliOnda() {
    for (const l of lineeFisse.filter((linea) => !linea.parent?.userData.id)) {
      buttaLinea(l);
      lineeFisse.splice(lineeFisse.indexOf(l), 1);
    }
    if (!onda) return;
    for (const figlio of [...onda.gruppo.children]) if (figlio.userData.id) montaturaGruppo.attach(figlio);
    onda.gruppo.removeFromParent();
    onda = null;
  }

  // ---------------------------------------------------------------------------
  // Il lancio.

  /** Inquadra la canna e il punto dove arriverà la montatura. */
  function inquadraZona(arrivo) {
    const zona = new THREE.Box3().setFromObject(ctx.cannaGruppo).expandByPoint(arrivo).expandByPoint(arrivo.clone().add(v(0, -1.5, 0)));
    const segnaposto = new THREE.Mesh(new THREE.BoxGeometry(...zona.getSize(new THREE.Vector3()).toArray()));
    zona.getCenter(segnaposto.position);
    segnaposto.updateMatrixWorld(true);
    scena.frameObject(segnaposto, { direction: DA_LONTANO, padding: 1.3, animate: true, duration: 0.9 });
    segnaposto.geometry.dispose();
  }

  function lancia() {
    if (stato !== 'riposo') return;
    stato = 'lancio';
    aggiornaBottone();
    const piano = ctx.piano;
    inquadraZona(piano.arrivo);

    let t = 0;
    let punto = vetta().add(v(0, -CADUTA, 0));
    let prima = punto.clone();
    let direzione = GIU.clone();
    let volo = null;
    let affondo = null;

    animazione = (dt) => {
      t += dt;
      ctx.cannaGruppo.rotation.z = THREE.MathUtils.degToRad(angoloLancio(t));
      const cima = vetta();

      if (!volo) {
        // Appesa alla vetta come un pendolo: il filo non si allunga, la montatura resta indietro.
        const passo = punto.clone().sub(prima).multiplyScalar(0.985);
        prima = punto.clone();
        punto.add(passo).addScaledVector(GRAVITA, dt * dt);
        const filo = punto.clone().sub(cima);
        if (filo.length() > CADUTA) punto = cima.clone().addScaledVector(filo.normalize(), CADUTA);
        direzione = punto.clone().sub(cima).normalize();
        if (t >= RILASCIO) {
          // Si sgancia: la velocità che la porta proprio in pesca, in un tempo che cresce con la distanza.
          const distanza = Math.hypot(piano.arrivo.x - punto.x, piano.arrivo.z - punto.z);
          const durata = 0.9 + distanza * 0.055;
          const velocita = piano.arrivo.clone().sub(punto).addScaledVector(GRAVITA, -0.5 * durata * durata).divideScalar(durata);
          volo = { da: punto.clone(), velocita, durata, t: 0 };
          // La canna scarica in avanti: passa alla posa di pesca adesso, mentre si muove veloce.
          cannaIn('pesca');
        }
        lenzeMobili(lenzePerNodi(cima, inFila(punto, direzione), 0));

        return false;
      }

      if (!affondo) {
        volo.t = Math.min(volo.t + dt, volo.durata);
        punto = volo.da.clone().addScaledVector(volo.velocita, volo.t).addScaledVector(GRAVITA, 0.5 * volo.t * volo.t);
        // In volo il piombo va avanti e il resto lo segue, allineato alla traiettoria.
        const avanti = volo.velocita.clone().addScaledVector(GRAVITA, volo.t).normalize();
        direzione.lerp(avanti, tra(dt * 8)).normalize();
        const distanza = cima.distanceTo(punto);
        lenzeMobili(lenzePerNodi(cima, inFila(punto, direzione), 0.04 * distanza));
        if (volo.t < volo.durata) return false;

        // In acqua: spruzzo, poi ogni pezzo va al suo posto di pesca.
        spruzzo(piano.arrivo, ctx.posa.modo === 'fondo' ? 1.2 : 0.8);
        // I nodi della lenza: l'inizio della fila (il primo pezzo) e ogni pezzo, con le loro forme finali.
        const sNodi = [ctx.voci.length ? piano.s[0] : piano.fine, ...piano.s];
        affondo = {
          t: 0,
          da: inFila(punto, direzione).map((nodo) => nodo.punto),
          rotazioni: ctx.voci.map((voce) => voce.gruppo?.quaternion.clone()),
          a: sNodi.map((sNodo) => piano.percorso.punto(sNodo)),
          finali: sNodi.map((sNodo, k) => ricampiona(piano.percorso.tratto(k === 0 ? 0 : sNodi[k - 1], sNodo))),
        };

        return false;
      }

      affondo.t += dt;
      const f = frena(tra(affondo.t / ctx.posa.affonda));
      const nodi = affondo.da.map((da, k) => ({ punto: da.clone().lerp(affondo.a[k], f), filo: ctx.voci[k - 1]?.filo }));
      ctx.voci.forEach((voce, i) => {
        if (!voce.gruppo) return;
        voce.gruppo.position.copy(nodi[i + 1].punto);
        voce.gruppo.quaternion.slerpQuaternions(affondo.rotazioni[i], piano.pose[i].quaternione, f);
      });
      lenzeMobili(lenzeVersoForme(cima, nodi, affondo.finali, f, 0.03 * cima.distanceTo(nodi[0].punto)));
      if (affondo.t < ctx.posa.affonda || t < LANCIO.indietro + LANCIO.pausa + LANCIO.avanti + LANCIO.assesta) return false;
      mostraPesca();

      return true;
    };
  }

  // ---------------------------------------------------------------------------
  // Il recupero: il mulinello gira, la montatura torna indietro lungo la lenza, poi esce dall'acqua.

  function recupera() {
    if (stato !== 'pesca') return;
    stato = 'recupero';
    aggiornaBottone();
    togliOnda();
    const piano = ctx.piano;
    const inizio = ctx.voci.length ? piano.s[0] : piano.fine;
    const ferma = Math.min(1.2, inizio);
    const corsa = inizio - ferma;
    const durata = Math.min(5, Math.max(1.5, corsa / 2.5));
    const ancora = ctx.voci[ctx.posa.ancora]?.gruppo;
    let sottoPrima = ancora ? ancora.position.y < 0 : false;
    let s = piano.s;
    let t = 0;
    let uscita = null;

    animazione = (dt) => {
      t += dt;
      // Il mulinello: la manovella gira, il rotore cinque volte più veloce.
      if (ctx.asta.manovella) {
        ctx.asta.manovella.rotation.z -= dt * 9;
        ctx.asta.rotore.rotation.x -= dt * 45;
      }

      if (!uscita) {
        const indietro = corsa * morbido(tra(t / durata));
        s = piano.s.map((x) => Math.max(0, x - indietro));
        ctx.voci.forEach((voce, i) => {
          if (!voce.gruppo) return;
          voce.gruppo.position.copy(piano.percorso.punto(s[i]));
          if (voce.assetto === 'linea' || voce.assetto === 'fondo') voce.gruppo.quaternion.setFromUnitVectors(GIU, piano.percorso.direzione(s[i] + 1e-4));
        });
        const fine = Math.max(0, piano.fine - indietro);
        lenzeMobili(trattiPesca(piano, s, fine).map((tratto) => ({ filo: tratto.filo, punti: piano.percorso.tratto(tratto.da, tratto.a) })));
        // Quando la montatura esce dall'acqua, un piccolo spruzzo.
        const sotto = ancora ? ancora.position.y < 0 : false;
        if (sottoPrima && !sotto) spruzzo(ancora.position.clone().setY(0), 0.35);
        sottoPrima = sotto;
        if (t < durata) return false;

        // Fuori dall'acqua: la canna si scarica e la montatura va ad appendersi alla vetta.
        cannaIn('riposo');
        const cima = vetta();
        const appesa = cima.clone().add(v(0, -CADUTA, 0));
        uscita = {
          t: 0,
          da: [piano.percorso.punto(ferma), ...s.map((sPezzo) => piano.percorso.punto(sPezzo))],
          rotazioni: ctx.voci.map((voce) => voce.gruppo?.quaternion.clone()),
          a: [appesa, ...ctx.voci.map((voce) => appesa.clone().addScaledVector(GIU, voce.s))],
        };

        return false;
      }

      uscita.t += dt;
      const f = morbido(tra(uscita.t / 0.9));
      const nodi = uscita.da.map((da, k) => ({ punto: da.clone().lerp(uscita.a[k], f), filo: ctx.voci[k - 1]?.filo }));
      ctx.voci.forEach((voce, i) => {
        if (!voce.gruppo) return;
        voce.gruppo.position.copy(nodi[i + 1].punto);
        voce.gruppo.quaternion.slerpQuaternions(uscita.rotazioni[i], new THREE.Quaternion(), f);
      });
      lenzeMobili(lenzePerNodi(vetta(), nodi, 0));
      if (uscita.t < 0.9) return false;
      mostraRiposo();

      return true;
    };
  }

  // ---------------------------------------------------------------------------
  // Il tasto per lanciare e recuperare.

  const bottone = document.createElement('button');
  bottone.type = 'button';
  bottone.className = 'rig-cast';
  bottone.addEventListener('click', () => (stato === 'riposo' ? lancia() : stato === 'pesca' ? recupera() : null));
  contenitore.append(bottone);

  function aggiornaBottone() {
    const testi = { riposo: 'Cast', lancio: 'Casting…', pesca: 'Retrieve', recupero: 'Retrieving…' };
    bottone.textContent = testi[stato];
    bottone.disabled = stato === 'lancio' || stato === 'recupero';
  }

  // ---------------------------------------------------------------------------
  // Selezione e camera.

  /** Illumina il pezzo selezionato (accento) e quello sotto il mouse (più tenue). */
  function evidenzia() {
    for (const [id, { gruppo, elemento }] of pezziInScena) {
      const intensita = id === selezionato ? 0.5 : id === sopra ? 0.2 : 0;
      gruppo.traverse((parte) => {
        if (!parte.isMesh || parte.userData.sfondo || !parte.material.emissive) return;
        const materiale = parte.material;
        materiale.userData.emissivo ??= { colore: materiale.emissive.clone(), intensita: materiale.emissiveIntensity };
        if (intensita) {
          materiale.emissive.copy(ACCENTO);
          materiale.emissiveIntensity = intensita;
        } else {
          materiale.emissive.copy(materiale.userData.emissivo.colore);
          materiale.emissiveIntensity = materiale.userData.emissivo.intensita;
        }
      });
      if (id === selezionato) elemento.dataset.scelto = '';
      else delete elemento.dataset.scelto;
    }
    contenitore.style.cursor = sopra ? 'pointer' : '';
    scena.requestRender();
  }

  /** Vola fino al pezzo, da vicino ma con un po' di contorno; sott'acqua lo guarda di lato. */
  function volaA(id) {
    const voce = pezziInScena.get(id);
    if (!voce) return;
    const scatola = new THREE.Box3().setFromObject(voce.gruppo);
    const centro = scatola.getCenter(new THREE.Vector3());
    const misura = scatola.getSize(new THREE.Vector3()).length();
    scena.frameObject(voce.gruppo, {
      direction: centro.y < -0.02 ? DA_VICINO_ACQUA : DA_VICINO_ARIA,
      padding: 1.6,
      minSize: Math.max(0.06, Math.min(misura, 0.25)),
      animate: true,
      duration: 1.4,
    });
  }

  /** Tutta la scena: la canna e la montatura, appesa o in acqua. */
  function inquadra(anima = true) {
    if (!montaturaGruppo.children.length) return;
    // Margine largo: i numerini stanno a destra dei pezzi.
    scena.frameObject(montaturaGruppo, { padding: 1.3, direction: DA_LONTANO, animate: anima, duration: 1.2 });
  }

  // Il pezzo a cui appartiene la parte toccata.
  const pezzoDi = (parte) => {
    let nodo = parte;
    while (nodo && !nodo.userData.id) nodo = nodo.parent;

    return nodo;
  };
  scena.enablePicking(
    (gruppo) => onSeleziona(gruppo.userData.id),
    (gruppo) => {
      sopra = gruppo?.userData.id ?? null;
      evidenzia();
    },
    undefined,
    // Si cercano solo i pezzi: niente raggi contro fondale, posidonia e mare a ogni movimento.
    { targets: [montaturaGruppo], filter: (parte) => !parte.userData.sfondo && Boolean(pezzoDi(parte)), resolve: pezzoDi },
  );

  // ---------------------------------------------------------------------------
  // Ogni fotogramma.

  const proiettato = new THREE.Vector3();
  scena.onFrame((delta, tempo) => {
    ambiente.aggiorna(scena.camera, delta);
    for (let i = effetti.length - 1; i >= 0; i--) if (effetti[i](delta)) effetti.splice(i, 1);
    if (!ctx) return;

    if (animazione) {
      if (animazione(delta)) animazione = null;
    } else if (stato === 'riposo') {
      appendi(tempo);
    } else if (stato === 'pesca' && onda) {
      onda.gruppo.position.y = onda.base.y + 0.012 * Math.sin(tempo * 1.7) + 0.006 * Math.sin(tempo * 2.9 + 1);
      // Oscilla appena: un grado in più a galla diventa qualche centimetro un metro più giù.
      onda.gruppo.rotation.z = 0.008 * Math.sin(tempo * 1.2);
      onda.gruppo.rotation.x = 0.006 * Math.sin(tempo * 0.9 + 0.5);
      if (onda.aria) {
        const { punti, linea: l } = onda.aria;
        const cima = punti.at(-1).clone().sub(onda.base).applyEuler(onda.gruppo.rotation).add(onda.gruppo.position);
        l.geometry.setPositions([...punti.slice(0, -1), cima].flatMap((p) => [p.x, p.y, p.z]));
      }
    }

    // I numerini: mentre la montatura vola o torna non servono; per il resto non si sovrappongono
    // (vince quello del pezzo scelto, poi l'ordine dell'elenco).
    const presi = [];
    const voci = [...pezziInScena.entries()].sort(([a], [b]) => (a === selezionato ? -1 : b === selezionato ? 1 : 0));
    const larghezza = contenitore.clientWidth;
    const altezza = contenitore.clientHeight;
    for (const [, voce] of voci) {
      if (animazione) {
        voce.etichetta.visible = false;
        continue;
      }
      voce.etichetta.getWorldPosition(proiettato).project(scena.camera);
      const x = (proiettato.x + 1) / 2 * larghezza;
      const y = (1 - proiettato.y) / 2 * altezza;
      const libero = proiettato.z < 1 && presi.every(([px, py]) => Math.abs(px - x) > 30 || Math.abs(py - y) > 24);
      voce.etichetta.visible = libero;
      if (libero) presi.push([x, y]);
    }
  });

  function aggiorna(montatura, nuovoSelezionato) {
    // Si rifà la scena solo se cambiano i pezzi, non per il nome o le note della montatura.
    const struttura = JSON.stringify(montatura.pezzi.map(({ id, tipo, campi, nota, etichetta: nome }) => [id, tipo, campi, nota, nome]));
    if (struttura !== strutturaDisposta) {
      // Un'altra montatura (nessun pezzo in comune con quella di prima): si riparte a riposo.
      const nuova = !montatura.pezzi.some((p) => pezziInScena.has(p.id));
      strutturaDisposta = struttura;
      // Cambiata a metà di un lancio o di un recupero, si va dritti alla fine.
      const inAcqua = !nuova && (stato === 'pesca' || stato === 'lancio');
      costruisci(montatura);
      potaModelli();
      if (inAcqua) mostraPesca();
      else mostraRiposo();
      if (primaVolta || nuova) {
        inquadra(!primaVolta);
        primaVolta = false;
      }
    }
    const cambiato = nuovoSelezionato !== selezionato;
    selezionato = nuovoSelezionato;
    if (sopra && !pezziInScena.has(sopra)) sopra = null;
    evidenzia();
    if (cambiato && selezionato) volaA(selezionato);
  }

  function distruggi() {
    osservatore.disconnect();
    svuota();
    bottone.remove();
    scena.dispose();
    cacheModelli.clear();
  }

  return { aggiorna, inquadra, distruggi };
}
