/**
 * DS Visualizer 3D — AVL Tree Visualizer
 * Features live color-coded Balance Factor badges (Green / Yellow / Red),
 * smooth 3D node-and-edge interpolation during LL, RR, LR, and RL rotations,
 * verified "Insert 10, 20, 30, 40, 50, 25" preset, full AVL Deletion,
 * and a dual-viewport "BST vs AVL" side-by-side comparison mode.
 */

import {
  bindEnterKey,
  createAsyncRunner,
  createLogger,
  createPseudocode,
  createSpeedController,
  createStatusBar,
  isCancelledError,
  parseIntInput,
} from './main.js';

import {
  COLORS,
  THREE,
  bindSceneToolbar,
  clearGroup,
  createDynamicEdge,
  createLabel,
  createSceneManager,
  updateDynamicEdge,
} from './three-core.js';

const MAX_NODES = 31;

const ALGORITHMS = {
  insert: {
    title: 'Pseudocode — AVL Insert & Rebalance',
    lines: [
      'Insert key as in a standard BST & record ancestor path',
      'Walk up ancestors updating height & BF = h(L) - h(R)',
      'if BF > +1 and BF(left) >= 0:   LL -> Right Rotation',
      'if BF < -1 and BF(right) <= 0:  RR -> Left Rotation',
      'if BF > +1 and BF(left) < 0:    LR -> Left(L) then Right',
      'if BF < -1 and BF(right) > 0:   RL -> Right(R) then Left',
      'All balance factors restored to {-1, 0, +1}!',
    ],
  },
  delete: {
    title: 'Pseudocode — AVL Delete & Rebalance',
    lines: [
      'Delete key using standard BST 3-case deletion',
      'Walk up EVERY ancestor from deletion site to root',
      'Recalculate height and Balance Factor at each ancestor',
      'if |BF| > 1: identify LL / RR / LR / RL case & rotate',
      'Continue upward — deletion can trigger cascading rotations!',
    ],
  },
  search: {
    title: 'Pseudocode — AVL Search (Guaranteed O(log n))',
    lines: [
      'curr = root',
      'while curr != NULL:',
      '    if key == curr.val: return FOUND',
      '    curr = (key < curr.val) ? curr.left : curr.right',
      'return NOT_FOUND',
    ],
  },
  compare: {
    title: 'Pseudocode — Sorted Sequence: BST vs AVL',
    lines: [
      'sequence = [10, 20, 30, 40, 50, 60, 70]',
      'for key in sequence:',
      '    plainBST.insert(key)   // appends right -> Height grows to n',
      '    avlTree.insert(key)    // triggers RR rotations -> Height stays O(log n)',
      'Result: Plain BST Height = 7 vs AVL Tree Height = 3!',
    ],
  },
};

let nextId = 1;
class AVLNode {
  constructor(val) {
    this.id = nextId++;
    this.val = val;
    this.left = null;
    this.right = null;
    this.height = 1;
  }
}

// Single AVL state
let root = null;
let rotCounts = { LL: 0, RR: 0, LR: 0, RL: 0, total: 0 };
let compareMode = false;

// DOM
const singleStage = document.getElementById('avl-stage');
const compareStage = document.getElementById('compare-stage');
const singleControls = document.getElementById('single-controls');
const compareControls = document.getElementById('compare-controls');
const modeSingleBtn = document.getElementById('mode-single');
const modeCompareBtn = document.getElementById('mode-compare');

const hudNodes = document.getElementById('hud-nodes');
const hudHeight = document.getElementById('hud-height');
const hudRotations = document.getElementById('hud-rotations');
const hudBreakdown = document.getElementById('hud-breakdown');
const bfChipsEl = document.getElementById('bf-chips');
const statRotTotal = document.getElementById('stat-rot-total');
const statAvlHeight = document.getElementById('stat-avl-height');
const statAvlStatus = document.getElementById('stat-avl-status');

const cmpBstH = document.getElementById('cmp-bst-h');
const cmpBstN = document.getElementById('cmp-bst-n');
const cmpAvlH = document.getElementById('cmp-avl-h');
const cmpAvlRot = document.getElementById('cmp-avl-rot');

const valInput = document.getElementById('avl-value');
const demoBtn = document.getElementById('btn-run-demo');

const status = createStatusBar(document.getElementById('status-bar'));
const logger = createLogger(document.getElementById('op-log'), document.getElementById('btn-clear-log'));
const pseudo = createPseudocode(document.getElementById('pseudo-box'), document.getElementById('pseudo-title'));
const speed = createSpeedController(document.getElementById('avl-speed'), document.getElementById('avl-speed-val'));
const runner = createAsyncRunner();

// Primary Three.js Scene
const sceneMgr = createSceneManager(document.getElementById('avl-canvas'), {
  cameraPosition: [0, 2.5, 16.5],
  cameraTarget: [0, 0, 0],
  gridY: -5.4,
});

bindSceneToolbar(sceneMgr, {
  resetBtn: document.getElementById('btn-reset-view'),
  rotateBtn: document.getElementById('btn-auto-rotate'),
  defaultPos: [0, 2.5, 16.5],
  defaultTarget: [0, 0, 0],
});

// Secondary split-view managers (created on demand & disposed cleanly on exit)
let cmpBstScene = null;
let cmpAvlScene = null;
let cmpBstRoot = null;
let cmpAvlRoot = null;
let cmpAvlRotCount = 0;

const SHARED_SPHERE_GEO = new THREE.SphereGeometry(0.55, 28, 28);

