import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { FloorPlan } from "./floor-plan";
import { buildPlan, buildPlanDimensions, buildRoomDimensionVisual, disposeTree, FLOOR_SHADOW_OPACITY, presentPlan, type RoomDimensionVisual, type RoomVisual } from "./plan-geometry";
import { calculatePlanDimensions, calculateRoomDimensions, type RoomDimensionData } from "./plan-dimensions";
import { buildLand, type LandView } from "../land/land-geometry";
import type { Point } from "./floor-plan";
import { buildEnvelope, type EnvelopeView } from "../generation/envelope-geometry";
import { applyVisualizationAppearance, visualizationColor, type CanvasAppearance } from "./colors";
import { CONTACT_OPACITY } from "./contact-shading";
import { FLOOR_FINISH_OPACITY } from "./floor-finishes";
import { SearchVisualization, type SearchPresentation } from "../generation/search-visualization";
import { alignCompatibleBoundary } from "./provisional-boundaries";
import type { TrafficVisualization, VentilationVisualization } from "../generation/analytics-types";
import { WalkingRouteOverlay } from "./walking-routes";
import { TrafficHeatmapOverlay } from "./traffic-heatmap";
import { preparePresentationHeatmap } from "./traffic-heatmap-density";
import { VentilationHeatmapOverlay } from "./ventilation-heatmap";
import { VentilationAirflowOverlay } from "./ventilation-airflow";
import { VentilationWindOverlay } from "./ventilation-wind";
import type { VentilationFieldRegion, VentilationMetric, VentilationTransition } from "../generation/ventilation-evaluation";

export interface ViewSettings { mode: "2d" | "3d"; projection: "orthographic" | "perspective"; labels: boolean; dimensions: boolean; grid: boolean; wallHeight: number; appearance: CanvasAppearance }
export interface AnalyticalPresentation { traffic: TrafficVisualization | null; walkingRoutes: boolean; heatmap: boolean; ventilation: { regions: VentilationFieldRegion[]; transitions: VentilationTransition[]; metric: VentilationMetric; opacity: number; visible: boolean; visualization: VentilationVisualization; direction: string | null; airflow: boolean; wind: boolean; selectedRoom: string | null } | null }
interface GenerationPlanContext {jobId:string;run:number|null;stage:string|null;selected:boolean;final:boolean}
const ARCHITECTURAL_STRENGTH = {
  normal: { shadow: 1, contact: 1, finish: 1 },
  traffic: { shadow: .75, contact: .85, finish: .75 },
  ventilation: { shadow: .6, contact: .75, finish: .6 },
} as const;
type PlanModel=ReturnType<typeof buildPlan> & {overallDimensions?:THREE.Group;detailedDimensions?:THREE.Group;roomDimensionVisuals?:Map<string,RoomDimensionVisual>};
interface RoomMorph {visual:RoomVisual;from:Point[];current:Point[];to:Point[];labelFrom:THREE.Vector3|null;labelTo:THREE.Vector3|null;labelTarget:THREE.Mesh|null;accent:THREE.Color;normal:THREE.Color;changed:boolean}
type PlanTransition={kind:"reveal";model:PlanModel;plan:FloorPlan;start:number;duration:number}|{kind:"morph";old:PlanModel;next:PlanModel;plan:FloorPlan;rooms:RoomMorph[];start:number;duration:number}|{kind:"crossfade";old:PlanModel|null;next:PlanModel|null;plan:FloorPlan|null;oldOpacity:number;start:number;duration:number}|{kind:"final";old:PlanModel|null;model:PlanModel;plan:FloorPlan;oldOpacity:number;start:number|null;duration:number};
function geometryKey(plan:FloorPlan){return JSON.stringify(plan);}
function materialList(object:THREE.Object3D){return object instanceof THREE.Mesh||object instanceof THREE.Line||object instanceof THREE.Sprite?(Array.isArray(object.material)?object.material:[object.material]):[];}
function finalFoundationOpacity(elapsed: number) {
  return 1 - (1 - THREE.MathUtils.clamp((elapsed - 100)/300, 0, 1))**3;
}
function roomMeasurements(plan:FloorPlan):Map<string,RoomDimensionData>{
  return new Map(plan.rooms.flatMap(room=>{const data=calculateRoomDimensions(room);return data?[[room.id,data] as const]:[]}));
}
function prepareExteriorDimensions(model:PlanModel,plan:FloorPlan,appearance:CanvasAppearance){
  model.dimensions.visible=false;
  const groups=buildPlanDimensions(calculatePlanDimensions(plan),appearance,{boundary:plan.boundary});
  model.overallDimensions=groups.overall;model.detailedDimensions=groups.detailed;
  model.root.add(groups.overall,groups.detailed);
}

export class PlanViewport {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private keyLight = new THREE.DirectionalLight(visualizationColor("light-key"), 1.6);
  private shadowDirection = new THREE.Vector3(-.6, Math.sqrt(3), -.8).normalize();
  private shadowModel: string | null = null;
  private shadowHeight = 0;
  private shadowUpdates = 0;
  private shadowSettleTimer: number | undefined;
  private rendererId = THREE.MathUtils.generateUUID();
  private camera: THREE.OrthographicCamera | THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private grid: THREE.GridHelper;
  private model: PlanModel | null = null;
  private planTransition:PlanTransition|null=null;
  private planFrame:number|null=null;
  private planKey:string|null=null;
  private modelFinal=false;
  private modelJobId:string|null=null;
  private modelRun:number|null=null;
  private modelOpacity=new WeakMap<THREE.Group,number>();
  private observer: ResizeObserver;
  private frame: number | null = null;
  private transitionFrame: number | null = null;
  private presentation = 0;
  private transitionOverlay: HTMLImageElement | null = null;
  private settings: ViewSettings;
  private width = 1;
  private height = 1;
  private center: THREE.Vector3;
  private span: number;
  private plan: FloorPlan;
  private provisional = false;
  private land: THREE.Group | null = null;
  private envelope: THREE.Group | null = null;
  private envelopeDimensions: THREE.Group | null = null;
  private envelopeBoundary: Point[] | null = null;
  private search: SearchVisualization | null = null;
  private landView: LandView | null = null;
  private workspace: "land" | "floor" = "floor";
  private views: Partial<Record<"land" | "floor", {position: THREE.Vector3; target: THREE.Vector3; zoom: number; center: THREE.Vector3; span: number}>> = {};
  private roadPicking = false;
  private locked = false;
  private dragging: number | null = null;
  selectedDimensionRoomId: string | null = null;
  private cachedRoomDimensionRoomId: string | null = null;
  private roomPointer: {id:number;x:number;y:number;moved:boolean} | null = null;
  private roomMeasurements = new Map<string,RoomDimensionData>();
  private readonly roomRaycaster = new THREE.Raycaster();
  private readonly roomPointerNdc = new THREE.Vector2();
  private readonly readabilityTop = new THREE.Vector3();
  private readonly readabilityBottom = new THREE.Vector3();
  private readonly readabilityA = new THREE.Vector3();
  private readonly readabilityCorner = new THREE.Vector3();
  private readonly readabilityCorner2 = new THREE.Vector3();
  private readonly readabilityCorner3 = new THREE.Vector3();
  private readonly readabilityCorner4 = new THREE.Vector3();
  private readonly readabilityB = new THREE.Vector3();
  private readonly annotationReadability = new WeakMap<THREE.Object3D,boolean>();
  private callbacks: { selectVertex: (index: number) => void; moveVertex: (index: number, point: Point) => void; edge: (index: number | null, commit: boolean) => void } | null = null;
  private analyticalPresentation: AnalyticalPresentation | null = null;
  private walkingRoutes!: WalkingRouteOverlay;
  private trafficHeatmap!: TrafficHeatmapOverlay;
  private ventilationHeatmap!: VentilationHeatmapOverlay;
  private ventilationData: VentilationFieldRegion[] | null = null;
  private ventilationAirflow = new VentilationAirflowOverlay();
  private ventilationWind = new VentilationWindOverlay();
  private roomSelection = new THREE.Group();
  private selectionKey = "";
  private reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  private motionPreferenceChanged = (event: MediaQueryListEvent) => { this.walkingRoutes.setMotionEnabled(!event.matches); this.render(); };

