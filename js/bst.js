/**
 * DS Visualizer 3D — Binary Search Tree (BST) Visualizer
 * Features animated node-by-node comparison path with live narration,
 * Insert (duplicate rejection), Search, Delete (all 3 cases including
 * highlighted Inorder Successor), Find Min, Find Max, Skew detection, and Run Demo.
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
  search: {
    title: 'Pseudocode — BST Search',
    lines: [
      'curr = root',
      'while curr != NULL:',
      '    if key == curr.val: return FOUND',
      '    else if key < curr.val: curr = curr.left',
      '    else: curr = curr.right',
      'return NOT_FOUND',
    ],
  },
  insert: {
    title: 'Pseudocode — BST Insert',
    lines: [
      'if root == NULL: root = new Node(key); return',
      'curr = root',
      'while true:',
      '    if key == curr.val: reject duplicate',
      '    if key < curr.val: go left (insert if NULL)',
      '    else: go right (insert if NULL)',
    ],
  },
  delete: {
    title: 'Pseudocode — BST Delete (3 Cases)',
    lines: [
      'Locate node with target key along BST path',
      'Case 1 (Leaf): unlink node from parent',
      'Case 2 (1 Child): replace node with its sole child',
      'Case 3 (2 Children): walk right, then leftmost -> Successor',
      '    copy successor.val into target node',
      '    delete original successor node',
    ],
  },
  minMax: {
    title: 'Pseudocode — Find Min / Find Max',
    lines: [
      'if root == NULL: error("Empty tree")',
      'curr = root',
      'while nextChild(curr) != NULL:',
      '    curr = nextChild(curr)  // left for Min, right for Max',
      'return curr.val',
    ],
  },
};

let nextId = 1;
class BSTNode {
  constructor(val) {
    this.id = nextId++;
    this.val = val;
    this.left = null;
    this.right = null;
  }
}

let root = null;

// DOM
const canvasMount = document.getElementById('bst-canvas');
const hudNodes = document.getElementById('hud-nodes');
const hudHeight = document.getElementById('hud-height');
const hudOptimal = document.getElementById('hud-optimal');
const hudSkewPill = document.getElementById('hud-skew-pill');
const valInput = document.getElementById('bst-value');
const demoBtn = document.getElementById('btn-run-demo');

const status = createStatusBar(document.getElementById('status-bar'));
const logger = createLogger(document.getElementById('op-log'), document.getElementById('btn-clear-log'));
const pseudo = createPseudocode(document.getElementById('pseudo-box'), document.getElementById('pseudo-title'));
const speed = createSpeedController(document.getElementById('bst-speed'), document.getElementById('bst-speed-val'));
const runner = createAsyncRunner();

// Three.js Scene
const sceneMgr = createSceneManager(canvasMount, {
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

const SHARED_SPHERE_GEO = new THREE.SphereGeometry(0.55, 28, 28);

function setAlgo(key, line = null) {
  const algo = ALGORITHMS[key];
  if (!algo) return;
  pseudo.setAlgorithm(algo.title, algo.lines);
  pseudo.highlight(line);
}

function getHeight(node) {
  if (!node) return 0;
  return 1 + Math.max(getHeight(node.left), getHeight(node.right));
}

function getCount(node) {
  if (!node) return 0;
  return 1 + getCount(node.left) + getCount(node.right);
}

function checkSkewed() {
  const n = getCount(root);
  const h = getHeight(root);
  const opt = n === 0 ? 0 : Math.floor(Math.log2(n)) + 1;
  const skewed = n >= 4 && h >= opt + 2;
  return { n, h, opt, skewed };
}

function updateHUD() {
  const { n, h, opt, skewed } = checkSkewed();
  hudNodes.textContent = String(n);
  hudHeight.textContent = String(h);
  hudOptimal.textContent = String(opt);
  hudSkewPill.hidden = !skewed;
}

function computeLayout(treeRoot) {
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
  const xStep = count > 22 ? 1.1 : count > 13 ? 1.4 : 1.85;
  const yStep = maxDepth > 5 ? 1.65 : 2.05;

  meta.forEach(({ node, col: c, depth }) => {
    const x = (c - (count - 1) / 2) * xStep;
    const y = (maxDepth / 2 - depth) * yStep;
    positions.set(node.id, { pos: new THREE.Vector3(x, y, 0), node, depth });
  });
  return positions;
}

/**
 * Renders the BST in 3D with optional node color overrides, highlighted path edges, and custom node badges.
 */