function setAlgo(key, line = null) {
  const algo = ALGORITHMS[key];
  if (!algo) return;
  pseudo.setAlgorithm(algo.title, algo.lines);
  pseudo.highlight(line);
}

// ---------- Tree Math Helpers ----------

function getH(n) {
  return n ? n.height : 0;
}

function recomputeHeights(n) {
  if (!n) return 0;
  const lh = recomputeHeights(n.left);
  const rh = recomputeHeights(n.right);
  n.height = 1 + Math.max(lh, rh);
  return n.height;
}

function getBF(n) {
  if (!n) return 0;
  return getH(n.left) - getH(n.right);
}

function getCount(n) {
  if (!n) return 0;
  return 1 + getCount(n.left) + getCount(n.right);
}

function getInorderList(n, out = []) {
  if (!n) return out;
  getInorderList(n.left, out);
  out.push(n);
  getInorderList(n.right, out);
  return out;
}

function computeLayout(treeRoot, compact = false) {
  const positions = new Map();
  if (!treeRoot) return positions;

  let col = 0;
  let maxDepth = 0;
  const meta = [];

  const inorder = (node, depth) => {
    if (!node) return;
    if (depth > maxDepth) maxDepth = depth;
    inorder(node.left, depth + 1);
    meta.push({ node, col: col++, depth });
    inorder(node.right, depth + 1);
  };
  inorder(treeRoot, 0);

  const count = meta.length;
  const xStep = compact
    ? count > 10 ? 1.1 : 1.45
    : count > 22 ? 1.12 : count > 13 ? 1.42 : 1.9;
  const yStep = compact
    ? maxDepth > 5 ? 1.4 : 1.75
    : maxDepth > 5 ? 1.65 : 2.15;

  meta.forEach(({ node, col: c, depth }) => {
    const x = (c - (count - 1) / 2) * xStep;
    const y = (maxDepth / 2 - depth) * yStep;
    positions.set(node.id, { pos: new THREE.Vector3(x, y, 0), node, depth });
  });
  return positions;
}

function bfBadgeClass(bf) {
  if (Math.abs(bf) >= 2) return 'bf-bad';
  if (Math.abs(bf) === 1) return 'bf-warn';
  return 'bf-ok';
}

function formatBF(bf) {
  return bf > 0 ? `+${bf}` : String(bf);
}

function updateHUD() {
  recomputeHeights(root);
  const count = getCount(root);
  const h = getH(root);
  hudNodes.textContent = String(count);
  hudHeight.textContent = String(h);
  hudRotations.textContent = String(rotCounts.total);
  hudBreakdown.textContent = `${rotCounts.LL}/${rotCounts.RR}/${rotCounts.LR}/${rotCounts.RL}`;

  statRotTotal.textContent = String(rotCounts.total);
  statAvlHeight.textContent = String(h);

  const nodes = getInorderList(root);
  const hasUnbalanced = nodes.some((n) => Math.abs(getBF(n)) > 1);
  statAvlStatus.textContent = count === 0 ? 'Empty' : hasUnbalanced ? 'Unbalanced!' : 'Balanced';
  statAvlStatus.style.color = hasUnbalanced ? 'var(--accent-red)' : 'var(--accent-green)';

  bfChipsEl.innerHTML = '';
  if (nodes.length === 0) {
    bfChipsEl.innerHTML = '<span style="color: var(--text-muted); font-size: 0.88rem;">Insert nodes to inspect every balance factor.</span>';
  } else {
    nodes.forEach((n) => {
      const bf = getBF(n);
      const chip = document.createElement('span');
      chip.className = `ds-bf-badge ${bfBadgeClass(bf)}`;
      chip.style.boxShadow = 'none';
      chip.style.padding = '0.28rem 0.58rem';
      chip.textContent = `${n.val}: BF ${formatBF(bf)}`;
      bfChipsEl.appendChild(chip);
    });
  }
}

/**
 * Renders any tree cleanly into `targetSceneMgr`, with optional balance factor badges.
 */
function renderTreeInto(
  targetSceneMgr,
  treeRoot,
  {
    showBF = true,
    nodeColors = new Map(),
    edgePairs = new Set(),
    badges = new Map(),
    compact = false,
  } = {}
) {
  clearGroup(targetSceneMgr.rootGroup);
  if (!treeRoot) {
    targetSceneMgr.rootGroup.add(createLabel('Empty Tree', 'ds-label', [0, 0.5, 0]));
    return new Map();
  }

  recomputeHeights(treeRoot);
  const layout = computeLayout(treeRoot, compact);
  const meshMap = new Map();

  // Edges
  layout.forEach(({ node, pos }) => {
    [node.left, node.right].forEach((child) => {
      if (!child) return;
      const childPos = layout.get(child.id).pos;
      const active = edgePairs.has(`${node.id}->${child.id}`);
      const edge = createDynamicEdge(
        active ? 0.1 : 0.065,
        active ? COLORS.cyan : COLORS.edgeDark
      );
      updateDynamicEdge(edge, pos, childPos);
      targetSceneMgr.rootGroup.add(edge);
    });
  });

  // Spheres
  layout.forEach(({ node, pos }) => {
    const bf = getBF(node);
    const defaultCol = Math.abs(bf) >= 2 && showBF ? COLORS.red : COLORS.blue;
    const color = nodeColors.get(node.id) ?? defaultCol;
    const emphasized = nodeColors.has(node.id) || (showBF && Math.abs(bf) >= 2);

    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.25,
      metalness: 0.2,
      emissive: color,
      emissiveIntensity: emphasized ? 0.48 : 0.14,
    });
    const mesh = new THREE.Mesh(SHARED_SPHERE_GEO, mat);
    mesh.userData.sharedGeometry = true;
    mesh.position.copy(pos);
    if (emphasized) mesh.scale.setScalar(1.1);

    mesh.add(createLabel(String(node.val), 'ds-label ds-label-node', [0, 0, 0.72]));

    if (showBF) {
      mesh.add(createLabel(`BF ${formatBF(bf)}`, `ds-bf-badge ${bfBadgeClass(bf)}`, [0, 0.88, 0]));
    }
    if (badges.has(node.id)) {
      const b = badges.get(node.id);
      mesh.add(createLabel(b.text, b.cls || 'ds-marker ds-marker-tail', [0, -0.95, 0]));
    }

    targetSceneMgr.rootGroup.add(mesh);
    meshMap.set(node.id, { mesh, pos });
  });

  return layout;
}

