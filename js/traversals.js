/**
 * DS Visualizer 3D — Tree Traversals (Inorder, Preorder, Postorder, Level-Order)
 * Pre-computes exact deterministic step traces so Play, Pause, Step Forward,
 * Reset, Call Stack / BFS Queue visualization, glowing 3D pointer movement,
 * numbered visit badges (#1, #2...), pseudocode highlighting, and Compare Mode
 * stay 100% synchronized.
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

const TRAVERSAL_META = {
  inorder: {
    label: 'Inorder (L-N-R)',
    strategy: 'DFS · Left → Node → Right',
    useCase: 'Produces sorted output on a BST',
    structTitle: 'Recursion Call Stack (Top ↑)',
    structBadge: 'DFS Stack',
    isBFS: false,
    pseudoTitle: 'Pseudocode — Inorder Traversal (L-N-R)',
    lines: [
      'function inorder(node):',
      '    if node == NULL: return',
      '    inorder(node.left)        // 1. Explore Left',
      '    visit(node.val)           // 2. Emit Current',
      '    inorder(node.right)       // 3. Explore Right',
      '    return to parent',
    ],
  },
  preorder: {
    label: 'Preorder (N-L-R)',
    strategy: 'DFS · Node → Left → Right',
    useCase: 'Copying / serializing a tree; prefix expressions',
    structTitle: 'Recursion Call Stack (Top ↑)',
    structBadge: 'DFS Stack',
    isBFS: false,
    pseudoTitle: 'Pseudocode — Preorder Traversal (N-L-R)',
    lines: [
      'function preorder(node):',
      '    if node == NULL: return',
      '    visit(node.val)           // 1. Emit Current First',
      '    preorder(node.left)       // 2. Explore Left',
      '    preorder(node.right)      // 3. Explore Right',
      '    return to parent',
    ],
  },
  postorder: {
    label: 'Postorder (L-R-N)',
    strategy: 'DFS · Left → Right → Node',
    useCase: 'Deleting a tree bottom-up; postfix evaluation',
    structTitle: 'Recursion Call Stack (Top ↑)',
    structBadge: 'DFS Stack',
    isBFS: false,
    pseudoTitle: 'Pseudocode — Postorder Traversal (L-R-N)',
    lines: [
      'function postorder(node):',
      '    if node == NULL: return',
      '    postorder(node.left)      // 1. Explore Left',
      '    postorder(node.right)     // 2. Explore Right',
      '    visit(node.val)           // 3. Emit Current Last',
      '    return to parent',
    ],
  },
  levelorder: {
    label: 'Level-Order (BFS)',
    strategy: 'BFS · Level by Level (FIFO Queue)',
    useCase: 'Shortest-path level search; level serialization',
    structTitle: 'BFS Queue (Front → Rear)',
    structBadge: 'FIFO Queue',
    isBFS: true,
    pseudoTitle: 'Pseudocode — Level-Order Traversal (BFS)',
    lines: [
      'if root == NULL: return',
      'queue = [root]',
      'while queue is not empty:',
      '    curr = queue.dequeue()',
      '    visit(curr.val)',
      '    if curr.left:  queue.enqueue(curr.left)',
      '    if curr.right: queue.enqueue(curr.right)',
    ],
  },
};

let nextId = 1;
class TNode {
  constructor(val) {
    this.id = nextId++;
    this.val = val;
    this.left = null;
    this.right = null;
  }
}

// State
let root = null;
let currentType = 'inorder';
let traceSteps = [];
let stepIndex = -1; // -1 means initial reset state before step 0
let isPlaying = false;

// DOM
const canvasMount = document.getElementById('trav-canvas');
const hudMode = document.getElementById('hud-mode');
const hudStep = document.getElementById('hud-step');
const hudVisited = document.getElementById('hud-visited');
const hudTotal = document.getElementById('hud-total');

const outputSeqEl = document.getElementById('output-sequence');
const outputCountBadge = document.getElementById('output-count-badge');
const structTitleEl = document.getElementById('struct-title');
const structBadgeEl = document.getElementById('struct-badge');
const structViewEl = document.getElementById('struct-view');
const compareCard = document.getElementById('compare-card');
const compareTbody = document.getElementById('compare-tbody');

const btnPlay = document.getElementById('btn-play');
const btnPause = document.getElementById('btn-pause');
const btnStep = document.getElementById('btn-step');
const btnResetWalk = document.getElementById('btn-reset-walk');
const btnToggleCompare = document.getElementById('btn-toggle-compare');
const demoBtn = document.getElementById('btn-run-demo');
const valInput = document.getElementById('trav-value');

const modeButtons = {
  inorder: document.getElementById('trav-inorder'),
  preorder: document.getElementById('trav-preorder'),
  postorder: document.getElementById('trav-postorder'),
  levelorder: document.getElementById('trav-levelorder'),
};

const status = createStatusBar(document.getElementById('status-bar'));
const logger = createLogger(document.getElementById('op-log'), document.getElementById('btn-clear-log'));
const pseudo = createPseudocode(document.getElementById('pseudo-box'), document.getElementById('pseudo-title'));
const speed = createSpeedController(document.getElementById('trav-speed'), document.getElementById('trav-speed-val'));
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

const SHARED_SPHERE_GEO = new THREE.SphereGeometry(0.55, 28, 28);
let nodeVisuals = new Map(); // id -> { mesh, mat, pos, badgeObj }
let pointerGroup = null;

// Gentle pointer halo rotation
sceneMgr.onFrame((dt) => {
  if (pointerGroup && pointerGroup.visible) {
    pointerGroup.rotation.y += dt * 2.4;
  }
});

// ---------- Tree Helpers ----------

function getCount(n) {
  if (!n) return 0;
  return 1 + getCount(n.left) + getCount(n.right);
}

function insertBSTSync(val) {
  if (!root) {
    root = new TNode(val);
    return true;
  }
  let curr = root;
  while (true) {
    if (val === curr.val) return false;
    if (val < curr.val) {
      if (!curr.left) {
        curr.left = new TNode(val);
        return true;
      }
      curr = curr.left;
    } else {
      if (!curr.right) {
        curr.right = new TNode(val);
        return true;
      }
      curr = curr.right;
    }
  }
}

function deleteBSTSync(node, val) {
  if (!node) return { node: null, deleted: false };
  if (val < node.val) {
    const res = deleteBSTSync(node.left, val);
    node.left = res.node;
    return { node, deleted: res.deleted };
  }
  if (val > node.val) {
    const res = deleteBSTSync(node.right, val);
    node.right = res.node;
    return { node, deleted: res.deleted };
  }
  if (!node.left) return { node: node.right, deleted: true };
  if (!node.right) return { node: node.left, deleted: true };
  let succ = node.right;
  while (succ.left) succ = succ.left;
  node.val = succ.val;
  const res = deleteBSTSync(node.right, succ.val);
  node.right = res.node;
  return { node, deleted: true };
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
  const xStep = count > 22 ? 1.1 : count > 13 ? 1.4 : 1.9;
  const yStep = maxDepth > 5 ? 1.65 : 2.1;

  meta.forEach(({ node, col: c, depth }) => {
    const x = (c - (count - 1) / 2) * xStep;
    const y = (maxDepth / 2 - depth) * yStep;
    positions.set(node.id, { pos: new THREE.Vector3(x, y, 0), node, depth });
  });
  return positions;
}

// Pure traversal output calculators (for Compare All 4 table)
function calcOutputs(treeRoot) {
  const res = { inorder: [], preorder: [], postorder: [], levelorder: [] };
  if (!treeRoot) return res;

  const dfsIn = (n) => { if (!n) return; dfsIn(n.left); res.inorder.push(n.val); dfsIn(n.right); };
  const dfsPre = (n) => { if (!n) return; res.preorder.push(n.val); dfsPre(n.left); dfsPre(n.right); };
  const dfsPost = (n) => { if (!n) return; dfsPost(n.left); dfsPost(n.right); res.postorder.push(n.val); };

  dfsIn(treeRoot);
  dfsPre(treeRoot);
  dfsPost(treeRoot);

  const q = [treeRoot];
  while (q.length > 0) {
    const cur = q.shift();
    res.levelorder.push(cur.val);
    if (cur.left) q.push(cur.left);
    if (cur.right) q.push(cur.right);
  }
  return res;
}

/**
 * Generates a granular step-by-step trace for the chosen traversal so Play/Pause/Step work seamlessly.
 */