function renderBST(nodeColors = new Map(), edgePairs = new Set(), badges = new Map()) {
  clearGroup(sceneMgr.rootGroup);
  updateHUD();

  if (!root) {
    sceneMgr.rootGroup.add(createLabel('Empty BST', 'ds-label', [0, 0.5, 0]));
    return;
  }

  const layout = computeLayout(root);

  // Edges
  layout.forEach(({ node, pos }) => {
    [node.left, node.right].forEach((child) => {
      if (!child) return;
      const childPos = layout.get(child.id).pos;
      const key = `${node.id}->${child.id}`;
      const isActive = edgePairs.has(key);
      const edge = createDynamicEdge(
        isActive ? 0.1 : 0.065,
        isActive ? COLORS.cyan : COLORS.edgeDark
      );
      if (isActive) {
        edge.material.emissive.setHex(COLORS.cyan);
        edge.material.emissiveIntensity = 0.5;
      }
      updateDynamicEdge(edge, pos, childPos);
      sceneMgr.rootGroup.add(edge);
    });
  });

  // Nodes
  layout.forEach(({ node, pos }) => {
    const color = nodeColors.get(node.id) ?? COLORS.blue;
    const emphasized = nodeColors.has(node.id);
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.25,
      metalness: 0.2,
      emissive: color,
      emissiveIntensity: emphasized ? 0.45 : 0.14,
    });

    const mesh = new THREE.Mesh(SHARED_SPHERE_GEO, mat);
    mesh.userData.sharedGeometry = true;
    mesh.position.copy(pos);
    if (emphasized) mesh.scale.setScalar(1.1);

    mesh.add(createLabel(String(node.val), 'ds-label ds-label-node', [0, 0, 0.72]));

    if (badges.has(node.id)) {
      const b = badges.get(node.id);
      mesh.add(createLabel(b.text, b.cls || 'ds-marker ds-marker-both', [0, 0.95, 0]));
    }

    sceneMgr.rootGroup.add(mesh);
  });
}

function insertSync(val) {
  if (!root) {
    root = new BSTNode(val);
    return true;
  }
  let curr = root;
  while (true) {
    if (val === curr.val) return false;
    if (val < curr.val) {
      if (!curr.left) {
        curr.left = new BSTNode(val);
        return true;
      }
      curr = curr.left;
    } else {
      if (!curr.right) {
        curr.right = new BSTNode(val);
        return true;
      }
      curr = curr.right;
    }
  }
}

// ---------- Animated Operations ----------

async function insertAnimated(rawVal = null, externalToken = null) {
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
    root = new BSTNode(val);
    renderBST(new Map([[root.id, COLORS.green]]));
    status.set(`Inserted ${val} as the ROOT of the BST.`, 'success');
    logger.log(`Insert(${val}) → Root`, 'success');
    if (rawVal === null) valInput.value = '';
    return;
  }

  const visitedColors = new Map();
  const pathEdges = new Set();
  let curr = root;
  let steps = 0;

  while (curr) {
    steps++;
    const stepColors = new Map(visitedColors);
    stepColors.set(curr.id, COLORS.orange);
    renderBST(stepColors, pathEdges);

    if (val === curr.val) {
      pseudo.highlight(4);
      stepColors.set(curr.id, COLORS.red);
      renderBST(stepColors, pathEdges);
      status.set(`Duplicate value ${val} already exists in the BST — duplicates are rejected.`, 'error');
      logger.log(`Insert(${val}) rejected — duplicate`, 'error');
      await runner.sleep(speed.duration(700), token);
      renderBST();
      return;
    }

    if (val < curr.val) {
      pseudo.highlight(5);
      status.set(`${val} < ${curr.val} → go LEFT`, 'info');
      await runner.sleep(speed.duration(520), token);
      visitedColors.set(curr.id, COLORS.cyan);
      if (!curr.left) {
        const created = new BSTNode(val);
        curr.left = created;
        pathEdges.add(`${curr.id}->${created.id}`);
        visitedColors.set(created.id, COLORS.green);
        renderBST(visitedColors, pathEdges);
        break;
      }
      pathEdges.add(`${curr.id}->${curr.left.id}`);
      curr = curr.left;
    } else {
      pseudo.highlight(6);
      status.set(`${val} > ${curr.val} → go RIGHT`, 'info');
      await runner.sleep(speed.duration(520), token);
      visitedColors.set(curr.id, COLORS.cyan);
      if (!curr.right) {
        const created = new BSTNode(val);
        curr.right = created;
        pathEdges.add(`${curr.id}->${created.id}`);
        visitedColors.set(created.id, COLORS.green);
        renderBST(visitedColors, pathEdges);
        break;
      }
      pathEdges.add(`${curr.id}->${curr.right.id}`);
      curr = curr.right;
    }
  }

  const { skewed, h, opt } = checkSkewed();
  if (skewed) {
    status.set(
      `Inserted ${val} (${steps} comparisons). ⚠️ Warning: Tree is skewed (height ${h} vs optimal ${opt}) — performance degrades toward O(n)!`,
      'warning'
    );
  } else {
    status.set(`Inserted ${val} cleanly after ${steps} comparison${steps === 1 ? '' : 's'}.`, 'success');
  }
  logger.log(`Insert(${val}) in ${steps} steps (H=${h})`, skewed ? 'warning' : 'success');

  await runner.sleep(speed.duration(550), token);
  renderBST();
  if (rawVal === null) valInput.value = '';
}