function renderAVL(options = {}) {
  updateHUD();
  return renderTreeInto(sceneMgr, root, { showBF: true, ...options });
}

/**
 * Smoothly animates nodes gliding from `oldLayout` positions to their new positions
 * in `newRoot` while dynamically stretching/orienting every connecting edge every frame!
 */
async function animateRotationTransition(
  targetSceneMgr,
  oldLayout,
  newRoot,
  token,
  { highlightIds = new Set(), compact = false, showBF = true } = {}
) {
  recomputeHeights(newRoot);
  const newLayout = computeLayout(newRoot, compact);
  clearGroup(targetSceneMgr.rootGroup);

  const animatedNodes = [];
  const meshById = new Map();

  // Spawn nodes at old positions
  newLayout.forEach(({ node, pos: endPos }) => {
    const startPos = oldLayout.has(node.id)
      ? oldLayout.get(node.id).pos.clone()
      : endPos.clone().add(new THREE.Vector3(0, 1.5, 0));

    const isMoving = startPos.distanceTo(endPos) > 0.05;
    const isPivot = highlightIds.has(node.id);
    const bf = getBF(node);
    const color = isPivot ? COLORS.purple : Math.abs(bf) >= 2 && showBF ? COLORS.red : COLORS.blue;

    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.25,
      metalness: 0.2,
      emissive: color,
      emissiveIntensity: isPivot ? 0.52 : 0.16,
    });
    const mesh = new THREE.Mesh(SHARED_SPHERE_GEO, mat);
    mesh.userData.sharedGeometry = true;
    mesh.position.copy(startPos);
    if (isPivot) mesh.scale.setScalar(1.12);

    mesh.add(createLabel(String(node.val), 'ds-label ds-label-node', [0, 0, 0.72]));
    if (showBF) {
      mesh.add(createLabel(`BF ${formatBF(bf)}`, `ds-bf-badge ${bfBadgeClass(bf)}`, [0, 0.88, 0]));
    }
    targetSceneMgr.rootGroup.add(mesh);
    meshById.set(node.id, mesh);
    animatedNodes.push({ mesh, startPos, endPos, isMoving, isPivot });
  });

  // Dynamic edges attached to parent & child meshes
  const dynamicEdges = [];
  newLayout.forEach(({ node }) => {
    [node.left, node.right].forEach((child) => {
      if (!child) return;
      const pMesh = meshById.get(node.id);
      const cMesh = meshById.get(child.id);
      const isRotEdge = highlightIds.has(node.id) || highlightIds.has(child.id);
      const edge = createDynamicEdge(
        isRotEdge ? 0.095 : 0.065,
        isRotEdge ? COLORS.purple : COLORS.edgeDark
      );
      updateDynamicEdge(edge, pMesh.position, cMesh.position);
      targetSceneMgr.rootGroup.add(edge);
      dynamicEdges.push({ edge, pMesh, cMesh });
    });
  });

  // Smoothly interpolate nodes along slight Z-arc so rotating nodes visibly glide around each other in 3D!
  await targetSceneMgr.tween(
    speed.duration(780),
    (t) => {
      const zArc = Math.sin(t * Math.PI) * 0.9;
      animatedNodes.forEach((n) => {
        n.mesh.position.lerpVectors(n.startPos, n.endPos, t);
        if (n.isMoving && n.isPivot) {
          n.mesh.position.z = n.endPos.y > n.startPos.y ? zArc : -zArc * 0.7;
        }
      });
      dynamicEdges.forEach(({ edge, pMesh, cMesh }) => {
        updateDynamicEdge(edge, pMesh.position, cMesh.position);
      });
    },
    () => runner.isStale(token)
  );
}

// ---------- Pure Rotation Primitives ----------

function rotateRight(z) {
  const y = z.left;
  const T3 = y.right;
  y.right = z;
  z.left = T3;
  recomputeHeights(z);
  recomputeHeights(y);
  return y;
}

function rotateLeft(z) {
  const y = z.right;
  const T2 = y.left;
  y.left = z;
  z.right = T2;
  recomputeHeights(z);
  recomputeHeights(y);
  return y;
}

/**
 * Replaces child reference on parent (or updates tree root reference) via helper getter/setter.
 */
function replaceChild(treeRef, parent, oldChild, newChild) {
  if (!parent) {
    treeRef.root = newChild;
  } else if (parent.left === oldChild) {
    parent.left = newChild;
  } else {
    parent.right = newChild;
  }
}