function buildTrace(type, treeRoot) {
  const steps = [];
  if (!treeRoot) return steps;

  const visitedOrder = new Map(); // nodeId -> 1-based visit number
  const output = [];

  const snapshot = (activeNodeId, structure, structureNodeIds, pseudoLine, narration) => {
    steps.push({
      activeNodeId,
      visitedOrder: new Map(visitedOrder),
      output: [...output],
      structure: [...structure],
      structureNodeIds: new Set(structureNodeIds),
      pseudoLine,
      narration,
    });
  };

  if (type === 'levelorder') {
    const q = [treeRoot];
    snapshot(
      treeRoot.id,
      q.map((n) => String(n.val)),
      q.map((n) => n.id),
      2,
      `Enqueued root ${treeRoot.val} into the BFS Queue.`
    );

    while (q.length > 0) {
      const curr = q.shift();
      visitedOrder.set(curr.id, output.length + 1);
      output.push(curr.val);
      snapshot(
        curr.id,
        q.map((n) => String(n.val)),
        q.map((n) => n.id),
        5,
        `Dequeued & visited #${output.length}: ${curr.val}`
      );

      if (curr.left) {
        q.push(curr.left);
        snapshot(
          curr.id,
          q.map((n) => String(n.val)),
          q.map((n) => n.id),
          6,
          `Enqueued left child ${curr.left.val} of ${curr.val}.`
        );
      }
      if (curr.right) {
        q.push(curr.right);
        snapshot(
          curr.id,
          q.map((n) => String(n.val)),
          q.map((n) => n.id),
          7,
          `Enqueued right child ${curr.right.val} of ${curr.val}.`
        );
      }
    }
    return steps;
  }

  // DFS trace with real Call Stack frames
  const callStack = []; // { label, id }
  const fnName = type;

  const pushFrame = (node) => callStack.push({ label: `${fnName}(${node.val})`, id: node.id });
  const popFrame = () => callStack.pop();
  const stackLabels = () => callStack.map((f) => f.label);
  const stackIds = () => callStack.map((f) => f.id);

  const walk = (node) => {
    if (!node) return;
    pushFrame(node);

    if (type === 'preorder') {
      visitedOrder.set(node.id, output.length + 1);
      output.push(node.val);
      snapshot(
        node.id,
        stackLabels(),
        stackIds(),
        3,
        `Preorder: Visit #${output.length} → ${node.val} immediately upon entering!`
      );

      if (node.left) {
        snapshot(node.id, stackLabels(), stackIds(), 4, `Recursing LEFT from ${node.val} → ${node.left.val}...`);
        walk(node.left);
      }
      if (node.right) {
        snapshot(node.id, stackLabels(), stackIds(), 5, `Recursing RIGHT from ${node.val} → ${node.right.val}...`);
        walk(node.right);
      }
    } else if (type === 'inorder') {
      snapshot(
        node.id,
        stackLabels(),
        stackIds(),
        3,
        node.left
          ? `Entered ${node.val}: recursing LEFT to ${node.left.val} first...`
          : `Entered ${node.val}: no left child — ready to visit ${node.val}.`
      );
      if (node.left) walk(node.left);

      visitedOrder.set(node.id, output.length + 1);
      output.push(node.val);
      snapshot(
        node.id,
        stackLabels(),
        stackIds(),
        4,
        `Inorder: Visit #${output.length} → ${node.val} (Left subtree finished)!`
      );

      if (node.right) {
        snapshot(node.id, stackLabels(), stackIds(), 5, `Recursing RIGHT from ${node.val} → ${node.right.val}...`);
        walk(node.right);
      }
    } else if (type === 'postorder') {
      snapshot(
        node.id,
        stackLabels(),
        stackIds(),
        3,
        node.left
          ? `Entered ${node.val}: recursing LEFT to ${node.left.val} first...`
          : `Entered ${node.val}: no left child, checking right child...`
      );
      if (node.left) walk(node.left);

      if (node.right) {
        snapshot(node.id, stackLabels(), stackIds(), 4, `Recursing RIGHT from ${node.val} → ${node.right.val}...`);
        walk(node.right);
      }

      visitedOrder.set(node.id, output.length + 1);
      output.push(node.val);
      snapshot(
        node.id,
        stackLabels(),
        stackIds(),
        5,
        `Postorder: Visit #${output.length} → ${node.val} (both subtrees finished)!`
      );
    }

    popFrame();
    if (callStack.length > 0) {
      const parentFrame = callStack[callStack.length - 1];
      snapshot(
        parentFrame.id,
        stackLabels(),
        stackIds(),
        6,
        `Finished ${fnName}(${node.val}), popping stack frame back to ${parentFrame.label}.`
      );
    }
  };

  walk(treeRoot);
  return steps;
}