async function searchAnimated(rawVal = null, externalToken = null) {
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
    status.set('Cannot search: BST is empty.', 'error');
    return;
  }

  const visitedColors = new Map();
  const pathEdges = new Set();
  let curr = root;
  let comparisons = 0;

  while (curr) {
    comparisons++;
    pseudo.highlight(2);
    const stepColors = new Map(visitedColors);
    stepColors.set(curr.id, COLORS.orange);
    renderBST(stepColors, pathEdges);

    if (val === curr.val) {
      pseudo.highlight(3);
      stepColors.set(curr.id, COLORS.green);
      renderBST(stepColors, pathEdges, new Map([[curr.id, { text: 'FOUND', cls: 'ds-bf-badge bf-ok' }]]));
      status.set(`Found ${val} in ${comparisons} comparison${comparisons === 1 ? '' : 's'}!`, 'success');
      logger.log(`Search(${val}) → Found (${comparisons} cmp)`, 'success');
      return;
    }

    if (val < curr.val) {
      pseudo.highlight(4);
      status.set(`Comparing ${val} with ${curr.val}: ${val} < ${curr.val} → go LEFT`, 'info');
      await runner.sleep(speed.duration(560), token);
      visitedColors.set(curr.id, COLORS.cyan);
      if (curr.left) pathEdges.add(`${curr.id}->${curr.left.id}`);
      curr = curr.left;
    } else {
      pseudo.highlight(5);
      status.set(`Comparing ${val} with ${curr.val}: ${val} > ${curr.val} → go RIGHT`, 'info');
      await runner.sleep(speed.duration(560), token);
      visitedColors.set(curr.id, COLORS.cyan);
      if (curr.right) pathEdges.add(`${curr.id}->${curr.right.id}`);
      curr = curr.right;
    }
  }

  pseudo.highlight(6);
  renderBST(visitedColors, pathEdges);
  status.set(`Value ${val} not found in BST (reached NULL after ${comparisons} comparisons).`, 'error');
  logger.log(`Search(${val}) → Not found`, 'error');
  await runner.sleep(speed.duration(700), token);
  renderBST();
}