/**
 * Rebalances an ancestor chain bottom-up with step-by-step narration and smooth 3D rotation tweens!
 */
async function rebalanceAncestors(ancestors, token, { isDelete = false } = {}) {
  const treeRef = { root };

  for (let i = ancestors.length - 1; i >= 0; i--) {
    const z = ancestors[i];
    const parent = i > 0 ? ancestors[i - 1] : null;

    recomputeHeights(treeRef.root);
    const bf = getBF(z);

    if (Math.abs(bf) <= 1) continue;

    // Show the unbalanced state clearly in RED before rotating!
    root = treeRef.root;
    const oldLayout = renderAVL({
      nodeColors: new Map([[z.id, COLORS.red]]),
      badges: new Map([[z.id, { text: `UNBALANCED (${formatBF(bf)})`, cls: 'ds-bf-badge bf-bad' }]]),
    });

    if (bf > 1 && getBF(z.left) >= 0) {
      // LL -> Single Right Rotation
      pseudo.highlight(isDelete ? 4 : 3);
      status.set(
        `Node ${z.val} is unbalanced (balance factor ${formatBF(bf)}): Left-Left (LL) case → Right Rotation on ${z.val}`,
        'warning'
      );
      logger.log(`LL Rotation (Right) at Node ${z.val} (BF=${formatBF(bf)})`, 'warning');
      await runner.sleep(speed.duration(900), token);

      const y = z.left;
      const newSub = rotateRight(z);
      replaceChild(treeRef, parent, z, newSub);
      root = treeRef.root;
      rotCounts.LL += 1;
      rotCounts.total += 1;
      updateHUD();

      await animateRotationTransition(sceneMgr, oldLayout, root, token, {
        highlightIds: new Set([z.id, y.id]),
      });
    } else if (bf < -1 && getBF(z.right) <= 0) {
      // RR -> Single Left Rotation
      pseudo.highlight(isDelete ? 4 : 4);
      status.set(
        `Node ${z.val} is unbalanced (balance factor ${formatBF(bf)}): Right-Right (RR) case → Left Rotation on ${z.val}`,
        'warning'
      );
      logger.log(`RR Rotation (Left) at Node ${z.val} (BF=${formatBF(bf)})`, 'warning');
      await runner.sleep(speed.duration(900), token);

      const y = z.right;
      const newSub = rotateLeft(z);
      replaceChild(treeRef, parent, z, newSub);
      root = treeRef.root;
      rotCounts.RR += 1;
      rotCounts.total += 1;
      updateHUD();

      await animateRotationTransition(sceneMgr, oldLayout, root, token, {
        highlightIds: new Set([z.id, y.id]),
      });
    } else if (bf > 1 && getBF(z.left) < 0) {
      // LR -> Left Rotation on z.left, then Right Rotation on z
      pseudo.highlight(isDelete ? 4 : 5);
      const y = z.left;
      const x = y.right;
      status.set(
        `Node ${z.val} is unbalanced (balance factor ${formatBF(bf)}): Left-Right (LR) case → Step 1: Left Rotation on ${y.val}, Step 2: Right Rotation on ${z.val}`,
        'warning'
      );
      logger.log(`LR Double Rotation at Node ${z.val} (Left on ${y.val}, Right on ${z.val})`, 'warning');
      await runner.sleep(speed.duration(950), token);

      // Step 1: Left rotate on y
      z.left = rotateLeft(y);
      root = treeRef.root;
      rotCounts.total += 1;
      await animateRotationTransition(sceneMgr, oldLayout, root, token, {
        highlightIds: new Set([y.id, x.id]),
      });

      // Step 2: Right rotate on z
      const midLayout = renderAVL({ nodeColors: new Map([[z.id, COLORS.red], [x.id, COLORS.purple]]) });
      status.set(`LR Step 2: Performing Right Rotation on ${z.val} — ${x.val} rises to balance subtree!`, 'warning');
      await runner.sleep(speed.duration(650), token);

      const newSub = rotateRight(z);
      replaceChild(treeRef, parent, z, newSub);
      root = treeRef.root;
      rotCounts.LR += 1;
      rotCounts.total += 1;
      updateHUD();

      await animateRotationTransition(sceneMgr, midLayout, root, token, {
        highlightIds: new Set([z.id, x.id]),
      });
    } else if (bf < -1 && getBF(z.right) > 0) {
      // RL -> Right Rotation on z.right, then Left Rotation on z
      pseudo.highlight(isDelete ? 4 : 6);
      const y = z.right;
      const x = y.left;
      status.set(
        `Node ${z.val} is unbalanced (balance factor ${formatBF(bf)}): Right-Left (RL) case → Step 1: Right Rotation on ${y.val}, Step 2: Left Rotation on ${z.val}`,
        'warning'
      );
      logger.log(`RL Double Rotation at Node ${z.val} (Right on ${y.val}, Left on ${z.val})`, 'warning');
      await runner.sleep(speed.duration(950), token);

      // Step 1: Right rotate on y
      z.right = rotateRight(y);
      root = treeRef.root;
      rotCounts.total += 1;
      await animateRotationTransition(sceneMgr, oldLayout, root, token, {
        highlightIds: new Set([y.id, x.id]),
      });

      // Step 2: Left rotate on z
      const midLayout = renderAVL({ nodeColors: new Map([[z.id, COLORS.red], [x.id, COLORS.purple]]) });
      status.set(`RL Step 2: Performing Left Rotation on ${z.val} — ${x.val} rises to balance subtree!`, 'warning');
      await runner.sleep(speed.duration(650), token);

      const newSub = rotateLeft(z);
      replaceChild(treeRef, parent, z, newSub);
      root = treeRef.root;
      rotCounts.RL += 1;
      rotCounts.total += 1;
      updateHUD();

      await animateRotationTransition(sceneMgr, midLayout, root, token, {
        highlightIds: new Set([z.id, x.id]),
      });
    }

    // On insert, a single rebalance restores global AVL height; on delete, continue up to root!
    if (!isDelete) break;
  }

  root = treeRef.root;
  renderAVL();
}

