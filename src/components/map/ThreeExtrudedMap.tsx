import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  ALL_MARKETS,
  MARKET_TIMING,
  VIETNAM_NUMERIC_ID,
  type MarketRecord,
  type StoryStep,
} from '../../data/viettelData';
import {
  COUNTRY_GEOMETRY_MAP,
  EAST_SEA_LABEL_XZ,
  MERGED_LAND_MULTIPOLYGON,
  VIETNAM_ARCHIPELAGOS,
  VIETNAM_HUB_XZ,
  WORLD_3D_HEIGHT,
  WORLD_3D_WIDTH,
  WORLD_COUNTRY_FEATURES_MAP,
  extractProjectedRings,
  mercatorXYToWorldXZ,
} from './worldGeometry';

export interface ThreeExtrudedMapProps {
  progress: number;
  activeStep: StoryStep;
  isFinale: boolean;
  isMobile: boolean;
  reducedMotion: boolean;
  userZoom: number;
  userPan: { x: number; y: number };
  focusIso: string | null;
  onUserPanChange: (next: { x: number; y: number }) => void;
  onUserZoomChange: (next: number) => void;
  onHoverMarket: (market: MarketRecord | null) => void;
  onClickMarket: (market: MarketRecord, screenX: number, screenY: number) => void;
  onPopoverAnchorUpdate: (anchor: { x: number; y: number }) => void;
  onWebGLUnavailable: () => void;
}

/** Exact elevation constants — soft, rounded sculptural relief */
const LAND_DEPTH = 0.42;
const LAND_BEVEL = 0.115;
const LAND_TOP_Y = LAND_DEPTH + LAND_BEVEL * 2; // 0.65

const VN_DEPTH = 0.62;
const VN_BEVEL = 0.12;
const VN_TOP_Y = VN_DEPTH + VN_BEVEL * 2; // 0.86

const MARKET_DEPTH = 0.56;
const MARKET_BEVEL = 0.11;
const MARKET_TOP_Y = MARKET_DEPTH + MARKET_BEVEL * 2; // 0.78

const TILT_RAD = THREE.MathUtils.degToRad(12.5);
const TILT_TAN = Math.tan(TILT_RAD);
const CAM_DIST = 260;

/** Pre-allocated math helpers — zero GC churn inside animation loop */
const _projVec = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();
const _tmpColor = new THREE.Color();

function signedRingArea(ring: Array<[number, number]>): number {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  }
  return area * 0.5;
}

function pointInRing(pt: [number, number], ring: Array<[number, number]>): boolean {
  const [x, y] = pt;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function simplifyRing(raw: Array<[number, number]>, minDist = 0.008): THREE.Vector2[] {
  const out: THREE.Vector2[] = [];
  for (let i = 0; i < raw.length; i++) {
    const [wx, wz] = mercatorXYToWorldXZ(raw[i][0], raw[i][1]);
    // Shape uses (wx, -wz) so rotateX(-PI/2) yields (wx, +y, +wz)
    const sx = wx;
    const sy = -wz;
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(sx - prev.x, sy - prev.y) >= minDist) {
      out.push(new THREE.Vector2(sx, sy));
    }
  }
  if (out.length > 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) < minDist) {
      out.pop();
    }
  }
  return out;
}

/** Build THREE.Shape[] from projected Mercator polygon rings with hole assignment */
function buildShapesFromRings(rings: Array<Array<[number, number]>>, minDist = 0.02): THREE.Shape[] {
  const prepared: Array<{
    pts: THREE.Vector2[];
    raw: Array<[number, number]>;
    areaAbs: number;
    bbox: [number, number, number, number];
  }> = [];

  for (const r of rings) {
    const pts = simplifyRing(r, minDist);
    if (pts.length < 3) continue;
    const rawPts: Array<[number, number]> = pts.map((p) => [p.x, p.y]);
    const areaAbs = Math.abs(signedRingArea(rawPts));
    if (areaAbs < 0.0004) continue;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    prepared.push({ pts, raw: rawPts, areaAbs, bbox: [minX, minY, maxX, maxY] });
  }

  // Sort largest area first so outer rings always precede holes
  prepared.sort((a, b) => b.areaAbs - a.areaAbs);

  const outers: Array<{ shape: THREE.Shape; raw: Array<[number, number]>; bbox: [number, number, number, number] }> = [];
  for (const item of prepared) {
    const testPt = item.raw[0];
    let assignedAsHole = false;
    for (let i = outers.length - 1; i >= 0; i--) {
      const outer = outers[i];
      if (
        testPt[0] < outer.bbox[0] ||
        testPt[0] > outer.bbox[2] ||
        testPt[1] < outer.bbox[1] ||
        testPt[1] > outer.bbox[3]
      ) {
        continue;
      }
      if (pointInRing(testPt, outer.raw)) {
        // Assign only true large interior seas (e.g. Caspian Sea) as holes
        if (item.areaAbs > 0.25) {
          const hole = new THREE.Path(item.pts);
          outer.shape.holes.push(hole);
        }
        assignedAsHole = true;
        break;
      }
    }
    if (!assignedAsHole) {
      outers.push({ shape: new THREE.Shape(item.pts), raw: item.raw, bbox: item.bbox });
    }
  }

  return outers.map((o) => o.shape);
}

/**
 * Split non-indexed ExtrudeGeometry into separate top/cap and side/bevel BufferGeometries
 * so the entire world renders cleanly in just 2 draw calls (#858585 top, #656565 sides).
 */
function splitExtrudeTopAndSides(
  shapes: THREE.Shape[],
  depth: number,
  bevelThickness: number,
  bevelSize: number,
  bevelSegments = 2,
): { topGeo: THREE.BufferGeometry; sideGeo: THREE.BufferGeometry } {
  const topParts: THREE.BufferGeometry[] = [];
  const sideParts: THREE.BufferGeometry[] = [];

  const extrudeOpts: THREE.ExtrudeGeometryOptions = {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments: 1,
    steps: 1,
  };

  for (const shape of shapes) {
    const g = new THREE.ExtrudeGeometry(shape, extrudeOpts);
    g.rotateX(-Math.PI / 2);
    g.translate(0, bevelThickness, 0);

    const pos = g.attributes.position as THREE.BufferAttribute;
    const norm = g.attributes.normal as THREE.BufferAttribute;
    const triCount = pos.count / 3;

    const topVerts: number[] = [];
    const topNorms: number[] = [];
    const sideVerts: number[] = [];
    const sideNorms: number[] = [];

    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3;
      const ny = (norm.getY(i0) + norm.getY(i0 + 1) + norm.getY(i0 + 2)) / 3;
      // Ignore bottom cap pointing downward
      if (ny < -0.7) continue;
      if (ny > 0.86) {
        for (let k = 0; k < 3; k++) {
          const idx = i0 + k;
          topVerts.push(pos.getX(idx), pos.getY(idx), pos.getZ(idx));
          topNorms.push(norm.getX(idx), norm.getY(idx), norm.getZ(idx));
        }
      } else {
        for (let k = 0; k < 3; k++) {
          const idx = i0 + k;
          sideVerts.push(pos.getX(idx), pos.getY(idx), pos.getZ(idx));
          sideNorms.push(norm.getX(idx), norm.getY(idx), norm.getZ(idx));
        }
      }
    }

    if (topVerts.length > 0) {
      const tg = new THREE.BufferGeometry();
      tg.setAttribute('position', new THREE.Float32BufferAttribute(topVerts, 3));
      tg.setAttribute('normal', new THREE.Float32BufferAttribute(topNorms, 3));
      topParts.push(tg);
    }
    if (sideVerts.length > 0) {
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.Float32BufferAttribute(sideVerts, 3));
      sg.setAttribute('normal', new THREE.Float32BufferAttribute(sideNorms, 3));
      sideParts.push(sg);
    }
    g.dispose();
  }

  const topGeo =
    topParts.length > 0 ? mergeGeometries(topParts, false)! : new THREE.BufferGeometry();
  const sideGeo =
    sideParts.length > 0 ? mergeGeometries(sideParts, false)! : new THREE.BufferGeometry();
  topParts.forEach((p) => p.dispose());
  sideParts.forEach((p) => p.dispose());

  return { topGeo, sideGeo };
}