async function deleteAnimated(rawVal = null, externalToken = null) {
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
    status.set('Cannot delete from an empty BST.', 'error');
    logger.log(`Delete(${val}) failed — empty tree`, 'error');
    return;
  }

  // Step 1: Locate target and its parent
  const visitedColors = new Map();
  const pathEdges = new Set();
  let parent = null;
  let curr = root;

  while (curr && curr.val !== val) {
    const stepColors = new Map(visitedColors);
    stepColors.set(curr.id, COLORS.orange);
    renderBST(stepColors, pathEdges);
    const goLeft = val < curr.val;
    status.set(`Locating ${val}: ${val} ${goLeft ? '<' : '>'} ${curr.val} → go ${goLeft ? 'LEFT' : 'RIGHT'}`, 'info');
    await runner.sleep(speed.duration(440), token);
    visitedColors.set(curr.id, COLORS.cyan);
    parent = curr;
    const next = goLeft ? curr.left : curr.right;
    if (next) pathEdges.add(`${curr.id}->${next.id}`);
    curr = next;
  }

  if (!curr) {
    renderBST();
    status.set(`Value ${val} not found — cannot delete.`, 'error');
    logger.log(`Delete(${val}) — not found`, 'error');
    return;
  }

  // Case 1: Leaf node (0 children)
  if (!curr.left && !curr.right) {
    pseudo.highlight(2);
    renderBST(
      new Map([[curr.id, COLORS.red]]),
      pathEdges,
      new Map([[curr.id, { text: 'CASE 1: LEAF', cls: 'ds-bf-badge bf-bad' }]])
    );
    status.set(`Case 1 (Leaf Node): ${val} has no children — removing directly!`, 'warning');
    await runner.sleep(speed.duration(800), token);

    if (!parent) root = null;
    else if (parent.left === curr) parent.left = null;
    else parent.right = null;

    renderBST();
    status.set(`Deleted leaf node ${val}.`, 'success');
    logger.log(`Delete(${val}) [Case 1: Leaf]`, 'warning');
    if (rawVal === null) valInput.value = '';
    return;
  }

  // Case 2: One child
  if (!curr.left || !curr.right) {
    pseudo.highlight(3);
    const child = curr.left || curr.right;
    const colors = new Map([
      [curr.id, COLORS.red],
      [child.id, COLORS.green],
    ]);
    const badges = new Map([
      [curr.id, { text: 'CASE 2: 1 CHILD', cls: 'ds-bf-badge bf-bad' }],
      [child.id, { text: 'PROMOTED', cls: 'ds-bf-badge bf-ok' }],
    ]);
    renderBST(colors, new Set([`${curr.id}->${child.id}`]), badges);
    status.set(`Case 2 (One Child): bypassing ${val} and promoting its child ${child.val}!`, 'warning');
    await runner.sleep(speed.duration(950), token);

    if (!parent) root = child;
    else if (parent.left === curr) parent.left = child;
    else parent.right = child;

    renderBST(new Map([[child.id, COLORS.green]]));
    status.set(`Deleted ${val} and promoted child ${child.val}.`, 'success');
    logger.log(`Delete(${val}) [Case 2: 1 Child → promoted ${child.val}]`, 'warning');
    await runner.sleep(speed.duration(500), token);
    renderBST();
    if (rawVal === null) valInput.value = '';
    return;
  }

  // Case 3: Two children — find Inorder Successor (leftmost node in right subtree)
  pseudo.highlight(4);
  const colors = new Map([[curr.id, COLORS.red]]);
  const succEdges = new Set([`${curr.id}->${curr.right.id}`]);
  renderBST(
    colors,
    succEdges,
    new Map([[curr.id, { text: 'CASE 3: 2 CHILDREN', cls: 'ds-bf-badge bf-bad' }]])
  );
  status.set(`Case 3 (Two Children): searching right subtree of ${val} for its Inorder Successor...`, 'warning');
  await runner.sleep(speed.duration(750), token);

  let succParent = curr;
  let succ = curr.right;
  while (succ.left) {
    colors.set(succ.id, COLORS.purple);
    succEdges.add(`${succ.id}->${succ.left.id}`);
    renderBST(colors, succEdges);
    status.set(`Finding leftmost node in right subtree: ${succ.val} has left child ${succ.left.val}...`, 'info');
    await runner.sleep(speed.duration(520), token);
    succParent = succ;
    succ = succ.left;
  }

  colors.set(succ.id, COLORS.purple);
  renderBST(
    colors,
    succEdges,
    new Map([
      [curr.id, { text: 'TARGET', cls: 'ds-bf-badge bf-bad' }],
      [succ.id, { text: 'INORDER SUCCESSOR', cls: 'ds-marker ds-marker-both' }],
    ])
  );
  status.set(`Inorder Successor is ${succ.val}! Copying ${succ.val} into ${val}'s node and removing original ${succ.val}...`, 'warning');
  pseudo.highlight(5);
  await runner.sleep(speed.duration(1000), token);

  // Copy value & unlink successor
  const succVal = succ.val;
  curr.val = succVal;
  pseudo.highlight(6);
  if (succParent === curr) {
    curr.right = succ.right;
  } else {
    succParent.left = succ.right;
  }

  renderBST(new Map([[curr.id, COLORS.green]]));
  status.set(`Deleted ${val} via Case 3 (replaced with Inorder Successor ${succVal}).`, 'success');
  logger.log(`Delete(${val}) [Case 3: Successor ${succVal}]`, 'warning');
  await runner.sleep(speed.duration(600), token);
  renderBST();
  if (rawVal === null) valInput.value = '';
}