// ---------- Single AVL Operations ----------

async function insertAVL(rawVal = null, externalToken = null, { fastPath = false } = {}) {
  let val = rawVal;
  if (val === null) {
    const parsed = parseIntInput(valInput, { label: 'Key' });
    if (!parsed.ok) {
      status.set(parsed.error, 'error');
      return;
    }
    val = parsed.value;
  }

  if (getCount(root) >= MAX_NODES) {
    status.set(`Maximum limit of ${MAX_NODES} nodes reached for classroom clarity.`, 'warning');
    return;
  }

  const token = externalToken ?? runner.begin();
  setAlgo('insert', 1);

  if (!root) {
    root = new AVLNode(val);
    renderAVL({ nodeColors: new Map([[root.id, COLORS.green]]) });
    status.set(`Inserted ${val} as Root (BF = 0).`, 'success');
    logger.log(`AVL Insert(${val}) → Root`, 'success');
    await runner.sleep(speed.duration(fastPath ? 280 : 420), token);
    renderAVL();
    if (rawVal === null) valInput.value = '';
    return;
  }

  // Walk BST path & collect ancestors
  const ancestors = [];
  const pathColors = new Map();
  const pathEdges = new Set();
  let curr = root;

  while (curr) {
    ancestors.push(curr);
    if (!fastPath) {
      const stepColors = new Map(pathColors);
      stepColors.set(curr.id, COLORS.orange);
      renderAVL({ nodeColors: stepColors, edgePairs: pathEdges });
    }

    if (val === curr.val) {
      renderAVL({ nodeColors: new Map([[curr.id, COLORS.red]]) });
      status.set(`Duplicate key ${val} already exists in AVL Tree — rejected.`, 'error');
      logger.log(`AVL Insert(${val}) rejected — duplicate`, 'error');
      await runner.sleep(speed.duration(600), token);
      renderAVL();
      return;
    }

    const goLeft = val < curr.val;
    if (!fastPath) {
      status.set(`Inserting ${val}: ${val} ${goLeft ? '<' : '>'} ${curr.val} → go ${goLeft ? 'LEFT' : 'RIGHT'}`, 'info');
      await runner.sleep(speed.duration(340), token);
      pathColors.set(curr.id, COLORS.cyan);
    }

    if (goLeft) {
      if (!curr.left) {
        const created = new AVLNode(val);
        curr.left = created;
        pathEdges.add(`${curr.id}->${created.id}`);
        pathColors.set(created.id, COLORS.green);
        break;
      }
      pathEdges.add(`${curr.id}->${curr.left.id}`);
      curr = curr.left;
    } else {
      if (!curr.right) {
        const created = new AVLNode(val);
        curr.right = created;
        pathEdges.add(`${curr.id}->${created.id}`);
        pathColors.set(created.id, COLORS.green);
        break;
      }
      pathEdges.add(`${curr.id}->${curr.right.id}`);
      curr = curr.right;
    }
  }

  pseudo.highlight(2);
  renderAVL({ nodeColors: pathColors, edgePairs: pathEdges });
  status.set(`Inserted ${val}. Checking Balance Factors up the ancestor path...`, 'info');
  await runner.sleep(speed.duration(fastPath ? 380 : 520), token);

  await rebalanceAncestors(ancestors, token, { isDelete: false });

  pseudo.highlight(7);
  status.set(`AVL Tree balanced after inserting ${val}! Height = ${getH(root)}, Root = ${root.val}.`, 'success');
  logger.log(`AVL Insert(${val}) complete (Root=${root.val}, H=${getH(root)})`, 'success');
  if (rawVal === null) valInput.value = '';
}

async function searchAVL(rawVal = null, externalToken = null) {
  let val = rawVal;
  if (val === null) {
    const parsed = parseIntInput(valInput, { label: 'Key' });
    if (!parsed.ok) {
      status.set(parsed.error, 'error');
      return;
    }
    val = parsed.value;
  }

  const token = externalToken ?? runner.begin();
  setAlgo('search', 1);
  if (!root) {
    status.set('Cannot search: AVL Tree is empty.', 'error');
    return;
  }

  const colors = new Map();
  const edges = new Set();
  let curr = root;
  let steps = 0;

  while (curr) {
    steps++;
    pseudo.highlight(2);
    const stepColors = new Map(colors);
    stepColors.set(curr.id, COLORS.orange);
    renderAVL({ nodeColors: stepColors, edgePairs: edges });

    if (val === curr.val) {
      pseudo.highlight(3);
      stepColors.set(curr.id, COLORS.green);
      renderAVL({
        nodeColors: stepColors,
        edgePairs: edges,
        badges: new Map([[curr.id, { text: 'FOUND', cls: 'ds-bf-badge bf-ok' }]]),
      });
      status.set(`Found ${val} in just ${steps} comparison${steps === 1 ? '' : 's'} (guaranteed O(log n))!`, 'success');
      logger.log(`AVL Search(${val}) → Found (${steps} steps)`, 'success');
      return;
    }

    const goLeft = val < curr.val;
    pseudo.highlight(4);
    status.set(`Comparing ${val} with ${curr.val}: ${val} ${goLeft ? '<' : '>'} ${curr.val} → go ${goLeft ? 'LEFT' : 'RIGHT'}`, 'info');
    await runner.sleep(speed.duration(480), token);
    colors.set(curr.id, COLORS.cyan);
    const next = goLeft ? curr.left : curr.right;
    if (next) edges.add(`${curr.id}->${next.id}`);
    curr = next;
  }

  pseudo.highlight(5);
  renderAVL();
  status.set(`Value ${val} not found in AVL Tree.`, 'error');
  logger.log(`AVL Search(${val}) → Not found`, 'error');
}

