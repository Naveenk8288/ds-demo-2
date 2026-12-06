/**
 * DS Visualizer 3D — Binary Tree Visualizer
 * Supports level-order insert, deepest-rightmost delete, random & shape presets,
 * clickable 3D node relationship inspector (parent/children/sibling),
 * root/leaf highlights, live properties, and automated Tree Type classification.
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
    title: 'Pseudocode — Level-Order Insert',
    lines: [
      'if root == NULL: root = new Node(val); return',
      'queue = [root]',
      'while queue is not empty:',
      '    curr = queue.dequeue()',
      '    if curr.left == NULL: curr.left = new Node(val); return',
      '    else: queue.enqueue(curr.left)',
      '    if curr.right == NULL: curr.right = new Node(val); return',
      '    else: queue.enqueue(curr.right)',
    ],
  },
  delete: {
    title: 'Pseudocode — Binary Tree Delete',
    lines: [
      'if root == NULL: error("Empty tree")',
      'BFS to locate target node AND deepest rightmost node',
      'if target == NULL: error("Value not found")',
      'if target is the only node: root = NULL; return',
      'target.val = deepestNode.val',
      'remove deepestNode from its parent',
    ],
  },
  identify: {
    title: 'Pseudocode — Identify Binary Tree Type',
    lines: [
      'Full: every node has 0 or 2 children',
      'Complete: BFS sees no non-null node after first NULL',
      'Perfect: nodeCount == (2^height - 1)',
      'Balanced: |height(L) - height(R)| <= 1 for all nodes',
      'Skewed: all nodes go only Left (or only Right)',
      'Degenerate: every internal node has exactly 1 child',
    ],
  },
};

// Tree Node model
let nextId = 1;
class BTNode {
  constructor(val) {
    this.id = nextId++;
    this.val = val;
    this.left = null;
    this.right = null;
  }
}

let root = null;
let highlightRootOn = false;
let highlightLeavesOn = false;
let selectedNodeId = null;

// DOM
const canvasMount = document.getElementById('bt-canvas');
const hudNodes = document.getElementById('hud-nodes');
const hudHeight = document.getElementById('hud-height');
const hudLeaves = document.getElementById('hud-leaves');
const hudInternal = document.getElementById('hud-internal');

const valInput = document.getElementById('bt-value');
const typeBadgesEl = document.getElementById('type-badges');
const nodeInspectorEl = document.getElementById('node-inspector');
const btnHlRoot = document.getElementById('btn-hl-root');
const btnHlLeaves = document.getElementById('btn-hl-leaves');
const demoBtn = document.getElementById('btn-run-demo');

const status = createStatusBar(document.getElementById('status-bar'));
const logger = createLogger(document.getElementById('op-log'), document.getElementById('btn-clear-log'));
const pseudo = createPseudocode(document.getElementById('pseudo-box'), document.getElementById('pseudo-title'));
const speed = createSpeedController(document.getElementById('bt-speed'), document.getElementById('bt-speed-val'));
const runner = createAsyncRunner();

// Three.js Scene
const sceneMgr = createSceneManager(canvasMount, {
  cameraPosition: [0, 2.5, 16.5],
  cameraTarget: [0, 0, 0],
  gridY: -5.2,
});

bindSceneToolbar(sceneMgr, {
  resetBtn: document.getElementById('btn-reset-view'),
  rotateBtn: document.getElementById('btn-auto-rotate'),
  defaultPos: [0, 2.5, 16.5],
  defaultTarget: [0, 0, 0],
});

// Shared sphere geometry for crisp 60 fps rendering
const SHARED_SPHERE_GEO = new THREE.SphereGeometry(0.55, 28, 28);
const SHARED_RING_GEO = new THREE.TorusGeometry(0.72, 0.06, 12, 32);

let meshById = new Map(); // id -> { mesh, mat, node, pos, depth, parent }
let pickableMeshes = [];

function setAlgo(key, line = null) {
  const algo = ALGORITHMS[key];
  if (!algo) return;
  pseudo.setAlgorithm(algo.title, algo.lines);
  pseudo.highlight(line);
}

// ---------- Tree Metrics & Analysis ----------

function getAllNodes(node, depth = 0, parent = null, out = []) {
  if (!node) return out;
  out.push({ node, depth, parent });
  getAllNodes(node.left, depth + 1, node, out);
  getAllNodes(node.right, depth + 1, node, out);
  return out;
}

function getHeight(node) {
  if (!node) return 0;
  return 1 + Math.max(getHeight(node.left), getHeight(node.right));
}

function getProperties() {
  const list = getAllNodes(root);
  const count = list.length;
  const height = getHeight(root);
  let leaves = 0;
  list.forEach(({ node }) => {
    if (!node.left && !node.right) leaves++;
  });
  return {
    count,
    height,
    leaves,
    internal: Math.max(0, count - leaves),
  };
}

function analyzeTreeTypes() {
  const props = getProperties();
  if (props.count === 0) {
    return { empty: true, matches: [], details: [] };
  }

  const all = getAllNodes(root);

  // Full: every node has 0 or 2 children
  const isFull = all.every(({ node }) => (node.left === null) === (node.right === null));

  // Complete: BFS sees no non-null child after first missing child
  let isComplete = true;
  let seenNull = false;
  const q = [root];
  while (q.length > 0) {
    const cur = q.shift();
    if (!cur) {
      seenNull = true;
    } else {
      if (seenNull) {
        isComplete = false;
        break;
      }
      q.push(cur.left, cur.right);
    }
  }

  // Perfect: count == 2^height - 1
  const isPerfect = props.count === Math.pow(2, props.height) - 1;

  // Balanced: |h(L) - h(R)| <= 1 for every node
  let isBalanced = true;
  const checkBal = (n) => {
    if (!n) return 0;
    const lh = checkBal(n.left);
    const rh = checkBal(n.right);
    if (Math.abs(lh - rh) > 1) isBalanced = false;
    return 1 + Math.max(lh, rh);
  };
  checkBal(root);

  // Skewed & Degenerate (meaningful when count >= 2)
  const isLeftSkewed = props.count >= 2 && all.every(({ node }) => node.right === null);
  const isRightSkewed = props.count >= 2 && all.every(({ node }) => node.left === null);
  const isDegenerate =
    props.count >= 2 &&
    all.every(({ node }) => !(node.left && node.right));

  const results = [
    { name: 'Full', ok: isFull, desc: 'Every node has 0 or 2 children' },
    { name: 'Complete', ok: isComplete, desc: 'All levels filled left-to-right' },
    { name: 'Perfect', ok: isPerfect, desc: `All levels full (n = 2^${props.height} − 1)` },
    { name: 'Balanced', ok: isBalanced, desc: '|height(L) − height(R)| ≤ 1 everywhere' },
    { name: 'Left-Skewed', ok: isLeftSkewed, desc: 'Only left children present' },
    { name: 'Right-Skewed', ok: isRightSkewed, desc: 'Only right children present' },
    { name: 'Degenerate', ok: isDegenerate, desc: 'Each internal node has 1 child (linked list shape)' },
  ];

  return {
    empty: false,
    matches: results.filter((r) => r.ok),
    results,
  };
}

/**
 * Inorder X + Level Y layout guarantees zero overlap for ANY binary tree shape.
 */