  constructor(container: HTMLElement, plan: FloorPlan, settings: ViewSettings) {
    this.container = container; this.plan = plan; this.settings = settings; this.presentation = settings.mode === "3d" ? 1 : 0;
    const xs = plan.boundary.map(p => p.x), ys = plan.boundary.map(p => p.y);
    this.center = new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, 0, -(Math.min(...ys) + Math.max(...ys)) / 2);
    this.span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 10);
    this.scene.background = new THREE.Color(visualizationColor("canvas",settings.appearance));
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.localClippingEnabled = true;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.domElement.addEventListener("webglcontextrestored", this.invalidateShadow);
    container.appendChild(this.renderer.domElement);
    this.scene.add(new THREE.HemisphereLight(visualizationColor("light-key"), visualizationColor("light-fill"), 1.3));
    this.keyLight.position.copy(this.shadowDirection).multiplyScalar(160);
    const shadow = this.keyLight.shadow;
    shadow.mapSize.set(1024, 1024);
    shadow.autoUpdate = false;
    shadow.bias = -.00015;
    shadow.normalBias = .04;
    shadow.radius = 2;
    this.scene.add(this.keyLight, this.keyLight.target);
    this.grid = new THREE.GridHelper(400, 40, visualizationColor("grid-major",settings.appearance), visualizationColor("grid-minor",settings.appearance)); this.grid.position.y = -0.15; this.scene.add(this.grid);
    this.walkingRoutes = new WalkingRouteOverlay(this.render);
    this.walkingRoutes.setAppearance(settings.appearance);
    this.scene.add(this.walkingRoutes.group);
    this.walkingRoutes.setMotionEnabled(!this.reducedMotionQuery.matches);
    this.reducedMotionQuery.addEventListener("change", this.motionPreferenceChanged);
    this.trafficHeatmap = new TrafficHeatmapOverlay();
    this.trafficHeatmap.setAppearance(settings.appearance);
    this.scene.add(this.trafficHeatmap.group);
    this.ventilationHeatmap = new VentilationHeatmapOverlay(this.render);
    this.scene.add(this.ventilationHeatmap.group, this.ventilationAirflow.group, this.ventilationWind.group, this.roomSelection);
    this.camera = this.makeCamera(); this.controls = this.makeControls();
    this.observer = new ResizeObserver(() => this.resize()); this.observer.observe(container);
    this.renderer.domElement.addEventListener("pointerdown", this.pointerDown, true);
    this.renderer.domElement.addEventListener("pointermove", this.pointerMove, true);
    this.renderer.domElement.addEventListener("pointerup", this.pointerUp, true);
    this.renderer.domElement.addEventListener("pointercancel", this.pointerUp, true);
    this.renderer.domElement.addEventListener("pointerleave", this.pointerLeave);
    window.addEventListener("keydown", this.keyDown);
    this.applyVisibility(); this.resize(); this.fit();
    if (import.meta.env.DEV) {
      Object.defineProperty(this.renderer.domElement, '__fpgInspect', { configurable: true, value: (group?: string) => this.inspectScene(group) });
      Object.defineProperty(this.renderer.domElement, '__fpgCapture', { configurable: true, value: () => { this.renderScene(); return this.renderer.domElement.toDataURL("image/png"); } });
    }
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
    controls.target.copy(this.center); controls.minDistance = 10; controls.maxDistance = Math.max(800, this.span * 8);
    controls.minZoom = 0.25; controls.maxZoom = 8;
    if (this.settings.mode === "2d") { controls.enableRotate = false; controls.mouseButtons.LEFT = THREE.MOUSE.PAN; }
    else { controls.maxPolarAngle = Math.PI / 2 - 0.06; }
    controls.addEventListener("change", this.updateGrid); controls.addEventListener("change", this.render); return controls;
  }
  private updateGrid = () => {
    const distance = this.camera.position.distanceTo(this.controls.target);
    const extent = this.camera instanceof THREE.OrthographicCamera
      ? Math.max(this.camera.right - this.camera.left, this.camera.top - this.camera.bottom) / this.camera.zoom
      : distance * 2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * Math.max(1, this.camera.aspect) * 1.25;
    const size = Math.max(400, Math.ceil((extent + 100) / 100) * 100);
    if (size !== this.grid.userData.size) {
      const previous = this.grid.geometry;
      const replacement = new THREE.GridHelper(size, size / 10, visualizationColor("grid-major", this.settings.appearance), visualizationColor("grid-minor", this.settings.appearance));
      this.grid.geometry = replacement.geometry;
      replacement.material.dispose();
      const colors = this.grid.geometry.getAttribute("color");
      const centerLine = (colors.count / 4 - 1) / 2;
      const major = new THREE.Color(visualizationColor("grid-major", this.settings.appearance));
      const minor = new THREE.Color(visualizationColor("grid-minor", this.settings.appearance));
      for (let i = 0; i < colors.count / 4; i++) for (let j = 0; j < 4; j++) {
        const color = i === centerLine ? major : minor;
        colors.setXYZ(i * 4 + j, color.r, color.g, color.b);
      }
      colors.needsUpdate = true;
      previous.dispose();
      this.grid.userData.size = size;
    }
    this.grid.position.set(this.controls.target.x, this.model && this.workspace === "floor" ? -1.55 : -1.25, this.controls.target.z);
  };
  private render = () => {
    if (this.frame !== null) return;
    this.frame = requestAnimationFrame(() => { this.frame = null;
      if (this.land && this.camera instanceof THREE.OrthographicCamera) {
        const radius = (this.camera.top - this.camera.bottom) / this.camera.zoom / this.height * 6;
        this.land.traverse(object => { if (object.userData.handle) object.scale.setScalar(radius); });
      }
      this.renderScene();
    });
  };
  private renderScene() {
    this.updateRoomReadability();
    this.updateExteriorReadability();
    this.updateCameraDepthRange();
    this.trafficHeatmap.updatePresentation(this.camera, this.presentation);
    this.ventilationHeatmap.setPresentation(this.presentation, Math.max(.22, this.settings.wallHeight * this.planPresentationProgress()), this.camera);
    this.walkingRoutes.updatePresentation(this.presentation);
    const wallHeight = Math.max(.22, this.settings.wallHeight * this.planPresentationProgress());
    this.roomSelection.position.y = (this.model?.root.position.y ?? 0) + Math.max(0, wallHeight - .22);
    const now = performance.now() / 1000, reducedMotion = this.reducedMotionQuery.matches;
    this.ventilationAirflow.update(now, this.presentation, wallHeight, reducedMotion);
    this.ventilationWind.update(now, this.presentation, wallHeight, reducedMotion);
    this.updateFloorShadow();
    this.renderer.render(this.scene, this.camera);
    if (!reducedMotion && ((this.ventilationAirflow.group.visible && this.ventilationAirflow.hasStreams) || this.ventilationWind.group.visible)) this.render();
  }
  private invalidateShadow = () => {
    this.shadowModel = null;
    this.render();
  };
  private updateFloorShadow() {
    const model = this.model, floor = model?.floorShadow;
    const eligible = !!floor && this.workspace === "floor" && !this.provisional
      && this.settings.mode === "3d" && this.presentation === 1 && !this.planTransition && this.transitionFrame === null
      && this.shadowSettleTimer === undefined;
    this.keyLight.castShadow = eligible;
    if (!model || !floor) return;
    floor.visible = eligible;
    if (!eligible || (this.shadowModel === model.root.uuid && this.shadowHeight === this.settings.wallHeight)) return;

    model.root.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(floor).union(new THREE.Box3().setFromObject(model.walls));
    bounds.max.y = Math.max(bounds.max.y, model.root.position.y + this.settings.wallHeight);
    bounds.getCenter(this.keyLight.target.position);
    const distance = bounds.getSize(new THREE.Vector3()).length();
    this.keyLight.position.copy(this.keyLight.target.position).addScaledVector(this.shadowDirection, distance);
    this.keyLight.updateMatrixWorld();
    this.keyLight.target.updateMatrixWorld();

    const shadow = this.keyLight.shadow, camera = shadow.camera;
    shadow.updateMatrices(this.keyLight);
    const projected = new THREE.Box3(), point = new THREE.Vector3();
    for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
      projected.expandByPoint(point.set(x, y, z).applyMatrix4(camera.matrixWorldInverse));
    }
    const margin = 3;
    camera.left = projected.min.x - margin;
    camera.right = projected.max.x + margin;
    camera.bottom = projected.min.y - margin;
    camera.top = projected.max.y + margin;
    camera.near = Math.max(.1, -projected.max.z - margin);
    camera.far = -projected.min.z + margin;
    camera.updateProjectionMatrix();
    this.shadowModel = model.root.uuid;
    this.shadowHeight = this.settings.wallHeight;
    this.shadowUpdates++;
    shadow.needsUpdate = true;
    this.renderer.shadowMap.needsUpdate = true;
  }
  private updateCameraDepthRange() {
    if (!(this.camera instanceof THREE.PerspectiveCamera)) return;
    const distance = this.camera.position.distanceTo(this.controls.target);
    this.camera.near = Math.max(0.1, Math.min(distance * 0.01, this.span * 0.02));
    this.camera.far = this.controls.maxDistance + this.span * 2;
    this.camera.updateProjectionMatrix();
  }
  private resize() {
    this.width = Math.max(1, this.container.clientWidth); this.height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(this.width, this.height, false);
    if (this.camera instanceof THREE.PerspectiveCamera) this.camera.aspect = this.width / this.height;
    else { const h = this.span * .8; this.camera.left = -h * this.width / this.height; this.camera.right = h * this.width / this.height; this.camera.top = h; this.camera.bottom = -h; }
    if (!(this.camera instanceof THREE.PerspectiveCamera)) this.camera.updateProjectionMatrix();
    this.updateCameraDepthRange(); this.updateGrid(); this.render();
  }
  private applyVisibility() {
    const showFloorDimensions = this.workspace === "floor" && !!this.model && !this.provisional && this.settings.dimensions;
    if(this.model) {
      this.model.root.visible = this.workspace === "floor";
      presentPlan(this.model, this.settings.mode, this.settings.wallHeight, this.settings.labels, showFloorDimensions, this.planPresentationProgress(), this.settings.appearance);
      if(this.model.overallDimensions)this.model.overallDimensions.visible=showFloorDimensions;
      if(this.model.detailedDimensions)this.model.detailedDimensions.visible=showFloorDimensions;
      for(const [id,visual] of this.model.roomDimensionVisuals??[]){const selected=showFloorDimensions&&id===this.selectedDimensionRoomId;if(visual.defaultDimensions)visual.defaultDimensions.visible=showFloorDimensions;if(visual.detailed)visual.detailed.visible=selected;if(visual.outline)visual.outline.visible=selected;}
    }
    const showEnvelope = this.workspace === "floor" && (!this.model || this.provisional);
    if (this.envelope) { this.envelope.visible = showEnvelope; if(this.envelopeDimensions)this.envelopeDimensions.visible=showEnvelope&&this.settings.dimensions; this.envelope.traverse(object=>{ if(object.userData.envelopeFill && object instanceof THREE.Mesh && object.material instanceof THREE.MeshBasicMaterial) object.material.opacity=this.search?.group.visible ? .08 : this.model ? .12 : .32; }); }
    const transition=this.planTransition;
    if(transition?.kind==="crossfade"&&transition.old)transition.old.dimensions.visible=false;
    if(transition?.kind==="final"&&transition.old)transition.old.dimensions.visible=false;
    if(transition?.kind==="morph")transition.old.dimensions.visible=false;
    if(this.search) this.search.group.visible=this.workspace==="floor"&&this.search.group.userData.active===true;
    if(this.planTransition?.kind==="crossfade"&&this.planTransition.old)this.planTransition.old.root.visible=this.workspace==="floor";
    if(this.planTransition?.kind==="final"&&this.planTransition.old)this.planTransition.old.root.visible=this.workspace==="floor";
    if (this.land) this.land.visible = this.workspace === "land";
    this.walkingRoutes.setVisible(!!this.model && !this.provisional && this.workspace === "floor" && !this.planTransition && !!this.analyticalPresentation?.walkingRoutes);
    this.trafficHeatmap.setVisible(!!this.model && !this.provisional && this.workspace === "floor" && !this.planTransition && !!this.analyticalPresentation?.heatmap && !this.analyticalPresentation?.ventilation?.visible);
    this.ventilationHeatmap.setVisible(!!this.model && !this.provisional && this.workspace === "floor" && !this.planTransition && !!this.analyticalPresentation?.ventilation?.visible);
    this.applyArchitecturalEffects();
    const directional = !!this.model && !this.provisional && this.workspace === "floor" && !this.planTransition && !!this.analyticalPresentation?.ventilation?.direction;
    this.ventilationAirflow.group.visible = directional && !!this.analyticalPresentation?.ventilation?.airflow;
    this.ventilationWind.group.visible = directional && !!this.analyticalPresentation?.ventilation?.wind && this.ventilationWind.hasIndicator;
    this.roomSelection.visible = !!this.model && !this.provisional && this.workspace === "floor" && !this.planTransition && !!this.analyticalPresentation?.ventilation?.selectedRoom;
    this.grid.visible = this.settings.grid;
  }
  private applyArchitecturalEffects() {
    if (!this.model) return;
    const { wallContact, groundShadow, floorFinishes, floorShadow } = this.model;
    const show = this.model.root.visible && !this.provisional && this.settings.mode === "3d";
    const mode = this.ventilationHeatmap.group.visible ? "ventilation" : this.trafficHeatmap.group.visible ? "traffic" : "normal";
    const strength = ARCHITECTURAL_STRENGTH[mode];
    if (floorShadow) floorShadow.material.opacity = FLOOR_SHADOW_OPACITY * strength.shadow;
    if (floorFinishes) {
      floorFinishes.visible = show && this.presentation > 0;
      for (const mesh of floorFinishes.children) {
        if (mesh instanceof THREE.Mesh) mesh.material.opacity = FLOOR_FINISH_OPACITY * strength.finish;
      }
    }
    const opacity = CONTACT_OPACITY[this.settings.appearance];
    if (wallContact) {
      const progress = this.planPresentationProgress();
      const height = progress * this.settings.wallHeight;
      const material = wallContact.material;
      const token = mode === "normal" ? "contact-shadow" : "contact-shadow-neutral";
      if (material.userData.vizColor !== token) {
        material.userData.vizColor = token;
        material.color.set(visualizationColor(token, this.settings.appearance));
      }
      material.opacity = opacity.walls * progress * THREE.MathUtils.smoothstep(height, .22, 5) * strength.contact;
      wallContact.visible = show && material.opacity > 0;
    }
    if (groundShadow) {
      const transition = this.planTransition;
      const foundationFade = transition?.kind === "final"
        ? finalFoundationOpacity(transition.start === null ? 0 : performance.now() - transition.start) : 1;
      groundShadow.material.opacity = opacity.ground * this.presentation * foundationFade;
      groundShadow.visible = show && groundShadow.material.opacity > 0;
    }
  }
  private planPresentationProgress(){
    const transition=this.planTransition;
    if(transition?.kind!=="final")return this.presentation;
    if(this.settings.mode!=="3d")return 0;
    if(transition.start===null)return 0;
    const rise=Math.max(0,Math.min(1,(performance.now()-transition.start-200)/1200));
    const wallRise=rise*rise*(3-2*rise);
    return wallRise;
  }
  setEnvelope(view: EnvelopeView | null) {
    if (this.envelope) { this.scene.remove(this.envelope); disposeTree(this.envelope); }
    const built = view ? buildEnvelope(view,this.settings.appearance) : null;
    this.envelope = built?.group ?? null; this.envelopeDimensions=built?.dimensions ?? null; this.envelopeBoundary = built?.boundary ?? null;
    if (this.envelope) this.scene.add(this.envelope);
    if(this.search){this.scene.remove(this.search.group);this.search.dispose();this.search=null;}
    this.applyVisibility(); this.syncAnalyticalOverlays(); this.render();
  }
  setAnalyticalPresentation(value: AnalyticalPresentation | null) {
    this.analyticalPresentation = value;
    if (!value?.traffic && this.walkingRoutesData) this.walkingRoutes.clearRoutes();
    this.syncAnalyticalOverlays();
  }
  private syncAnalyticalOverlays() {
    this.syncWalkingRoutes();
    const traffic=this.analyticalPresentation?.traffic;
    const candidate=traffic?.heatmap;
    const heatmap=candidate?.cells.some(cell => cell[2] > 0) ? candidate : null;
    if (heatmap && traffic && this.model && !this.provisional) {
      if (this.trafficHeatmapData !== traffic || this.trafficHeatmapPlan !== this.plan) {
        this.trafficHeatmap.setHeatmap(preparePresentationHeatmap(traffic,this.plan),this.plan,this.settings.appearance);
        this.trafficHeatmapData=traffic;this.trafficHeatmapPlan=this.plan;
      }
      this.trafficHeatmap.group.position.copy(this.model.root.position);
      this.trafficHeatmap.group.rotation.copy(this.model.root.rotation);
    } else if (!heatmap && this.trafficHeatmapData) {
      this.trafficHeatmap.clear();this.trafficHeatmapData=null;this.trafficHeatmapPlan=null;
    }
    const ventilation=this.analyticalPresentation?.ventilation;
    if(ventilation&&this.model&&!this.provisional){
      this.ventilationHeatmap.setField(ventilation.regions,ventilation.transitions,ventilation.metric,this.plan,this.settings.appearance,ventilation.opacity);
      this.ventilationHeatmap.group.position.copy(this.model.root.position);this.ventilationHeatmap.group.rotation.copy(this.model.root.rotation);
      this.ventilationData=ventilation.regions;
    }else if(this.ventilationData){this.ventilationHeatmap.clear();this.ventilationData=null;}
    this.ventilationAirflow.setData(ventilation?.visualization ?? null, ventilation?.direction ?? null, this.plan, this.settings.appearance);
    this.ventilationWind.setData(ventilation?.visualization ?? null, ventilation?.direction ?? null, this.plan, this.settings.appearance);
    const selectionKey = JSON.stringify([ventilation?.selectedRoom, this.plan, this.settings.appearance]);
    if (selectionKey !== this.selectionKey) {
      disposeTree(this.roomSelection); this.roomSelection.clear(); this.selectionKey = selectionKey;
      const room = this.plan.rooms.find(item => item.id === ventilation?.selectedRoom);
      if (room && room.boundary.length >= 3) {
        const vertices: number[] = [];
        room.boundary.forEach((a, index) => {
          const b = room.boundary[(index + 1) % room.boundary.length], dx = b.x-a.x, dy = b.y-a.y, length = Math.hypot(dx,dy);
          if (!length) return;
          const nx = -dy/length*.25, ny = dx/length*.25;
          for (const point of [[a.x+nx,a.y+ny],[a.x-nx,a.y-ny],[b.x-nx,b.y-ny],[a.x+nx,a.y+ny],[b.x-nx,b.y-ny],[b.x+nx,b.y+ny]]) vertices.push(point[0],.3,-point[1]);
        });
        const geometry = new THREE.BufferGeometry(); geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices,3));
        const material = new THREE.MeshBasicMaterial({ color: visualizationColor("ventilation-selection", this.settings.appearance), transparent: true, opacity: .9, depthTest: true, depthWrite: false, side: THREE.DoubleSide });
        const outline = new THREE.Mesh(geometry, material); outline.renderOrder = 10; this.roomSelection.add(outline);
      }
    }
    if (this.model) for (const group of [this.ventilationAirflow.group, this.ventilationWind.group, this.roomSelection]) { group.position.copy(this.model.root.position); group.rotation.copy(this.model.root.rotation); }
    const directional = !!ventilation?.direction && !!this.model && !this.provisional && this.workspace === "floor" && !this.planTransition;
    this.ventilationAirflow.group.visible = directional && !!ventilation?.airflow;
    this.ventilationWind.group.visible = directional && !!ventilation?.wind && this.ventilationWind.hasIndicator;
    this.roomSelection.visible = !!ventilation?.selectedRoom && !!this.model && !this.provisional && this.workspace === "floor" && !this.planTransition;
    const ventilationVisible=!!ventilation?.visible&&!!this.model&&!this.provisional&&this.workspace==="floor"&&!this.planTransition;
    this.ventilationHeatmap.setVisible(ventilationVisible);
    this.trafficHeatmap.setVisible(!!heatmap&&!!this.model&&!this.provisional&&this.workspace==="floor"&&!this.planTransition&&!!this.analyticalPresentation?.heatmap&&!ventilationVisible);
    this.applyArchitecturalEffects();
    this.setAnalyticalRoomStyle(this.workspace==="floor"&&!this.planTransition&&(!!this.analyticalPresentation?.walkingRoutes || (!!this.analyticalPresentation?.heatmap&&!ventilationVisible) || ventilationVisible));
    this.render();
  }
  private syncWalkingRoutes() {
    const traffic = this.analyticalPresentation?.traffic;
    if (traffic && this.model && !this.provisional) {
      if (this.walkingRoutesData !== traffic || this.walkingRoutesPlan !== this.plan) {
        this.walkingRoutes.setRoutes(traffic.rules.flatMap(rule => rule.routes), this.plan, this.settings.appearance);
        this.walkingRoutesData = traffic; this.walkingRoutesPlan = this.plan;
      }
      this.walkingRoutes.group.position.copy(this.model.root.position);
      this.walkingRoutes.group.rotation.copy(this.model.root.rotation);
    } else if (!traffic) {
      this.walkingRoutesData = null; this.walkingRoutesPlan = null;
    }
    this.walkingRoutes.setVisible(!!traffic && !!this.model && !this.provisional && this.workspace === "floor" && !this.planTransition && !!this.analyticalPresentation?.walkingRoutes);
    this.render();
  }
  private walkingRoutesData: TrafficVisualization | null = null;
  private walkingRoutesPlan: FloorPlan | null = null;
  private trafficHeatmapData: TrafficVisualization | null = null;
  private trafficHeatmapPlan: FloorPlan | null = null;
  private setAnalyticalRoomStyle(active: boolean, refreshBase = false) {
    this.model?.root.traverse(object => {
      if (!(object instanceof THREE.Mesh) || !object.userData.roomId || !(object.material instanceof THREE.MeshBasicMaterial)) return;
      const material=object.material;
      if(refreshBase || typeof material.userData.analyticalBaseColor!=="number") material.userData.analyticalBaseColor=material.color.getHex();
      const color=new THREE.Color(material.userData.analyticalBaseColor as number);
      if(active){const hsl={h:0,s:0,l:0};color.getHSL(hsl);color.setHSL(hsl.h,hsl.s*.55,hsl.l);}
      material.color.copy(color);
    });
  }
  setLand(view: LandView, roadPicking: boolean, locked: boolean, callbacks: NonNullable<PlanViewport["callbacks"]>, appearance?: CanvasAppearance) {
    this.landView = view; this.roadPicking = roadPicking; this.locked = locked; this.callbacks = callbacks;
    // ponytail: rebuilding land annotations is bounded by 100 vertices; update changed objects in place if larger parcels make dragging slow.
    if (this.land) { this.scene.remove(this.land); disposeTree(this.land); }
    this.land = buildLand(view,appearance ?? this.settings.appearance); this.scene.add(this.land); this.applyVisibility(); this.render();
  }
  setWorkspace(mode: "land" | "floor", settings: ViewSettings) {
    if (mode === this.workspace) return;
    if(mode!=="floor")this.clearRoomDimensionSelection();
    this.finishTransition();
    this.views[this.workspace] = {position:this.camera.position.clone(),target:this.controls.target.clone(),zoom:this.camera.zoom,center:this.center.clone(),span:this.span};
    this.workspace = mode;
    this.setSettings(mode === "land" ? {...settings,mode:"2d",projection:"orthographic"} : settings, false);
    const saved = this.views[mode];
    if (saved) {
      this.center.copy(saved.center); this.span=saved.span; this.controls.maxDistance=Math.max(800,this.span*8);
      this.resize(); this.camera.position.copy(saved.position); this.camera.zoom=saved.zoom; this.camera.updateProjectionMatrix(); this.controls.target.copy(saved.target); this.controls.update();
    } else this.frameContent();
    this.applyVisibility(); this.syncAnalyticalOverlays(); this.render();
  }
  frameContent() {
    const boundary = this.workspace === "land" && this.landView ? this.landView.doc.boundary : this.model && !this.provisional ? this.plan.boundary : this.envelopeBoundary ?? this.plan.boundary;
    const xs=boundary.map(p=>p.x), ys=boundary.map(p=>p.y);
    if(this.workspace==="floor"&&this.model&&!this.provisional&&this.model.overallDimensions){
      this.model.root.updateWorldMatrix(true,true);
      const bounds=new THREE.Box3().setFromObject(this.model.root);
      if(!bounds.isEmpty()){xs.push(bounds.min.x,bounds.max.x);ys.push(-bounds.min.z,-bounds.max.z);}
    }
    if(this.search?.group.userData.active){const short=Math.min(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys));xs.push(Math.min(...xs)-short*.52);}
    this.center.set((Math.min(...xs)+Math.max(...xs))/2,0,-(Math.min(...ys)+Math.max(...ys))/2);
    this.span=Math.max(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys),10);
    this.controls.maxDistance = Math.max(800, this.span * 8);
    this.resize(); this.fit();
  }
  private screenPoint(p: Point) {
    const projected = new THREE.Vector3(p.x,0,-p.y).project(this.camera);
    return {x:(projected.x+1)*this.width/2,y:(1-projected.y)*this.height/2};
  }
  private pointerPosition(event: PointerEvent) { const rect=this.renderer.domElement.getBoundingClientRect(); return {x:event.clientX-rect.left,y:event.clientY-rect.top}; }
  private pointOnGround(event: PointerEvent): Point | null {
    const p=this.pointerPosition(event), ray=new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(p.x/this.width*2-1,1-p.y/this.height*2),this.camera);
    const hit=new THREE.Vector3(); return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),0),hit) ? {x:hit.x,y:-hit.z} : null;
  }
  private hitEdge(event: PointerEvent): number | null {
    if (!this.landView) return null;
    const p=this.pointerPosition(event), vertices=this.landView.doc.boundary; let best=14, index:number|null=null;
    vertices.forEach((v,i)=>{ const a=this.screenPoint(v),b=this.screenPoint(vertices[(i+1)%vertices.length]),dx=b.x-a.x,dy=b.y-a.y,den=dx*dx+dy*dy; if (!den) return;
      const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/den)), d=Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy); if(d<best){best=d;index=i;} }); return index;
  }
  private keyDown = (event: KeyboardEvent) => {
    if(event.key === "Escape" && this.selectedDimensionRoomId !== null) this.clearRoomDimensionSelection();
  };
  private clearRoomDimensionSelection(){
    if(this.selectedDimensionRoomId===null)return;
    this.selectedDimensionRoomId=null;this.roomPointer=null;this.applyVisibility();this.render();
  }
  private readable(object:THREE.Object3D, pixels:number, minimum:number, restore:number){
    const previous=this.annotationReadability.get(object)??true;
    const visible=previous?pixels>=minimum:pixels>=restore;
    this.annotationReadability.set(object,visible);return visible;
  }
  private projectedGlyphHeight(mesh:THREE.Mesh){
    mesh.updateWorldMatrix(true,false);
    const height=(mesh.geometry as THREE.PlaneGeometry).parameters.height, ratio=mesh.userData.glyphRatio as number|undefined;
    const localHeight=height*(ratio??.72);
    mesh.localToWorld(this.readabilityTop.set(0,localHeight/2,0)).project(this.camera);
    mesh.localToWorld(this.readabilityBottom.set(0,-localHeight/2,0)).project(this.camera);
    return Math.abs(this.readabilityTop.y-this.readabilityBottom.y)*this.height/2;
  }
  private updateRoomReadability(){
    const model=this.model;if(!model||this.provisional||this.workspace!=="floor")return;
    for(const [id,visual] of model.roomDimensionVisuals??[]){
      const room=model.roomVisuals.get(id);
      if(room?.label){
        room.label.visible=this.settings.labels&&this.readable(room.label,this.projectedGlyphHeight(room.label),8,10);
      }
      const dimensionGroups=[...(visual.defaultDimensions?[visual.defaultDimensions]:[]),...(id===this.selectedDimensionRoomId&&visual.detailed?[visual.detailed]:[])];
      const visibleAxes=new Set<string>();
      for(const group of dimensionGroups)for(const measurement of group.children){
        const endpoints=measurement.userData.dimensionEndpoints as [number[],number[]]|undefined;
        if(!endpoints)continue;
        this.readabilityA.set(endpoints[0][0],endpoints[0][1],endpoints[0][2]);
        this.readabilityB.set(endpoints[1][0],endpoints[1][1],endpoints[1][2]);
        model.root.localToWorld(this.readabilityA).project(this.camera);model.root.localToWorld(this.readabilityB).project(this.camera);
        const pixels=Math.hypot((this.readabilityA.x-this.readabilityB.x)*this.width/2,(this.readabilityA.y-this.readabilityB.y)*this.height/2);
        const lineReadable=this.readable(measurement,pixels,30,35);
        let valueReadable=false;
        for(const child of measurement.children)if(child instanceof THREE.Mesh&&child.userData.dimensionGlyphHeight){
          valueReadable=this.readable(child,this.projectedGlyphHeight(child),8,10);
        }
        measurement.visible=lineReadable&&valueReadable;
        if(measurement.visible)visibleAxes.add(String(measurement.userData.axis));
        for(const child of measurement.children)if(child instanceof THREE.Mesh&&child.userData.dimensionGlyphHeight)child.visible=measurement.visible;
      }
      if(visual.defaultLabel){
        const pixels=this.projectedGlyphHeight(visual.defaultLabel),available=visibleAxes.has("x")&&visibleAxes.has("y");
        visual.defaultLabel.visible=this.settings.dimensions&&(!available||!this.readable(visual.defaultLabel,pixels,7,9));
      }
    }
  }
  private updateExteriorReadability(){
    const model=this.model;if(!model||this.provisional||this.workspace!=="floor")return;
    const bounds:{left:number;right:number;top:number;bottom:number}[]=[];
    const measureBounds=(mesh:THREE.Mesh)=>{
      const geometry=mesh.geometry as THREE.PlaneGeometry,halfWidth=geometry.parameters.width/2,halfHeight=geometry.parameters.height/2;
      const c1=mesh.localToWorld(this.readabilityCorner.set(-halfWidth,-halfHeight,0)).project(this.camera);
      const c2=mesh.localToWorld(this.readabilityCorner2.set(halfWidth,-halfHeight,0)).project(this.camera);
      const c3=mesh.localToWorld(this.readabilityCorner3.set(halfWidth,halfHeight,0)).project(this.camera);
      const c4=mesh.localToWorld(this.readabilityCorner4.set(-halfWidth,halfHeight,0)).project(this.camera);
      const x1=(c1.x+1)*this.width/2,x2=(c2.x+1)*this.width/2,x3=(c3.x+1)*this.width/2,x4=(c4.x+1)*this.width/2;
      const y1=(1-c1.y)*this.height/2,y2=(1-c2.y)*this.height/2,y3=(1-c3.y)*this.height/2,y4=(1-c4.y)*this.height/2;
      return {left:Math.min(x1,x2,x3,x4),right:Math.max(x1,x2,x3,x4),top:Math.min(y1,y2,y3,y4),bottom:Math.max(y1,y2,y3,y4)};
    };
    const isReadable=(group:THREE.Object3D)=>{
      const label=group.children.find((item):item is THREE.Mesh=>item instanceof THREE.Mesh&&item.userData.dimensionText);
      const endpoints=group.userData.dimensionEndpoints as [number[],number[]]|undefined;
      if(!label||!endpoints)return false;
      model.root.updateWorldMatrix(true,false);
      this.readabilityA.set(endpoints[0][0],endpoints[0][1],endpoints[0][2]);this.readabilityB.set(endpoints[1][0],endpoints[1][1],endpoints[1][2]);
      model.root.localToWorld(this.readabilityA).project(this.camera);model.root.localToWorld(this.readabilityB).project(this.camera);
      const linePixels=Math.hypot((this.readabilityA.x-this.readabilityB.x)*this.width/2,(this.readabilityA.y-this.readabilityB.y)*this.height/2);
      return this.readable(group,linePixels,30,35)&&this.readable(label,this.projectedGlyphHeight(label),8,10);
    };
    for(const group of model.overallDimensions?.children??[]){
      group.visible=isReadable(group);
      if(group.visible){const label=group.children.find((item):item is THREE.Mesh=>item instanceof THREE.Mesh&&item.userData.dimensionText);if(label)bounds.push(measureBounds(label));}
    }
    const groups=(model.detailedDimensions?.children??[]).slice().sort((a,b)=>Number(b.userData.priority??0)-Number(a.userData.priority??0));
    for(const group of groups){
      const label=group.children.find((item):item is THREE.Mesh=>item instanceof THREE.Mesh&&item.userData.dimensionText);
      if(!label)continue;
      const readable=isReadable(group),box=measureBounds(label),overlap=bounds.some(other=>box.left<other.right+3&&box.right>other.left-3&&box.top<other.bottom+3&&box.bottom>other.top-3);
      group.visible=readable&&!overlap;
      if(group.visible)bounds.push(box);
    }
  }
  private selectRoomAt(event:PointerEvent){
    const model=this.model;
    if(!model||this.workspace!=="floor"||this.provisional||this.planTransition||!this.settings.dimensions)return;
    const point=this.pointerPosition(event);
    this.roomPointerNdc.set(point.x/this.width*2-1,1-point.y/this.height*2);
    this.roomRaycaster.setFromCamera(this.roomPointerNdc,this.camera);
    const roomMeshes=[...model.roomVisuals.values()].map(room=>room.mesh);
    const hit=this.roomRaycaster.intersectObjects([...model.walls.children,...roomMeshes],false)[0];
    const roomId=hit?[...model.roomVisuals.values()].find(room=>room.mesh===hit.object)?.id??null:null;
    this.selectedDimensionRoomId=roomId===this.selectedDimensionRoomId?null:roomId;
    if(this.cachedRoomDimensionRoomId&&this.selectedDimensionRoomId&&this.cachedRoomDimensionRoomId!==this.selectedDimensionRoomId){
      const old=model.roomDimensionVisuals?.get(this.cachedRoomDimensionRoomId);
      if(old?.detailed){model.root.remove(old.detailed);disposeTree(old.detailed);old.detailed=null;}
      if(old?.outline){model.root.remove(old.outline);disposeTree(old.outline);old.outline=null;}
      this.cachedRoomDimensionRoomId=null;
    }
    if(this.selectedDimensionRoomId){
      const room=this.plan.rooms.find(item=>item.id===this.selectedDimensionRoomId), roomVisual=model.roomVisuals.get(this.selectedDimensionRoomId), data=this.roomMeasurements.get(this.selectedDimensionRoomId), visual=model.roomDimensionVisuals?.get(this.selectedDimensionRoomId);
      if(room&&roomVisual&&data&&visual&&!visual.detailed){
        const defaultIds=new Set(visual.defaultDimensions?.children.map(item=>item.userData.measurementId as string)??[]);
        const additional={...data,measurements:data.measurements.filter(item=>!defaultIds.has(item.id))};
        Object.assign(visual,buildRoomDimensionVisual(room,additional,this.settings.appearance,roomVisual.label));
        if(visual.detailed)model.root.add(visual.detailed);if(visual.outline)model.root.add(visual.outline);this.cachedRoomDimensionRoomId=this.selectedDimensionRoomId;
      }
    }
    this.applyVisibility();this.render();
  }
  private pointerDown = (event: PointerEvent) => {
    if (this.workspace === "floor") {
      this.walkingRoutes.setPointer(null,this.camera,this.renderer.domElement,this.model ? [this.model.walls] : []);
      if(event.button===0&&this.model&&!this.provisional&&!this.planTransition&&this.settings.dimensions)this.roomPointer={id:event.pointerId,x:event.clientX,y:event.clientY,moved:false};
      return;
    }
    if (this.workspace!=="land" || !this.landView?.editing || this.locked || event.button!==0) return;
    if (this.roadPicking) { const edge=this.hitEdge(event); if(edge!==null) { event.stopImmediatePropagation(); this.callbacks?.edge(edge,true); } return; }
    const p=this.pointerPosition(event); let best=13, index:number|null=null;
    this.landView.doc.boundary.forEach((v,i)=>{const q=this.screenPoint(v),d=Math.hypot(p.x-q.x,p.y-q.y);if(d<best){best=d;index=i;}});
    if(index!==null) { event.stopImmediatePropagation(); event.preventDefault(); this.dragging=index; this.controls.enabled=false; this.renderer.domElement.setPointerCapture(event.pointerId); this.callbacks?.selectVertex(index); }
  };
  private pointerMove = (event: PointerEvent) => {
    if (this.workspace === "floor") {
      if(this.roomPointer?.id===event.pointerId&&Math.hypot(event.clientX-this.roomPointer.x,event.clientY-this.roomPointer.y)>5)this.roomPointer.moved=true;
      const active=!!this.model&&!this.provisional&&!this.planTransition&&!!this.analyticalPresentation?.walkingRoutes;
      this.walkingRoutes.setPointer(event.buttons===0&&active?this.pointerPosition(event):null,this.camera,this.renderer.domElement,this.model?[this.model.walls]:[]);
      return;
    }
    if(this.workspace!=="land" || this.locked) return;
    if(this.dragging!==null) { event.stopImmediatePropagation(); const point=this.pointOnGround(event); if(point) this.callbacks?.moveVertex(this.dragging,point); }
    else if(this.roadPicking && this.landView?.editing) this.callbacks?.edge(this.hitEdge(event),false);
  };
  private pointerUp = (event: PointerEvent) => {
    if(this.workspace==="floor"&&this.roomPointer?.id===event.pointerId){
      const click=this.roomPointer;this.roomPointer=null;
      if(event.type!=="pointercancel"&&!click.moved&&this.settings.dimensions)this.selectRoomAt(event);
    }
    if(this.dragging===null) return; event.stopImmediatePropagation(); this.dragging=null; this.controls.enabled=true;
    if(this.renderer.domElement.hasPointerCapture(event.pointerId)) this.renderer.domElement.releasePointerCapture(event.pointerId);
  };
  private pointerLeave = () => { this.walkingRoutes.setPointer(null,this.camera,this.renderer.domElement,this.model?[this.model.walls]:[]);if(this.dragging===null && this.roadPicking) this.callbacks?.edge(null,false); };
  private setObjectOpacity(object:THREE.Object3D,opacity:number){for(const material of materialList(object)){if(material.userData.planBaseOpacity===undefined){material.userData.planBaseOpacity=material.opacity;material.userData.planBaseTransparent=material.transparent;}if(!material.transparent){material.transparent=true;material.needsUpdate=true;}material.opacity=(material.userData.planBaseOpacity as number)*opacity;}}
  private setModelOpacity(model:PlanModel,opacity:number){model.root.traverse(object=>this.setObjectOpacity(object,opacity));this.modelOpacity.set(model.root,opacity);}
  private currentModelOpacity(model:PlanModel){return this.modelOpacity.get(model.root)??1;}
  private restoreModelOpacity(model:PlanModel){model.root.traverse(object=>{for(const material of materialList(object)){if(material.userData.planBaseOpacity!==undefined){material.opacity=material.userData.planBaseOpacity as number;const transparent=material.userData.planBaseTransparent as boolean;if(material.transparent!==transparent){material.transparent=transparent;material.needsUpdate=true;}delete material.userData.planBaseOpacity;delete material.userData.planBaseTransparent;}}});this.modelOpacity.set(model.root,1);}
  private restoreObjectOpacity(object:THREE.Object3D){for(const material of materialList(object)){if(material.userData.planBaseOpacity!==undefined){material.opacity=material.userData.planBaseOpacity as number;const transparent=material.userData.planBaseTransparent as boolean;if(material.transparent!==transparent){material.transparent=transparent;material.needsUpdate=true;}delete material.userData.planBaseOpacity;delete material.userData.planBaseTransparent;}}}
  private setRoomBoundary(visual:RoomVisual,boundary:Point[]){
    visual.boundary=boundary;
    const position=visual.mesh.geometry.getAttribute("position"),map=visual.mesh.userData.vertexMap as number[];
    for(let i=0;i<position.count;i++){const point=boundary[map[i]];if(point)position.setXYZ(i,point.x,point.y,0);}
    position.needsUpdate=true;visual.mesh.geometry.computeBoundingBox();visual.mesh.geometry.computeBoundingSphere();
    if(visual.outline){const outline=visual.outline.geometry.getAttribute("position");for(let i=0;i<outline.count;i++){const point=boundary[i%boundary.length];outline.setXYZ(i,point.x,.15,-point.y);}outline.needsUpdate=true;visual.outline.geometry.computeBoundingSphere();}
  }
  private setPlanTransform(model:PlanModel,placement:{origin:Point;x_axis:[number,number];y_axis:[number,number]}|null){if(placement){model.root.position.set(placement.origin.x,0,-placement.origin.y);model.root.rotation.y=Math.atan2(placement.x_axis[1],placement.x_axis[0]);}else model.root.position.set(0,0,0);}
  private finishPlanTransition(){
    const transition=this.planTransition;if(!transition)return;if(this.planFrame!==null)cancelAnimationFrame(this.planFrame);this.planFrame=null;this.planTransition=null;
    if(transition.kind==="morph"){
      for(const room of transition.rooms){this.setRoomBoundary(room.visual,room.to);if(room.labelTarget){transition.old.labels.remove(room.labelTarget);transition.next.labels.add(room.labelTarget);room.labelTarget.visible=true;if(room.labelTo)room.labelTarget.position.copy(room.labelTo);}else if(room.labelTo&&room.visual.label)room.visual.label.position.copy(room.labelTo);}
      this.scene.remove(transition.old.root);disposeTree(transition.old.root);this.scene.add(transition.next.root);this.restoreModelOpacity(transition.next);this.model=transition.next;this.plan=transition.plan;
    }else if(transition.kind==="crossfade"){
      if(transition.old){this.scene.remove(transition.old.root);disposeTree(transition.old.root);}
      if(transition.next){this.scene.add(transition.next.root);this.restoreModelOpacity(transition.next);this.model=transition.next;this.plan=transition.plan!;}else this.model=null;
    }else if(transition.kind==="final"){
      if(transition.old){this.scene.remove(transition.old.root);disposeTree(transition.old.root);}
      this.restoreModelOpacity(transition.model);this.model=transition.model;this.plan=transition.plan;this.presentation=this.settings.mode==="3d"?1:0;
    }else {this.restoreModelOpacity(transition.model);this.model=transition.model;this.plan=transition.plan;}
    this.applyVisibility();this.syncAnalyticalOverlays();if(transition.kind==="final")this.frameContent();else this.render();
  }
  private interruptPlanTransition(){
    const transition=this.planTransition;if(!transition)return;
    if(transition.kind==="morph"){
      if(this.planFrame!==null)cancelAnimationFrame(this.planFrame);this.planFrame=null;this.planTransition=null;
      for(const room of transition.rooms)if(room.labelTarget){transition.next.labels.remove(room.labelTarget);if(room.visual.label){transition.old.labels.remove(room.visual.label);disposeTree(room.visual.label);}transition.old.labels.add(room.labelTarget);room.visual.label=room.labelTarget;room.labelTarget.visible=true;this.restoreObjectOpacity(room.labelTarget);}
      this.scene.remove(transition.next.root);disposeTree(transition.next.root);return;
    }
    this.finishPlanTransition();
  }
  private animatePlan(transition:PlanTransition){
    this.planTransition=transition;
    const tick=(now:number)=>{
      if(this.planTransition!==transition)return;const start=transition.kind==="final"?(transition.start??(transition.start=now)):transition.start,t=Math.min(1,(now-start)/transition.duration),eased=1-(1-t)**3;
      if(transition.kind==="reveal"){
        this.setModelOpacity(transition.model,eased);
        let order=0;transition.model.roomVisuals.forEach(room=>{const delay=Math.min(order++*18,90),fill=Math.max(0,Math.min(1,(now-transition.start-delay)/285)),label=Math.max(0,Math.min(1,(now-transition.start-delay-65)/220)),fillEase=1-(1-fill)**3,labelEase=1-(1-label)**3;this.setObjectOpacity(room.mesh,fillEase);if(room.outline)this.setObjectOpacity(room.outline,fillEase);if(room.label)this.setObjectOpacity(room.label,labelEase);});
      }else if(transition.kind==="crossfade"){
        if(transition.old)this.setModelOpacity(transition.old,transition.oldOpacity*(1-eased));if(transition.next)this.setModelOpacity(transition.next,eased);
      }else if(transition.kind==="final"){
        const elapsed=now-start,fadeEase=finalFoundationOpacity(elapsed);
        const oldFade=Math.max(0,Math.min(1,elapsed/260));
        if(transition.old)this.setModelOpacity(transition.old,transition.oldOpacity*(1-oldFade)**3);
        for (const group of [transition.model.apron, transition.model.foundation]) group.traverse(object => this.setObjectOpacity(object, fadeEase));
        this.applyVisibility();
      }else {
        const morphT=Math.min(1,(now-transition.start)/300),morphEase=1-(1-morphT)**3;
        for(const room of transition.rooms){for(let i=0;i<room.current.length;i++){room.current[i].x=room.from[i].x+(room.to[i].x-room.from[i].x)*morphEase;room.current[i].y=room.from[i].y+(room.to[i].y-room.from[i].y)*morphEase;}this.setRoomBoundary(room.visual,room.current);if(room.labelFrom&&room.labelTo){if(room.labelTarget){const labelEase=1-(1-Math.min(1,(now-transition.start)/250))**3;if(room.visual.label)this.setObjectOpacity(room.visual.label,1-labelEase);this.setObjectOpacity(room.labelTarget,labelEase);room.labelTarget.position.lerpVectors(room.labelFrom,room.labelTo,morphEase);}else if(room.visual.label)room.visual.label.position.lerpVectors(room.labelFrom,room.labelTo,morphEase);}if(room.changed&&room.visual.outline){const material=room.visual.outline.material as THREE.LineBasicMaterial;material.color.copy(room.accent).lerp(room.normal,eased);}}
      }
      this.render();if(t<1)this.planFrame=requestAnimationFrame(tick);else this.finishPlanTransition();
    };
    this.planFrame=requestAnimationFrame(tick);
  }
  setPlan(plan: FloorPlan | null, placement?: {origin:Point; x_axis:[number,number]; y_axis:[number,number]} | null, provisional=false, generation?:GenerationPlanContext) {
    const key=plan?geometryKey(plan):null, sameIdentity=!!generation&&this.modelJobId===generation.jobId&&this.modelRun===generation.run;
    if(key===this.planKey&&sameIdentity){if(generation?.final&&this.modelFinal)return;if(!generation?.final){if(generation?.selected&&this.model){this.model.outlines.visible=false;this.render();}return;}}
    if(key!==this.planKey){this.clearRoomDimensionSelection();this.cachedRoomDimensionRoomId=null;}
    this.analyticalPresentation=null;this.walkingRoutes.setVisible(false);this.walkingRoutes.clearRoutes();this.walkingRoutesData=null;this.walkingRoutesPlan=null;this.trafficHeatmap.setVisible(false);this.trafficHeatmap.clear();this.trafficHeatmapData=null;this.trafficHeatmapPlan=null;
    this.interruptPlanTransition();
    if(!generation){
      if(this.model){this.scene.remove(this.model.root);disposeTree(this.model.root);}this.model=null;this.planKey=key;this.modelJobId=null;this.modelRun=null;this.modelFinal=false;this.provisional=!!plan&&provisional;
      if(plan){this.plan=plan;this.roomMeasurements=this.provisional?new Map():roomMeasurements(plan);this.model=buildPlan(plan,this.provisional,this.settings.appearance,this.provisional?undefined:this.roomMeasurements);this.setPlanTransform(this.model,placement??null);if(!this.provisional)prepareExteriorDimensions(this.model,plan,this.settings.appearance);this.scene.add(this.model.root);}
      this.applyVisibility();this.syncAnalyticalOverlays();this.updateGrid();if(plan&&!this.provisional)this.frameContent();else this.render();return;
    }
    if(window.matchMedia("(prefers-reduced-motion: reduce)").matches){
      if(this.model){this.scene.remove(this.model.root);disposeTree(this.model.root);}this.model=null;this.planKey=key;this.modelJobId=generation.jobId;this.modelRun=generation.run;this.modelFinal=!!plan&&generation.final;this.provisional=!!plan&&provisional;
      if(plan){this.plan=plan;this.roomMeasurements=generation.final&&!provisional?roomMeasurements(plan):new Map();this.model=buildPlan(plan,provisional,this.settings.appearance,generation.final&&!provisional?this.roomMeasurements:undefined);this.setPlanTransform(this.model,placement??null);if(generation.final&&!provisional)prepareExteriorDimensions(this.model,plan,this.settings.appearance);this.scene.add(this.model.root);}
      this.applyVisibility();this.syncAnalyticalOverlays();this.updateGrid();if(generation.final&&!provisional)this.frameContent();else this.render();return;
    }
    if(!plan){
      this.planKey=null;this.modelFinal=false;
      if(this.model){const old=this.model,opacity=this.currentModelOpacity(old);this.model=null;this.animatePlan({kind:"crossfade",old,next:null,plan:null,oldOpacity:opacity,start:performance.now(),duration:280});}
      this.applyVisibility();this.syncAnalyticalOverlays();this.render();return;
    }
    this.roomMeasurements=generation.final&&!provisional?roomMeasurements(plan):new Map();
    const next=buildPlan(plan,provisional,this.settings.appearance,generation.final&&!provisional?this.roomMeasurements:undefined);this.setPlanTransform(next,placement??null);if(generation.final&&!provisional)prepareExteriorDimensions(next,plan,this.settings.appearance);
    if(generation.selected&&!generation.final)next.outlines.visible=false;
    const sameRun=!!this.model&&sameIdentity&&!generation.selected&&this.provisional===provisional;
    const openingsMatch=!!this.plan&&JSON.stringify(this.plan.openings)===JSON.stringify(plan.openings);
    const sameRooms=!!this.model&&this.model.roomVisuals.size===next.roomVisuals.size&&[...this.model.roomVisuals.keys()].every(id=>next.roomVisuals.has(id));
    const roomMorphs:RoomMorph[]=[];let compatible=sameRun&&sameRooms&&openingsMatch;
    if(compatible&&this.model){const limit=Math.hypot(...(this.envelopeBoundary?.length?[Math.max(...this.envelopeBoundary.map(p=>p.x))-Math.min(...this.envelopeBoundary.map(p=>p.x)),Math.max(...this.envelopeBoundary.map(p=>p.y))-Math.min(...this.envelopeBoundary.map(p=>p.y))]:[this.span,this.span]));for(const [id,current] of this.model.roomVisuals){const target=next.roomVisuals.get(id)!;const aligned=target.type===current.type&&!!target.label===!!current.label?alignCompatibleBoundary(current.boundary,target.boundary,limit):null;if(!aligned){compatible=false;break;}const from=current.boundary.map(point=>({...point})),labelFrom=current.label?.position.clone()??null,labelTo=target.label?.position.clone()??null;roomMorphs.push({visual:current,from,current:from.map(point=>({...point})),to:aligned,labelFrom,labelTo,labelTarget:null,accent:new THREE.Color(visualizationColor("generation-strong",this.settings.appearance)),normal:new THREE.Color(visualizationColor("plan-provisional",this.settings.appearance)),changed:current.boundary.some((point,i)=>point.x!==aligned[i].x||point.y!==aligned[i].y)});}}
    this.planKey=key;this.modelJobId=generation.jobId;this.modelRun=generation.run;this.modelFinal=generation.final;this.provisional=provisional;
    if(generation.final){
      const old=this.model,oldOpacity=old?this.currentModelOpacity(old):1;this.model=next;this.plan=plan;this.scene.add(next.root);
      if(old?.provisionalSymbols)old.symbols.visible=false;
      for (const group of [next.apron, next.foundation]) group.traverse(object => this.setObjectOpacity(object, 0));
      this.animatePlan({kind:"final",old,model:next,plan,oldOpacity,start:null,duration:this.settings.mode==="3d"?1500:380});
    }else if(compatible&&this.model&&roomMorphs.some(room=>room.changed)){
      for(const room of roomMorphs)if(room.changed&&room.visual.label){const targetLabel=next.roomVisuals.get(room.visual.id)?.label;if(targetLabel){room.labelTarget=targetLabel;next.labels.remove(targetLabel);this.model.labels.add(targetLabel);targetLabel.position.copy(room.labelFrom!);this.setObjectOpacity(targetLabel,0);}}
      this.plan=plan;
      const old=this.model;this.animatePlan({kind:"morph",old,next,plan,rooms:roomMorphs,start:performance.now(),duration:520});
    }else if(this.model&&(!compatible||generation.selected||geometryKey(this.plan)!==key)){
      const old=this.model,opacity=this.currentModelOpacity(old);this.model=next;this.plan=plan;this.scene.add(next.root);this.setModelOpacity(next,0);this.animatePlan({kind:"crossfade",old,next,plan,oldOpacity:opacity,start:performance.now(),duration:generation.selected?260:280});
    }else if(this.model){
      this.scene.remove(next.root);disposeTree(next.root);this.plan=plan;
    }else{
      this.model=next;this.plan=plan;this.scene.add(next.root);this.animatePlan({kind:"reveal",model:next,plan,start:performance.now(),duration:450});
    }
    this.applyVisibility();if(this.planTransition?.kind==="reveal")this.setModelOpacity(this.planTransition.model,0);else if(this.planTransition?.kind==="crossfade"&&this.planTransition.next)this.setModelOpacity(this.planTransition.next,0);this.syncAnalyticalOverlays();this.updateGrid();this.render();
  }
  setGenerationPresentation(value:SearchPresentation){
    if(!value.active&&!value.selected)this.finishPlanTransition();
    if(!this.search&&value.active&&this.envelopeBoundary){const xs=this.envelopeBoundary.map(p=>p.x),ys=this.envelopeBoundary.map(p=>p.y),width=Math.max(...xs)-Math.min(...xs),length=Math.max(...ys)-Math.min(...ys);this.search=new SearchVisualization(width,length,this.settings.appearance,this.render,this.renderer.capabilities.getMaxAnisotropy());this.search.group.position.x=Math.min(...xs);this.search.group.position.z=-Math.min(...ys);this.scene.add(this.search.group);if(this.workspace==="floor"){const shift=new THREE.Vector3(-Math.min(width,length)*.26,0,0);this.center.add(shift);this.controls.target.add(shift);this.camera.position.add(shift);if(this.camera instanceof THREE.OrthographicCamera)this.camera.zoom/=1+Math.min(width,length)*.52/Math.max(width,length);else this.camera.position.sub(this.controls.target).multiplyScalar(1+Math.min(width,length)*.52/Math.max(width,length)).add(this.controls.target);this.camera.updateProjectionMatrix();this.render();}}
    if(this.search){this.search.group.userData.active=value.active;this.search.setAppearance(this.settings.appearance);this.search.set(value);this.applyVisibility();this.render();}
  }
  setSettings(next: ViewSettings, animate = true) {
    if(!next.dimensions)this.clearRoomDimensionSelection();
    const cameraChanged = next.mode !== this.settings.mode || (next.mode === "3d" && next.projection !== this.settings.projection);
    if (animate && next.mode !== this.settings.mode && this.workspace === "floor" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.startTransition(next);
      return;
    }
    if (animate && cameraChanged) this.finishTransition();
    const target = this.controls.target.clone();
    const previousMode = this.settings.mode;
    const appearanceChanged = next.appearance !== this.settings.appearance;
    if (next.wallHeight !== this.settings.wallHeight) {
      window.clearTimeout(this.shadowSettleTimer);
      this.shadowSettleTimer = window.setTimeout(() => {
        this.shadowSettleTimer = undefined;
        this.render();
      }, 200);
    }
    const oldCamera = this.camera; const oldDistance = oldCamera.position.distanceTo(target);
    this.settings = next;
    if (this.transitionFrame === null) this.presentation = next.mode === "3d" ? 1 : 0;
    if (appearanceChanged) { this.applyAppearance(next.appearance); this.syncAnalyticalOverlays(); }
    if (cameraChanged) {
      this.controls.removeEventListener("change", this.updateGrid); this.controls.removeEventListener("change", this.render); this.controls.dispose();
      this.camera = this.makeCamera(); if (next.mode === "2d") this.camera.up.set(0, 0, -1);
      if (next.mode === "2d") this.camera.position.copy(target).add(new THREE.Vector3(0, Math.max(oldDistance, 1), 0));
      else if (previousMode === "3d") this.camera.position.copy(oldCamera.position);
      else { this.camera.up.set(0, 1, 0); this.camera.position.copy(target).add(new THREE.Vector3(oldDistance * .5, oldDistance * .65, oldDistance * .5)); }
      if (oldCamera instanceof THREE.OrthographicCamera && this.camera instanceof THREE.OrthographicCamera) this.camera.zoom = oldCamera.zoom;
      else if (oldCamera instanceof THREE.OrthographicCamera && this.camera instanceof THREE.PerspectiveCamera) {
        const distance = (oldCamera.top - oldCamera.bottom) / oldCamera.zoom / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
        this.camera.position.sub(target).setLength(distance).add(target);
      } else if (oldCamera instanceof THREE.PerspectiveCamera && this.camera instanceof THREE.OrthographicCamera) {
        this.camera.zoom = this.span * 1.6 / (2 * oldDistance * Math.tan(THREE.MathUtils.degToRad(oldCamera.fov / 2)));
      }
      this.controls = this.makeControls(); this.controls.target.copy(target); this.resize(); this.controls.update();
    }
    this.applyVisibility(); this.render();
  }
  private removeTransitionOverlay() {
    this.transitionOverlay?.remove(); this.transitionOverlay = null;
  }
  private captureTransition() {
    this.renderScene();
    const canvas = document.createElement("canvas");
    canvas.width = this.renderer.domElement.width; canvas.height = this.renderer.domElement.height;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(this.renderer.domElement, 0, 0);
    if (this.transitionOverlay?.complete) {
      context.globalAlpha = Number(this.transitionOverlay.style.opacity);
      context.drawImage(this.transitionOverlay, 0, 0, canvas.width, canvas.height);
    }
    this.removeTransitionOverlay();
    const image = document.createElement("img");
    image.src = canvas.toDataURL();
    Object.assign(image.style, {position:"absolute", inset:"0", width:"100%", height:"100%", pointerEvents:"none", opacity:"1"});
    this.container.appendChild(image); this.transitionOverlay = image;
  }
  private finishTransition(keepOverlay = false) {
    if (this.transitionFrame === null) return;
    cancelAnimationFrame(this.transitionFrame); this.transitionFrame = null;
    if (!keepOverlay) this.removeTransitionOverlay();
    this.presentation = this.settings.mode === "3d" ? 1 : 0;
    this.controls.enabled = true;
    // A transition to plan view can still be using the 3D camera.
    const next = this.settings;
    this.settings = {...next, mode: next.mode === "2d" ? "3d" : "2d"};
    this.setSettings(next, false);
  }
  private startTransition(next: ViewSettings) {
    const interrupted = this.transitionFrame !== null;
    const initial = this.presentation;
    if (interrupted) { this.captureTransition(); this.finishTransition(true); }
    const target = this.controls.target.clone(); let distance = this.camera.position.distanceTo(target);
    const from = this.camera.quaternion.clone();
    const previousMode = this.settings.mode;
    this.settings = next;
    const entering = next.mode === "3d";
    if (entering) {
      if (!interrupted) this.captureTransition();
      this.settings = {...next, mode: previousMode};
      this.setSettings(next, false);
      distance = this.camera.position.distanceTo(target);
      this.camera.up.set(0, 1, 0);
      this.camera.position.copy(target).add(new THREE.Vector3(0, distance, distance * .001));
      this.camera.lookAt(target);
    }
    this.presentation = initial;
    const start = entering ? this.camera.quaternion.clone() : from;
    const destination = this.camera.clone();
    destination.up.set(0, 1, 0);
    destination.position.copy(target).add(entering ? new THREE.Vector3(.5, .65, .5).normalize().multiplyScalar(distance) : new THREE.Vector3(0, distance, distance * .001));
    destination.lookAt(target);
    const end = destination.quaternion.clone();
    const started = performance.now(); let switched = false;
    this.controls.enabled = false;
    const tick = (now: number) => {
      const t = Math.min(1, (now - started) / 525), ease = t * t * (3 - 2 * t);
      if (entering || t < .7) {
        const orbit = entering ? ease : THREE.MathUtils.smoothstep(t, 0, .7);
        this.camera.quaternion.slerpQuaternions(start, end, orbit);
        this.camera.position.copy(target).add(new THREE.Vector3(0, 0, distance).applyQuaternion(this.camera.quaternion));
        this.presentation = THREE.MathUtils.lerp(initial, entering ? 1 : 0, orbit);
      } else if (!switched) {
        this.presentation = 0;
        this.captureTransition();
        this.transitionFrame = null;
        const current = this.settings;
        this.settings = {...current, mode:"3d"}; this.setSettings(current, false);
        this.controls.enabled = false; switched = true;
      }
      if (this.transitionOverlay) this.transitionOverlay.style.opacity = String(entering || (interrupted && !switched) ? 1 - THREE.MathUtils.smoothstep(t, 0, .4) : 1 - THREE.MathUtils.smoothstep(t, .7, 1));
      this.applyVisibility(); this.render();
      if (t < 1) this.transitionFrame = requestAnimationFrame(tick);
      else {
        this.transitionFrame = null; this.presentation = entering ? 1 : 0;
        this.removeTransitionOverlay(); this.controls.enabled = true;
        this.camera.up.set(0, entering ? 1 : 0, entering ? 0 : -1);
        this.controls.update(); this.applyVisibility(); this.updateGrid(); this.render();
      }
    };
    this.transitionFrame = requestAnimationFrame(tick);
  }
  private applyAppearance(appearance: CanvasAppearance) {
    this.scene.background = new THREE.Color(visualizationColor("canvas",appearance));
    const gridColors = this.grid.geometry.getAttribute("color");
    const lineCount=gridColors.count/4, centerLine=(lineCount-1)/2;
    const major=new THREE.Color(visualizationColor("grid-major",appearance)), minor=new THREE.Color(visualizationColor("grid-minor",appearance));
    for (let lineIndex=0; lineIndex<lineCount; lineIndex++) {
      const color = lineIndex===centerLine?major:minor;
      for (let vertex=0; vertex<4; vertex++) gridColors.setXYZ(lineIndex*4+vertex,color.r,color.g,color.b);
    }
    gridColors.needsUpdate = true;
    if (this.land) applyVisualizationAppearance(this.land,appearance);
    if (this.envelope) applyVisualizationAppearance(this.envelope,appearance);
    if(this.search)this.search.setAppearance(appearance);
    this.walkingRoutes.setAppearance(appearance);
    this.trafficHeatmap.setAppearance(appearance);
    if(this.planTransition?.kind==="morph")for(const room of this.planTransition.rooms){room.accent.set(visualizationColor("generation-strong",appearance));room.normal.set(visualizationColor("plan-provisional",appearance));}
    if(this.planTransition?.kind==="crossfade"&&this.planTransition.old)applyVisualizationAppearance(this.planTransition.old.root,appearance);
    if(this.planTransition?.kind==="final"&&this.planTransition.old)applyVisualizationAppearance(this.planTransition.old.root,appearance);
    if(this.planTransition?.kind==="morph")applyVisualizationAppearance(this.planTransition.next.root,appearance);
    if (this.model) applyVisualizationAppearance(this.model.root,appearance);
    this.setAnalyticalRoomStyle(this.workspace==="floor"&&!this.planTransition&&(!!this.analyticalPresentation?.walkingRoutes || !!this.analyticalPresentation?.heatmap),true);
  }
  fit() {
    this.finishTransition();
    this.controls.target.copy(this.center);
    this.camera.up.set(0, this.settings.mode === "2d" ? 0 : 1, this.settings.mode === "2d" ? -1 : 0);
    const aspect = this.width / this.height, extent = this.span * 1.3 * Math.max(1, 1 / aspect);
    if (this.camera instanceof THREE.OrthographicCamera) { this.camera.zoom = this.span * 1.6 / extent; this.camera.updateProjectionMatrix(); }
    const d = this.camera instanceof THREE.PerspectiveCamera ? extent / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) * 1.25 : this.span * 2;
    this.camera.position.copy(this.center).add(this.settings.mode === "2d" ? new THREE.Vector3(0, d, 0) : new THREE.Vector3(d * .65, d * .8, d * .65));
    this.controls.update(); this.render();
  }
  zoom(factor: number) {
    this.finishTransition();
    if (this.camera instanceof THREE.OrthographicCamera) { this.camera.zoom = THREE.MathUtils.clamp(this.camera.zoom * factor, .25, 8); this.camera.updateProjectionMatrix(); }
    else { const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(1 / factor); offset.clampLength(this.controls.minDistance, this.controls.maxDistance); this.camera.position.copy(this.controls.target).add(offset); }
    this.controls.update(); this.render();
  }
  private inspectScene(group?: string) {
    const round = (n: number) => Number.isFinite(n) ? Math.round(n * 1000) / 1000 : null;
    const vector = (v: THREE.Vector3) => v.toArray().map(round);
    const groups = { land: this.land, envelope: this.envelope, floor2d: this.model?.root, floor3d: this.model?.root, routes: this.walkingRoutes.group, heatmap: this.trafficHeatmap.group, airflow: this.ventilationAirflow.group, wind: this.ventilationWind.group, roomSelection: this.roomSelection, grid: this.grid };
    const summarize = (object: THREE.Object3D | null | undefined) => {
      if (!object) return null;
      let objects = 0, meshes = 0, visibleMeshes = 0;
      object.traverse(o => { objects++; if (o instanceof THREE.Mesh) meshes++; });
      object.traverseVisible(o => { if (o instanceof THREE.Mesh) visibleMeshes++; });
      const bounds = new THREE.Box3().setFromObject(object);
      const transition=this.planTransition, opacity=(target:THREE.Object3D|undefined|null)=>{const material=target?materialList(target)[0]:null;return material?round(material.opacity):null;};
      return { id: object.uuid, visible: object.visible, objects, meshes, visibleMeshes, position: vector(object.position), scale: vector(object.scale), bounds: bounds.isEmpty() ? null : { min: vector(bounds.min), max: vector(bounds.max) }, ...(object===this.model?.root?{visibleWallHeight:round(this.model.walls.scale.y*this.model.constructionHeight),wallContactVisible: this.model.wallContact?.visible ?? false, groundShadowVisible: this.model.groundShadow?.visible ?? false,provisionalOutlinesVisible:this.model.provisionalSymbols&&this.model.outlines.visible,transition:transition?.kind??null,transitionElapsedMs:transition?.kind==="final"?(transition.start===null?0:round(performance.now()-transition.start)):null,transitionDurationMs:transition?.kind==="final"?transition.duration:null,oldModelOpacity:transition?.kind==="final"&&transition.old?this.currentModelOpacity(transition.old):null,newModelOpacity:this.currentModelOpacity(this.model),apronOpacity:opacity(this.model.apron.children[0]),foundationOpacity:opacity(this.model.foundation.children[0])}:{}) };
    };
    if (group) {
      if (!Object.prototype.hasOwnProperty.call(groups, group)) throw new Error("Unknown scene group");
      return { group, state: summarize(groups[group as keyof typeof groups]), shadow: { visible: this.model?.floorShadow?.visible ?? false, updates: this.shadowUpdates },
        floorFinishesVisible: this.model?.floorFinishes?.visible ?? false,
        visibleTrimBatches: this.model?.details.visible ? this.model.openingTrim.children.filter(mesh => mesh.visible).length : 0 };
    }
    const { render, memory } = this.renderer.info;
    return { workspace: this.workspace, settings: { ...this.settings }, camera: { type: this.camera.type, position: vector(this.camera.position), target: vector(this.controls.target), zoom: round(this.camera.zoom), near: this.camera.near, far: this.camera.far }, viewport: { rendererId: this.rendererId, sceneId: this.scene.uuid, width: this.width, height: this.height, pixelRatio: this.renderer.getPixelRatio() }, groups: Object.fromEntries(Object.entries(groups).map(([name, object]) => [name, summarize(object)])), rendering: { calls: render.calls, triangles: render.triangles, lines: render.lines, geometries: memory.geometries, textures: memory.textures } };
  }
  dispose() {
    if (import.meta.env.DEV) { Reflect.deleteProperty(this.renderer.domElement, '__fpgInspect'); Reflect.deleteProperty(this.renderer.domElement, '__fpgCapture'); }
    this.finishTransition();this.finishPlanTransition(); this.observer.disconnect(); if (this.frame !== null) cancelAnimationFrame(this.frame);
    window.clearTimeout(this.shadowSettleTimer);
    this.renderer.domElement.removeEventListener("webglcontextrestored", this.invalidateShadow);
    this.renderer.domElement.removeEventListener("pointerdown", this.pointerDown, true);
    this.renderer.domElement.removeEventListener("pointermove", this.pointerMove, true);
    this.renderer.domElement.removeEventListener("pointerup", this.pointerUp, true);
    this.renderer.domElement.removeEventListener("pointercancel", this.pointerUp, true);
    this.renderer.domElement.removeEventListener("pointerleave", this.pointerLeave);
    window.removeEventListener("keydown", this.keyDown);
    if(this.land) disposeTree(this.land);
    if(this.envelope) disposeTree(this.envelope);
    if(this.search)this.search.dispose();this.reducedMotionQuery.removeEventListener("change",this.motionPreferenceChanged);this.walkingRoutes.dispose();this.trafficHeatmap.dispose();this.ventilationHeatmap.dispose();this.ventilationAirflow.dispose();this.ventilationWind.dispose();disposeTree(this.roomSelection);
    this.controls.removeEventListener("change", this.updateGrid); this.controls.removeEventListener("change", this.render); this.controls.dispose();
    if(this.model) disposeTree(this.model.root); disposeTree(this.grid);
    this.keyLight.dispose(); this.renderer.dispose(); this.renderer.domElement.remove();
  }
}