// ---------- 3D Rendering ----------

function buildTreeScene() {
  clearGroup(sceneMgr.rootGroup);
  nodeVisuals.clear();
  pointerGroup = null;

  const total = getCount(root);
  hudTotal.textContent = String(total);

  if (!root) {
    sceneMgr.rootGroup.add(createLabel('Empty Tree — Add nodes or click Sample (7)', 'ds-label', [0, 0.5, 0]));
    return;
  }

  const layout = computeLayout(root);

  // Edges
  layout.forEach(({ node, pos }) => {
    [node.left, node.right].forEach((child) => {
      if (!child) return;
      const edge = createDynamicEdge(0.065, COLORS.edgeDark);
      updateDynamicEdge(edge, pos, layout.get(child.id).pos);
      sceneMgr.rootGroup.add(edge);
    });
  });

  // Nodes
  layout.forEach(({ node, pos }) => {
    const mat = new THREE.MeshStandardMaterial({
      color: COLORS.blue,
      roughness: 0.25,
      metalness: 0.2,
      emissive: COLORS.blue,
      emissiveIntensity: 0.14,
    });
    const mesh = new THREE.Mesh(SHARED_SPHERE_GEO, mat);
    mesh.userData.sharedGeometry = true;
    mesh.position.copy(pos);
    mesh.add(createLabel(String(node.val), 'ds-label ds-label-node', [0, 0, 0.72]));

    // Pre-create hidden visit-order badge (#1, #2...) for flicker-free updates
    const badgeObj = createLabel('', 'ds-visit-badge', [0, 0.9, 0]);
    badgeObj.visible = false;
    mesh.add(badgeObj);

    sceneMgr.rootGroup.add(mesh);
    nodeVisuals.set(node.id, { mesh, mat, pos, badgeObj, node });
  });

  // Glowing 3D traversal pointer ring
  pointerGroup = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.82, 0.075, 14, 36),
    new THREE.MeshStandardMaterial({
      color: COLORS.yellow,
      emissive: COLORS.orange,
      emissiveIntensity: 0.9,
      roughness: 0.15,
    })
  );
  const orb = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 16, 16),
    new THREE.MeshBasicMaterial({ color: COLORS.cyan })
  );
  orb.position.set(0.82, 0, 0);
  pointerGroup.add(ring, orb);
  pointerGroup.visible = false;
  sceneMgr.rootGroup.add(pointerGroup);
}