function computeLayout(treeRoot) {
  const positions = new Map();
  if (!treeRoot) return positions;

  let col = 0;
  let maxDepth = 0;
  const meta = [];

  const inorder = (node, depth, parent) => {
    if (!node) return;
    if (depth > maxDepth) maxDepth = depth;
    inorder(node.left, depth + 1, node);
    meta.push({ node, col: col++, depth, parent });
    inorder(node.right, depth + 1, node);
  };
  inorder(treeRoot, 0, null);

  const count = meta.length;
  const xStep = count > 22 ? 1.1 : count > 13 ? 1.38 : 1.85;
  const yStep = maxDepth > 5 ? 1.65 : 2.1;

  meta.forEach(({ node, col: c, depth, parent }) => {
    const x = (c - (count - 1) / 2) * xStep;
    const y = (maxDepth / 2 - depth) * yStep;
    positions.set(node.id, {
      pos: new THREE.Vector3(x, y, 0),
      depth,
      parent,
      node,
    });
  });

  return positions;
}

function updateHUD() {
  const p = getProperties();
  hudNodes.textContent = String(p.count);
  hudHeight.textContent = String(p.height);
  hudLeaves.textContent = String(p.leaves);
  hudInternal.textContent = String(p.internal);
}

/**
 * Rebuilds the 3D Binary Tree cleanly with active highlights & inspector overlays.
 */