/** Procedural soft neutral-white radial glow sprite for hub & leading arc dot */
function createGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.24, 'rgba(255, 255, 255, 0.85)');
  grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.28)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Subtle vertical offset & lateral bend for clean arc separation in 3D */
function build3DArcCurve(
  fromXZ: [number, number],
  toXZ: [number, number],
  isoAlpha2: string,
): THREE.QuadraticBezierCurve3 {
  const p0 = new THREE.Vector3(fromXZ[0], VN_TOP_Y + 0.08, fromXZ[1]);
  const p2 = new THREE.Vector3(toXZ[0], MARKET_TOP_Y + 0.08, toXZ[1]);
  const dist = Math.hypot(p2.x - p0.x, p2.z - p0.z);

  let lateralX = 0;
  let lateralZ = 0;
  let archH = THREE.MathUtils.clamp(dist * 0.24, 2.2, 22);

  if (isoAlpha2 === 'KH') {
    lateralX = -1.0;
    lateralZ = 0.5;
    archH = 1.8;
  } else if (isoAlpha2 === 'LA') {
    lateralX = -0.8;
    lateralZ = -0.4;
    archH = 1.6;
  } else if (isoAlpha2 === 'MM') {
    lateralX = -0.6;
    lateralZ = -0.8;
    archH = 2.4;
  } else if (isoAlpha2 === 'TL') {
    lateralX = 1.2;
    lateralZ = -0.5;
    archH = 3.8;
  } else if (isoAlpha2 === 'HT') {
    lateralZ = -1.8;
    archH = 13.5;
  } else if (isoAlpha2 === 'DO') {
    lateralZ = -3.8;
    archH = 16.0;
  } else if (isoAlpha2 === 'PE') {
    lateralZ = -1.4;
    archH = 14.5;
  } else if (isoAlpha2 === 'CM') {
    lateralZ = -1.6;
    archH = 10.0;
  } else if (isoAlpha2 === 'BI') {
    lateralZ = -1.0;
    archH = 8.2;
  } else if (isoAlpha2 === 'TZ') {
    lateralZ = 1.6;
    archH = 7.8;
  } else if (isoAlpha2 === 'MZ') {
    lateralZ = 2.8;
    archH = 9.0;
  }

  const p1 = new THREE.Vector3(
    (p0.x + p2.x) * 0.5 + lateralX,
    Math.max(p0.y, p2.y) + archH,
    (p0.z + p2.z) * 0.5 + lateralZ,
  );
  return new THREE.QuadraticBezierCurve3(p0, p1, p2);
}

const LABEL_SCREEN_OFFSETS: Record<string, { dx: number; dy: number; align: 'left' | 'right' | 'center' }> = {
  KH: { dx: -10, dy: 18, align: 'right' },
  LA: { dx: -10, dy: -22, align: 'right' },
  MM: { dx: -10, dy: -12, align: 'right' },
  TL: { dx: 10, dy: 10, align: 'left' },
  HT: { dx: -10, dy: -10, align: 'right' },
  DO: { dx: 10, dy: -10, align: 'left' },
  PE: { dx: -10, dy: 4, align: 'right' },
  CM: { dx: -10, dy: 2, align: 'right' },
  BI: { dx: -10, dy: -4, align: 'right' },
  TZ: { dx: 11, dy: 6, align: 'left' },
  MZ: { dx: 10, dy: 14, align: 'left' },
};

/** Extract tight world XZ bounds (min/max corners) from GeoJSON projected Mercator rings */
function getFeatureBoundsPts(rings: Array<Array<[number, number]>>): Array<[number, number]> {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const r of rings) {
    for (const xy of r) {
      const [wx, wz] = mercatorXYToWorldXZ(xy[0], xy[1]);
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wz < minZ) minZ = wz;
      if (wz > maxZ) maxZ = wz;
    }
  }
  if (!Number.isFinite(minX)) return [];
  return [
    [minX, minZ],
    [maxX, minZ],
    [minX, maxZ],
    [maxX, maxZ],
  ];
}

