/**
 * Fishing rig: a rod on a rocky shore with three real rigs (float, bottom, lure) you can cast
 * into the sea and reel back in. Everything is modelled in code at real scale; nothing is
 * downloaded.
 *
 * The scene lives in ./rig and uses most of the library: addSky() and addWater() for the sea,
 * addLabel() for the numbered badges, frameObject() to fly to a piece, onFrame() for the
 * bobbing float and the cast, enablePicking() with targets/resolve to pick whole pieces.
 * It began as the 3D rig builder of pescare.app, so its code and comments are in Italian;
 * this file only feeds it the rigs and wires the panel.
 */
import { creaScena } from "./rig/scena-montatura.js";
import { etichetta } from "./rig/pezzi.js";

/** A piece: type (tipo), optional label (etichetta) and fields (campi) with real measures. */
const piece = (tipo, campi = {}, label = "") => ({ id: crypto.randomUUID(), tipo, etichetta: label, nota: "", campi });

const RIGS = {
  float: {
    pezzi: [
      piece("canna", { lunghezza: "5,5", mulinello: "2500" }, "Bolognese rod, 5.5 m"),
      piece("filo", { materiale: "nylon" }, "Main line"),
      piece("galleggiante", { peso: 3 }, "Float, 3 g"),
      piece("piombini", { peso: 1.5 }, "Split shots, 1.5 g"),
      piece("girella", { tipo: "micro" }, "Micro swivel"),
      piece("filo", { materiale: "nylon", lunghezza: "65 cm" }, "Leader, 65 cm"),
      piece("amo", { misura: "12", esca: "worm" }, "Hook no. 12, worm"),
    ],
  },
  bottom: {
    pezzi: [
      piece("canna", { lunghezza: "4,2", mulinello: "5000" }, "Surfcasting rod, 4.2 m"),
      piece("filo", { materiale: "nylon" }, "Main line"),
      piece("nodo", {}, "Joining knot"),
      piece("filo", { materiale: "shock" }, "Shock leader"),
      piece("girella", { tipo: "moschettone" }, "Snap swivel"),
      piece("bracciolo", { lunghezza: "40 cm", misura: "4", esca: "worm" }, "Snood, 40 cm"),
      piece("bracciolo", { lunghezza: "30 cm", misura: "6", esca: "shrimp gamberetto" }, "Snood, 30 cm"),
      piece("piombo", { forma: "piramide", peso: 100 }, "Pyramid sinker, 100 g"),
    ],
  },
  lure: {
    pezzi: [
      piece("canna", { lunghezza: "2,7", mulinello: "3000" }, "Spinning rod, 2.7 m"),
      piece("filo", { materiale: "pe" }, "Braided line"),
      piece("nodo", {}, "FG knot"),
      piece("filo", { materiale: "fluoro", lunghezza: "1,2 m" }, "Fluorocarbon leader"),
      piece("moschettone", {}, "Snap"),
      piece("minnow", { lunghezza: 9, modello: "blue" }, "Minnow, 9 cm"),
    ],
  },
};

const container = document.getElementById("scene");
const list = document.getElementById("pieces");
let rig = RIGS.float;
let selected = null;

const scene = creaScena(container, { onSeleziona: (id) => select(id) });

function select(id) {
  selected = id;
  scene.aggiorna(rig, selected);
  for (const button of list.querySelectorAll("button")) button.setAttribute("aria-current", String(button.dataset.id === id));
}

function showRig(name) {
  rig = RIGS[name];
  selected = null;
  for (const button of document.querySelectorAll("[data-rig]")) button.setAttribute("aria-pressed", String(button.dataset.rig === name));
  list.replaceChildren(...rig.pezzi.map((p, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.id = p.id;
    const number = Object.assign(document.createElement("span"), { className: "n", textContent: String(i + 1) });
    button.append(number, etichetta(p));
    button.addEventListener("click", () => select(p.id));
    const item = document.createElement("li");
    item.append(button);
    return item;
  }));
  scene.aggiorna(rig, null);
}

for (const button of document.querySelectorAll("[data-rig]")) {
  button.addEventListener("click", () => showRig(button.dataset.rig));
}
document.getElementById("overview").addEventListener("click", () => scene.inquadra());

showRig("float");
