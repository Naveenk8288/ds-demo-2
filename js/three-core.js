/**
 * DS Visualizer 3D — Shared Three.js Core Engine
 * Provides reusable SceneManager with WebGLRenderer, CSS2DRenderer,
 * OrbitControls, theme-aware lighting/grid, smooth tweening, node raycasting,
 * curved arrows, dynamic edges, and leak-free disposal.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { CancelledError, getCurrentTheme } from './main.js';

export { THREE, CSS2DObject };

/**
 * Harmonized color palette for 3D meshes across all topics.
 */
export const COLORS = {
  blue: 0x3b82f6,
  cyan: 0x06b6d4,
  orange: 0xf97316,
  purple: 0xa855f7,
  green: 0x10b981,
  yellow: 0xf59e0b,
  red: 0xef4444,
  slate: 0x475569,
  edgeDark: 0x64748b,
  edgeLight: 0x94a3b8,
  white: 0xf8fafc,
};

/**
 * Creates a styled CSS2DObject label that always faces the camera.
 */
export function createLabel(html, className = 'ds-label', offset = [0, 0, 0]) {
  const div = document.createElement('div');
  div.className = className;
  div.innerHTML = html;
  const label = new CSS2DObject(div);
  label.position.set(offset[0], offset[1], offset[2]);
  return label;
}

/**
 * Recursively disposes geometries, materials, textures, and removes CSS2D DOM nodes.
 * Meshes sharing static geometry/material can opt out via userData.sharedGeometry / sharedMaterial.
 */
export function disposeObject3D(root) {
  if (!root) return;
  root.traverse((obj) => {
    if (obj.isCSS2DObject && obj.element && obj.element.parentNode) {
      obj.element.parentNode.removeChild(obj.element);
    }
    if (obj.geometry && !obj.userData?.sharedGeometry) {
      obj.geometry.dispose();
    }
    if (obj.material && !obj.userData?.sharedMaterial) {
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      materials.forEach((mat) => {
        if (!mat) return;
        for (const key of Object.keys(mat)) {
          const val = mat[key];
          if (val && val.isTexture) val.dispose();
        }
        mat.dispose();
      });
    }
  });
}

/**
 * Clears and disposes all children inside a THREE.Group.
 */
export function clearGroup(group) {
  if (!group) return;
  while (group.children.length > 0) {
    const child = group.children[0];
    disposeObject3D(child);
    group.remove(child);
  }
}

/**
 * Creates a reusable unit-height cylinder mesh oriented between two 3D points.
 */
const SHARED_EDGE_UNIT_GEO = new THREE.CylinderGeometry(1, 1, 1, 12);

export function createDynamicEdge(radius = 0.08, color = COLORS.edgeDark) {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.4,
    metalness: 0.25,
    emissive: 0x000000,
    emissiveIntensity: 0.2,
  });
  const mesh = new THREE.Mesh(SHARED_EDGE_UNIT_GEO, mat);
  mesh.userData.sharedGeometry = true;
  mesh.userData.edgeRadius = radius;
  return mesh;
}

const _upAxis = new THREE.Vector3(0, 1, 0);
const _dirVec = new THREE.Vector3();
const _midVec = new THREE.Vector3();

/**
 * Positions, rotates, and scales a dynamic edge cylinder between startVec and endVec.
 */
export function updateDynamicEdge(mesh, startVec, endVec) {
  _dirVec.subVectors(endVec, startVec);
  const length = _dirVec.length();
  if (length < 0.0001) {
    mesh.visible = false;
    return;
  }
  mesh.visible = true;
  _midVec.addVectors(startVec, endVec).multiplyScalar(0.5);
  mesh.position.copy(_midVec);

  const radius = mesh.userData.edgeRadius || 0.08;
  mesh.scale.set(radius, length, radius);
  mesh.quaternion.setFromUnitVectors(_upAxis, _dirVec.normalize());
}

/**
 * Builds a smooth curved 3D arrow (TubeGeometry + Cone arrowhead) along a QuadraticBezierCurve3.
 */
