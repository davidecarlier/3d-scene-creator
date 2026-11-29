/**
 * L'ambientazione della montatura in 3D: una scogliera piatta da cui si pesca, il mare (cielo e
 * acqua animata li mette 3d-scene-creator), il fondale di sabbia che scende verso il largo, sassi
 * e ciuffi di posidonia che ondeggiano. Sotto il pelo dell'acqua la luce si fa blu e la vista corta.
 *
 * Coordinate in metri: il pelo dell'acqua è y = 0, il largo è verso +x, la riva verso -x.
 */
import * as THREE from 'three';

/** L'altezza del piano di scoglio su cui sta la canna. */
export const PIANO_SCOGLIO = 0.85;

// ---------------------------------------------------------------------------
// Rumore deterministico, per sassi e fondale sempre uguali a ogni visita.

function hash(x, y, z) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;

  return s - Math.floor(s);
}

function rumore3(x, y, z) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const f = (t) => t * t * (3 - 2 * t);
  const xf = f(x - xi);
  const yf = f(y - yi);
  const zf = f(z - zi);
  const l = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash(xi + dx, yi + dy, zi + dz);

  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), xf), l(c(0, 1, 0), c(1, 1, 0), xf), yf),
    l(l(c(0, 0, 1), c(1, 0, 1), xf), l(c(0, 1, 1), c(1, 1, 1), xf), yf),
    zf,
  );
}

function frattale(x, y, z, ottave = 4) {
  let somma = 0;
  let ampiezza = 0.5;
  let frequenza = 1;
  for (let i = 0; i < ottave; i++) {
    somma += ampiezza * rumore3(x * frequenza, y * frequenza, z * frequenza);
    ampiezza *= 0.5;
    frequenza *= 2.1;
  }

  return somma;
}

/** Profondità del fondale: scende piano dalla riva verso il largo, con dune leggere. */
export function fondale(x, z) {
  const pendenza = x < 0 ? -1.1 : -1.1 - 0.16 * x;

  return Math.max(-9, pendenza) + (frattale(x * 0.25, 0, z * 0.25, 3) - 0.5) * 0.5 + Math.sin(x * 2.2 + z * 0.6) * 0.03;
}

// ---------------------------------------------------------------------------
// Texture: sabbia e roccia.

function tela(larghezza, disegna) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = larghezza;
  disegna(canvas.getContext('2d'), larghezza);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;

  return texture;
}