function renderTree(overrideColors = new Map()) {
  clearGroup(sceneMgr.rootGroup);
  meshById.clear();
  pickableMeshes = [];
  updateHUD();

  if (!root) {
    sceneMgr.rootGroup.add(createLabel('Empty Binary Tree', 'ds-label', [0, 0.5, 0]));
    return;
  }

  const layout = computeLayout(root);

  // Build relationship color map if a node is clicked
  const relColors = new Map();
  let selectedEntry = null;
  if (selectedNodeId !== null && layout.has(selectedNodeId)) {
    selectedEntry = layout.get(selectedNodeId);
    const n = selectedEntry.node;
    relColors.set(n.id, COLORS.cyan);
    if (selectedEntry.parent) {
      relColors.set(selectedEntry.parent.id, COLORS.purple);
      const sibling =
        selectedEntry.parent.left === n ? selectedEntry.parent.right : selectedEntry.parent.left;
      if (sibling) relColors.set(sibling.id, COLORS.orange);
    }
    if (n.left) relColors.set(n.left.id, COLORS.green);
    if (n.right) relColors.set(n.right.id, COLORS.green);
  }

  // Render Edges first
  layout.forEach(({ node, pos }) => {
    [node.left, node.right].forEach((child) => {
      if (!child) return;
      const childPos = layout.get(child.id).pos;
      const isRelEdge =
        selectedEntry &&
        (node.id === selectedNodeId || child.id === selectedNodeId);
      const edge = createDynamicEdge(isRelEdge ? 0.09 : 0.065, isRelEdge ? COLORS.cyan : COLORS.edgeDark);
      updateDynamicEdge(edge, pos, childPos);
      sceneMgr.rootGroup.add(edge);
    });
  });

  // Render Node Spheres
  layout.forEach(({ node, pos, depth, parent }) => {
    const isLeaf = !node.left && !node.right;
    const isRoot = node === root;

    let color = COLORS.blue;
    if (highlightLeavesOn && isLeaf) color = COLORS.green;
    if (highlightRootOn && isRoot) color = COLORS.orange;
    if (relColors.has(node.id)) color = relColors.get(node.id);
    if (overrideColors.has(node.id)) color = overrideColors.get(node.id);

    const isEmphasized =
      overrideColors.has(node.id) ||
      relColors.has(node.id) ||
      (highlightRootOn && isRoot) ||
      (highlightLeavesOn && isLeaf);

    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.25,
      metalness: 0.2,
      emissive: color,
      emissiveIntensity: isEmphasized ? 0.42 : 0.14,
    });

    const mesh = new THREE.Mesh(SHARED_SPHERE_GEO, mat);
    mesh.userData = { sharedGeometry: true, nodeId: node.id };
    mesh.position.copy(pos);

    // Label
    mesh.add(createLabel(String(node.val), 'ds-label ds-label-node', [0, 0, 0.72]));

    // Selection glow ring
    if (node.id === selectedNodeId) {
      const ringMat = new THREE.MeshBasicMaterial({ color: COLORS.cyan, transparent: true, opacity: 0.9 });
      const ring = new THREE.Mesh(SHARED_RING_GEO, ringMat);
      ring.userData.sharedGeometry = true;
      mesh.add(ring);
    }

    // Root badge if root highlight enabled
    if (isRoot && highlightRootOn) {
      mesh.add(createLabel('ROOT', 'ds-marker ds-marker-tail', [0, 0.95, 0]));
    } else if (isLeaf && highlightLeavesOn) {
      mesh.add(createLabel('LEAF', 'ds-bf-badge bf-ok', [0, -0.92, 0]));
    }

    sceneMgr.rootGroup.add(mesh);
    meshById.set(node.id, { mesh, mat, node, pos, depth, parent });
    pickableMeshes.push(mesh);
  });
}