export function createCurvedArrow(
  startVec,
  endVec,
  controlVec,
  color = COLORS.cyan,
  { radius = 0.065, headLength = 0.36, headRadius = 0.16, tubularSegments = 24 } = {}
) {
  const group = new THREE.Group();
  const curve = new THREE.QuadraticBezierCurve3(startVec, controlVec, endVec);

  // Stop tube slightly before tip so arrowhead sits cleanly at endVec
  const shaftEndT = 0.9;
  const shaftPoints = [];
  for (let i = 0; i <= tubularSegments; i++) {
    shaftPoints.push(curve.getPoint((i / tubularSegments) * shaftEndT));
  }
  const shaftCurve = new THREE.CatmullRomCurve3(shaftPoints);

  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.32,
    metalness: 0.28,
    emissive: color,
    emissiveIntensity: 0.18,
  });

  const tubeGeo = new THREE.TubeGeometry(shaftCurve, tubularSegments, radius, 10, false);
  const tubeMesh = new THREE.Mesh(tubeGeo, mat);
  group.add(tubeMesh);

  const coneGeo = new THREE.ConeGeometry(headRadius, headLength, 14);
  const coneMesh = new THREE.Mesh(coneGeo, mat);
  const tipPos = curve.getPoint(0.95);
  const tangent = curve.getTangent(0.95).normalize();
  coneMesh.position.copy(tipPos);
  coneMesh.quaternion.setFromUnitVectors(_upAxis, tangent);
  group.add(coneMesh);

  group.userData.arrowMaterial = mat;
  return group;
}

/**
 * Cubic ease-in-out helper for smooth classroom animations.
 */
export function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Creates a managed Three.js scene mounted inside `container`.
 */