async function deleteAVL(rawVal = null, externalToken = null) {
  let val = rawVal;
  if (val === null) {
    const parsed = parseIntInput(valInput, { label: 'Key' });
    if (!parsed.ok) {
      status.set(parsed.error, 'error');
      return;
    }
    val = parsed.value;
  }

  const token = externalToken ?? runner.begin();
  setAlgo('delete', 1);
  if (!root) {
    status.set('Cannot delete from an empty AVL Tree.', 'error');
    logger.log(`AVL Delete(${val}) failed — empty tree`, 'error');
    return;
  }

  // Locate target & ancestors
  const ancestors = [];
  let curr = root;
  while (curr && curr.val !== val) {
    ancestors.push(curr);
    curr = val < curr.val ? curr.left : curr.right;
  }

  if (!curr) {
    status.set(`Value ${val} not found in AVL Tree.`, 'error');
    logger.log(`AVL Delete(${val}) — not found`, 'error');
    return;
  }

  renderAVL({ nodeColors: new Map([[curr.id, COLORS.red]]) });
  status.set(`Located ${val} — performing BST deletion before checking AVL balance...`, 'warning');
  await runner.sleep(speed.duration(600), token);

  const parent = ancestors.length > 0 ? ancestors[ancestors.length - 1] : null;
  const treeRef = { root };
  let rebalanceChain = [...ancestors];

  if (!curr.left && !curr.right) {
    // Leaf
    replaceChild(treeRef, parent, curr, null);
  } else if (!curr.left || !curr.right) {
    // One child
    const child = curr.left || curr.right;
    replaceChild(treeRef, parent, curr, child);
  } else {
    // Two children: replace with Inorder Successor & capture path down to successor parent
    rebalanceChain.push(curr);
    let succParent = curr;
    let succ = curr.right;
    while (succ.left) {
      rebalanceChain.push(succ);
      succParent = succ;
      succ = succ.left;
    }
    renderAVL({
      nodeColors: new Map([
        [curr.id, COLORS.red],
        [succ.id, COLORS.purple],
      ]),
      badges: new Map([[succ.id, { text: 'SUCCESSOR', cls: 'ds-marker ds-marker-both' }]]),
    });
    status.set(`Two children: replacing ${val} with Inorder Successor ${succ.val}...`, 'warning');
    await runner.sleep(speed.duration(720), token);

    curr.val = succ.val;
    if (succParent === curr) {
      curr.right = succ.right;
    } else {
      succParent.left = succ.right;
    }
  }

  root = treeRef.root;
  pseudo.highlight(2);
  renderAVL();
  await runner.sleep(speed.duration(400), token);

  await rebalanceAncestors(rebalanceChain, token, { isDelete: true });

  status.set(
    root
      ? `Deleted ${val} and rebalanced AVL Tree! Root = ${root.val}, Height = ${getH(root)}.`
      : `Deleted last node ${val}. AVL Tree is now empty.`,
    'success'
  );
  logger.log(`AVL Delete(${val}) complete`, 'warning');
  if (rawVal === null) valInput.value = '';
}

async function runClassicSequence(externalToken = null) {
  const token = externalToken ?? runner.begin();
  root = null;
  rotCounts = { LL: 0, RR: 0, LR: 0, RL: 0, total: 0 };
  renderAVL();

  const seq = [10, 20, 30, 40, 50, 25];
  status.set('⚡ Running classic AVL sequence: [10, 20, 30, 40, 50, 25] — watch RR, RR, and RL rotations!', 'info');
  logger.log('Started preset sequence [10, 20, 30, 40, 50, 25]', 'info');
  await runner.sleep(speed.duration(650), token);

  for (const val of seq) {
    await insertAVL(val, token, { fastPath: true });
    await runner.sleep(speed.duration(450), token);
  }

  status.set(
    `Sequence [10, 20, 30, 40, 50, 25] complete! Final Root = ${root.val}, Height = ${getH(root)}, Rotations: RR=${rotCounts.RR}, RL=${rotCounts.RL} (Total=${rotCounts.total}).`,
    'success'
  );
}

// Synchronous AVL insert used by Build Random & Compare mode
function insertAVLSync(node, val, stats = null) {
  if (!node) return new AVLNode(val);
  if (val < node.val) node.left = insertAVLSync(node.left, val, stats);
  else if (val > node.val) node.right = insertAVLSync(node.right, val, stats);
  else return node;

  recomputeHeights(node);
  const bf = getBF(node);

  if (bf > 1 && getBF(node.left) >= 0) {
    if (stats) { stats.LL++; stats.total++; }
    return rotateRight(node);
  }
  if (bf < -1 && getBF(node.right) <= 0) {
    if (stats) { stats.RR++; stats.total++; }
    return rotateLeft(node);
  }
  if (bf > 1 && getBF(node.left) < 0) {
    node.left = rotateLeft(node.left);
    if (stats) { stats.LR++; stats.total += 2; }
    return rotateRight(node);
  }
  if (bf < -1 && getBF(node.right) > 0) {
    node.right = rotateRight(node.right);
    if (stats) { stats.RL++; stats.total += 2; }
    return rotateLeft(node);
  }
  return node;
}