/**
 * Updates Compare All 4 table cleanly for the current tree.
 */
function renderCompareTable() {
  const outputs = calcOutputs(root);
  compareTbody.innerHTML = '';

  const orderKeys = ['inorder', 'preorder', 'postorder', 'levelorder'];
  orderKeys.forEach((key) => {
    const meta = TRAVERSAL_META[key];
    const seq = outputs[key];
    const tr = document.createElement('tr');
    if (key === currentType) tr.className = 'row-highlight';

    const seqText = seq.length > 0 ? seq.join(' → ') : '— (empty tree)';
    tr.innerHTML = `
      <td><strong>${meta.label}</strong></td>
      <td>${meta.strategy}</td>
      <td><code style="font-weight: 700; color: var(--accent-cyan);">${seqText}</code></td>
      <td>${meta.useCase}</td>
      <td><button class="btn btn-sm btn-primary" type="button" data-play-mode="${key}">▶ Play</button></td>
    `;
    compareTbody.appendChild(tr);
  });

  compareTbody.querySelectorAll('[data-play-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-play-mode');
      selectMode(mode);
      safeRun(() => playTraversal())();
    });
  });
}

/**
 * Renders visual state for a specific step index (with optional smooth pointer tween).
 */
async function applyStep(idx, token = null, animatePointer = false) {
  const meta = TRAVERSAL_META[currentType];
  hudMode.textContent = meta.label;
  hudStep.textContent = `${Math.max(0, idx + 1)} / ${traceSteps.length}`;

  if (idx < 0 || traceSteps.length === 0) {
    // Reset visual state
    nodeVisuals.forEach((nv) => {
      nv.mat.color.setHex(COLORS.blue);
      nv.mat.emissive.setHex(COLORS.blue);
      nv.mat.emissiveIntensity = 0.14;
      nv.mesh.scale.setScalar(1);
      nv.badgeObj.visible = false;
    });
    if (pointerGroup) pointerGroup.visible = false;
    hudVisited.textContent = '0';
    outputCountBadge.textContent = '0 visited';
    outputSeqEl.innerHTML = '<span style="color: var(--text-muted); font-size: 0.9rem;">Press Play or Step to build the traversal output sequence.</span>';
    structViewEl.className = meta.isBFS ? 'queue-list' : 'stack-list';
    structViewEl.innerHTML = `<span style="color: var(--text-muted); font-size: 0.88rem;">${meta.isBFS ? 'Queue is empty.' : 'Call stack is idle.'}</span>`;
    pseudo.highlight(null);
    return;
  }

  const st = traceSteps[idx];
  const activeVisual = nodeVisuals.get(st.activeNodeId);

  // Move glowing 3D pointer smoothly to active node
  if (pointerGroup && activeVisual) {
    if (!pointerGroup.visible || !animatePointer || token === null) {
      pointerGroup.position.copy(activeVisual.pos);
      pointerGroup.visible = true;
    } else {
      const startPos = pointerGroup.position.clone();
      const endPos = activeVisual.pos.clone();
      if (startPos.distanceTo(endPos) > 0.05) {
        await sceneMgr.tween(
          speed.duration(340),
          (t) => {
            pointerGroup.position.lerpVectors(startPos, endPos, t);
          },
          () => runner.isStale(token)
        );
      }
    }
  }

  // Update node colors & numbered visit badges
  nodeVisuals.forEach((nv, id) => {
    const isActive = id === st.activeNodeId;
    const visitNum = st.visitedOrder.get(id);
    const inStruct = st.structureNodeIds.has(id);

    let color = COLORS.blue;
    if (inStruct) color = COLORS.purple;
    if (visitNum !== undefined) color = COLORS.green;
    if (isActive) color = COLORS.orange;

    nv.mat.color.setHex(color);
    nv.mat.emissive.setHex(color);
    nv.mat.emissiveIntensity = isActive ? 0.55 : visitNum !== undefined ? 0.36 : inStruct ? 0.28 : 0.14;
    nv.mesh.scale.setScalar(isActive ? 1.15 : 1);

    if (visitNum !== undefined) {
      nv.badgeObj.element.textContent = `#${visitNum}`;
      nv.badgeObj.visible = true;
    } else {
      nv.badgeObj.visible = false;
    }
  });

  // Update Live Output Sequence chips
  hudVisited.textContent = String(st.output.length);
  outputCountBadge.textContent = `${st.output.length} visited`;
  outputSeqEl.innerHTML = '';
  if (st.output.length === 0) {
    outputSeqEl.innerHTML = '<span style="color: var(--text-muted); font-size: 0.9rem;">Traversing to first node to emit...</span>';
  } else {
    st.output.forEach((val, i) => {
      const chip = document.createElement('span');
      chip.className = 'seq-chip';
      chip.innerHTML = `<span class="seq-order">#${i + 1}</span><span>${val}</span>`;
      outputSeqEl.appendChild(chip);
    });
  }

  // Update Call Stack (DFS) or Queue (BFS)
  structTitleEl.textContent = meta.structTitle;
  structBadgeEl.textContent = meta.structBadge;
  structViewEl.className = meta.isBFS ? 'queue-list' : 'stack-list';
  structViewEl.innerHTML = '';
  if (st.structure.length === 0) {
    structViewEl.innerHTML = `<span style="color: var(--text-muted); font-size: 0.88rem;">${meta.isBFS ? 'Queue empty' : 'Stack empty'}</span>`;
  } else {
    st.structure.forEach((label, i) => {
      const div = document.createElement('div');
      const isHighlightEnd = meta.isBFS ? i === 0 : i === st.structure.length - 1;
      div.className = `frame-pill${isHighlightEnd ? ' frame-top' : ''}`;
      div.textContent = label;
      structViewEl.appendChild(div);
    });
  }

  // Pseudocode line highlight & status narration
  pseudo.highlight(st.pseudoLine);
  const done = idx === traceSteps.length - 1;
  status.set(
    done ? `${meta.label} complete! Output: [${st.output.join(', ')}]` : st.narration,
    done ? 'success' : 'info'
  );
}