export function createSceneManager(container, options = {}) {
  const {
    cameraPosition = [0, 5.5, 16],
    cameraTarget = [0, 0, 0],
    fov = 45,
    showGrid = true,
    gridY = -4.5,
    gridSize = 28,
    gridDivisions = 28,
    minDistance = 4,
    maxDistance = 55,
  } = options;

  const scene = new THREE.Scene();

  const width = Math.max(container.clientWidth, 1);
  const height = Math.max(container.clientHeight, 1);

  const camera = new THREE.PerspectiveCamera(fov, width / height, 0.1, 200);
  camera.position.set(...cameraPosition);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  container.appendChild(renderer.domElement);

  const labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(width, height);
  labelRenderer.domElement.style.position = 'absolute';
  labelRenderer.domElement.style.top = '0';
  labelRenderer.domElement.style.left = '0';
  labelRenderer.domElement.style.pointerEvents = 'none';
  labelRenderer.domElement.style.overflow = 'hidden';
  container.appendChild(labelRenderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = true;
  controls.enableZoom = true;
  controls.minDistance = minDistance;
  controls.maxDistance = maxDistance;
  controls.autoRotate = false;
  controls.autoRotateSpeed = 1.15;
  controls.target.set(...cameraTarget);
  controls.update();

  // Lighting rig
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.72);
  const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x1e293b, 0.75);
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
  keyLight.position.set(10, 18, 14);
  const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
  rimLight.position.set(-12, 8, -12);
  scene.add(ambientLight, hemiLight, keyLight, rimLight);

  // Optional depth reference grid
  let gridHelper = null;
  const buildGrid = (theme) => {
    if (!showGrid) return;
    if (gridHelper) {
      gridHelper.geometry.dispose();
      const mats = Array.isArray(gridHelper.material) ? gridHelper.material : [gridHelper.material];
      mats.forEach((m) => m.dispose());
      scene.remove(gridHelper);
    }
    const centerCol = theme === 'light' ? 0x94a3b8 : 0x334155;
    const lineCol = theme === 'light' ? 0xcbd5e1 : 0x1e293b;
    gridHelper = new THREE.GridHelper(gridSize, gridDivisions, centerCol, lineCol);
    gridHelper.position.y = gridY;
    gridHelper.material.transparent = true;
    gridHelper.material.opacity = theme === 'light' ? 0.55 : 0.42;
    scene.add(gridHelper);
  };

  // Root group holding topic-specific 3D objects
  const rootGroup = new THREE.Group();
  scene.add(rootGroup);

  const applySceneTheme = (theme) => {
    const isLight = theme === 'light';
    scene.background = null;
    scene.fog = null;
    ambientLight.intensity = isLight ? 0.95 : 0.78;
    hemiLight.color.setHex(isLight ? 0xffffff : 0x93c5fd);
    hemiLight.groundColor.setHex(isLight ? 0xcbd5e1 : 0x1e293b);
    buildGrid(theme);
  };

  applySceneTheme(getCurrentTheme());

  const onThemeChange = (e) => applySceneTheme(e.detail?.theme || getCurrentTheme());
  window.addEventListener('ds-theme-change', onThemeChange);

  // ResizeObserver for crisp responsive & fullscreen resizing
  const handleResize = () => {
    const w = Math.max(container.clientWidth, 1);
    const h = Math.max(container.clientHeight, 1);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    labelRenderer.setSize(w, h);
  };

  let resizeObserver = null;
  if ('ResizeObserver' in window) {
    resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);
  }
  window.addEventListener('resize', handleResize);

  // Per-frame callbacks and active tweens
  const frameCallbacks = new Set();
  const activeTweens = new Set();
  let lastTime = performance.now();
  let rafId = null;
  let destroyed = false;

  const tick = (now) => {
    if (destroyed) return;
    rafId = requestAnimationFrame(tick);
    const dt = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;

    // Advance active tweens
    activeTweens.forEach((tw) => {
      if (tw.isStale && tw.isStale()) {
        activeTweens.delete(tw);
        tw.reject(new CancelledError());
        return;
      }
      const rawT = tw.duration <= 0 ? 1 : Math.min(1, (now - tw.start) / tw.duration);
      const eased = easeInOutCubic(rawT);
      tw.onUpdate(eased, rawT);
      if (rawT >= 1) {
        activeTweens.delete(tw);
        tw.resolve();
      }
    });

    frameCallbacks.forEach((fn) => fn(dt, now));
    controls.update();
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
  };
  rafId = requestAnimationFrame(tick);

  // Tween helper integrated with rAF
  const tween = (durationMs, onUpdate, isStaleFn = null) =>
    new Promise((resolve, reject) => {
      const tw = {
        start: performance.now(),
        duration: Math.max(0, durationMs),
        onUpdate,
        isStale: isStaleFn,
        resolve,
        reject,
      };
      activeTweens.add(tw);
    });

  // Smooth camera reset
  const defaultCamPos = new THREE.Vector3(...cameraPosition);
  const defaultTarget = new THREE.Vector3(...cameraTarget);

  const resetView = (customPos = null, customTarget = null) => {
    const startPos = camera.position.clone();
    const startTarget = controls.target.clone();
    const endPos = customPos ? new THREE.Vector3(...customPos) : defaultCamPos;
    const endTarget = customTarget ? new THREE.Vector3(...customTarget) : defaultTarget;
    return tween(480, (t) => {
      camera.position.lerpVectors(startPos, endPos, t);
      controls.target.lerpVectors(startTarget, endTarget, t);
    }).catch(() => {});
  };

  // Raycaster click picking with drag threshold
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const pickerCleanups = [];

  const enablePicking = (getMeshesFn, onPickFn) => {
    let downX = 0;
    let downY = 0;

    const getHit = (event) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const targets = getMeshesFn();
      if (!targets || targets.length === 0) return null;
      const hits = raycaster.intersectObjects(targets, false);
      return hits.length > 0 ? hits[0].object : null;
    };

    const onPointerDown = (e) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e) => {
      if (e.button !== 0) return;
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (dist > 6) return; // User was orbiting/panning
      const hit = getHit(e);
      if (hit) onPickFn(hit);
    };

    const onPointerMove = (e) => {
      const hit = getHit(e);
      renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    const cleanup = () => {
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
    };
    pickerCleanups.push(cleanup);
    return cleanup;
  };

  const setAutoRotate = (enabled) => {
    controls.autoRotate = Boolean(enabled);
  };

  const clearVisuals = () => {
    clearGroup(rootGroup);
  };

  const onFrame = (fn) => {
    frameCallbacks.add(fn);
    return () => frameCallbacks.delete(fn);
  };

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    if (rafId !== null) cancelAnimationFrame(rafId);
    activeTweens.forEach((tw) => tw.reject(new CancelledError()));
    activeTweens.clear();
    frameCallbacks.clear();
    pickerCleanups.forEach((fn) => fn());
    pickerCleanups.length = 0;

    window.removeEventListener('ds-theme-change', onThemeChange);
    window.removeEventListener('resize', handleResize);
    resizeObserver?.disconnect();

    clearGroup(rootGroup);
    if (gridHelper) {
      gridHelper.geometry.dispose();
      const mats = Array.isArray(gridHelper.material) ? gridHelper.material : [gridHelper.material];
      mats.forEach((m) => m.dispose());
    }
    controls.dispose();
    renderer.dispose();
    renderer.domElement.remove();
    labelRenderer.domElement.remove();
  };

  return {
    scene,
    camera,
    renderer,
    labelRenderer,
    controls,
    rootGroup,
    tween,
    resetView,
    setAutoRotate,
    clearVisuals,
    onFrame,
    enablePicking,
    handleResize,
    destroy,
  };
}

/**
 * Wires standard Reset View and Auto-Rotate toolbar buttons to a SceneManager.
 */
export function bindSceneToolbar(sceneManager, { resetBtn, rotateBtn, defaultPos, defaultTarget } = {}) {
  resetBtn?.addEventListener('click', () => {
    sceneManager.resetView(defaultPos, defaultTarget);
  });

  if (rotateBtn) {
    let rotating = false;
    rotateBtn.addEventListener('click', () => {
      rotating = !rotating;
      sceneManager.setAutoRotate(rotating);
      rotateBtn.classList.toggle('is-active', rotating);
      rotateBtn.setAttribute('aria-pressed', String(rotating));
    });
  }
}
