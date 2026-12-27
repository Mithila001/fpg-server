import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { FloorPlan } from "./floor-plan";
import { buildPlan, disposeTree } from "./plan-geometry";

export interface ViewSettings { mode: "2d" | "3d"; projection: "orthographic" | "perspective"; labels: boolean; dimensions: boolean; grid: boolean; wallHeight: number }

export class PlanViewport {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.OrthographicCamera | THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private grid: THREE.GridHelper;
  private model: ReturnType<typeof buildPlan>;
  private observer: ResizeObserver;
  private frame: number | null = null;
  private settings: ViewSettings;
  private width = 1;
  private height = 1;
  private center: THREE.Vector3;
  private span: number;
  private plan: FloorPlan;

  constructor(container: HTMLElement, plan: FloorPlan, settings: ViewSettings) {
    this.container = container; this.plan = plan; this.settings = settings;
    const xs = plan.boundary.map(p => p.x), ys = plan.boundary.map(p => p.y);
    this.center = new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, 0, (Math.min(...ys) + Math.max(...ys)) / 2);
    this.span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 10);
    this.scene.background = new THREE.Color(0xf2f5f3);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb6c6bd, 2));
    const light = new THREE.DirectionalLight(0xffffff, 1.2); light.position.set(-60, 140, -80); this.scene.add(light);
    this.grid = new THREE.GridHelper(400, 40, 0xc7d4ce, 0xe0e8e3); this.grid.position.y = -0.15; this.scene.add(this.grid);
    this.model = buildPlan(plan, settings.wallHeight); this.scene.add(this.model.two, this.model.three);
    this.camera = this.makeCamera(); this.controls = this.makeControls();
    this.observer = new ResizeObserver(() => this.resize()); this.observer.observe(container);
    this.applyVisibility(); this.resize(); this.fit();
  }
  private makeCamera() {
    const camera = this.settings.mode === "3d" && this.settings.projection === "perspective"
      ? new THREE.PerspectiveCamera(40, this.width / this.height, 0.1, 3000)
      : new THREE.OrthographicCamera(-this.span, this.span, this.span, -this.span, 0.1, 3000);
    if (this.settings.mode === "2d") camera.up.set(0, 0, -1);
    return camera;
  }
  private makeControls() {
    const controls = new OrbitControls(this.camera, this.renderer.domElement);
    controls.enableDamping = false; controls.screenSpacePanning = true;
    controls.target.copy(this.center); controls.minDistance = 10; controls.maxDistance = 1000;
    controls.minZoom = 0.2; controls.maxZoom = 8;
    if (this.settings.mode === "2d") { controls.enableRotate = false; controls.mouseButtons.LEFT = THREE.MOUSE.PAN; }
    else { controls.maxPolarAngle = Math.PI / 2 - 0.06; }
    controls.addEventListener("change", this.render); return controls;
  }
  private render = () => {
    if (this.frame !== null) return;
    this.frame = requestAnimationFrame(() => { this.frame = null; this.renderer.render(this.scene, this.camera); });
  };
  private resize() {
    this.width = Math.max(1, this.container.clientWidth); this.height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(this.width, this.height, false);
    if (this.camera instanceof THREE.PerspectiveCamera) this.camera.aspect = this.width / this.height;
    else { const h = this.span * .8; this.camera.left = -h * this.width / this.height; this.camera.right = h * this.width / this.height; this.camera.top = h; this.camera.bottom = -h; }
    this.camera.updateProjectionMatrix(); this.render();
  }
  private applyVisibility() {
    this.model.two.visible = this.settings.mode === "2d"; this.model.three.visible = this.settings.mode === "3d";
    this.model.labels2.visible = this.settings.labels; this.model.labels3.visible = this.settings.labels;
    this.model.dimensions.visible = this.settings.dimensions; this.grid.visible = this.settings.grid;
  }
  setPlan(plan: FloorPlan) {
    this.scene.remove(this.model.two, this.model.three); disposeTree(this.model.two); disposeTree(this.model.three);
    this.plan = plan;
    const xs = plan.boundary.map(p => p.x), ys = plan.boundary.map(p => p.y);
    this.center.set((Math.min(...xs) + Math.max(...xs)) / 2, 0, (Math.min(...ys) + Math.max(...ys)) / 2);
    this.span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 10);
    this.model = buildPlan(plan, this.settings.wallHeight); this.scene.add(this.model.two, this.model.three);
    this.applyVisibility(); this.resize(); this.fit();
  }
  setSettings(next: ViewSettings) {
    const cameraChanged = next.mode !== this.settings.mode || (next.mode === "3d" && next.projection !== this.settings.projection);
    const rebuild = next.wallHeight !== this.settings.wallHeight;
    const target = this.controls.target.clone();
    const previousMode = this.settings.mode;
    const oldCamera = this.camera; const oldDistance = oldCamera.position.distanceTo(target);
    this.settings = next;
    if (rebuild) {
      this.scene.remove(this.model.two, this.model.three); disposeTree(this.model.two); disposeTree(this.model.three);
      this.model = buildPlan(this.plan, next.wallHeight); this.scene.add(this.model.two, this.model.three);
    }
    if (cameraChanged) {
      this.controls.removeEventListener("change", this.render); this.controls.dispose();
      this.camera = this.makeCamera(); this.camera.up.set(0, 0, -1);
      if (next.mode === "2d") this.camera.position.copy(target).add(new THREE.Vector3(0, Math.max(oldDistance, 1), 0));
      else if (previousMode === "3d") this.camera.position.copy(oldCamera.position);
      else { this.camera.up.set(0, 1, 0); this.camera.position.copy(target).add(new THREE.Vector3(oldDistance * .5, oldDistance * .65, oldDistance * .5)); }
      if (oldCamera instanceof THREE.OrthographicCamera && this.camera instanceof THREE.OrthographicCamera) this.camera.zoom = oldCamera.zoom;
      this.controls = this.makeControls(); this.controls.target.copy(target); this.resize(); this.controls.update();
    }
    this.applyVisibility(); this.render();
  }
  fit() {
    this.controls.target.copy(this.center);
    this.camera.up.set(0, this.settings.mode === "2d" ? 0 : 1, this.settings.mode === "2d" ? -1 : 0);
    const aspect = this.width / this.height, extent = this.span * 1.3 * Math.max(1, 1 / aspect);
    if (this.camera instanceof THREE.OrthographicCamera) { this.camera.zoom = this.span * 1.6 / extent; this.camera.updateProjectionMatrix(); }
    const d = this.camera instanceof THREE.PerspectiveCamera ? extent / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) * 1.25 : this.span * 2;
    this.camera.position.copy(this.center).add(this.settings.mode === "2d" ? new THREE.Vector3(0, d, 0) : new THREE.Vector3(d * .65, d * .8, d * .65));
    this.controls.update(); this.render();
  }
  zoom(factor: number) {
    if (this.camera instanceof THREE.OrthographicCamera) { this.camera.zoom = THREE.MathUtils.clamp(this.camera.zoom * factor, .2, 8); this.camera.updateProjectionMatrix(); }
    else { const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(1 / factor); this.camera.position.copy(this.controls.target).add(offset); }
    this.controls.update(); this.render();
  }
  dispose() {
    this.observer.disconnect(); if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.controls.removeEventListener("change", this.render); this.controls.dispose();
    disposeTree(this.model.two); disposeTree(this.model.three); disposeTree(this.grid);
    this.renderer.dispose(); this.renderer.domElement.remove();
  }
}