function updateSelectedInspector() {
  if (selectedNodeId === null || !meshById.has(selectedNodeId)) {
    nodeInspectorEl.innerHTML =
      '<p style="margin: 0; color: var(--text-muted);">Click any sphere in the 3D scene to highlight its <strong>Parent</strong> (purple), <strong>Children</strong> (green), and <strong>Sibling</strong> (orange).</p>';
    return;
  }

  const info = meshById.get(selectedNodeId);
  const { node, depth, parent } = info;
  const sibling = parent ? (parent.left === node ? parent.right : parent.left) : null;
  const subHeight = getHeight(node);
  const role = !parent ? 'Root' : !node.left && !node.right ? 'Leaf Node' : 'Internal Node';

  nodeInspectorEl.innerHTML = `
    <h3 style="margin-bottom: 0.45rem;">Node <code>${node.val}</code> (${role})</h3>
    <ul>
      <li><strong>Depth / Level:</strong> Depth ${depth} (Level ${depth + 1}) · Subtree Height: ${subHeight}</li>
      <li><strong>Parent (Purple):</strong> ${parent ? `<code>${parent.val}</code>` : 'None (Root)'}</li>
      <li><strong>Children (Green):</strong> Left = ${node.left ? `<code>${node.left.val}</code>` : 'NULL'}, Right = ${node.right ? `<code>${node.right.val}</code>` : 'NULL'}</li>
      <li><strong>Sibling (Orange):</strong> ${sibling ? `<code>${sibling.val}</code>` : 'None'}</li>
    </ul>
  `;
}

// Click sphere to inspect relationships
sceneMgr.enablePicking(
  () => pickableMeshes,
  (hitMesh) => {
    const id = hitMesh.userData.nodeId;
    if (id === undefined) return;
    selectedNodeId = selectedNodeId === id ? null : id;
    renderTree();
    updateSelectedInspector();
    if (selectedNodeId !== null && meshById.has(selectedNodeId)) {
      const { node, parent } = meshById.get(selectedNodeId);
      const sibling = parent ? (parent.left === node ? parent.right : parent.left) : null;
      status.set(
        `Inspecting Node ${node.val} — Parent: ${parent ? parent.val : 'None'}, Left: ${node.left ? node.left.val : 'NULL'}, Right: ${node.right ? node.right.val : 'NULL'}, Sibling: ${sibling ? sibling.val : 'None'}.`,
        'info'
      );
    }
  }
);

// ---------- Operations ----------

function insertLevelOrderSync(val) {
  const newNode = new BTNode(val);
  if (!root) {
    root = newNode;
    return newNode;
  }
  const q = [root];
  while (q.length > 0) {
    const cur = q.shift();
    if (!cur.left) {
      cur.left = newNode;
      return newNode;
    }
    q.push(cur.left);
    if (!cur.right) {
      cur.right = newNode;
      return newNode;
    }
    q.push(cur.right);
  }
  return newNode;
}