function insertPlainBSTSync(node, val) {
  if (!node) return new AVLNode(val);
  if (val < node.val) node.left = insertPlainBSTSync(node.left, val);
  else if (val > node.val) node.right = insertPlainBSTSync(node.right, val);
  recomputeHeights(node);
  return node;
}

function buildRandomAVL() {
  runner.cancel();
  updateDemoButton(false);
  root = null;
  rotCounts = { LL: 0, RR: 0, LR: 0, RL: 0, total: 0 };
  const pool = new Set();
  while (pool.size < 9) pool.add(Math.floor(Math.random() * 88) + 10);
  pool.forEach((v) => {
    root = insertAVLSync(root, v, rotCounts);
  });
  renderAVL();
  status.set(`Built random 9-node AVL Tree (Height = ${getH(root)}, ${rotCounts.total} rotations applied).`, 'info');
  logger.log(`Built random AVL Tree (9 nodes, H=${getH(root)})`, 'info');
}

// ---------- Side-by-Side BST vs AVL Comparison Mode ----------

function updateCompareHUD() {
  recomputeHeights(cmpBstRoot);
  recomputeHeights(cmpAvlRoot);
  cmpBstH.textContent = String(getH(cmpBstRoot));
  cmpBstN.textContent = String(getCount(cmpBstRoot));
  cmpAvlH.textContent = String(getH(cmpAvlRoot));
  cmpAvlRot.textContent = String(cmpAvlRotCount);
}

function enterCompareMode() {
  if (compareMode) return;
  runner.cancel();
  updateDemoButton(false);
  compareMode = true;

  modeSingleBtn.classList.remove('active');
  modeSingleBtn.setAttribute('aria-pressed', 'false');
  modeCompareBtn.classList.add('active');
  modeCompareBtn.setAttribute('aria-pressed', 'true');

  singleStage.hidden = true;
  compareStage.classList.add('active');
  singleControls.hidden = true;
  compareControls.hidden = false;

  // Create dual Three.js scenes cleanly
  cmpBstScene = createSceneManager(document.getElementById('cmp-bst-canvas'), {
    cameraPosition: [0, 1.5, 16.5],
    cameraTarget: [0, 0, 0],
    gridY: -6.5,
  });
  cmpAvlScene = createSceneManager(document.getElementById('cmp-avl-canvas'), {
    cameraPosition: [0, 1.5, 14.5],
    cameraTarget: [0, 0, 0],
    gridY: -6.5,
  });

  cmpBstRoot = null;
  cmpAvlRoot = null;
  cmpAvlRotCount = 0;
  setAlgo('compare', 1);
  updateCompareHUD();
  renderTreeInto(cmpBstScene, cmpBstRoot, { showBF: false, compact: true });
  renderTreeInto(cmpAvlScene, cmpAvlRoot, { showBF: true, compact: true });

  // Immediately kick off the side-by-side race so classroom audience sees it right away!
  safeRun(() => runComparisonRace())();
}

function exitCompareMode() {
  if (!compareMode) return;
  runner.cancel();
  updateDemoButton(false);
  compareMode = false;

  modeSingleBtn.classList.add('active');
  modeSingleBtn.setAttribute('aria-pressed', 'true');
  modeCompareBtn.classList.remove('active');
  modeCompareBtn.setAttribute('aria-pressed', 'false');

  // Dispose secondary WebGL renderers cleanly — zero leaked contexts!
  cmpBstScene?.destroy();
  cmpAvlScene?.destroy();
  cmpBstScene = null;
  cmpAvlScene = null;

  compareStage.classList.remove('active');
  singleStage.hidden = false;
  compareControls.hidden = true;
  singleControls.hidden = false;

  sceneMgr.handleResize();
  setAlgo('insert', null);
  renderAVL();
  status.set('Returned to Single AVL Tree mode.', 'info');
}