function texturaGranuli(base, varianza, quanti) {
  return tela(512, (c, l) => {
    c.fillStyle = base;
    c.fillRect(0, 0, l, l);
    for (let i = 0; i < quanti; i++) {
      const g = Math.round(128 + (Math.random() - 0.5) * varianza);
      c.fillStyle = `rgba(${g},${g},${g},0.35)`;
      c.fillRect(Math.random() * l, Math.random() * l, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
  });
}

// ---------------------------------------------------------------------------
// Sassi: icosaedri deformati dal rumore, colorati per altezza (asciutti, bagnati, con le alghe).

const COLORE_ROCCIA = new THREE.Color(0x857a6a);
const COLORE_BAGNATO = new THREE.Color(0x433e35);
const COLORE_ALGHE = new THREE.Color(0x3f5a2c);

function sasso({ centro, misura, seme, piatto = null, materiale }) {
  const geometria = new THREE.IcosahedronGeometry(1, 4);
  const posizione = geometria.attributes.position;
  const colori = [];
  const p = new THREE.Vector3();
  const colore = new THREE.Color();
  // Piani di frattura: la roccia è spaccata, con facce piane e spigoli, non tonda.
  const piani = Array.from({ length: 9 }, (_, k) => ({
    normale: new THREE.Vector3(hash(seme, k, 1) - 0.5, hash(seme, k, 2) - 0.5, hash(seme, k, 3) - 0.5).normalize(),
    distanza: 0.62 + hash(seme, k, 4) * 0.22,
  }));
  for (let i = 0; i < posizione.count; i++) {
    p.fromBufferAttribute(posizione, i);
    let raggio = 0.8 + frattale(p.x * 1.4 + seme, p.y * 1.4, p.z * 1.4 - seme, 4) * 0.45;
    for (const { normale, distanza } of piani) {
      const coseno = p.dot(normale);
      if (coseno > 0.05) raggio = Math.min(raggio, distanza / coseno);
    }
    const scaglie = 1 - Math.abs(frattale(p.x * 6 - seme, p.y * 6, p.z * 6 + seme, 3) * 2 - 1);
    const spostamento = raggio + scaglie * 0.05;
    p.multiplyScalar(spostamento).multiply(misura).add(centro);
    // Il piano di scoglio: in cima la roccia è spianata, con appena qualche asperità.
    if (piatto !== null && p.y > piatto) p.y = piatto + (frattale(p.x * 3, 0, p.z * 3, 3) - 0.5) * 0.03;
    posizione.setXYZ(i, p.x - centro.x, p.y - centro.y, p.z - centro.z);
    if (p.y > 0.35) colore.copy(COLORE_ROCCIA).offsetHSL(0, (frattale(p.x, p.y, p.z) - 0.5) * 0.08, (frattale(p.x * 2, p.y * 2, p.z * 2) - 0.5) * 0.18);
    else if (p.y > -0.05) colore.copy(COLORE_BAGNATO).lerp(COLORE_ROCCIA, (p.y + 0.05) / 0.4);
    else colore.copy(COLORE_ALGHE).lerp(COLORE_BAGNATO, Math.max(0, 0.6 + p.y * 0.4));
    colori.push(colore.r, colore.g, colore.b);
  }
  geometria.setAttribute('color', new THREE.Float32BufferAttribute(colori, 3));
  geometria.computeVertexNormals();
  const m = new THREE.Mesh(geometria, materiale);
  m.position.copy(centro);
  m.castShadow = true;
  m.receiveShadow = true;

  return m;
}

// ---------------------------------------------------------------------------
// Posidonia: foglie a nastro in un'unica InstancedMesh, che ondeggiano col tempo nel vertex shader.

function posidonia(tempo) {
  const foglia = new THREE.PlaneGeometry(0.012, 1, 1, 8);
  foglia.translate(0, 0.5, 0);
  const materiale = new THREE.MeshStandardMaterial({ color: 0x4a7a33, roughness: 0.7, side: THREE.DoubleSide });
  materiale.onBeforeCompile = (shader) => {
    shader.uniforms.uTempo = tempo;
    shader.vertexShader = `uniform float uTempo;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float fase = instanceMatrix[3].x * 0.9 + instanceMatrix[3].z * 0.6;
      float piega = uv.y * uv.y;
      transformed.x += sin(uTempo * 1.1 + fase) * 0.22 * piega;
      transformed.z += cos(uTempo * 0.8 + fase * 1.3) * 0.1 * piega;`,
    );
  };
  const macchie = [[4, -3], [7, 4], [11, -6], [14, 2], [18, -2], [22, 6], [26, -5], [9, 9], [30, 1]];
  const perMacchia = 220;
  const ciuffi = new THREE.InstancedMesh(foglia, materiale, macchie.length * perMacchia);
  const matrice = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  let i = 0;
  for (const [cx, cz] of macchie) {
    for (let k = 0; k < perMacchia; k++) {
      const angolo = Math.random() * Math.PI * 2;
      const distanza = Math.sqrt(Math.random()) * 1.8;
      const x = cx + Math.cos(angolo) * distanza;
      const z = cz + Math.sin(angolo) * distanza;
      const altezza = 0.35 + Math.random() * 0.55;
      q.setFromEuler(new THREE.Euler((Math.random() - 0.5) * 0.4, Math.random() * Math.PI, (Math.random() - 0.5) * 0.4));
      matrice.compose(new THREE.Vector3(x, fondale(x, z) - 0.02, z), q, new THREE.Vector3(1 + Math.random(), altezza, 1));
      ciuffi.setMatrixAt(i++, matrice);
    }
  }
  ciuffi.receiveShadow = true;

  return ciuffi;
}

/**
 * Mette l'ambiente nella scena di 3d-scene-creator. Restituisce aggiorna(camera), da chiamare a
 * ogni fotogramma: sott'acqua cambia nebbia e sfondo.
 */
export function creaAmbiente(scena) {
  const gruppo = new THREE.Group();
  gruppo.name = 'ambiente';
  const roccia = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true, bumpMap: texturaGranuli('#808080', 160, 9000), bumpScale: 3 });
  roccia.bumpMap.repeat.set(3, 3);

  // Il piano di scoglio da cui si pesca e la scogliera intorno.
  gruppo.add(sasso({ centro: new THREE.Vector3(-2.6, -0.2, 0), misura: new THREE.Vector3(2.8, 1.4, 2.6), seme: 1, piatto: PIANO_SCOGLIO, materiale: roccia }));
  for (let i = 0; i < 16; i++) {
    const z = -18 + i * 2.4 + (hash(i, 2, 3) - 0.5);
    if (Math.abs(z) < 2.2) continue;
    const misura = 1.2 + hash(i, 5, 1) * 1.6;
    gruppo.add(sasso({ centro: new THREE.Vector3(-1.8 - hash(i, 1, 1) * 2.5, -0.6 + hash(i, 4, 4) * 0.9, z), misura: new THREE.Vector3(misura * 1.2, misura * 0.8, misura), seme: i * 3.7, materiale: roccia }));
  }
  // Retro della scogliera: sassi più alti, verso terra.
  for (let i = 0; i < 8; i++) {
    gruppo.add(sasso({ centro: new THREE.Vector3(-7 - hash(i, 9, 9) * 3, 0.2 + hash(i, 7, 2), -14 + i * 4), misura: new THREE.Vector3(2.5, 1.6, 2.4), seme: 40 + i, materiale: roccia }));
  }
  // Qualche sasso sul fondale.
  for (let i = 0; i < 14; i++) {
    const x = 1.5 + hash(i, 3, 7) * 30;
    const z = (hash(i, 8, 1) - 0.5) * 24;
    const misura = 0.15 + hash(i, 2, 9) * 0.5;
    gruppo.add(sasso({ centro: new THREE.Vector3(x, fondale(x, z) + misura * 0.3, z), misura: new THREE.Vector3(misura * 1.3, misura * 0.7, misura), seme: 90 + i, materiale: roccia }));
  }

  // Il fondale di sabbia.
  const sabbiaGeometria = new THREE.PlaneGeometry(220, 160, 220, 160);
  sabbiaGeometria.rotateX(-Math.PI / 2);
  sabbiaGeometria.translate(60, 0, 0);
  const posizione = sabbiaGeometria.attributes.position;
  for (let i = 0; i < posizione.count; i++) posizione.setY(i, fondale(posizione.getX(i), posizione.getZ(i)));
  sabbiaGeometria.computeVertexNormals();
  const sabbiaMappa = texturaGranuli('#b9a47f', 120, 26000);
  sabbiaMappa.colorSpace = THREE.SRGBColorSpace;
  sabbiaMappa.repeat.set(110, 80);
  const sabbia = new THREE.Mesh(sabbiaGeometria, new THREE.MeshStandardMaterial({ map: sabbiaMappa, roughness: 1, bumpMap: sabbiaMappa, bumpScale: 1.5 }));
  sabbia.receiveShadow = true;
  gruppo.add(sabbia);

  const tempo = { value: 0 };
  gruppo.add(posidonia(tempo));

  // Il pelo dell'acqua visto da sotto: l'acqua di 3d-scene-creator si vede solo da sopra.
  const sottoPelo = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshBasicMaterial({ color: 0x8fd0e0, transparent: true, opacity: 0.55, side: THREE.BackSide, depthWrite: false }));
  sottoPelo.rotation.x = -Math.PI / 2;
  sottoPelo.position.y = -0.001;
  sottoPelo.visible = false;
  gruppo.add(sottoPelo);

  scena.scene.add(gruppo);

  const nebbiaSotto = new THREE.FogExp2(0x1b6d82, 0.22);
  const coloreSotto = new THREE.Color(0x1b6d82);
  let sotto = null;
  let esposizioneAria = null;

  return {
    gruppo,
    /** Da chiamare a ogni fotogramma. */
    aggiorna(camera, delta) {
      tempo.value += delta;
      const oraSotto = camera.position.y < 0;
      // Cielo e acqua arrivano dopo la scena: si nascondono a ogni fotogramma, non solo al cambio.
      if (scena.sky) scena.sky.visible = !oraSotto;
      if (scena.water) scena.water.visible = !oraSotto;
      if (oraSotto === sotto) return;
      sotto = oraSotto;
      scena.scene.fog = sotto ? nebbiaSotto : null;
      scena.scene.background = sotto ? coloreSotto : null;
      sottoPelo.visible = sotto;
      // Sott'acqua un po' più scuro di come la libreria espone il cielo, che si ritrova risalendo.
      if (sotto) {
        esposizioneAria = scena.renderer.toneMappingExposure;
        scena.renderer.toneMappingExposure = esposizioneAria * 0.8;
      } else if (esposizioneAria !== null) {
        scena.renderer.toneMappingExposure = esposizioneAria;
      }
    },
  };
}