// ---------- Playback Controls ----------

function updatePlayButtons() {
  btnPlay.disabled = isPlaying;
  btnPause.disabled = !isPlaying;
}

function resetWalk(keepStatus = false) {
  runner.cancel();
  isPlaying = false;
  updatePlayButtons();
  updateDemoButton(false);

  const meta = TRAVERSAL_META[currentType];
  pseudo.setAlgorithm(meta.pseudoTitle, meta.lines);
  structTitleEl.textContent = meta.structTitle;
  structBadgeEl.textContent = meta.structBadge;

  traceSteps = buildTrace(currentType, root);
  stepIndex = -1;
  applyStep(-1);
  renderCompareTable();

  if (!keepStatus) {
    status.set(
      root
        ? `${meta.label} ready (${traceSteps.length} granular steps). Press Play or Step Forward!`
        : 'Tree is empty — add nodes or click Sample (7).',
      'info'
    );
  }
}

function selectMode(mode) {
  if (!TRAVERSAL_META[mode]) return;
  currentType = mode;
  Object.entries(modeButtons).forEach(([k, btn]) => {
    const active = k === mode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  resetWalk();
  logger.log(`Selected traversal: ${TRAVERSAL_META[mode].label}`, 'info');
}

async function playTraversal(externalToken = null) {
  if (!root) {
    status.set('Tree is empty — add nodes or click Sample (7) first.', 'warning');
    return;
  }

  if (stepIndex >= traceSteps.length - 1) {
    stepIndex = -1;
    await applyStep(-1);
  }

  const token = externalToken ?? runner.begin();
  isPlaying = true;
  updatePlayButtons();

  try {
    while (stepIndex < traceSteps.length - 1) {
      runner.assertActive(token);
      stepIndex += 1;
      await applyStep(stepIndex, token, true);
      await runner.sleep(speed.duration(600), token);
    }
    const finalOut = traceSteps[traceSteps.length - 1]?.output ?? [];
    logger.log(`${TRAVERSAL_META[currentType].label}: [${finalOut.join(', ')}]`, 'success');
  } finally {
    if (!runner.isStale(token)) {
      isPlaying = false;
      updatePlayButtons();
    }
  }
}

function pauseTraversal() {
  if (!isPlaying) return;
  runner.cancel();
  isPlaying = false;
  updatePlayButtons();
  updateDemoButton(false);
  status.set(`Paused at step ${stepIndex + 1} of ${traceSteps.length}. Click Play or Step Forward to continue.`, 'warning');
}

async function stepForward() {
  if (!root) {
    status.set('Tree is empty — add nodes or click Sample (7) first.', 'warning');
    return;
  }
  if (isPlaying) pauseTraversal();
  if (stepIndex >= traceSteps.length - 1) {
    status.set(`Already at final step of ${TRAVERSAL_META[currentType].label}. Click Reset Walk to replay.`, 'info');
    return;
  }
  const token = runner.begin();
  stepIndex += 1;
  await applyStep(stepIndex, token, true);
}

// ---------- Tree Editing ----------

function loadSampleTree() {
  runner.cancel();
  root = null;
  [50, 30, 70, 20, 40, 60, 80].forEach(insertBSTSync);
  buildTreeScene();
  resetWalk(true);
  status.set('Loaded classic 7-node Sample BST [50, 30, 70, 20, 40, 60, 80]. Notice Inorder outputs sorted values!', 'info');
  logger.log('Loaded sample tree [50, 30, 70, 20, 40, 60, 80]', 'info');
}

function buildRandomTree() {
  runner.cancel();
  root = null;
  insertBSTSync(Math.floor(Math.random() * 20) + 40);
  let tries = 0;
  while (getCount(root) < 9 && tries < 60) {
    tries++;
    insertBSTSync(Math.floor(Math.random() * 88) + 10);
  }
  buildTreeScene();
  resetWalk(true);
  status.set(`Built random ${getCount(root)}-node tree. All 4 traversal sequences updated in Compare Table!`, 'info');
  logger.log(`Built random tree (${getCount(root)} nodes)`, 'info');
}

function addNode() {
  const parsed = parseIntInput(valInput, { label: 'Value' });
  if (!parsed.ok) {
    status.set(parsed.error, 'error');
    return;
  }
  if (getCount(root) >= MAX_NODES) {
    status.set(`Maximum limit of ${MAX_NODES} nodes reached for classroom clarity.`, 'warning');
    return;
  }
  if (!insertBSTSync(parsed.value)) {
    status.set(`Duplicate value ${parsed.value} already exists in tree.`, 'error');
    return;
  }
  buildTreeScene();
  resetWalk(true);
  status.set(`Added node ${parsed.value} to tree. Ready to traverse!`, 'success');
  logger.log(`Added node ${parsed.value}`, 'success');
  valInput.value = '';
}

function removeNode() {
  const parsed = parseIntInput(valInput, { label: 'Value' });
  if (!parsed.ok) {
    status.set(parsed.error, 'error');
    return;
  }
  if (!root) {
    status.set('Cannot delete from an empty tree.', 'error');
    return;
  }
  const res = deleteBSTSync(root, parsed.value);
  if (!res.deleted) {
    status.set(`Value ${parsed.value} not found in tree.`, 'error');
    return;
  }
  root = res.node;
  buildTreeScene();
  resetWalk(true);
  status.set(`Deleted node ${parsed.value} from tree.`, 'warning');
  logger.log(`Deleted node ${parsed.value}`, 'warning');
  valInput.value = '';
}

// ---------- Demo ----------

function updateDemoButton(active) {
  demoBtn.textContent = active ? '■ Stop Demo' : '▶ Run Demo';
  demoBtn.classList.toggle('btn-danger', active);
  demoBtn.classList.toggle('btn-purple', !active);
}

async function runDemo() {
  if (runner.isDemoRunning()) {
    runner.cancel();
    isPlaying = false;
    updatePlayButtons();
    updateDemoButton(false);
    status.set('Demo stopped.', 'info');
    return;
  }

  const token = runner.begin(true);
  updateDemoButton(true);

  try {
    root = null;
    [50, 30, 70, 20, 40, 60, 80].forEach(insertBSTSync);
    buildTreeScene();

    for (const mode of ['inorder', 'preorder', 'postorder', 'levelorder']) {
      currentType = mode;
      Object.entries(modeButtons).forEach(([k, btn]) => {
        const active = k === mode;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      const meta = TRAVERSAL_META[mode];
      pseudo.setAlgorithm(meta.pseudoTitle, meta.lines);
      traceSteps = buildTrace(mode, root);
      stepIndex = -1;
      await applyStep(-1);
      renderCompareTable();

      status.set(`🎬 Demo: Running ${meta.label} — ${meta.useCase}.`, 'info');
      await runner.sleep(speed.duration(850), token);
      await playTraversal(token);
      await runner.sleep(speed.duration(950), token);
    }

    status.set('🎬 Demo complete! Compare all 4 traversal sequences in the table below or step through any mode manually.', 'success');
  } catch (err) {
    if (!isCancelledError(err)) {
      console.error(err);
      status.set('Demo interrupted by error.', 'error');
    }
  } finally {
    runner.endDemo(token);
    isPlaying = false;
    updatePlayButtons();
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
Object.entries(modeButtons).forEach(([mode, btn]) => {
  btn.addEventListener('click', () => selectMode(mode));
});

btnPlay.addEventListener('click', safeRun(() => playTraversal()));
btnPause.addEventListener('click', pauseTraversal);
btnStep.addEventListener('click', safeRun(() => stepForward()));
btnResetWalk.addEventListener('click', () => resetWalk());

document.getElementById('btn-insert').addEventListener('click', addNode);
document.getElementById('btn-delete').addEventListener('click', removeNode);
bindEnterKey(valInput, addNode);

document.getElementById('btn-sample').addEventListener('click', loadSampleTree);
document.getElementById('btn-random').addEventListener('click', buildRandomTree);
document.getElementById('btn-clear').addEventListener('click', () => {
  runner.cancel();
  root = null;
  buildTreeScene();
  resetWalk(true);
  status.set('Cleared tree.', 'warning');
  logger.log('Cleared tree', 'warning');
});

btnToggleCompare.addEventListener('click', () => {
  const willHide = !compareCard.hidden;
  compareCard.hidden = willHide;
  btnToggleCompare.setAttribute('aria-expanded', String(!willHide));
  if (!willHide) compareCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});

demoBtn.addEventListener('click', runDemo);

// Initialize default sample tree
loadSampleTree();