async function findExtreme(findMax = false, externalToken = null) {
  const token = externalToken ?? runner.begin();
  setAlgo('minMax', 1);
  if (!root) {
    status.set(`Cannot find ${findMax ? 'Max' : 'Min'}: BST is empty.`, 'error');
    return;
  }

  const colors = new Map();
  const edges = new Set();
  let curr = root;

  while (curr) {
    pseudo.highlight(3);
    colors.set(curr.id, COLORS.orange);
    renderBST(colors, edges);
    const next = findMax ? curr.right : curr.left;
    if (!next) break;
    status.set(`Walking ${findMax ? 'RIGHT' : 'LEFT'} from ${curr.val} → ${next.val}...`, 'info');
    await runner.sleep(speed.duration(480), token);
    colors.set(curr.id, COLORS.cyan);
    edges.add(`${curr.id}->${next.id}`);
    curr = next;
  }

  pseudo.highlight(5);
  colors.set(curr.id, COLORS.green);
  renderBST(
    colors,
    edges,
    new Map([[curr.id, { text: findMax ? 'MAXIMUM' : 'MINIMUM', cls: 'ds-bf-badge bf-ok' }]])
  );
  status.set(`${findMax ? 'Maximum' : 'Minimum'} value in BST is ${curr.val}!`, 'success');
  logger.log(`Find ${findMax ? 'Max' : 'Min'}() → ${curr.val}`, 'success');
}

function buildRandomBST() {
  runner.cancel();
  updateDemoButton(false);
  root = null;
  // Seed root near middle for a nicely balanced random classroom tree
  const rootVal = Math.floor(Math.random() * 20) + 40;
  insertSync(rootVal);
  const targetCount = 9;
  let attempts = 0;
  while (getCount(root) < targetCount && attempts < 80) {
    attempts++;
    insertSync(Math.floor(Math.random() * 88) + 10);
  }
  renderBST();
  status.set(`Built a random ${getCount(root)}-node BST (Height = ${getHeight(root)}).`, 'info');
  logger.log(`Built random BST (${getCount(root)} nodes)`, 'info');
}

async function showSkewPreset() {
  const token = runner.begin();
  updateDemoButton(false);
  root = null;
  renderBST();
  status.set('Inserting sorted sequence [10, 20, 30, 40, 50, 60] — watch the BST degenerate into a skewed chain!', 'warning');
  for (const v of [10, 20, 30, 40, 50, 60]) {
    insertSync(v);
    renderBST();
    await runner.sleep(speed.duration(260), token);
  }
  status.set('⚠️ Worst-case Skewed BST! Sorted input produced Height = 6 (optimal = 3). See Module 05 (AVL) to fix this automatically!', 'warning');
  logger.log('Built sorted skewed BST [10..60] (Height = 6)', 'warning');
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
    renderBST();
    status.set('Demo stopped.', 'info');
    return;
  }

  const token = runner.begin(true);
  updateDemoButton(true);

  try {
    root = null;
    [50, 30, 70, 20, 40, 60, 80].forEach(insertSync);
    renderBST();
    status.set('🎬 Demo: Loaded a balanced 7-node BST rooted at 50.', 'info');
    await runner.sleep(speed.duration(1000), token);

    status.set('🎬 Demo: Inserting 45 — watch each left/right comparison!', 'info');
    await runner.sleep(speed.duration(650), token);
    await insertAnimated(45, token);
    await runner.sleep(speed.duration(600), token);

    await searchAnimated(60, token);
    await runner.sleep(speed.duration(800), token);

    await findExtreme(false, token);
    await runner.sleep(speed.duration(800), token);

    status.set('🎬 Demo: Deleting 30 (Two Children — Case 3) using its Inorder Successor (40)!', 'info');
    await runner.sleep(speed.duration(700), token);
    await deleteAnimated(30, token);

    status.set('🎬 Demo complete! Try "Insert Sorted (Show Skew)" to see worst-case O(n) degradation.', 'success');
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

// Event Listeners
document.getElementById('btn-insert').addEventListener('click', safeRun(() => insertAnimated()));
document.getElementById('btn-search').addEventListener('click', safeRun(() => searchAnimated()));
document.getElementById('btn-delete').addEventListener('click', safeRun(() => deleteAnimated()));
document.getElementById('btn-min').addEventListener('click', safeRun(() => findExtreme(false)));
document.getElementById('btn-max').addEventListener('click', safeRun(() => findExtreme(true)));
document.getElementById('btn-random').addEventListener('click', buildRandomBST);
document.getElementById('btn-skew-preset').addEventListener('click', safeRun(() => showSkewPreset()));
document.getElementById('btn-clear').addEventListener('click', () => {
  runner.cancel();
  updateDemoButton(false);
  root = null;
  renderBST();
  status.set('Cleared BST.', 'warning');
  logger.log('Cleared BST', 'warning');
});
demoBtn.addEventListener('click', runDemo);
bindEnterKey(valInput, safeRun(() => insertAnimated()));

// Initial balanced BST
[50, 30, 70, 20, 40, 60, 80].forEach(insertSync);
setAlgo('search', null);
renderBST();
logger.log('Initialized sample BST [50, 30, 70, 20, 40, 60, 80]', 'info');