async function insertNode(rawVal = null, externalToken = null) {
  let val = rawVal;
  if (val === null) {
    const parsed = parseIntInput(valInput, { label: 'Value' });
    if (!parsed.ok) {
      status.set(parsed.error, 'error');
      return;
    }
    val = parsed.value;
  }

  const props = getProperties();
  if (props.count >= MAX_NODES) {
    status.set(`Maximum limit of ${MAX_NODES} nodes (5 full levels) reached for classroom readability.`, 'warning');
    return;
  }

  const token = externalToken ?? runner.begin();
  setAlgo('insert', 1);

  if (!root) {
    root = new BTNode(val);
    renderTree(new Map([[root.id, COLORS.green]]));
    status.set(`Inserted ${val} as the ROOT node!`, 'success');
    logger.log(`Insert(${val}) as Root`, 'success');
    if (rawVal === null) valInput.value = '';
    return;
  }

  // Animate BFS level-order slot search
  setAlgo('insert', 2);
  const q = [root];
  let parentFound = null;
  let side = null;

  while (q.length > 0) {
    const cur = q.shift();
    pseudo.highlight(4);
    renderTree(new Map([[cur.id, COLORS.orange]]));
    status.set(`BFS checking node ${cur.val} for an open child slot...`, 'info');
    await runner.sleep(speed.duration(260), token);

    if (!cur.left) {
      pseudo.highlight(5);
      parentFound = cur;
      side = 'left';
      break;
    }
    q.push(cur.left);

    if (!cur.right) {
      pseudo.highlight(7);
      parentFound = cur;
      side = 'right';
      break;
    }
    q.push(cur.right);
  }

  const created = new BTNode(val);
  parentFound[side] = created;
  selectedNodeId = null;
  renderTree(new Map([[created.id, COLORS.green]]));
  status.set(`Inserted ${val} as the ${side} child of ${parentFound.val} (level-order).`, 'success');
  logger.log(`Insert(${val}) → ${side} child of ${parentFound.val}`, 'success');
  await runner.sleep(speed.duration(450), token);
  renderTree();
  if (rawVal === null) valInput.value = '';
}

async function deleteNode(rawVal = null, externalToken = null) {
  let val = rawVal;
  if (val === null) {
    const parsed = parseIntInput(valInput, { label: 'Value' });
    if (!parsed.ok) {
      status.set(parsed.error, 'error');
      return;
    }
    val = parsed.value;
  }

  const token = externalToken ?? runner.begin();
  setAlgo('delete', 1);

  if (!root) {
    status.set('Cannot delete from an empty Binary Tree.', 'error');
    logger.log(`Delete(${val}) failed — tree is empty`, 'error');
    return;
  }

  // BFS to find target and deepest rightmost node + its parent
  pseudo.highlight(2);
  let target = null;
  let deepest = null;
  let deepestParent = null;
  const q = [{ node: root, parent: null }];

  while (q.length > 0) {
    const { node, parent } = q.shift();
    if (node.val === val && !target) target = node;
    deepest = node;
    deepestParent = parent;
    if (node.left) q.push({ node: node.left, parent: node });
    if (node.right) q.push({ node: node.right, parent: node });
  }

  if (!target) {
    pseudo.highlight(3);
    status.set(`Value ${val} not found in the Binary Tree.`, 'error');
    logger.log(`Delete(${val}) — not found`, 'error');
    return;
  }

  selectedNodeId = null;
  if (target === root && !root.left && !root.right) {
    pseudo.highlight(4);
    renderTree(new Map([[root.id, COLORS.red]]));
    await runner.sleep(speed.duration(420), token);
    root = null;
    renderTree();
    updateSelectedInspector();
    status.set(`Deleted root node ${val}. Tree is now empty.`, 'warning');
    logger.log(`Delete(${val}) — tree now empty`, 'warning');
    if (rawVal === null) valInput.value = '';
    return;
  }

  const hl = new Map();
  hl.set(target.id, COLORS.red);
  if (deepest !== target) hl.set(deepest.id, COLORS.purple);
  renderTree(hl);
  status.set(
    deepest === target
      ? `Found deepest node ${val} — removing directly...`
      : `Found ${val} (red). Replacing with deepest rightmost node ${deepest.val} (purple)...`,
    'warning'
  );
  await runner.sleep(speed.duration(680), token);

  pseudo.highlight(5);
  target.val = deepest.val;
  pseudo.highlight(6);
  if (deepestParent) {
    if (deepestParent.right === deepest) deepestParent.right = null;
    else if (deepestParent.left === deepest) deepestParent.left = null;
  }

  renderTree(new Map([[target.id, COLORS.green]]));
  updateSelectedInspector();
  status.set(`Deleted ${val} from Binary Tree (replaced with deepest rightmost node ${deepest.val}).`, 'success');
  logger.log(`Delete(${val}) succeeded`, 'warning');
  await runner.sleep(speed.duration(480), token);
  renderTree();
  if (rawVal === null) valInput.value = '';
}

