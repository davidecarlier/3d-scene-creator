import * as THREE from "three";

import { Tween, Group, Easing } from "@tweenjs/tween.js";
// Type-only import: the runtime module is loaded lazily in enablePhysics(), so
// projects that never call it don't pull cannon-es into their bundle.
import type * as CANNON from "cannon-es";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
// Type-only: the sky and water modules are loaded on demand by addSky() and
// addWater(), so scenes that don't use them don't bundle them.
import type { Sky } from "three/examples/jsm/objects/Sky.js";
import type { Water } from "three/examples/jsm/objects/Water.js";
import { CSS2DRenderer, CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import type {
  LightingOptions,
  AnimatedModel,
  AnimatedModelOptions,
  PlayAnimationOptions,
  PhysicsOptions,
  PhysicsBodyOptions,
  EnvironmentOptions,
  FrameOptions,
  PickingOptions,
  RendererOptions,
  SkyOptions,
  WaterOptions,
} from "../types";

export class SceneCreator {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  container: HTMLElement | undefined;
  cWidth: number;
  cHeight: number;
  camera: THREE.PerspectiveCamera;
  initialCamPos: THREE.Vector3;
  initialTargetPos: THREE.Vector3;
  prevCamPos: THREE.Vector3;
  controls: OrbitControls | undefined;
  additionalRenderFn: (() => void) | undefined;
  stopLoop: boolean = false;
  scale: number = 1;
  animating: number = 0;

  // Per-instance tween group (tween.js, MIT). Advanced once per frame in the
  // render loop and cleared on dispose, so tweens never leak across instances.
  private tweens: Group = new Group();

  // Animation mixers advanced once per frame in the render loop. While at least
  // one mixer is registered the loop keeps drawing, so animations play smoothly.
  private mixers: THREE.AnimationMixer[] = [];
  private lastFrameTime?: number;

  // Optional cannon-es physics world. When present it's stepped every frame and
  // each linked mesh is synced from its rigid body. Created by enablePhysics().
  physicsWorld?: CANNON.World;
  private physicsBodies: { mesh: THREE.Object3D; body: CANNON.Body }[] = [];
  private physicsFixedStep = 1 / 60;
  private physicsMaxSubSteps = 3;
  // The cannon-es module, loaded on demand by enablePhysics().
  private cannon?: typeof import("cannon-es");

  // Picking/Raycasting properties
  raycaster: THREE.Raycaster;
  mouse: THREE.Vector2;
  selectedObject: THREE.Object3D | null = null;
  pickingEnabled: boolean = false;
  onObjectClick: ((obj: THREE.Object3D) => void) | undefined;
  onObjectHover: ((obj: THREE.Object3D | null) => void) | undefined;
  onObjectContextMenu: ((obj: THREE.Object3D) => void) | undefined;

  // Lazily-created GLTF loader + per-URL cache of loaded scenes.
  private gltfLoader?: GLTFLoader;
  private gltfCache: Map<string, Promise<THREE.Group>> = new Map();

  // Click-vs-drag discrimination: a pointer gesture only counts as a click if
  // it moves less than `clickDragThreshold` pixels between down and up.
  clickDragThreshold: number = 6;
  private pointerDownX: number = 0;
  private pointerDownY: number = 0;
  private pointerDragging: boolean = false;
  // Optional predicate narrowing which objects picking can hit (see enablePicking).
  private pickFilter?: (object: THREE.Object3D) => boolean;
  private pickResolve?: (object: THREE.Object3D) => THREE.Object3D | null | undefined;
  // Aborts every DOM listener added by enablePicking() in one go.
  private pickingAbort?: AbortController;

  // The tweens of the camera flight in progress (see moveCamera) and the
  // controls' enabled state from before it started.
  private cameraTweens: Tween<any>[] = [];
  private controlsEnabledBeforeFlight?: boolean;
  // Last pointer position seen over the canvas, hit-tested once per frame for hover.
  private pendingHover?: { x: number; y: number };
  private pickTargets?: THREE.Object3D[];

  // Set by requestRender() to draw the next frame even if nothing moved.
  private needsRender: boolean = true;
  // Keeps the canvas sized to its container (falls back to window resize).
  private resizeObserver?: ResizeObserver;
  private onWindowResize = () => this.handleResize();
  // Prefiltered environment map created by addEnvironment(), disposed with the scene.
  private environmentTarget?: THREE.WebGLRenderTarget;
  // Callbacks run every frame (see onFrame). While any exists the loop draws continuously.
  private frameCallbacks: Set<(delta: number, elapsed: number) => void> = new Set();
  private elapsed: number = 0;
  // False while the container is scrolled out of view: the loop then skips all work.
  private onScreen: boolean = true;
  private visibilityObserver?: IntersectionObserver;
  // Overlay renderer for HTML labels anchored to objects (see addLabel), created on demand.
  private labelRenderer?: CSS2DRenderer;
  /** The key light created by addLighting(), so other features (the sky) can steer it. */
  keyLight?: THREE.DirectionalLight;
  /** Direction towards the sun set by addSky() (unit vector). */
  sunDirection?: THREE.Vector3;
  /** The sky dome created by addSky(). */
  sky?: Sky;
  /** The animated water surface created by addWater(). */
  water?: Water;
  private stopWaterAnimation?: () => void;
  // Who chose the tone mapping exposure: an explicit option, or addSky()'s default.
  private exposureSource?: "user" | "sky";
  // Set by dispose(), so features still loading don't add themselves afterwards.
  private disposed: boolean = false;

  /**
   * Initialize a 3D scene with Three.js and tween.js
   * @param container - Optional HTML element to attach the renderer to
   * @param scale - Scale factor for the scene (default: 1)
   * @param camPos - Initial camera position (default: 10, 10, 10)
   * @param targetPos - Initial camera target (default: 0, 0, 0)
   * @param rendererOptions - WebGL renderer options, e.g. a logarithmic depth
   *   buffer for scenes mixing millimetres and kilometres
   */
  constructor(container?: HTMLElement, scale?: number, camPos?: THREE.Vector3, targetPos?: THREE.Vector3, rendererOptions: RendererOptions = {}) {
    if (container && !(container instanceof HTMLElement)) {
      throw new Error('Container must be a valid HTMLElement');
    }

    this.scene = new THREE.Scene();
    this.renderer = new THREE.WebGLRenderer({
      antialias: rendererOptions.antialias ?? true,
      alpha: rendererOptions.alpha ?? true,
      logarithmicDepthBuffer: rendererOptions.logarithmicDepthBuffer ?? false,
    });
    // Sharp output on high-density screens, capped at 2x to keep fill rate sane.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    // Initialize picking/raycasting
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2();

    if (scale) {
      this.scale = scale;
    }

    this.cWidth = 0
    this.cHeight = 0
    this.camera = new THREE.PerspectiveCamera(
      50,
      this.cWidth / this.cHeight,
      0.1 * this.scale,
      2000 * this.scale
    );
    if (camPos) {
      this.initialCamPos = camPos
    } else {
      this.initialCamPos = new THREE.Vector3(10 * this.scale, 10 * this.scale, 10 * this.scale)
    }

    // to render at least first frame
    this.prevCamPos = new THREE.Vector3(this.initialCamPos.x + 1, 1, 1)

    if (targetPos) {
      this.initialTargetPos = targetPos
    } else {
      this.initialTargetPos = new THREE.Vector3(0, 0, 0);
    }

    this.camera.position.set(this.initialCamPos.x, this.initialCamPos.y, this.initialCamPos.z);
    var cameraTarget = this.initialTargetPos;
    this.camera.lookAt(cameraTarget);

    if (container) {
      this.attachRenderer(container);
    }
  }

  /**
   * Draw the next frame even if the camera did not move. The render loop only
   * draws on change, so call this after adding, removing or editing objects.
   * @returns this for method chaining
   */
  requestRender() {
    this.needsRender = true;
    return this;
  }

  /**
   * Add orbit controls to the camera
   * @param overrides - Optional configuration overrides
   * @returns this for method chaining
   */
  addControls(overrides = {}) {
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);

    const defaults = {
      enabled: true,
      enableDamping: true,
      dampingFactor: 0.25,
      maxPolarAngle: Math.PI / 2,
      maxDistance: 500 * this.scale,
      minDistance: 0,
      rotateSpeed: 1,
      enableZoom: true,
      enablePan: true
    }

    const values = Object.assign(defaults, overrides);
    Object.assign(this.controls, values);
    this.controls.target.set(
      this.initialTargetPos.x,
      this.initialTargetPos.y,
      this.initialTargetPos.z
    );

    return this;
  }

  /**
   * Set a callback function to be executed on each render frame
   * @param fn - Callback function to run each frame
   * @returns this for method chaining
   */
  setAdditionalRenderFn(fn: () => void) {
    this.additionalRenderFn = fn;
    return this;
  }

  resetSizes() {
    if (this.container) {
      this.cWidth = this.container.clientWidth;
      this.cHeight = this.container.clientHeight;
    }
  }

  /**
   * Tween numeric properties of a target object. Durations are given in seconds; 
   * the render loop keeps drawing while at least one tween is active, then stops once they complete.
   * @param target - Object whose numeric props are animated
   * @param props - Destination values
   * @param duration - Duration in seconds
   * @param onComplete - Optional callback fired when the tween finishes
   * @returns the created Tween
   */
  private tween<T extends Record<string, any>>(
    target: T,
    props: Partial<Record<keyof T, number>>,
    duration: number,
    onComplete?: () => void
  ) {
    this.animating++;
    return new Tween(target, this.tweens)
      .to(props, duration * 1000)
      .easing(Easing.Quadratic.Out)
      .onComplete(() => {
        this.animating--;
        if (onComplete) onComplete();
      })
      // A stopped tween never completes: release its hold on the render loop too.
      .onStop(() => {
        this.animating--;
      })
      .start();
  }

  /**
   * Animate the color of a 3D model
   * @param name - Name of the object in the scene
   * @param color - Target color (hex, rgb, or color name)
   * @param duration - Animation duration in seconds (default: 2)
   * @returns this for method chaining
   */
  animateModelColor(name: string, color: string | number, duration = 2) {
    const obj = this.scene.getObjectByName(name);
    if (!obj) {
      console.warn(`Object with name "${name}" not found in scene`);
      return this;
    }
    let rgbColor = new THREE.Color(color);
    obj.traverse((mesh) => {
      if (mesh instanceof THREE.Mesh) {
        this.tween(mesh.material.color, { r: rgbColor.r, g: rgbColor.g, b: rgbColor.b }, duration);
      }
    });
    return this;
  }

  /**
   * Animate the opacity of a 3D model
   * @param name - Name of the object in the scene
   * @param value - Target opacity value (0-1)
   * @param duration - Animation duration in seconds (default: 2)
   * @returns this for method chaining
   */
  animateModelOpacity(name: string, value: number, duration = 2) {
    const obj = this.scene.getObjectByName(name)
    if (!obj) {
      console.warn(`Object with name "${name}" not found in scene`);
      return this;
    }
    obj.traverse((mesh) => {
      if (mesh instanceof THREE.Mesh) {
        mesh.material.transparent = true;
        mesh.material.needsUpdate = true;

        this.tween(mesh.material, { opacity: value }, duration, () => {
          mesh.material.needsUpdate = true;
        });
      }
    });
    return this;
  }

  /**
   * Animate the position of a 3D model
   * @param name - Name of the object in the scene
   * @param newPosition - Target position vector
   * @param duration - Animation duration in seconds (default: 2)
   * @returns this for method chaining
   */
  animateModelPosition(name: string, newPosition: THREE.Vector3, duration = 2) {
    const obj = this.scene.getObjectByName(name)
    if (!obj) {
      console.warn(`Object with name "${name}" not found in scene`);
      return this;
    }
    this.tween(obj.position, { x: newPosition.x, y: newPosition.y, z: newPosition.z }, duration);
    return this;
  }

  /**
   * Attach renderer to a DOM element and start rendering
   * @param container - HTML element to attach the canvas to
   * @returns this for method chaining
   */
  attachRenderer(container: HTMLElement) {
    this.container = container;
    this.handleResize();
    this.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = "block";
    this.scene.updateMatrixWorld(true);
    this.watchContainerSize();
    this.watchVisibility();
    this.startRenderLoop();
    return this;
  }

  /**
   * Run a function every frame, before drawing, with the seconds since the
   * last frame and since the scene started. While at least one callback is
   * registered the scene is drawn continuously (for water, bobbing, swaying).
   * @param fn - Called with (delta, elapsed) in seconds
   * @returns A function that unregisters the callback
   */
  onFrame(fn: (delta: number, elapsed: number) => void) {
    this.frameCallbacks.add(fn);
    return () => {
      this.frameCallbacks.delete(fn);
    };
  }

  /**
   * Add a physically based sky (three's Sky shader) with the sun at the given
   * elevation and azimuth. The key light from addLighting() is moved to the
   * sun, and by default the sky also becomes the environment map, so metals
   * and water reflect it. The sky is very bright, so unless an exposure was
   * chosen (here or in addLighting()) it sets one that suits it.
   *
   * The sky shader is loaded on demand, so this is async: the sun direction is
   * set straight away, the sky appears when the promise resolves.
   * @param options - Sun position, haze, exposure and whether to light the scene with it
   * @returns Promise resolving to this (for chaining)
   */
  async addSky(options: SkyOptions = {}): Promise<this> {
    const {
      elevation = 35,
      azimuth = 160,
      turbidity = 4,
      rayleigh = 1.2,
      mieCoefficient = 0.004,
      mieDirectionalG = 0.8,
      environment = true,
      environmentIntensity = 1,
      size = 4000,
      exposure,
    } = options;

    // The sun is known right away: lights and water added meanwhile follow it.
    const sun = new THREE.Vector3().setFromSphericalCoords(
      1,
      THREE.MathUtils.degToRad(90 - elevation),
      THREE.MathUtils.degToRad(azimuth)
    );
    this.sunDirection = sun;
    this.keyLight?.position.copy(sun).multiplyScalar(30);
    this.water?.material.uniforms.sunDirection.value.copy(sun);

    // The sky is HDR: it needs tone mapping, and a lower exposure than a studio scene.
    if (this.renderer.toneMapping === THREE.NoToneMapping) {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    }
    if (exposure !== undefined) {
      this.renderer.toneMappingExposure = exposure;
      this.exposureSource = "user";
    } else if (this.exposureSource !== "user") {
      this.renderer.toneMappingExposure = 0.5;
      this.exposureSource = "sky";
    }

    const { Sky } = await import("three/examples/jsm/objects/Sky.js");
    if (this.disposed) return this;

    if (this.sky) {
      this.sky.removeFromParent();
      SceneCreator.disposeObject(this.sky);
    }
    const sky = new Sky();
    sky.scale.setScalar(size);
    const uniforms = sky.material.uniforms;
    uniforms.turbidity.value = turbidity;
    uniforms.rayleigh.value = rayleigh;
    uniforms.mieCoefficient.value = mieCoefficient;
    uniforms.mieDirectionalG.value = mieDirectionalG;
    uniforms.sunPosition.value.copy(sun);

    if (environment) {
      // Prefilter a copy of the sky (alone in its own scene) into an environment map.
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const skyScene = new THREE.Scene();
      const skyCopy = new Sky();
      skyCopy.scale.setScalar(size);
      skyCopy.material.uniforms = THREE.UniformsUtils.clone(uniforms);
      skyScene.add(skyCopy);
      this.environmentTarget?.dispose();
      this.environmentTarget = pmrem.fromScene(skyScene);
      skyCopy.geometry.dispose();
      skyCopy.material.dispose();
      pmrem.dispose();
      this.scene.environment = this.environmentTarget.texture;
      this.scene.environmentIntensity = environmentIntensity;
    }

    this.sky = sky;
    this.scene.add(sky);
    return this.requestRender();
  }

  /**
   * Add an animated, reflective water surface (three's Water shader) as a
   * horizontal plane. Its ripples come from a normal map generated in code, so
   * nothing is downloaded. Reflects the sky and anything above it; with `alpha`
   * below 1 what lies underneath shows through. It follows the sun of
   * addSky(), whichever of the two is called first.
   *
   * The water shader is loaded on demand, so this is async.
   * @param options - Size, height, colours, ripple strength and speed
   * @returns Promise resolving to this (for chaining)
   */
  async addWater(options: WaterOptions = {}): Promise<this> {
    const {
      size = 2000,
      height = 0,
      color = 0x0d5873,
      sunColor = 0xffffff,
      distortion = 2.5,
      alpha = 1,
      speed = 0.6,
      rippleScale = 1,
      textureSize = 512,
    } = options;

    const { Water } = await import("three/examples/jsm/objects/Water.js");
    if (this.disposed) return this;

    this.removeWater();
    const normals = SceneCreator.waterNormals();
    const water = new Water(new THREE.PlaneGeometry(size, size), {
      textureWidth: textureSize,
      textureHeight: textureSize,
      waterNormals: normals,
      sunDirection: (this.sunDirection ?? new THREE.Vector3(0.7, 0.7, 0)).clone(),
      sunColor,
      waterColor: color,
      distortionScale: distortion,
      alpha,
      fog: this.scene.fog !== null,
    });
    water.rotation.x = -Math.PI / 2;
    water.position.y = height;
    // The shader samples the ripples in world units: a bigger size means smaller ripples.
    water.material.uniforms.size.value = rippleScale;
    if (alpha < 1) {
      water.material.transparent = true;
      water.material.depthWrite = false;
    }
    this.water = water;
    this.scene.add(water);
    this.stopWaterAnimation = this.onFrame((delta) => {
      water.material.uniforms.time.value += delta * speed;
    });
    return this.requestRender();
  }

  /**
   * Remove the water added with addWater() and free its memory.
   * @returns this for method chaining
   */
  removeWater() {
    this.stopWaterAnimation?.();
    this.stopWaterAnimation = undefined;
    if (this.water) {
      this.water.removeFromParent();
      SceneCreator.disposeObject(this.water);
      this.water = undefined;
    }
    return this.requestRender();
  }

  /**
   * A tileable water normal map: a sum of sine waves whose frequencies are
   * whole numbers, so the texture repeats seamlessly.
   */
  static waterNormals(size = 256) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d")!;
    const image = context.createImageData(size, size);
    const waves = Array.from({ length: 14 }, (_, i) => {
      const angle = Math.random() * Math.PI * 2;
      const frequency = 2 + Math.round(Math.random() * (i < 5 ? 4 : 14));
      return {
        kx: Math.round(Math.cos(angle) * frequency),
        ky: Math.round(Math.sin(angle) * frequency),
        amplitude: 1 / (1 + i * 0.6),
        phase: Math.random() * Math.PI * 2,
      };
    });
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let dx = 0;
        let dy = 0;
        for (const w of waves) {
          const t = (2 * Math.PI * (w.kx * x + w.ky * y)) / size + w.phase;
          const c = Math.cos(t) * w.amplitude;
          dx += c * w.kx;
          dy += c * w.ky;
        }
        const normal = new THREE.Vector3(-dx * 0.035, -dy * 0.035, 1).normalize();
        const i = (y * size + x) * 4;
        image.data[i] = (normal.x * 0.5 + 0.5) * 255;
        image.data[i + 1] = (normal.y * 0.5 + 0.5) * 255;
        image.data[i + 2] = (normal.z * 0.5 + 0.5) * 255;
        image.data[i + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    return texture;
  }

  /**
   * Anchor an HTML element to an object: it follows the object on screen (a
   * label, a hotspot, a tooltip). The element can be interactive; the overlay
   * itself lets clicks through.
   * @param object - The object to follow
   * @param element - The element to show
   * @param offset - Position relative to the object (default: its origin)
   * @returns The label object; remove it with removeLabel()
   */
  addLabel(object: THREE.Object3D, element: HTMLElement, offset?: THREE.Vector3) {
    if (!this.labelRenderer) {
      this.labelRenderer = new CSS2DRenderer();
      const overlay = this.labelRenderer.domElement;
      overlay.style.position = "absolute";
      overlay.style.inset = "0";
      overlay.style.pointerEvents = "none";
      this.labelRenderer.setSize(this.cWidth, this.cHeight);
      // The overlay is laid over the canvas: the container must be its positioning parent.
      if (this.container && getComputedStyle(this.container).position === "static") {
        this.container.style.position = "relative";
      }
      this.container?.appendChild(overlay);
    }
    element.style.pointerEvents ||= "auto";
    const label = new CSS2DObject(element);
    if (offset) label.position.copy(offset);
    object.add(label);
    this.requestRender();
    return label;
  }

  /**
   * Remove a label added with addLabel().
   * @param label - The label returned by addLabel()
   * @returns this for method chaining
   */
  removeLabel(label: CSS2DObject) {
    label.element.remove();
    label.removeFromParent();
    return this.requestRender();
  }

  /**
   * Add an image-based environment so physically based materials (metal,
   * glossy plastic, glass) get realistic reflections. Uses three's procedural
   * RoomEnvironment, prefiltered with PMREM: no image to download.
   * @param options - intensity of the reflections, and whether the environment
   *   also shows as the background (blurred by `backgroundBlur`)
   * @returns this for method chaining
   */
  addEnvironment(options: EnvironmentOptions = {}) {
    const { intensity = 1, background = false, backgroundBlur = 0.4 } = options;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.environmentTarget?.dispose();
    this.environmentTarget = pmrem.fromScene(room, 0.04);
    room.dispose();
    pmrem.dispose();

    this.scene.environment = this.environmentTarget.texture;
    this.scene.environmentIntensity = intensity;
    if (background) {
      this.scene.background = this.environmentTarget.texture;
      this.scene.backgroundBlurriness = backgroundBlur;
    }
    return this.requestRender();
  }

  /**
   * Point the camera at an object so it fills the view, keeping the current
   * viewing direction (or the one given). Works with or without orbit controls.
   * @param object - The object (or group) to frame
   * @param options - padding around it, viewing direction, animation
   * @returns this for method chaining
   */
  frameObject(object: THREE.Object3D, options: FrameOptions = {}) {
    const { padding = 1.15, direction, animate = false, duration = 0.8, minSize = 0 } = options;
    const box = new THREE.Box3().setFromObject(object);
    if (box.isEmpty()) return this;
    // Small objects are framed as if they were at least `minSize` big, to keep some context.
    if (minSize > 0) {
      const middle = box.getCenter(new THREE.Vector3());
      box.expandByPoint(middle.clone().addScalar(minSize / 2));
      box.expandByPoint(middle.clone().subScalar(minSize / 2));
    }

    const center = box.getCenter(new THREE.Vector3());
    const target = this.controls ? this.controls.target : this.initialTargetPos;
    const dir = (direction ? direction.clone() : this.camera.position.clone().sub(target)).normalize();
    if (dir.lengthSq() === 0) dir.set(0, 0, 1);

    // The camera's axes when it looks at the centre from `dir`.
    const up = Math.abs(dir.y) > 0.999 ? new THREE.Vector3(0, 0, -1) : this.camera.up.clone();
    const right = new THREE.Vector3().crossVectors(up, dir).normalize();
    const screenUp = new THREE.Vector3().crossVectors(dir, right).normalize();
    // Half-angles of the view, shrunk by the padding.
    const tanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) / padding;
    const tanH = tanV * (this.camera.aspect || 1);

    // The closest distance at which every corner of the box is inside the view.
    let distance = 0;
    const corner = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      corner.set(
        i & 1 ? box.max.x : box.min.x,
        i & 2 ? box.max.y : box.min.y,
        i & 4 ? box.max.z : box.min.z
      ).sub(center);
      const towardsCamera = corner.dot(dir);
      distance = Math.max(
        distance,
        towardsCamera + Math.abs(corner.dot(right)) / tanH,
        towardsCamera + Math.abs(corner.dot(screenUp)) / tanV
      );
    }
    const position = center.clone().add(dir.multiplyScalar(distance));

    if (animate) {
      this.moveCamera(position, center, undefined, duration);
    } else {
      this.camera.position.copy(position);
      if (this.controls) {
        this.controls.target.copy(center);
        this.controls.update();
      } else {
        this.camera.lookAt(center);
      }
    }
    return this.requestRender();
  }

  /** Match the canvas and camera to the container's current size. */
  private handleResize() {
    this.resetSizes();
    if (!this.cWidth || !this.cHeight) return;
    this.camera.aspect = this.cWidth / this.cHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.cWidth, this.cHeight);
    this.labelRenderer?.setSize(this.cWidth, this.cHeight);
    this.requestRender();
  }

  /** Skip all work while the container is scrolled out of view. */
  private watchVisibility() {
    this.visibilityObserver?.disconnect();
    if (typeof IntersectionObserver === "undefined" || !this.container) return;
    this.visibilityObserver = new IntersectionObserver((entries) => {
      this.onScreen = entries.some((entry) => entry.isIntersecting);
      if (this.onScreen) this.requestRender();
    });
    this.visibilityObserver.observe(this.container);
  }

  /** Follow the container's size: a ResizeObserver where available, else the window. */
  private watchContainerSize() {
    this.resizeObserver?.disconnect();
    window.removeEventListener("resize", this.onWindowResize);
    if (typeof ResizeObserver !== "undefined" && this.container) {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    } else {
      window.addEventListener("resize", this.onWindowResize);
    }
  }

  /**
   * Add a game-ready lighting rig: a hemisphere fill, a shadow-casting key
   * light, and an opposite fill light, with optional ACES tone mapping.
   * All parts are configurable; sensible defaults are used when omitted.
   * @param options - Lighting configuration overrides
   * @returns this for method chaining
   */
  addLighting(options: LightingOptions = {}) {
    const {
      hemisphere = { sky: 0xbcd4ff, ground: 0x3a2c16, intensity: 1.4 },
      key = {},
      fill = { color: 0x9ec3ff, intensity: 0.6, position: new THREE.Vector3(-10, 8, -8) },
      shadows = true,
      shadowArea = 16,
      shadowMapSize = 2048,
      toneMapping = true,
      exposure = 1.05,
    } = options;

    if (hemisphere) {
      const hemi = new THREE.HemisphereLight(
        hemisphere.sky ?? 0xbcd4ff,
        hemisphere.ground ?? 0x3a2c16,
        hemisphere.intensity ?? 1.4,
      );
      hemi.position.set(0, 20, 0);
      this.scene.add(hemi);
    }

    const keyLight = new THREE.DirectionalLight(key.color ?? 0xfff2dd, key.intensity ?? 2.6);
    keyLight.position.copy(key.position ?? (this.sunDirection ? this.sunDirection.clone().multiplyScalar(30) : new THREE.Vector3(8, 16, 10)));
    this.scene.add(keyLight);
    this.keyLight = keyLight;

    if (fill) {
      const fillLight = new THREE.DirectionalLight(fill.color ?? 0x9ec3ff, fill.intensity ?? 0.6);
      fillLight.position.copy(fill.position ?? new THREE.Vector3(-10, 8, -8));
      this.scene.add(fillLight);
    }

    if (shadows) {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
      const cam = keyLight.shadow.camera;
      cam.near = 1;
      cam.far = 60;
      cam.left = -shadowArea;
      cam.right = shadowArea;
      cam.top = shadowArea;
      cam.bottom = -shadowArea;
      cam.updateProjectionMatrix();
      keyLight.shadow.bias = -0.0004;
    }

    if (toneMapping) {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      // An explicit exposure always wins; the default doesn't override the sky's.
      if (options.exposure !== undefined) {
        this.renderer.toneMappingExposure = exposure;
        this.exposureSource = "user";
      } else if (this.exposureSource !== "sky") {
        this.renderer.toneMappingExposure = exposure;
      }
    }

    return this;
  }

  /**
   * Enable shadow casting/receiving on every mesh currently in the scene.
   * Call after adding your meshes (and after {@link addLighting} with shadows on).
   * @param cast - Whether meshes cast shadows (default: true)
   * @param receive - Whether meshes receive shadows (default: true)
   * @returns this for method chaining
   */
  applyShadows(cast: boolean = true, receive: boolean = true) {
    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = cast;
        obj.receiveShadow = receive;
      }
    });
    return this;
  }

  /**
   * Add a skybox to the scene (360° background)
   * @param url - Optional URL to a 360° image texture
   * @param color - Fallback color if no texture URL provided
   * @param name - Optional name for the skybox object
   * @returns this for method chaining
   */
  addSkybox(url?: string, color: THREE.ColorRepresentation = "#B2FFFF", name?: string) {
    const sphereGeom = new THREE.SphereGeometry(1000 * this.scale, 60, 60);
    sphereGeom.scale(-1, 1, 1)
    let sphereMaterial;
    if (url) {
      THREE.TextureLoader.prototype.crossOrigin = 'anonymous';
      sphereMaterial = new THREE.MeshBasicMaterial({
        map: new THREE.TextureLoader().load(url)
      });
    } else {
      sphereMaterial = new THREE.MeshStandardMaterial({ color });
    }
    const skybox = new THREE.Mesh(sphereGeom, sphereMaterial);
    skybox.name = name ? name : 'skybox';
    this.scene.add(skybox);
    return this;
  }

  /**
   * Keep the canvas sized to its container. Called by attachRenderer(); kept
   * public for backwards compatibility.
   */
  resizeListener() {
    this.watchContainerSize();
  }

  stopRenderLoop() {
    this.stopLoop = true;
    return this
  }

  startRenderLoop() {
    this.stopLoop = false;
    this.renderLoop();
    return this
  }

  renderLoop() {
    if (this.stopLoop) return

    requestAnimationFrame(this.renderLoop.bind(this));

    // Per-frame delta time (seconds), shared by tweens and animation mixers.
    // Capped, so coming back to a background tab doesn't jump the animations.
    const now = performance.now();
    const delta = this.lastFrameTime === undefined ? 0 : Math.min(0.1, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;
    if (!this.onScreen) return;
    this.elapsed += delta;
    for (const fn of this.frameCallbacks) fn(delta, this.elapsed);
    if (this.pendingHover && this.pickingEnabled) {
      const hover = this.pendingHover;
      this.pendingHover = undefined;
      this.setHovered(this.pickFromEvent({ clientX: hover.x, clientY: hover.y })?.object ?? null);
    }

    // Advance any active tweens and animation mixers before deciding to draw.
    this.tweens.update();
    if (this.mixers.length) {
      for (const mixer of this.mixers) mixer.update(delta);
    }

    // Step the physics world and copy each body's transform onto its mesh.
    if (this.physicsWorld) {
      this.physicsWorld.step(this.physicsFixedStep, delta, this.physicsMaxSubSteps);
      for (const { mesh, body } of this.physicsBodies) {
        mesh.position.set(body.position.x, body.position.y, body.position.z);
        mesh.quaternion.set(
          body.quaternion.x,
          body.quaternion.y,
          body.quaternion.z,
          body.quaternion.w
        );
      }
    }

    const scene = this.scene;
    const renderer = this.renderer;
    const camera = this.camera;

    if (
      this.needsRender ||
      camera.position.x !== this.prevCamPos.x ||
      camera.position.y !== this.prevCamPos.y ||
      camera.position.z !== this.prevCamPos.z ||
      this.animating ||
      this.mixers.length ||
      this.physicsWorld ||
      this.frameCallbacks.size ||
      this.additionalRenderFn) {
      this.needsRender = false;
      renderer.render(scene, camera);
      this.labelRenderer?.render(scene, camera);
    }
    this.prevCamPos = this.camera.position.clone();
    if (this.additionalRenderFn) this.additionalRenderFn()
    if (this.controls) this.controls.update();
  }

  /**
   * Reset camera to initial position with animation
   * @returns this for method chaining
   */
  resetCameraPosition() {
    this.moveCamera(this.initialCamPos, this.initialTargetPos)
    return this;
  }

  /**
   * Animate camera to a new position
   * @param newPosCam - Target camera position
   * @param newPosTarget - Optional target position for orbit controls
   * @param callback - Optional callback on animation complete
   * @param duration - Animation duration in seconds (default: 3)
   * @returns this for method chaining
   */
  moveCamera(newPosCam: THREE.Vector3, newPosTarget?: THREE.Vector3, callback?: () => void, duration = 3) {
    const camera = this.camera;

    // A new flight replaces the one in progress, which would otherwise fight it
    // for the camera. The controls' state is remembered from before the first one.
    this.stopCameraFlight();
    if (this.controls) {
      this.controlsEnabledBeforeFlight ??= this.controls.enabled;
      this.controls.enabled = false;
    }

    const restore = () => {
      if (this.controls && this.controlsEnabledBeforeFlight !== undefined) {
        this.controls.enabled = this.controlsEnabledBeforeFlight;
      }
      this.controlsEnabledBeforeFlight = undefined;
      this.cameraTweens = [];
    };

    this.cameraTweens.push(this.tween(camera.position, { x: newPosCam.x, y: newPosCam.y, z: newPosCam.z }, duration, () => {
      restore();
      if (typeof callback === 'function') callback();
    }));
    if (newPosTarget && this.controls) {
      this.cameraTweens.push(this.tween(this.controls.target, { x: newPosTarget.x, y: newPosTarget.y, z: newPosTarget.z }, duration));
    }
    return this
  }

  /** Stop a camera flight started by moveCamera(), leaving the camera where it is. */
  private stopCameraFlight() {
    const flying = this.cameraTweens;
    this.cameraTweens = [];
    for (const tween of flying) tween.stop();
  }

  /**
   * Load a 3D model from a URL
   * @param url - URL to the model file
   * @param loader - Optional THREE.js loader (default: ObjectLoader)
   * @returns Promise that resolves with the loaded object
   */
  loadModel(url: string, loader?: THREE.Loader): Promise<THREE.Object3D> {
    if (!url) {
      return Promise.reject(new Error('URL is required'));
    }

    if (!loader) {
      loader = new THREE.ObjectLoader();
    }

    return loader.loadAsync(url).then(((obj: unknown) => {
      const object = obj as THREE.Object3D;
      this.scene.add(object);
      return object;
    })).catch((error) => {
      console.error(`Failed to load model from "${url}":`, error);
      throw error;
    });
  }

  /**
   * Load a glTF/glb model and return a fresh clone of its scene (not added to
   * the scene graph). Results are cached per URL, so loading the same model
   * many times only fetches/parses it once. Ideal for instancing buildings,
   * units, props, etc. in a game.
   * @param url - URL to the .glb/.gltf file
   * @returns Promise resolving to a cloneable Group ready to position/add
   */
  loadGLTF(url: string): Promise<THREE.Group> {
    if (!this.gltfLoader) {
      this.gltfLoader = new GLTFLoader();
    }
    let pending = this.gltfCache.get(url);
    if (!pending) {
      pending = this.gltfLoader.loadAsync(url).then((gltf) => gltf.scene);
      // Don't cache failures: drop the rejected promise so a later call can retry.
      pending.catch(() => this.gltfCache.delete(url));
      this.gltfCache.set(url, pending);
    }
    return pending.then((scene) => scene.clone(true));
  }

  /**
   * Register an AnimationMixer so it's advanced automatically every frame by
   * the render loop. The loop keeps drawing while any mixer is registered.
   * @param mixer - The mixer to drive
   * @returns this for method chaining
   */
  addMixer(mixer: THREE.AnimationMixer) {
    if (!this.mixers.includes(mixer)) this.mixers.push(mixer);
    return this;
  }

  /**
   * Stop driving a previously-registered AnimationMixer.
   * @param mixer - The mixer to remove
   * @returns this for method chaining
   */
  removeMixer(mixer: THREE.AnimationMixer) {
    const i = this.mixers.indexOf(mixer);
    if (i !== -1) this.mixers.splice(i, 1);
    return this;
  }

  /**
   * Load a rigged glTF/glb model, add it to the scene, and wire its animation
   * clips into the render loop. Unlike {@link loadGLTF} (which returns a clone
   * for static instancing), this keeps the original object so its skeleton
   * animates correctly, and returns a small handle to control playback.
   * @param url - URL to the .glb/.gltf file
   * @param options - Load options (add to scene, shadows, autoplay)
   * @returns Promise resolving to an {@link AnimatedModel} handle
   */
  async loadAnimatedModel(url: string, options: AnimatedModelOptions = {}): Promise<AnimatedModel> {
    const { add = true, shadows = true, autoplay } = options;
    if (!this.gltfLoader) {
      this.gltfLoader = new GLTFLoader();
    }

    const gltf = await this.gltfLoader.loadAsync(url);
    const model = gltf.scene;

    if (shadows) {
      model.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });
    }
    if (add) this.scene.add(model);

    const mixer = new THREE.AnimationMixer(model);
    this.addMixer(mixer);

    const actions: Record<string, THREE.AnimationAction> = {};
    for (const clip of gltf.animations) {
      actions[clip.name] = mixer.clipAction(clip);
    }

    let activeAction: THREE.AnimationAction | null = null;

    const play = (name: string, opts: PlayAnimationOptions = {}): THREE.AnimationAction | null => {
      const { fade = 0.3, loop = true, clampWhenFinished = true } = opts;
      const next = actions[name];
      if (!next) {
        console.warn(`Animation clip "${name}" not found on model "${url}"`);
        return null;
      }
      if (next === activeAction) return next;

      next.loop = loop ? THREE.LoopRepeat : THREE.LoopOnce;
      next.clampWhenFinished = clampWhenFinished;
      if (activeAction) activeAction.fadeOut(fade);
      next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(fade).play();
      activeAction = next;
      return next;
    };

    const stop = (fade = 0.3) => {
      if (activeAction) {
        activeAction.fadeOut(fade);
        activeAction = null;
      }
    };

    const names = gltf.animations.map((c) => c.name);
    if (autoplay !== false && names.length) {
      play(typeof autoplay === "string" ? autoplay : names[0], { fade: 0 });
    }

    return { model, animations: gltf.animations, names, mixer, actions, play, stop };
  }

  /**
   * Enable rigid-body physics (powered by cannon-es). The world is stepped every
   * frame and each body added with {@link addBody} keeps its mesh in sync.
   *
   * cannon-es is imported lazily here, so projects that never call this method
   * don't bundle it. This makes the method asynchronous: `await` it before
   * calling {@link addBody} or {@link addGround}.
   * @param options - Gravity and default contact material settings
   * @returns Promise resolving to this (for chaining)
   */
  async enablePhysics(options: PhysicsOptions = {}) {
    if (this.physicsWorld) return this;

    const CANNON = (this.cannon ??= await import("cannon-es"));

    const g = options.gravity ?? new THREE.Vector3(0, -9.82, 0);
    const gravity = Array.isArray(g)
      ? new CANNON.Vec3(g[0], g[1], g[2])
      : new CANNON.Vec3(g.x, g.y, g.z);

    const world = new CANNON.World({ gravity });
    world.allowSleep = options.allowSleep ?? true;
    world.defaultContactMaterial.restitution = options.restitution ?? 0.3;
    world.defaultContactMaterial.friction = options.friction ?? 0.4;
    this.physicsWorld = world;
    return this;
  }

  /**
   * Give a mesh a rigid body and keep the two in sync each frame. The collision
   * shape is derived from the mesh's bounding box (or sphere) and its scale.
   * Requires {@link enablePhysics} to have been called first.
   * @param mesh - The mesh to simulate (its transform is driven by the body)
   * @param options - Mass, shape and damping
   * @returns The created cannon-es Body
   */
  addBody(mesh: THREE.Object3D, options: PhysicsBodyOptions = {}) {
    if (!this.physicsWorld || !this.cannon) {
      throw new Error("Call (and await) enablePhysics() before addBody().");
    }
    const CANNON = this.cannon;
    const { mass = 1, shape = "box", linearDamping = 0.01, angularDamping = 0.01 } = options;

    const body = new CANNON.Body({ mass, shape: this.shapeFromMesh(mesh, shape) });
    body.position.set(mesh.position.x, mesh.position.y, mesh.position.z);
    body.quaternion.set(
      mesh.quaternion.x,
      mesh.quaternion.y,
      mesh.quaternion.z,
      mesh.quaternion.w
    );
    body.linearDamping = linearDamping;
    body.angularDamping = angularDamping;

    this.physicsWorld.addBody(body);
    if (mass > 0) this.physicsBodies.push({ mesh, body });
    return body;
  }

  /**
   * Add a static, infinite ground plane at the given height (default y = 0).
   * @param y - Height of the ground plane
   * @returns The created cannon-es Body
   */
  addGround(y: number = 0) {
    if (!this.physicsWorld || !this.cannon) {
      throw new Error("Call (and await) enablePhysics() before addGround().");
    }
    const CANNON = this.cannon;
    const body = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
    body.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    body.position.set(0, y, 0);
    this.physicsWorld.addBody(body);
    return body;
  }

  /**
   * Remove a body from the physics world and stop syncing its mesh.
   * @param body - The body returned by {@link addBody} / {@link addGround}
   * @returns this for method chaining
   */
  removeBody(body: CANNON.Body) {
    if (this.physicsWorld) this.physicsWorld.removeBody(body);
    this.physicsBodies = this.physicsBodies.filter((b) => b.body !== body);
    return this;
  }

  /** Build a cannon-es collision shape from a mesh's geometry and scale. */
  private shapeFromMesh(mesh: THREE.Object3D, shape: "box" | "sphere"): CANNON.Shape {
    const CANNON = this.cannon!;
    const geom = (mesh as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    const s = mesh.scale;

    if (shape === "sphere") {
      if (geom && !geom.boundingSphere) geom.computeBoundingSphere();
      const radius = geom?.boundingSphere?.radius ?? 0.5;
      return new CANNON.Sphere(radius * Math.max(s.x, s.y, s.z));
    }

    const size = new THREE.Vector3(1, 1, 1);
    if (geom) {
      if (!geom.boundingBox) geom.computeBoundingBox();
      geom.boundingBox?.getSize(size);
    }
    return new CANNON.Box(new CANNON.Vec3((size.x * s.x) / 2, (size.y * s.y) / 2, (size.z * s.z) / 2));
  }

  /**
   * Enable interactive object picking: hover (mouse), click or tap, and
   * right-click. Uses pointer events, so mouse, pen and touch behave the same;
   * a gesture that moves more than `clickDragThreshold` pixels (an orbit or
   * pan) never counts as a click.
   * @param onClickCallback - Called with the object clicked or tapped
   * @param onHoverCallback - Called when the hovered object changes (null when leaving)
   * @param onContextMenuCallback - Called with the object right-clicked
   * @param options - `filter` limits what can be picked; `resolve` maps the mesh
   *   hit to the object to report (for example its parent group)
   * @returns this for method chaining
   */
  enablePicking(
    onClickCallback?: (object: THREE.Object3D) => void,
    onHoverCallback?: (object: THREE.Object3D | null) => void,
    onContextMenuCallback?: (object: THREE.Object3D) => void,
    options: PickingOptions = {}
  ) {
    this.disablePicking();
    this.pickingEnabled = true;
    this.onObjectClick = onClickCallback;
    this.onObjectHover = onHoverCallback;
    this.onObjectContextMenu = onContextMenuCallback;
    this.pickFilter = options.filter;
    this.pickResolve = options.resolve;
    this.pickTargets = options.targets;

    if (!this.container) {
      console.warn('Container not set. Picking requires attachRenderer to be called first.');
      return this;
    }

    this.pickingAbort = new AbortController();
    const listen = { signal: this.pickingAbort.signal };
    const element = this.renderer.domElement;

    // Pointers currently pressed: a second finger turns the gesture into a
    // pinch or a pan, which must never end as a tap.
    const pressed = new Set<number>();

    element.addEventListener('pointermove', (event: PointerEvent) => {
      if (!this.pointerDragging && event.buttons) {
        const moved = Math.hypot(event.clientX - this.pointerDownX, event.clientY - this.pointerDownY);
        if (moved > this.clickDragThreshold) this.pointerDragging = true;
      }
      // Hover only makes sense for a mouse or pen that is not dragging. The
      // hit test runs once per frame, however many events arrive.
      if (event.pointerType !== 'touch' && !event.buttons) {
        this.pendingHover = { x: event.clientX, y: event.clientY };
      }
    }, listen);

    element.addEventListener('pointerleave', () => {
      this.pendingHover = undefined;
      this.setHovered(null);
    }, listen);

    element.addEventListener('pointerdown', (event: PointerEvent) => {
      // The primary pointer starts a new gesture: forget releases that never arrived.
      if (event.isPrimary) pressed.clear();
      pressed.add(event.pointerId);
      if (pressed.size > 1) {
        this.pointerDragging = true;
        return;
      }
      this.pointerDownX = event.clientX;
      this.pointerDownY = event.clientY;
      this.pointerDragging = false;
    }, listen);

    const release = (event: PointerEvent) => pressed.delete(event.pointerId);
    element.addEventListener('pointercancel', release, listen);

    element.addEventListener('pointerup', (event: PointerEvent) => {
      const wasOnlyPointer = pressed.size <= 1;
      release(event);
      if (!wasOnlyPointer || this.pointerDragging || event.button > 0) return;
      const picked = this.pickFromEvent(event)?.object;
      if (picked) {
        if (event.pointerType === 'touch') this.selectedObject = picked;
        this.onObjectClick?.(picked);
      }
    }, listen);

    element.addEventListener('contextmenu', (event: MouseEvent) => {
      if (!this.onObjectContextMenu) return;
      event.preventDefault();
      const picked = this.pickFromEvent(event)?.object;
      if (picked) this.onObjectContextMenu(picked);
    }, listen);

    return this;
  }

  /** Report a change of the hovered object. */
  private setHovered(object: THREE.Object3D | null) {
    if (object === this.selectedObject) return;
    this.selectedObject = object;
    this.onObjectHover?.(object);
  }

  /** Pick at a position on the page (client coordinates). */
  private pickFromEvent(event: { clientX: number; clientY: number }) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return this.pickAt(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
  }

  /**
   * Disable interactive object picking
   * @returns this for method chaining
   */
  disablePicking() {
    this.pickingAbort?.abort();
    this.pickingAbort = undefined;
    this.pickingEnabled = false;
    this.selectedObject = null;
    this.onObjectClick = undefined;
    this.onObjectHover = undefined;
    this.onObjectContextMenu = undefined;
    this.pickFilter = undefined;
    this.pickResolve = undefined;
    this.pickTargets = undefined;
    this.pendingHover = undefined;
    return this;
  }

  /**
   * Free the GPU memory held by an object and its children: geometries,
   * materials and their textures. Use it before dropping objects you remove
   * from the scene; it does not remove them. Textures with `userData.shared`
   * set are left alone, so they can be cached and reused.
   * @param object - The object to dispose
   */
  static disposeObject(object: THREE.Object3D) {
    object.traverse((child) => {
      const mesh = child as THREE.Mesh;
      mesh.geometry?.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const material of materials) {
        // Textures sit on the material (map, normalMap…) or, for shader
        // materials, in its uniforms (the water's ripples and reflection).
        const uniforms = (material as THREE.ShaderMaterial).uniforms ?? {};
        const values = [...Object.values(material), ...Object.values(uniforms).map((u) => u?.value)];
        for (const value of values) {
          // Textures flagged userData.shared are reused elsewhere: keep them.
          if (!(value instanceof THREE.Texture) || value.userData.shared) continue;
          if (value.renderTarget) value.renderTarget.dispose();
          else value.dispose();
        }
        material.dispose();
      }
    });
  }

  /**
   * Get currently hovered/selected object
   * @returns The selected object or null
   */
  getSelectedObject(): THREE.Object3D | null {
    return this.selectedObject;
  }

  /**
   * Pick object at specific mouse position
   * @param mouseX - Normalized X coordinate (-1 to 1)
   * @param mouseY - Normalized Y coordinate (-1 to 1)
   * @returns PickingResult if object found, null otherwise
   */
  pickAt(mouseX: number, mouseY: number) {
    this.mouse.set(mouseX, mouseY);
    this.raycaster.setFromCamera(this.mouse, this.camera);
    const intersects = this.raycaster
      .intersectObjects(this.pickTargets ?? this.scene.children, true)
      .filter((hit) => hit.object.visible && (!this.pickFilter || this.pickFilter(hit.object)));

    if (intersects.length > 0) {
      const intersection = intersects[0] as any;
      const object = this.pickResolve ? this.pickResolve(intersection.object) ?? intersection.object : intersection.object;
      return {
        object,
        distance: intersection.distance,
        point: intersection.point,
        normal: intersection.normal || new THREE.Vector3(0, 1, 0),
        uv: intersection.uv || undefined
      };
    }
    return null;
  }

  /**   * Clean up scene resources and stop rendering
   * Call this when you're done with the scene to prevent memory leaks
   */
  dispose() {
    this.disposed = true;
    this.stopRenderLoop();
    this.tweens.removeAll();
    this.mixers.forEach((m) => m.stopAllAction());
    this.mixers = [];
    this.physicsBodies = [];
    this.physicsWorld = undefined;
    this.animating = 0;
    this.disablePicking();
    this.frameCallbacks.clear();
    this.visibilityObserver?.disconnect();
    this.labelRenderer?.domElement.remove();
    this.resizeObserver?.disconnect();
    window.removeEventListener("resize", this.onWindowResize);
    this.controls?.dispose();
    SceneCreator.disposeObject(this.scene);
    this.environmentTarget?.dispose();
    this.renderer.dispose();
    this.scene.clear();
    if (this.container && this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}