async function runComparisonRace(externalToken = null) {
  if (!compareMode || !cmpBstScene || !cmpAvlScene) return;
  const token = externalToken ?? runner.begin();
  setAlgo('compare', 2);

  cmpBstRoot = null;
  cmpAvlRoot = null;
  cmpAvlRotCount = 0;
  updateCompareHUD();

  const seq = [10, 20, 30, 40, 50, 60, 70];
  status.set('⚖ Racing sorted sequence [10, 20, 30, 40, 50, 60, 70] in Plain BST vs. AVL Tree...', 'info');
  logger.log('Started BST vs AVL sorted sequence race [10..70]', 'info');

  for (const val of seq) {
    // 1. Insert into Plain BST (degenerates into a straight diagonal stick!)
    pseudo.highlight(3);
    cmpBstRoot = insertPlainBSTSync(cmpBstRoot, val);
    renderTreeInto(cmpBstScene, cmpBstRoot, {
      showBF: false,
      compact: true,
      nodeColors: new Map([[cmpBstRoot.id, COLORS.orange]]),
    });

    // 2. Insert into AVL Tree (smoothly rotates to stay balanced!)
    pseudo.highlight(4);
    const oldAvlLayout = computeLayout(cmpAvlRoot, true);
    const beforeStats = { LL: 0, RR: 0, LR: 0, RL: 0, total: 0 };
    cmpAvlRoot = insertAVLSync(cmpAvlRoot, val, beforeStats);
    cmpAvlRotCount += beforeStats.total;
    updateCompareHUD();

    if (beforeStats.total > 0) {
      status.set(
        `Inserted ${val}: Plain BST height jumped to ${getH(cmpBstRoot)} (skewed!), while AVL rotated (RR) to stay at height ${getH(cmpAvlRoot)}!`,
        'warning'
      );
      await animateRotationTransition(cmpAvlScene, oldAvlLayout, cmpAvlRoot, token, {
        compact: true,
        showBF: true,
      });
    } else {
      renderTreeInto(cmpAvlScene, cmpAvlRoot, { showBF: true, compact: true });
      status.set(`Inserted ${val} into both trees — BST Height: ${getH(cmpBstRoot)} vs AVL Height: ${getH(cmpAvlRoot)}.`, 'info');
    }

    renderTreeInto(cmpAvlScene, cmpAvlRoot, { showBF: true, compact: true });
    await runner.sleep(speed.duration(520), token);
  }

  pseudo.highlight(5);
  status.set(
    `⚖ Race Complete! Same sorted keys [10..70]: Plain BST collapsed to Height ${getH(cmpBstRoot)} (O(n)) vs. AVL Tree compact at Height ${getH(cmpAvlRoot)} (O(log n)) with ${cmpAvlRotCount} rotations!`,
    'success'
  );
  logger.log(`BST vs AVL: BST H=${getH(cmpBstRoot)} vs AVL H=${getH(cmpAvlRoot)} (${cmpAvlRotCount} rotations)`, 'success');
}

function updateDemoButton(active) {
  demoBtn.textContent = active ? '■ Stop Demo' : '▶ Run Demo';
  demoBtn.classList.toggle('btn-danger', active);
  demoBtn.classList.toggle('btn-purple', !active);
}

async function runDemo() {
  if (runner.isDemoRunning()) {
    runner.cancel();
    updateDemoButton(false);
    if (!compareMode) renderAVL();
    status.set('Demo stopped.', 'info');
    return;
  }

  if (compareMode) exitCompareMode();
  const token = runner.begin(true);
  updateDemoButton(true);

  try {
    await runClassicSequence(token);
    await runner.sleep(speed.duration(1100), token);

    // Also demonstrate LL and LR cases cleanly!
    status.set('🎬 Demo: Now inserting 5 and 2 to trigger a Left-Left (LL) Right Rotation...', 'info');
    await runner.sleep(speed.duration(700), token);
    await insertAVL(5, token, { fastPath: true });
    await insertAVL(2, token, { fastPath: true });
    await runner.sleep(speed.duration(900), token);

    status.set('🎬 Demo complete! Switch to "⚖ BST vs AVL" mode above to see sorted input side-by-side.', 'success');
  } catch (err) {
    if (!isCancelledError(err)) {
      console.error(err);
      status.set('Demo interrupted by error.', 'error');
    }
  } finally {
    runner.endDemo(token);
    updateDemoButton(false);
  }
}

function safeRun(fn) {
  return async () => {
    updateDemoButton(false);
    try {
      await fn();
    } catch (err) {
      if (!isCancelledError(err)) {
        console.error(err);
        status.set('Operation error occurred.', 'error');
      }
    }
  };
}

// Event bindings
modeSingleBtn.addEventListener('click', exitCompareMode);
modeCompareBtn.addEventListener('click', enterCompareMode);

document.getElementById('btn-insert').addEventListener('click', safeRun(() => insertAVL()));
document.getElementById('btn-search').addEventListener('click', safeRun(() => searchAVL()));
document.getElementById('btn-delete').addEventListener('click', safeRun(() => deleteAVL()));
document.getElementById('btn-preset-seq').addEventListener('click', safeRun(() => runClassicSequence()));
document.getElementById('btn-random').addEventListener('click', buildRandomAVL);

document.getElementById('btn-clear').addEventListener('click', () => {
  runner.cancel();
  updateDemoButton(false);
  root = null;
  rotCounts = { LL: 0, RR: 0, LR: 0, RL: 0, total: 0 };
  renderAVL();
  status.set('Cleared AVL Tree and reset rotation counter.', 'warning');
  logger.log('Cleared AVL Tree', 'warning');
});

document.getElementById('btn-run-compare').addEventListener('click', safeRun(() => runComparisonRace()));
document.getElementById('btn-clear-compare').addEventListener('click', () => {
  runner.cancel();
  cmpBstRoot = null;
  cmpAvlRoot = null;
  cmpAvlRotCount = 0;
  updateCompareHUD();
  if (cmpBstScene) renderTreeInto(cmpBstScene, null, { showBF: false, compact: true });
  if (cmpAvlScene) renderTreeInto(cmpAvlScene, null, { showBF: true, compact: true });
  status.set('Cleared comparison viewports.', 'info');
});

demoBtn.addEventListener('click', runDemo);
bindEnterKey(valInput, safeRun(() => insertAVL()));

// Initialize with a clean starter AVL tree
[30, 20, 40, 10, 25, 50].forEach((v) => {
  root = insertAVLSync(root, v, null);
});
setAlgo('insert', null);
renderAVL();
logger.log('Initialized starter AVL Tree [30, 20, 40, 10, 25, 50]', 'info');