function showIdentifyTypes() {
  setAlgo('identify', 1);
  const analysis = analyzeTreeTypes();
  typeBadgesEl.innerHTML = '';

  if (analysis.empty) {
    typeBadgesEl.innerHTML = '<span class="type-badge no">Empty Tree — insert nodes first</span>';
    status.set('Tree is empty — insert nodes to classify its type.', 'warning');
    return;
  }

  analysis.results.forEach((r) => {
    const span = document.createElement('span');
    span.className = `type-badge ${r.ok ? 'yes' : 'no'}`;
    span.title = r.desc;
    span.textContent = `${r.ok ? '✓' : '✕'} ${r.name}`;
    typeBadgesEl.appendChild(span);
  });

  const matchedNames = analysis.matches.map((m) => m.name);
  const summary =
    matchedNames.length > 0
      ? `Tree Type Identified: ${matchedNames.join(', ')}.`
      : 'General Binary Tree (none of the strict special subtypes match).';
  status.set(summary, 'success');
  logger.log(summary, 'info');
}

function showPropertiesSummary() {
  const p = getProperties();
  if (p.count === 0) {
    status.set('Tree is empty: 0 nodes, Height = 0, Leaves = 0.', 'warning');
    return;
  }
  const msg = `Properties → Nodes: ${p.count} | Height: ${p.height} | Leaves: ${p.leaves} | Internal Nodes: ${p.internal} | Root: ${root.val}`;
  status.set(msg, 'info');
  logger.log(msg, 'info');
}