/** Sample 3D Bezier arc into screen-apparent XZ coordinates compensating for 12.5° tilt */
function sampleArcApparentPts(curve: THREE.QuadraticBezierCurve3, steps = 8): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const v = new THREE.Vector3();
  for (let i = 0; i <= steps; i++) {
    curve.getPointAt(i / steps, v);
    pts.push([v.x, v.z - (v.y - LAND_TOP_Y) * TILT_TAN]);
  }
  return pts;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function ThreeExtrudedMap(props: ThreeExtrudedMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const labelLayerRef = useRef<HTMLDivElement>(null);
  const leaderSvgRef = useRef<SVGSVGElement>(null);

  // Store live React props in refs so WebGL scene never tears down on UI updates
  const propsRef = useRef(props);
  propsRef.current = props;

  // Imperative label element refs (zero React re-renders during 60fps animation!)
  const vnLabelRef = useRef<HTMLDivElement>(null);
  const eastSeaLabelRef = useRef<HTMLDivElement>(null);
  const hsLabelRef = useRef<HTMLDivElement>(null);
  const tsLabelRef = useRef<HTMLDivElement>(null);
  const hsLeaderRef = useRef<SVGLineElement>(null);
  const tsLeaderRef = useRef<SVGLineElement>(null);
  const marketLabelRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    const host = canvasHostRef.current;
    const outer = containerRef.current;
    if (!host || !outer) return;

    // Quick capability check before creating renderer
    const probeCanvas = document.createElement('canvas');
    const probeGl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!probeGl) {
      propsRef.current.onWebGLUnavailable();
      return;
    }
    probeGl.getExtension('WEBGL_lose_context')?.loseContext();

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      propsRef.current.onWebGLUnavailable();
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0xb5b5b5, 1);

    const domCanvas = renderer.domElement;
    domCanvas.style.display = 'block';
    domCanvas.style.width = '100%';
    domCanvas.style.height = '100%';
    domCanvas.style.touchAction = 'pan-y';
    host.appendChild(domCanvas);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xb5b5b5);

    // Subtle matte studio environment map (kept restrained so clay look stays non-plastic)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.16;
    pmremGenerator.dispose();

    // Balanced oblique upper-left soft studio lighting (silky shadows, gentle bevel rolloff)
    const hemiLight = new THREE.HemisphereLight(0xf8f9fa, 0x767676, 0.86);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.18);
    keyLight.position.set(-75, 118, -52);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 20;
    keyLight.shadow.camera.far = 360;
    keyLight.shadow.radius = 6.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.045;
    scene.add(keyLight);
    scene.add(keyLight.target);

    // Gentle opposite fill so south-east curved bevels read soft and sculpted
    const rimLight = new THREE.DirectionalLight(0xe4e7ea, 0.36);
    rimLight.position.set(85, 65, 95);
    scene.add(rimLight);

    // Orthographic camera (zero perspective distortion, subtle ~12.5° tilt from top-down!)
    const initW = Math.max(1, outer.clientWidth);
    const initH = Math.max(1, outer.clientHeight);
    const initAspect = initW / initH;
    const camera = new THREE.OrthographicCamera(-60 * initAspect, 60 * initAspect, 60, -60, 1, 900);
    renderer.setSize(initW, initH, false);

    // Track disposable resources cleanly
    const disposables: Array<{ dispose: () => void }> = [envTex];
    const track = <T extends { dispose: () => void }>(res: T): T => {
      disposables.push(res);
      return res;
    };

    // --- 1. Matte Ocean Base Plane (#B5B5B5) ---
    const oceanGeo = track(new THREE.PlaneGeometry(WORLD_3D_WIDTH * 3.5, WORLD_3D_HEIGHT * 3.5));
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xb5b5b5,
        roughness: 0.96,
        metalness: 0.0,
      }),
    );
    const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
    oceanMesh.receiveShadow = true;
    oceanMesh.position.y = 0;
    scene.add(oceanMesh);

    // --- 2. Unified Seamless Extruded Continents (soft rounded matte clay bevel) ---
    const landRings = extractProjectedRings(MERGED_LAND_MULTIPOLYGON);
    const landShapes = buildShapesFromRings(landRings, 0.048);
    const landSplit = splitExtrudeTopAndSides(
      landShapes,
      LAND_DEPTH,
      LAND_BEVEL,
      LAND_BEVEL * 0.88,
      2,
    );
    track(landSplit.topGeo);
    track(landSplit.sideGeo);

    const landTopMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x878787,
        roughness: 0.96,
        metalness: 0.0,
      }),
    );
    const landSideMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x707070,
        roughness: 0.96,
        metalness: 0.0,
      }),
    );

    const landTopMesh = new THREE.Mesh(landSplit.topGeo, landTopMat);
    landTopMesh.receiveShadow = true;
    landTopMesh.castShadow = false;
    scene.add(landTopMesh);

    const landSideMesh = new THREE.Mesh(landSplit.sideGeo, landSideMat);
    landSideMesh.castShadow = !isSoftwareGl;
    landSideMesh.receiveShadow = true;
    scene.add(landSideMesh);

    // Whisper-soft coastline catchlight so bevel reads rounded rather than sharp
    const landEdgeGeo = track(new THREE.EdgesGeometry(landSplit.topGeo, 32));
    const landEdgeMat = track(
      new THREE.LineBasicMaterial({
        color: 0xd0d0d0,
        transparent: true,
        opacity: 0.22,
      }),
    );
    const landEdgeLines = new THREE.LineSegments(landEdgeGeo, landEdgeMat);
    landEdgeLines.position.y = 0.02;
    scene.add(landEdgeLines);

    // --- 3. Hero Extruded Vietnam (#EE0033 matte top, soft curved bevel, always proud) ---
    const vnFeature = WORLD_COUNTRY_FEATURES_MAP[VIETNAM_NUMERIC_ID];
    const vnBoundsPts: Array<[number, number]> = [VIETNAM_HUB_XZ];
    const vnMatTop = track(
      new THREE.MeshStandardMaterial({
        color: 0xee0033,
        emissive: 0x45000f,
        emissiveIntensity: 0.14,
        roughness: 0.85,
        metalness: 0.0,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    const vnMatSide = track(
      new THREE.MeshStandardMaterial({
        color: 0xa60024,
        roughness: 0.92,
        metalness: 0.0,
      }),
    );

    if (vnFeature) {
      const vnRings = extractProjectedRings(vnFeature);
      vnBoundsPts.push(...getFeatureBoundsPts(vnRings));
      const vnShapes = buildShapesFromRings(vnRings, 0.012);
      const vnSplit = splitExtrudeTopAndSides(
        vnShapes,
        VN_DEPTH,
        VN_BEVEL,
        VN_BEVEL * 0.78,
        3,
      );
      track(vnSplit.topGeo);
      track(vnSplit.sideGeo);

      const vnTopMesh = new THREE.Mesh(vnSplit.topGeo, vnMatTop);
      vnTopMesh.receiveShadow = true;
      vnTopMesh.castShadow = !isSoftwareGl;
      scene.add(vnTopMesh);

      const vnSideMesh = new THREE.Mesh(vnSplit.sideGeo, vnMatSide);
      vnSideMesh.castShadow = !isSoftwareGl;
      vnSideMesh.receiveShadow = true;
      scene.add(vnSideMesh);

      const vnEdgeGeo = track(new THREE.EdgesGeometry(vnSplit.topGeo, 34));
      const vnEdgeMat = track(
        new THREE.LineBasicMaterial({
          color: 0xff8098,
          transparent: true,
          opacity: 0.24,
        }),
      );
      const vnEdge = new THREE.LineSegments(vnEdgeGeo, vnEdgeMat);
      vnEdge.position.y = 0.025;
      scene.add(vnEdge);
    }

    // --- 4. Dedicated Separate Hoàng Sa & Trường Sa Archipelago Layer (NEVER simplified!) ---
    const islandTopMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xee0033,
        emissive: 0x5c0014,
        emissiveIntensity: 0.22,
        roughness: 0.78,
        metalness: 0.0,
      }),
    );
    const islandSideMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x9e0022,
        roughness: 0.88,
        metalness: 0.0,
      }),
    );
    const islandMeshes: Array<{ mesh: THREE.Mesh; baseRadius: number }> = [];
    const baseIslandGeo = track(new THREE.CylinderGeometry(0.92, 1.12, 0.34, 16));
    const archipelagoGroup = new THREE.Group();
    archipelagoGroup.name = 'vietnam-archipelagos';

    for (const grp of VIETNAM_ARCHIPELAGOS) {
      for (const isl of grp.islands) {
        const mesh = new THREE.Mesh(baseIslandGeo, [islandSideMat, islandTopMat, islandSideMat]);
        const r = Math.max(0.11, isl.radius * 0.145);
        mesh.scale.set(r, 1, r);
        mesh.position.set(isl.xz[0], 0.17, isl.xz[1]);
        mesh.castShadow = !isSoftwareGl;
        mesh.receiveShadow = true;
        archipelagoGroup.add(mesh);
        islandMeshes.push({ mesh, baseRadius: r });
      }
    }
    scene.add(archipelagoGroup);

    // --- 5. Target Markets (11 verified markets — hidden until activated so zero internal borders) ---
    interface MarketMeshEntry {
      market: MarketRecord;
      group: THREE.Group;
      topMat: THREE.MeshStandardMaterial;
      sideMat: THREE.MeshStandardMaterial;
      hitMesh: THREE.Mesh;
      edgeMat: THREE.LineBasicMaterial | null;
      topY: number;
      currentScaleY: number;
    }

    const marketEntries: MarketMeshEntry[] = [];
    const marketBoundsMap: Record<string, Array<[number, number]>> = {};
    const pickableMeshes: THREE.Object3D[] = [];

    for (const market of ALL_MARKETS) {
      const f = WORLD_COUNTRY_FEATURES_MAP[market.iso_numeric];
      if (!f) continue;

      const isPreLaunch = market.current_status_code === 'LICENSED_PRE_LAUNCH';

      // Destination markets use Viettel Brand Orange (#F36F21); pre-launch uses soft orange tint (#FAD6BE)
      const baseTopColor = isPreLaunch ? 0xfad6be : 0xf36f21;
      const baseSideColor = isPreLaunch ? 0xd47d44 : 0xb84d10;

      const topMat = track(
        new THREE.MeshStandardMaterial({
          color: baseTopColor,
          emissive: isPreLaunch ? 0x3b1f0c : 0x3a1804,
          emissiveIntensity: 0.12,
          roughness: isPreLaunch ? 0.9 : 0.86,
          metalness: 0.0,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
      );
      const sideMat = track(
        new THREE.MeshStandardMaterial({
          color: baseSideColor,
          roughness: 0.93,
          metalness: 0.0,
        }),
      );

      const mRings = extractProjectedRings(f);
      marketBoundsMap[market.iso_alpha2] = getFeatureBoundsPts(mRings);
      const mShapes = buildShapesFromRings(mRings, 0.015);
      const mSplit = splitExtrudeTopAndSides(
        mShapes,
        MARKET_DEPTH,
        MARKET_BEVEL,
        MARKET_BEVEL * 0.76,
        3,
      );
      track(mSplit.topGeo);
      track(mSplit.sideGeo);

      const grp = new THREE.Group();
      grp.visible = false;
      grp.scale.set(1, 0.01, 1);

      const topMesh = new THREE.Mesh(mSplit.topGeo, topMat);
      topMesh.receiveShadow = true;
      topMesh.castShadow = !isSoftwareGl;
      topMesh.userData.market = market;
      grp.add(topMesh);

      const sideMesh = new THREE.Mesh(mSplit.sideGeo, sideMat);
      sideMesh.castShadow = !isSoftwareGl;
      sideMesh.receiveShadow = true;
      sideMesh.userData.market = market;
      grp.add(sideMesh);

      let edgeMat: THREE.LineBasicMaterial | null = null;
      if (isPreLaunch) {
        const edgeGeo = track(new THREE.EdgesGeometry(mSplit.topGeo, 28));
        edgeMat = track(
          new THREE.LineBasicMaterial({
            color: 0xf36f21,
            transparent: true,
            opacity: 0.85,
          }),
        );
        const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
        edgeLines.position.y = 0.03;
        grp.add(edgeLines);
      }

      // Generous invisible raycast proxy cylinder for tiny markets (TL, BI, HT, DO)
      const geomInfo = COUNTRY_GEOMETRY_MAP[market.iso_numeric];
      const hitGeo = track(new THREE.CylinderGeometry(1.6, 1.6, 1.8, 12));
      const hitMat = track(new THREE.MeshBasicMaterial({ visible: false }));
      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      if (geomInfo) {
        hitMesh.position.set(geomInfo.centroidXZ[0], MARKET_TOP_Y * 0.6, geomInfo.centroidXZ[1]);
      }
      hitMesh.userData.market = market;
      grp.add(hitMesh);

      pickableMeshes.push(topMesh, hitMesh);
      scene.add(grp);

      marketEntries.push({
        market,
        group: grp,
        topMat,
        sideMat,
        hitMesh,
        edgeMat,
        topY: MARKET_TOP_Y,
        currentScaleY: 0.01,
      });
    }

    // --- 6. Luminous Origin Hub at Hanoi + Concentric Ripple Rings ---
    const glowTex = track(createGlowSpriteTexture());
    const hubGroup = new THREE.Group();
    hubGroup.position.set(VIETNAM_HUB_XZ[0], VN_TOP_Y + 0.08, VIETNAM_HUB_XZ[1]);

    const hubCoreGeo = track(new THREE.SphereGeometry(0.32, 16, 16));
    const hubCoreMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const hubCore = new THREE.Mesh(hubCoreGeo, hubCoreMat);
    hubGroup.add(hubCore);

    const hubHaloMat = track(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xee0033,
        transparent: true,
        depthWrite: false,
        opacity: 0.72,
      }),
    );
    const hubHalo = new THREE.Sprite(hubHaloMat);
    hubHalo.scale.set(2.1, 2.1, 1);
    hubGroup.add(hubHalo);

    const rippleRingGeo = track(new THREE.RingGeometry(0.92, 1.0, 64));
    rippleRingGeo.rotateX(-Math.PI / 2);

    const originRipples: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number }> = [];
    for (let i = 0; i < 2; i++) {
      const rMat = track(
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.65,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      const rMesh = new THREE.Mesh(rippleRingGeo, rMat);
      rMesh.position.y = 0.02;
      hubGroup.add(rMesh);
      originRipples.push({ mesh: rMesh, mat: rMat, phase: i * 0.5 });
    }
    scene.add(hubGroup);

    // --- 7. Slender Crisp 3D Arc Curves (no bulky halo) + Leading Signal Dot + 3-Ring Telecom Waves ---
    interface RippleRingItem {
      mesh: THREE.Mesh;
      mat: THREE.MeshBasicMaterial;
      phase: number;
    }

    interface ArcEntry {
      market: MarketRecord;
      curve: THREE.QuadraticBezierCurve3;
      tubeMesh: THREE.Mesh;
      tubeGeo: THREE.TubeGeometry;
      tubeMat: THREE.MeshBasicMaterial;
      totalIndices: number;
      orb: THREE.Sprite;
      orbMat: THREE.SpriteMaterial;
      pinCore: THREE.Mesh;
      pinCoreMat: THREE.MeshBasicMaterial;
      ripples: RippleRingItem[];
      targetXZ: [number, number];
      phaseOffset: number;
      stepStart: number;
      stepEnd: number;
    }

    const arcEntries: ArcEntry[] = [];
    const pinGeo = track(new THREE.SphereGeometry(0.2, 12, 12));
    const tubularSegments = 72;
    const radialSegments = 6;

    ALL_MARKETS.forEach((market, idx) => {
      const geom = COUNTRY_GEOMETRY_MAP[market.iso_numeric];
      if (!geom) return;
      const isPreLaunch = market.current_status_code === 'LICENSED_PRE_LAUNCH';
      const timing = MARKET_TIMING[market.iso_alpha2] || { start: 0.835, end: 0.915 };
      const curve = build3DArcCurve(VIETNAM_HUB_XZ, geom.centroidXZ, market.iso_alpha2);

      // Balanced crisp slender tube: clearly legible (unlike faint 1px WebGL line) yet refined with zero halo
      const distXZ = Math.hypot(
        geom.centroidXZ[0] - VIETNAM_HUB_XZ[0],
        geom.centroidXZ[1] - VIETNAM_HUB_XZ[1],
      );
      const tubeRadius = THREE.MathUtils.clamp(0.068 + distXZ * 0.0007, 0.072, 0.138);
      const tubeGeo = track(
        new THREE.TubeGeometry(curve, tubularSegments, tubeRadius, radialSegments, false),
      );
      const totalIndices = tubeGeo.index ? tubeGeo.index.count : 0;

      const tubeMat = track(
        new THREE.MeshBasicMaterial({
          color: isPreLaunch ? 0xe08952 : 0xf36f21,
          transparent: true,
          opacity: 0.95,
          depthWrite: false,
        }),
      );

      const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
      tubeMesh.renderOrder = 3;
      tubeGeo.setDrawRange(0, 0);
      scene.add(tubeMesh);

      // Crisp small leading dot only while arc is traveling
      const orbMat = track(
        new THREE.SpriteMaterial({
          map: glowTex,
          color: isPreLaunch ? 0xfad6be : 0xf36f21,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      const orb = new THREE.Sprite(orbMat);
      orb.renderOrder = 5;
      scene.add(orb);

      const pinCoreMat = track(
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0,
        }),
      );
      const pinCore = new THREE.Mesh(pinGeo, pinCoreMat);
      pinCore.position.set(geom.centroidXZ[0], MARKET_TOP_Y + 0.1, geom.centroidXZ[1]);
      pinCore.renderOrder = 4;
      scene.add(pinCore);

      // 3 staggered concentric telecom wave rings radiating outward from country centroid
      const ripples: RippleRingItem[] = [];
      for (let rIdx = 0; rIdx < 3; rIdx++) {
        const rippleMat = track(
          new THREE.MeshBasicMaterial({
            color: rIdx === 0 ? 0xffffff : 0xf36f21,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        );
        const rippleMesh = new THREE.Mesh(rippleRingGeo, rippleMat);
        rippleMesh.position.set(geom.centroidXZ[0], MARKET_TOP_Y + 0.12, geom.centroidXZ[1]);
        rippleMesh.renderOrder = 4;
        scene.add(rippleMesh);
        ripples.push({ mesh: rippleMesh, mat: rippleMat, phase: rIdx / 3 });
      }

      arcEntries.push({
        market,
        curve,
        tubeMesh,
        tubeGeo,
        tubeMat,
        totalIndices,
        orb,
        orbMat,
        pinCore,
        pinCoreMat,
        ripples,
        targetXZ: geom.centroidXZ,
        phaseOffset: idx * 0.17,
        stepStart: timing.start,
        stepEnd: timing.end,
      });
    });

    // Precompute apparent arc sample points per market for exact tight framing
    const arcApparentMap: Record<string, Array<[number, number]>> = {};
    for (const arc of arcEntries) {
      arcApparentMap[arc.market.iso_alpha2] = sampleArcApparentPts(arc.curve, 8);
    }

    /** Compute exact orthographic center + halfH framing BOTH Vietnam and destination (+ full arc) with minimal excess map */
    function computeDesiredFrame(
      step: StoryStep,
      aspect: number,
      isMobile: boolean,
    ): { x: number; z: number; halfH: number } {
      const fitPts = (
        pts: Array<[number, number]>,
        padXFrac: number,
        padXMin: number,
        padTopFrac: number,
        padTopMin: number,
        padBotFrac: number,
        padBotMin: number,
        minHalfH: number,
      ) => {
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (const [x, z] of pts) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (z < minZ) minZ = z;
          if (z > maxZ) maxZ = z;
        }
        const spanX = Math.max(2, maxX - minX);
        const spanZ = Math.max(2, maxZ - minZ);
        const padX = Math.max(spanX * padXFrac, padXMin);
        const padTop = Math.max(spanZ * padTopFrac, padTopMin);
        const padBot = Math.max(spanZ * padBotFrac, padBotMin);
        const boxW = spanX + padX * 2;
        const boxH = spanZ + padTop + padBot;
        const halfH = Math.max(minHalfH, boxH * 0.5, (boxW * 0.5) / aspect);
        return {
          x: (minX + maxX) * 0.5,
          z: (minZ - padTop + maxZ + padBot) * 0.5,
          halfH,
        };
      };

      if (step.phase === 'intro') {
        const pts: Array<[number, number]> = [
          ...vnBoundsPts,
          VIETNAM_ARCHIPELAGOS[0].centerXZ,
          VIETNAM_ARCHIPELAGOS[1].centerXZ,
        ];
        return fitPts(pts, 0.24, 3.0, 0.22, 1.8, 0.22, 1.8, isMobile ? 7.6 : 7.4);
      }

      if (step.phase === 'finale') {
        const pts: Array<[number, number]> = [
          ...vnBoundsPts,
          VIETNAM_ARCHIPELAGOS[0].centerXZ,
          VIETNAM_ARCHIPELAGOS[1].centerXZ,
        ];
        for (const m of ALL_MARKETS) {
          const b = marketBoundsMap[m.iso_alpha2];
          if (b) pts.push(...b);
          const a = arcApparentMap[m.iso_alpha2];
          if (a) pts.push(...a);
        }
        return fitPts(pts, 0.045, 3.2, 0.1, 2.2, 0.11, 2.4, 12);
      }

      // Market or pre-launch chapter: frame BOTH Vietnam AND target AND entire arc tightly
      const iso = step.market?.iso_alpha2;
      const pts: Array<[number, number]> = [...vnBoundsPts];
      if (iso) {
        const mBounds = marketBoundsMap[iso];
        if (mBounds) pts.push(...mBounds);
        const geom = step.market ? COUNTRY_GEOMETRY_MAP[step.market.iso_numeric] : null;
        if (geom) pts.push(geom.centroidXZ);
        const aPts = arcApparentMap[iso];
        if (aPts) pts.push(...aPts);
        if (iso === 'KH' || iso === 'LA' || iso === 'MM' || iso === 'TL') {
          pts.push(VIETNAM_ARCHIPELAGOS[0].centerXZ, VIETNAM_ARCHIPELAGOS[1].centerXZ);
        }
      }
      return fitPts(pts, 0.085, 3.4, 0.12, 2.2, 0.12, 2.4, isMobile ? 7.4 : 7.2);
    }

    // --- Camera state with smooth exponential damping ---
    const initFrame = computeDesiredFrame(
      propsRef.current.activeStep,
      initAspect,
      propsRef.current.isMobile,
    );
    let camTargetX = initFrame.x;
    let camTargetZ = initFrame.z;
    let camHalfH = initFrame.halfH;

    // --- Resize Observer (handles desktop 16:9, mobile 9:16, Shorthand iframe resizes) ---
    let viewW = initW;
    let viewH = initH;
    const resizeObserver = new ResizeObserver(() => {
      const w = Math.max(1, outer.clientWidth);
      const h = Math.max(1, outer.clientHeight);
      if (w === viewW && h === viewH) return;
      viewW = w;
      viewH = h;
      renderer.setSize(w, h, false);
    });
    resizeObserver.observe(outer);

    // Pre-warm shaders once on GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // --- Raycasting for hover/tap on Vietnam + activated markets ---
    const raycaster = new THREE.Raycaster();
    const pointerNDC = new THREE.Vector2();
    let dragActive = false;
    let dragMoved = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragStartPanX = 0;
    let dragStartPanY = 0;

    function updateNDC(e: PointerEvent) {
      const rect = domCanvas.getBoundingClientRect();
      pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    }

    function pickMarket(e: PointerEvent): MarketRecord | null {
      updateNDC(e);
      raycaster.setFromCamera(pointerNDC, camera);
      const visiblePickables = pickableMeshes.filter((m) => m.parent?.visible);
      const hits = raycaster.intersectObjects(visiblePickables, false);
      if (hits.length === 0) return null;
      return (hits[0].object.userData?.market as MarketRecord) || null;
    }

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || propsRef.current.isMobile) return;
      dragActive = true;
      dragMoved = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragStartPanX = propsRef.current.userPan.x;
      dragStartPanY = propsRef.current.userPan.y;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (dragActive) {
        const dx = e.clientX - dragStartX;
        const dy = e.clientY - dragStartY;
        if (!dragMoved && Math.hypot(dx, dy) > 5) {
          dragMoved = true;
          domCanvas.style.cursor = 'grabbing';
          domCanvas.setPointerCapture(e.pointerId);
        }
        if (dragMoved) {
          const halfH = (camera.top - camera.bottom) * 0.5;
          const worldPerPx = (halfH * 2) / Math.max(1, viewH);
          const nextPan = {
            x: THREE.MathUtils.clamp(dragStartPanX - dx * worldPerPx, -WORLD_3D_WIDTH * 0.7, WORLD_3D_WIDTH * 0.7),
            y: THREE.MathUtils.clamp(dragStartPanY - dy * worldPerPx, -WORLD_3D_HEIGHT * 0.7, WORLD_3D_HEIGHT * 0.7),
          };
          propsRef.current.onUserPanChange(nextPan);
          return;
        }
      }
      if (!propsRef.current.isMobile) {
        const hit = pickMarket(e);
        domCanvas.style.cursor = hit ? 'pointer' : 'grab';
        propsRef.current.onHoverMarket(hit);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const wasMoved = dragMoved;
      if (dragActive && wasMoved && domCanvas.hasPointerCapture(e.pointerId)) {
        domCanvas.releasePointerCapture(e.pointerId);
      }
      dragActive = false;
      dragMoved = false;
      domCanvas.style.cursor = 'grab';
      if (wasMoved) return;
      const hit = pickMarket(e);
      if (hit) {
        propsRef.current.onClickMarket(hit, e.clientX, e.clientY);
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const next = THREE.MathUtils.clamp(
        Number((propsRef.current.userZoom * factor).toFixed(3)),
        0.85,
        3.2,
      );
      propsRef.current.onUserZoomChange(next);
    };

    domCanvas.style.cursor = propsRef.current.isMobile ? 'default' : 'grab';
    domCanvas.addEventListener('pointerdown', onPointerDown);
    domCanvas.addEventListener('pointermove', onPointerMove);
    domCanvas.addEventListener('pointerup', onPointerUp);
    domCanvas.addEventListener('pointercancel', onPointerUp);
    domCanvas.addEventListener('wheel', onWheel, { passive: false });

    // --- Helper: project 3D point to container pixel coords ---
    function projectToScreen(wx: number, wy: number, wz: number): { x: number; y: number; inBounds: boolean } {
      _projVec.set(wx, wy, wz).project(camera);
      const sx = (_projVec.x * 0.5 + 0.5) * viewW;
      const sy = (-_projVec.y * 0.5 + 0.5) * viewH;
      const inBounds = sx > -120 && sx < viewW + 120 && sy > -60 && sy < viewH + 60;
      return { x: sx, y: sy, inBounds };
    }

    // --- Main animation loop with software-WebGL pacing ---
    let frameId = 0;
    let disposed = false;
    let lastNow = performance.now();
    let elapsedPhase = 0;
    let lastAnchorX = -9999;
    let lastAnchorY = -9999;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync && gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick(now: number) {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) * 0.001));
      lastNow = now;

      const p = propsRef.current;
      if (!p.reducedMotion) {
        elapsedPhase = (elapsedPhase + dt * 0.34) % 1000;
      }

      // Compute exact dynamic bounding-box framing preserving 1:1 aspect ratio
      const aspect = Math.max(0.3, viewW / Math.max(1, viewH));
      const frame = computeDesiredFrame(p.activeStep, aspect, p.isMobile);
      const desiredHalfH = THREE.MathUtils.clamp(
        frame.halfH / Math.max(0.65, p.userZoom),
        4.0,
        WORLD_3D_HEIGHT * 0.72,
      );

      const dampLambda = isSoftwareGl ? 30 : 6.2;
      camTargetX = THREE.MathUtils.damp(camTargetX, frame.x + p.userPan.x, dampLambda, dt);
      camTargetZ = THREE.MathUtils.damp(camTargetZ, frame.z + p.userPan.y, dampLambda, dt);
      camHalfH = THREE.MathUtils.damp(camHalfH, desiredHalfH, dampLambda, dt);

      const halfH = camHalfH;
      const halfW = halfH * aspect;

      camera.left = -halfW;
      camera.right = halfW;
      camera.top = halfH;
      camera.bottom = -halfH;
      camera.position.set(
        camTargetX,
        0.7 + CAM_DIST * Math.cos(TILT_RAD),
        camTargetZ + CAM_DIST * Math.sin(TILT_RAD),
      );
      camera.lookAt(camTargetX, 0.7, camTargetZ);
      camera.updateProjectionMatrix();

      // Keep soft directional shadow frustum tight around active view for crisp bevel shadows
      if (!isSoftwareGl) {
        const sSpan = THREE.MathUtils.clamp(Math.max(halfW, halfH) * 1.35, 18, 130);
        keyLight.position.set(camTargetX - 68, 118, camTargetZ - 48);
        keyLight.target.position.set(camTargetX, 0.6, camTargetZ);
        keyLight.shadow.camera.left = -sSpan;
        keyLight.shadow.camera.right = sSpan;
        keyLight.shadow.camera.top = sSpan;
        keyLight.shadow.camera.bottom = -sSpan;
        keyLight.shadow.camera.updateProjectionMatrix();
      }

      // Scale visual elements relative to camera zoom so markers/arcs/ripples stay refined & slender
      const visualScale = THREE.MathUtils.clamp(halfH / 22, 0.42, 3.0);

      // Update origin Vietnam hub pulse
      hubCore.scale.setScalar(visualScale * 0.92);
      hubHalo.scale.set(visualScale * 4.4, visualScale * 4.4, 1);
      for (const rp of originRipples) {
        const t = p.reducedMotion ? 0.45 : (elapsedPhase * 0.85 + rp.phase) % 1;
        const s = visualScale * (0.45 + t * 2.55);
        rp.mesh.scale.set(s, 1, s);
        rp.mat.opacity = p.reducedMotion ? 0.35 : (1 - t) * 0.62;
      }

      // Keep Hoàng Sa & Trường Sa red islands unmistakably legible at ALL zoom levels
      const islandMinBoost = THREE.MathUtils.clamp(halfH / 24, 1.0, 2.35);
      for (const item of islandMeshes) {
        const rr = item.baseRadius * islandMinBoost;
        item.mesh.scale.set(rr, 1, rr);
      }

      // Update activated target markets (smooth vertical elevation rise / retract on reverse scroll!)
      for (const entry of marketEntries) {
        const timing = MARKET_TIMING[entry.market.iso_alpha2] || { start: 0.85, end: 0.92 };
        const activationPoint = timing.start + (timing.end - timing.start) * 0.58;
        const isActivated = p.progress >= activationPoint || p.isFinale;
        const isFocused = p.focusIso === entry.market.iso_alpha2;
        const isCurrent = p.activeStep.market?.iso_alpha2 === entry.market.iso_alpha2 && !p.isFinale;
        const isPreLaunch = entry.market.current_status_code === 'LICENSED_PRE_LAUNCH';

        const targetSY = isActivated ? 1.0 : 0.01;
        entry.currentScaleY = THREE.MathUtils.damp(entry.currentScaleY, targetSY, isSoftwareGl ? 30 : 9, dt);
        if (entry.currentScaleY < 0.04) {
          entry.group.visible = false;
        } else {
          entry.group.visible = true;
          entry.group.scale.set(1, entry.currentScaleY, 1);
        }

        // Viettel brand orange highlight shift on focus/current
        if (isPreLaunch) {
          _tmpColor.setHex(isFocused || isCurrent ? 0xfde4d2 : 0xfad6be);
        } else {
          _tmpColor.setHex(isFocused || isCurrent ? 0xff863a : 0xf36f21);
        }
        entry.topMat.color.lerp(_tmpColor, 0.22);
      }

      // Update slender hairline 3D arcs, leading signal dot & expanding 3-ring telecom waves
      for (const arc of arcEntries) {
        const drawSpan = Math.max(0.001, (arc.stepEnd - arc.stepStart) * 0.65);
        const drawT = clamp01((p.progress - arc.stepStart) / drawSpan);
        const isVisible = drawT > 0.008;
        const isCurrent = p.activeStep.market?.iso_alpha2 === arc.market.iso_alpha2 && !p.isFinale;
        const isFocused = p.focusIso === arc.market.iso_alpha2;
        const isDimmed = p.focusIso !== null && !isFocused;

        if (!isVisible) {
          arc.tubeMesh.visible = false;
          arc.orbMat.opacity = 0;
          arc.pinCoreMat.opacity = 0;
          for (const rp of arc.ripples) rp.mat.opacity = 0;
          continue;
        }

        const easedT = easeInOutCubic(drawT);
        const segCount = Math.max(1, Math.round(easedT * tubularSegments));
        const idxPerSeg = Math.floor(arc.totalIndices / tubularSegments);
        const drawCount = Math.min(arc.totalIndices, segCount * idxPerSeg);
        arc.tubeMesh.visible = true;
        arc.tubeGeo.setDrawRange(0, drawCount);

        const baseOpacity = isDimmed
          ? 0.14
          : isFocused || isCurrent
            ? 0.98
            : p.isFinale
              ? 0.68
              : 0.48;

        arc.tubeMat.opacity = baseOpacity;
        arc.tubeMat.color.setHex(
          isFocused || isCurrent
            ? 0xff7b29
            : arc.market.current_status_code === 'LICENSED_PRE_LAUNCH'
              ? 0xe08952
              : 0xf36f21,
        );

        // Subtle traveling leading dot while line is drawing (fades out once arrived so map stays crisp)
        if (drawT < 0.98) {
          arc.curve.getPointAt(easedT, _tmpVec);
          arc.orb.position.copy(_tmpVec);
          const orbSize = visualScale * (isFocused || isCurrent ? 1.55 : 0.95);
          arc.orb.scale.set(orbSize, orbSize, 1);
          arc.orbMat.opacity = isDimmed ? 0.1 : 0.92;
        } else {
          arc.orbMat.opacity = 0;
        }

        // Destination center dot + 3 concentric expanding telecom wave rings
        const arrived = drawT >= 0.72 || p.isFinale;
        arc.pinCore.scale.setScalar(visualScale * (isFocused || isCurrent ? 1.05 : 0.72));
        arc.pinCoreMat.opacity = arrived ? (isDimmed ? 0.25 : 0.95) : 0;

        for (let rIdx = 0; rIdx < arc.ripples.length; rIdx++) {
          const rp = arc.ripples[rIdx];
          if (arrived && (isCurrent || isFocused)) {
            const rt = p.reducedMotion ? (0.28 + rIdx * 0.26) % 1 : (elapsedPhase * 0.85 + rp.phase) % 1;
            const rs = visualScale * (0.35 + rt * 3.85);
            rp.mesh.scale.set(rs, 1, rs);
            rp.mat.opacity = p.reducedMotion ? (1 - rt) * 0.55 : Math.pow(1 - rt, 1.35) * 0.86;
          } else if (arrived && p.isFinale && rIdx < 2) {
            const rt = p.reducedMotion
              ? 0.35 + rIdx * 0.3
              : (elapsedPhase * 0.65 + arc.phaseOffset + rp.phase) % 1;
            const rs = visualScale * (0.35 + rt * 1.9);
            rp.mesh.scale.set(rs, 1, rs);
            rp.mat.opacity = isDimmed ? 0.05 : Math.pow(1 - rt, 1.5) * 0.38;
          } else {
            rp.mat.opacity = 0;
          }
        }
      }

      // Render 3D scene
      renderer.render(scene, camera);

      // --- Update camera-facing HTML/SVG labels proportionally to map zoom (always upright, never tilted!) ---
      // Reference halfH at opening Southeast Asia framing (Vietnam ≈ 45–50% viewport height)
      const introRefHalfH = 8.4;
      const archLabelScale = THREE.MathUtils.clamp(Math.pow(introRefHalfH / Math.max(4, halfH), 0.62), 0.36, 1.08);
      const vnLabelScale = THREE.MathUtils.clamp(Math.pow(introRefHalfH / Math.max(4, halfH), 0.44), 0.54, 1.08);
      const seaLabelScale = THREE.MathUtils.clamp(Math.pow(introRefHalfH / Math.max(4, halfH), 0.58), 0.42, 1.05);

      const vnPt = projectToScreen(VIETNAM_HUB_XZ[0], VN_TOP_Y + 0.25, VIETNAM_HUB_XZ[1]);
      if (vnLabelRef.current) {
        vnLabelRef.current.style.transform = `translate3d(${(vnPt.x + 11 * vnLabelScale).toFixed(1)}px, ${(vnPt.y - 8 * vnLabelScale).toFixed(1)}px, 0) scale(${vnLabelScale.toFixed(3)})`;
        vnLabelRef.current.style.opacity = vnPt.inBounds ? '1' : '0';
      }

      const esPt = projectToScreen(EAST_SEA_LABEL_XZ[0], 0.15, EAST_SEA_LABEL_XZ[1]);
      const showEastSea = halfH < 42;
      if (eastSeaLabelRef.current) {
        eastSeaLabelRef.current.style.transform = `translate3d(${esPt.x.toFixed(1)}px, ${esPt.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${seaLabelScale.toFixed(3)})`;
        eastSeaLabelRef.current.style.opacity = esPt.inBounds && showEastSea ? '0.92' : '0';
      }

      const hsGroup = VIETNAM_ARCHIPELAGOS[0];
      const tsGroup = VIETNAM_ARCHIPELAGOS[1];
      const hsPt = projectToScreen(hsGroup.centerXZ[0], 0.45, hsGroup.centerXZ[1]);
      const tsPt = projectToScreen(tsGroup.centerXZ[0], 0.45, tsGroup.centerXZ[1]);

      const useLeaders = halfH >= 24;
      const hsLabelX = hsPt.x + (useLeaders ? 18 : 13 * archLabelScale);
      const hsLabelY = hsPt.y - (useLeaders ? 14 : 11 * archLabelScale);
      const tsLabelX = tsPt.x + (useLeaders ? 18 : 14 * archLabelScale);
      const tsLabelY = tsPt.y + (useLeaders ? 6 : -6 * archLabelScale);

      const archOpacity = hsPt.inBounds || tsPt.inBounds ? (p.isMobile && halfH >= 48 ? 0.85 : 1) : 0;
      if (hsLabelRef.current) {
        hsLabelRef.current.style.transform = `translate3d(${hsLabelX.toFixed(1)}px, ${hsLabelY.toFixed(1)}px, 0) scale(${archLabelScale.toFixed(3)})`;
        hsLabelRef.current.style.opacity = hsPt.inBounds ? archOpacity.toFixed(2) : '0';
      }
      if (tsLabelRef.current) {
        tsLabelRef.current.style.transform = `translate3d(${tsLabelX.toFixed(1)}px, ${tsLabelY.toFixed(1)}px, 0) scale(${archLabelScale.toFixed(3)})`;
        tsLabelRef.current.style.opacity = tsPt.inBounds ? archOpacity.toFixed(2) : '0';
      }

      // Update thin crisp leader lines for global finale view so sovereignty labels never collide
      if (hsLeaderRef.current) {
        if (useLeaders && hsPt.inBounds) {
          hsLeaderRef.current.setAttribute('x1', hsPt.x.toFixed(1));
          hsLeaderRef.current.setAttribute('y1', hsPt.y.toFixed(1));
          hsLeaderRef.current.setAttribute('x2', (hsLabelX - 3).toFixed(1));
          hsLeaderRef.current.setAttribute('y2', (hsLabelY + 4 * archLabelScale + 2).toFixed(1));
          hsLeaderRef.current.setAttribute('opacity', '0.72');
        } else {
          hsLeaderRef.current.setAttribute('opacity', '0');
        }
      }
      if (tsLeaderRef.current) {
        if (useLeaders && tsPt.inBounds) {
          tsLeaderRef.current.setAttribute('x1', tsPt.x.toFixed(1));
          tsLeaderRef.current.setAttribute('y1', tsPt.y.toFixed(1));
          tsLeaderRef.current.setAttribute('x2', (tsLabelX - 3).toFixed(1));
          tsLeaderRef.current.setAttribute('y2', (tsLabelY + 4 * archLabelScale + 2).toFixed(1));
          tsLeaderRef.current.setAttribute('opacity', '0.72');
        } else {
          tsLeaderRef.current.setAttribute('opacity', '0');
        }
      }

      // Target market floating labels
      for (const m of ALL_MARKETS) {
        const el = marketLabelRefs.current[m.iso_alpha2];
        if (!el) continue;
        const geom = COUNTRY_GEOMETRY_MAP[m.iso_numeric];
        if (!geom) continue;
        const timing = MARKET_TIMING[m.iso_alpha2] || { start: 0.85, end: 0.92 };
        const activated = p.progress >= timing.start + (timing.end - timing.start) * 0.6 || p.isFinale;
        const isCurrent = p.activeStep.market?.iso_alpha2 === m.iso_alpha2 && !p.isFinale;
        const isFocused = p.focusIso === m.iso_alpha2;
        const show =
          activated &&
          (isCurrent || isFocused || (halfH < 18 && m.continent === 'Châu Á') || (p.isFinale && !p.isMobile));

        if (!show) {
          el.style.opacity = '0';
          continue;
        }
        const pt = projectToScreen(geom.centroidXZ[0], MARKET_TOP_Y + 0.15, geom.centroidXZ[1]);
        const off = LABEL_SCREEN_OFFSETS[m.iso_alpha2] || { dx: 10, dy: 0, align: 'left' };
        const alignShift = off.align === 'right' ? '-100%' : off.align === 'center' ? '-50%' : '0%';
        el.style.transform = `translate3d(${(pt.x + off.dx).toFixed(1)}px, ${(pt.y + off.dy).toFixed(1)}px, 0) translateX(${alignShift})`;
        el.style.opacity = pt.inBounds ? (isFocused || isCurrent ? '1' : '0.88') : '0';
      }

      // Keep popover anchored accurately in screen space without React render spam
      if (p.focusIso) {
        const focusedMarket = ALL_MARKETS.find((m) => m.iso_alpha2 === p.focusIso);
        const geom = focusedMarket ? COUNTRY_GEOMETRY_MAP[focusedMarket.iso_numeric] : null;
        if (geom && containerRef.current) {
          const rect = containerRef.current.getBoundingClientRect();
          const pt = projectToScreen(geom.centroidXZ[0], MARKET_TOP_Y + 0.25, geom.centroidXZ[1]);
          const nextX = rect.left + pt.x;
          const nextY = rect.top + pt.y;
          if (Math.abs(nextX - lastAnchorX) > 1 || Math.abs(nextY - lastAnchorY) > 1) {
            lastAnchorX = nextX;
            lastAnchorY = nextY;
            p.onPopoverAnchorUpdate({ x: nextX, y: nextY });
          }
        }
      }

      if (isSoftwareGl) {
        afterDraw(() => tick(performance.now()));
      } else {
        frameId = window.requestAnimationFrame(tick);
      }
    }

    frameId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      domCanvas.removeEventListener('pointerdown', onPointerDown);
      domCanvas.removeEventListener('pointermove', onPointerMove);
      domCanvas.removeEventListener('pointerup', onPointerUp);
      domCanvas.removeEventListener('pointercancel', onPointerUp);
      domCanvas.removeEventListener('wheel', onWheel);
      for (const d of disposables) {
        try {
          d.dispose();
        } catch {
          // ignore disposal edge cases
        }
      }
      renderer.dispose();
      if (domCanvas.parentElement === host) {
        host.removeChild(domCanvas);
      }
    };
  }, []);

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden bg-[#B5B5B5]">
      {/* Dedicated isolated WebGL canvas host */}
      <div ref={canvasHostRef} className="absolute inset-0" />

      {/* Thin SVG leader lines for Hoàng Sa / Trường Sa on global finale zoom */}
      <svg
        ref={leaderSvgRef}
        className="absolute inset-0 w-full h-full pointer-events-none"
        aria-hidden="true"
      >
        <line
          ref={hsLeaderRef}
          stroke="#9E0022"
          strokeWidth="1"
          strokeDasharray="2 2"
          opacity="0"
        />
        <line
          ref={tsLeaderRef}
          stroke="#9E0022"
          strokeWidth="1"
          strokeDasharray="2 2"
          opacity="0"
        />
      </svg>

      {/* Camera-facing crisp HTML labels (always upright, never tilted onto 3D plane!) */}
      <div
        ref={labelLayerRef}
        className="absolute inset-0 pointer-events-none overflow-hidden select-none"
      >
        {/* Origin: Việt Nam */}
        <div
          ref={vnLabelRef}
          className="absolute top-0 left-0 text-[13px] sm:text-[15px] font-bold text-white leading-none whitespace-nowrap"
          style={{
            opacity: 0,
            transformOrigin: '0 50%',
            textShadow: '0 1px 4px rgba(20, 23, 26, 0.45)',
            willChange: 'transform, opacity',
          }}
        >
          Việt Nam
        </div>

        {/* Biển Đông */}
        <div
          ref={eastSeaLabelRef}
          className="vgm-serif italic absolute top-0 left-0 text-[12px] sm:text-[14px] text-[#242424] leading-none whitespace-nowrap"
          style={{
            opacity: 0,
            transformOrigin: '50% 50%',
            textShadow: '0 1px 2px rgba(255, 255, 255, 0.45)',
            willChange: 'transform, opacity',
          }}
        >
          Biển Đông
        </div>

        {/* Verbatim Sovereignty Label 1: Quần đảo Hoàng Sa (Việt Nam) */}
        <div
          ref={hsLabelRef}
          className="absolute top-0 left-0 leading-[1.2] whitespace-nowrap"
          style={{
            opacity: 0,
            transformOrigin: '0 0',
            textShadow: '0 1px 3px rgba(235, 235, 235, 0.85)',
            willChange: 'transform, opacity',
          }}
        >
          <div className="text-[11px] sm:text-[12.5px] font-bold text-[#C20029]">
            Quần đảo Hoàng Sa
          </div>
          <div className="text-[10px] sm:text-[11px] font-medium text-[#242424]">
            (Việt Nam)
          </div>
        </div>

        {/* Verbatim Sovereignty Label 2: Quần đảo Trường Sa (Việt Nam) */}
        <div
          ref={tsLabelRef}
          className="absolute top-0 left-0 leading-[1.2] whitespace-nowrap"
          style={{
            opacity: 0,
            transformOrigin: '0 0',
            textShadow: '0 1px 3px rgba(235, 235, 235, 0.85)',
            willChange: 'transform, opacity',
          }}
        >
          <div className="text-[11px] sm:text-[12.5px] font-bold text-[#C20029]">
            Quần đảo Trường Sa
          </div>
          <div className="text-[10px] sm:text-[11px] font-medium text-[#242424]">
            (Việt Nam)
          </div>
        </div>

        {/* Target market dynamic labels */}
        {ALL_MARKETS.map((m) => {
          const isPreLaunch = m.current_status_code === 'LICENSED_PRE_LAUNCH';
          return (
            <div
              key={m.iso_alpha2}
              ref={(el) => {
                marketLabelRefs.current[m.iso_alpha2] = el;
              }}
              className="absolute top-0 left-0 leading-[1.18] whitespace-nowrap"
              style={{
                opacity: 0,
                textShadow: '0 1px 3px rgba(242, 242, 242, 0.9)',
                willChange: 'transform, opacity',
              }}
            >
              <div className="text-[11px] sm:text-[12px] font-bold text-[#242424]">
                {m.country_vi}
              </div>
              <div
                className={`text-[9.5px] sm:text-[10.5px] font-semibold ${
                  isPreLaunch ? 'text-[#A80024]' : 'text-[#C20029]'
                }`}
              >
                {m.brand_name
                  ? `${m.brand_name} · ${m.commercial_launch_date?.slice(0, 4) ?? ''}`
                  : 'Cấp phép · 2026'}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