function buildPreset(kind) {
  runner.cancel();
  updateDemoButton(false);
  selectedNodeId = null;
  root = null;

  if (kind === 'perfect') {
    [10, 20, 30, 40, 50, 60, 70].forEach(insertLevelOrderSync);
    status.set('Built a 7-node Perfect Binary Tree (also Full, Complete, and Balanced!).', 'info');
    logger.log('Loaded Perfect Binary Tree (7 nodes)', 'info');
  } else if (kind === 'skewed') {
    let cur = (root = new BTNode(10));
    [20, 30, 40, 50].forEach((v) => {
      cur.left = new BTNode(v);
      cur = cur.left;
    });
    status.set('Built a 5-node Left-Skewed (Degenerate) Binary Tree.', 'info');
    logger.log('Loaded Left-Skewed Binary Tree (5 nodes)', 'info');
  } else if (kind === 'full') {
    // Full but NOT Complete (root -> L, R; R -> RL, RR)
    root = new BTNode(1);
    root.left = new BTNode(2);
    root.right = new BTNode(3);
    root.right.left = new BTNode(4);
    root.right.right = new BTNode(5);
    status.set('Built a Full (but non-Complete) 5-node Binary Tree — click Identify Tree Type!', 'info');
    logger.log('Loaded Full (non-Complete) Binary Tree', 'info');
  } else {
    // Random tree with 7..12 unique values
    const count = Math.floor(Math.random() * 6) + 7;
    const pool = new Set();
    while (pool.size < count) pool.add(Math.floor(Math.random() * 90) + 10);
    pool.forEach(insertLevelOrderSync);
    status.set(`Built a random ${count}-node Complete Binary Tree (level-order).`, 'info');
    logger.log(`Built random Binary Tree (${count} nodes)`, 'info');
  }

  renderTree();
  updateSelectedInspector();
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
    renderTree();
    status.set('Demo stopped.', 'info');
    return;
  }

  const token = runner.begin(true);
  updateDemoButton(true);

  try {
    root = null;
    selectedNodeId = null;
    highlightRootOn = false;
    highlightLeavesOn = false;
    renderTree();
    status.set('🎬 Demo: Building a Binary Tree level-by-level via BFS insertion...', 'info');
    await runner.sleep(speed.duration(700), token);

    for (const v of [10, 20, 30, 40, 50, 60, 70]) {
      await insertNode(v, token);
      await runner.sleep(speed.duration(220), token);
    }

    status.set('🎬 Demo: Identifying tree type — 7 nodes across 3 levels makes it Perfect, Complete, Full & Balanced!', 'info');
    showIdentifyTypes();
    await runner.sleep(speed.duration(1200), token);

    // Highlight root & leaves
    highlightRootOn = true;
    highlightLeavesOn = true;
    btnHlRoot.classList.add('is-active');
    btnHlLeaves.classList.add('is-active');
    renderTree();
    status.set('🎬 Demo: Highlighting the Root (orange) and all 4 Leaf nodes (green).', 'info');
    await runner.sleep(speed.duration(1300), token);

    // Inspect node 20's relationships
    highlightRootOn = false;
    highlightLeavesOn = false;
    btnHlRoot.classList.remove('is-active');
    btnHlLeaves.classList.remove('is-active');
    selectedNodeId = root.left.id;
    renderTree();
    updateSelectedInspector();
    status.set('🎬 Demo: Selecting Node 20 highlights Parent (10, purple), Children (40 & 50, green), and Sibling (30, orange)!', 'info');
    await runner.sleep(speed.duration(1500), token);

    await deleteNode(20, token);
    showIdentifyTypes();
    status.set('🎬 Demo complete! Click any sphere or try the Skewed / Full presets to explore further.', 'success');
  } catch (err) {
    if (!isCancelledError(err)) {
      console.error(err);
      status.set('Demo error occurred.', 'error');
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
document.getElementById('btn-insert').addEventListener('click', safeRun(() => insertNode()));
document.getElementById('btn-delete').addEventListener('click', safeRun(() => deleteNode()));
bindEnterKey(valInput, safeRun(() => insertNode()));

document.getElementById('btn-random').addEventListener('click', () => buildPreset('random'));
document.getElementById('preset-perfect').addEventListener('click', () => buildPreset('perfect'));
document.getElementById('preset-skewed').addEventListener('click', () => buildPreset('skewed'));
document.getElementById('preset-full').addEventListener('click', () => buildPreset('full'));

document.getElementById('btn-clear').addEventListener('click', () => {
  runner.cancel();
  updateDemoButton(false);
  root = null;
  selectedNodeId = null;
  renderTree();
  updateSelectedInspector();
  typeBadgesEl.innerHTML = '<span style="color: var(--text-muted); font-size: 0.9rem;">Tree cleared.</span>';
  status.set('Cleared Binary Tree.', 'warning');
  logger.log('Cleared Binary Tree', 'warning');
});

document.getElementById('btn-identify').addEventListener('click', showIdentifyTypes);
document.getElementById('btn-show-props').addEventListener('click', showPropertiesSummary);

btnHlRoot.addEventListener('click', () => {
  highlightRootOn = !highlightRootOn;
  btnHlRoot.classList.toggle('is-active', highlightRootOn);
  btnHlRoot.setAttribute('aria-pressed', String(highlightRootOn));
  renderTree();
});

btnHlLeaves.addEventListener('click', () => {
  highlightLeavesOn = !highlightLeavesOn;
  btnHlLeaves.classList.toggle('is-active', highlightLeavesOn);
  btnHlLeaves.setAttribute('aria-pressed', String(highlightLeavesOn));
  renderTree();
});

demoBtn.addEventListener('click', runDemo);

// Initial tree
setAlgo('insert', null);
buildPreset('perfect');
showIdentifyTypes();
