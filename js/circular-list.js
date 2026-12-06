/**
 * DS Visualizer 3D — Circular Linked List (Singly & Doubly)
 * Renders 3D segmented boxes arranged on a circular ring with curved
 * forward/backward links, wrap-around highlighting, HEAD/TAIL markers,
 * and an animated glowing traversal pointer.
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
  createCurvedArrow,
  createLabel,
  createSceneManager,
} from './three-core.js';

const MAX_NODES = 20;

// Pseudocode templates per operation
const ALGORITHMS = {
  traverse: {
    title: 'Pseudocode — Circular Traverse',
    lines: [
      'if head == NULL: return (empty list)',
      'curr = head',
      'do:',
      '    visit(curr.data)',
      '    curr = curr.next',
      'while curr != head',
      '// Returned to HEAD — full cycle complete!',
    ],
  },
  insertHead: {
    title: 'Pseudocode — Insert at Head',
    lines: [
      'node = new Node(value)',
      'if head == NULL:',
      '    head = tail = node; node.next = node',
      'else:',
      '    node.next = head; tail.next = node',
      '    if doubly: head.prev = node; node.prev = tail',
      '    head = node',
    ],
  },
  insertTail: {
    title: 'Pseudocode — Insert at Tail',
    lines: [
      'node = new Node(value)',
      'if head == NULL:',
      '    head = tail = node; node.next = node',
      'else:',
      '    tail.next = node; node.next = head',
      '    if doubly: node.prev = tail; head.prev = node',
      '    tail = node',
    ],
  },
  insertPos: {
    title: 'Pseudocode — Insert at Position',
    lines: [
      'if pos == 0: return insertHead(value)',
      'if pos == length: return insertTail(value)',
      'curr = head; walk (pos - 1) steps',
      'node.next = curr.next',
      'curr.next = node',
      'if doubly: update prev pointers of node & node.next',
    ],
  },
  deleteHead: {
    title: 'Pseudocode — Delete at Head',
    lines: [
      'if head == NULL: error("List is empty")',
      'if head == tail: head = tail = NULL',
      'else:',
      '    head = head.next',
      '    tail.next = head',
      '    if doubly: head.prev = tail',
    ],
  },
  deleteTail: {
    title: 'Pseudocode — Delete at Tail',
    lines: [
      'if head == NULL: error("List is empty")',
      'if head == tail: head = tail = NULL',
      'else:',
      '    prev = doubly ? tail.prev : scanToBeforeTail()',
      '    prev.next = head; tail = prev',
      '    if doubly: head.prev = tail',
    ],
  },
  deleteVal: {
    title: 'Pseudocode — Delete by Value',
    lines: [
      'if head == NULL: error("List is empty")',
      'curr = head',
      'do: compare curr.data == target',
      '    if match: unlink curr & rewire neighbors',
      '    curr = curr.next',
      'while curr != head',
      'if not found: error("Value not found")',
    ],
  },
  search: {
    title: 'Pseudocode — Circular Search',
    lines: [
      'if head == NULL: return NOT_FOUND',
      'curr = head; index = 0',
      'do:',
      '    if curr.data == target: return index',
      '    curr = curr.next; index += 1',
      'while curr != head',
      'return NOT_FOUND',
    ],
  },
};

// State
let items = [10, 20, 30, 40, 50];
let isDoubly = false;

// DOM references
const canvasMount = document.getElementById('cll-canvas');
const hudMode = document.getElementById('hud-mode');
const hudCount = document.getElementById('hud-count');
const hudHead = document.getElementById('hud-head');
const hudTail = document.getElementById('hud-tail');

const valInput = document.getElementById('cll-value');
const posInput = document.getElementById('cll-pos');
const modeSinglyBtn = document.getElementById('mode-singly');
const modeDoublyBtn = document.getElementById('mode-doubly');
const demoBtn = document.getElementById('btn-run-demo');

const status = createStatusBar(document.getElementById('status-bar'));
const logger = createLogger(document.getElementById('op-log'), document.getElementById('btn-clear-log'));
const pseudo = createPseudocode(document.getElementById('pseudo-box'), document.getElementById('pseudo-title'));
const speed = createSpeedController(document.getElementById('cll-speed'), document.getElementById('cll-speed-val'));
const runner = createAsyncRunner();

// Initialize Three.js scene
const sceneMgr = createSceneManager(canvasMount, {
  cameraPosition: [0, 8.5, 13.5],
  cameraTarget: [0, 0, 0],
  gridY: -1.6,
});

bindSceneToolbar(sceneMgr, {
  resetBtn: document.getElementById('btn-reset-view'),
  rotateBtn: document.getElementById('btn-auto-rotate'),
  defaultPos: [0, 8.5, 13.5],
  defaultTarget: [0, 0, 0],
});

// Track 3D node visuals for highlighting & pointer animation
let nodeVisuals = []; // { group, dataMesh, mat, pos: THREE.Vector3, angle }
let pointerMesh = null;
let ringGuide = null;

function setAlgo(key, line = null) {
  const algo = ALGORITHMS[key];
  if (!algo) return;
  pseudo.setAlgorithm(algo.title, algo.lines);
  pseudo.highlight(line);
}

function updateHUD() {
  hudMode.textContent = isDoubly ? 'Doubly' : 'Singly';
  hudCount.textContent = String(items.length);
  hudHead.textContent = items.length > 0 ? String(items[0]) : 'NULL';
  hudTail.textContent = items.length > 0 ? String(items[items.length - 1]) : 'NULL';
}

/**
 * Computes ring radius dynamically so nodes stay spacious even up to MAX_NODES.
 */
function getRingRadius(count) {
  if (count <= 1) return 0;
  if (count === 2) return 3.2;
  return Math.max(3.8, count * 0.68);
}

/**
 * Rebuilds the 3D Circular Linked List ring cleanly (disposing old geometries/materials).
 */
function renderRing(highlightMap = new Map()) {
  clearGroup(sceneMgr.rootGroup);
  nodeVisuals = [];
  pointerMesh = null;
  ringGuide = null;

  const n = items.length;
  updateHUD();

  if (n === 0) {
    const emptyLabel = createLabel('Empty List (HEAD = NULL)', 'ds-label', [0, 0.5, 0]);
    sceneMgr.rootGroup.add(emptyLabel);
    return;
  }

  const radius = getRingRadius(n);

  // Subtle circular halo track beneath the nodes
  if (n > 1) {
    const ringGeo = new THREE.TorusGeometry(radius, 0.035, 10, 64);
    const ringMat = new THREE.MeshBasicMaterial({
      color: COLORS.cyan,
      transparent: true,
      opacity: 0.25,
    });
    ringGuide = new THREE.Mesh(ringGeo, ringMat);
    ringGuide.rotation.x = Math.PI / 2;
    ringGuide.position.y = -0.65;
    sceneMgr.rootGroup.add(ringGuide);
  }

  // Create segmented 3D box for each node
  const boxW = isDoubly ? 2.15 : 1.75;
  const boxH = 0.95;
  const boxD = 0.95;

  for (let i = 0; i < n; i++) {
    // Place HEAD at top/front-left clockwise around Y axis
    const angle = n === 1 ? 0 : (i / n) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const pos = new THREE.Vector3(x, 0, z);

    const group = new THREE.Group();
    group.position.copy(pos);
    // Orient box tangent to the circle so it reads naturally around the ring
    if (n > 1) {
      group.rotation.y = -angle + Math.PI / 2;
    }

    const baseColor = highlightMap.get(i) ?? COLORS.blue;

    // Main data compartment
    const dataW = isDoubly ? 1.15 : 1.15;
    const dataGeo = new THREE.BoxGeometry(dataW, boxH, boxD);
    const dataMat = new THREE.MeshStandardMaterial({
      color: baseColor,
      roughness: 0.28,
      metalness: 0.22,
      emissive: baseColor,
      emissiveIntensity: highlightMap.has(i) ? 0.35 : 0.12,
    });
    const dataMesh = new THREE.Mesh(dataGeo, dataMat);
    dataMesh.position.x = isDoubly ? 0 : -0.3;
    group.add(dataMesh);

    // Next pointer compartment (right side)
    const ptrW = 0.52;
    const ptrGeo = new THREE.BoxGeometry(ptrW, boxH * 0.96, boxD * 0.96);
    const nextMat = new THREE.MeshStandardMaterial({
      color: i === n - 1 ? COLORS.orange : COLORS.cyan,
      roughness: 0.35,
      metalness: 0.28,
      emissive: i === n - 1 ? COLORS.orange : COLORS.cyan,
      emissiveIntensity: 0.16,
    });
    const nextMesh = new THREE.Mesh(ptrGeo, nextMat);
    nextMesh.position.x = isDoubly ? (dataW + ptrW) / 2 + 0.04 : 0.58;
    group.add(nextMesh);

    // Prev pointer compartment (left side, Doubly mode only)
    if (isDoubly) {
      const prevGeo = new THREE.BoxGeometry(ptrW, boxH * 0.96, boxD * 0.96);
      const prevMat = new THREE.MeshStandardMaterial({
        color: COLORS.purple,
        roughness: 0.35,
        metalness: 0.28,
        emissive: COLORS.purple,
        emissiveIntensity: 0.16,
      });
      const prevMesh = new THREE.Mesh(prevGeo, prevMat);
      prevMesh.position.x = -((dataW + ptrW) / 2 + 0.04);
      group.add(prevMesh);
    }

    // Crisp CSS2D label showing compartments: [ data | next ] or [ prev | data | next ]
    const labelHtml = isDoubly
      ? `<span class="seg-ptr">◀</span><span class="seg-sep">|</span><span>${items[i]}</span><span class="seg-sep">|</span><span class="seg-ptr">▶</span>`
      : `<span>${items[i]}</span><span class="seg-sep">|</span><span class="seg-ptr">next</span>`;
    const valueLabel = createLabel(labelHtml, 'ds-label ds-label-box', [0, 0.9, 0]);
    group.add(valueLabel);

    // HEAD / TAIL floating markers
    if (n === 1) {
      group.add(createLabel('HEAD / TAIL', 'ds-marker ds-marker-both', [0, 1.65, 0]));
    } else if (i === 0) {
      group.add(createLabel('HEAD', 'ds-marker ds-marker-head', [0, 1.65, 0]));
    } else if (i === n - 1) {
      group.add(createLabel('TAIL', 'ds-marker ds-marker-tail', [0, 1.65, 0]));
    }

    sceneMgr.rootGroup.add(group);
    nodeVisuals.push({ group, dataMesh, mat: dataMat, pos, angle, boxW });
  }

  // Draw curved arrows linking nodes
  if (n === 1) {
    // Self-loop arrow proving tail.next == head with zero NULLs
    const start = new THREE.Vector3(0.85, 0.2, 0.2);
    const ctrl = new THREE.Vector3(2.8, 2.2, 2.2);
    const end = new THREE.Vector3(0.2, 0.55, 0.55);
    sceneMgr.rootGroup.add(createCurvedArrow(start, end, ctrl, COLORS.orange));

    if (isDoubly) {
      const pStart = new THREE.Vector3(-0.85, 0.2, -0.2);
      const pCtrl = new THREE.Vector3(-2.8, 2.2, -2.2);
      const pEnd = new THREE.Vector3(-0.2, 0.55, -0.55);
      sceneMgr.rootGroup.add(createCurvedArrow(pStart, pEnd, pCtrl, COLORS.purple));
    }
  } else {
    for (let i = 0; i < n; i++) {
      const nextIdx = (i + 1) % n;
      const from = nodeVisuals[i].pos;
      const to = nodeVisuals[nextIdx].pos;
      const isWrap = i === n - 1;

      const dir = new THREE.Vector3().subVectors(to, from).normalize();
      const start = from.clone().addScaledVector(dir, 1.08);
      const end = to.clone().addScaledVector(dir, -1.08);

      // Push control point slightly outward along bisector so arrow arcs gracefully
      const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
      const radialOut = mid.length() > 0.01 ? mid.clone().normalize() : new THREE.Vector3(0, 0, 1);
      const bulge = n === 2 ? 2.4 : Math.max(0.85, radius * 0.22);
      const ctrl = mid.clone().addScaledVector(radialOut, bulge);
      if (n === 2) {
        // Separate top/bottom links cleanly for 2-node ring
        const perp = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
        ctrl.copy(mid).addScaledVector(perp, 2.0);
      }

      const nextArrow = createCurvedArrow(
        start,
        end,
        ctrl,
        isWrap ? COLORS.orange : COLORS.cyan,
        { radius: isWrap ? 0.075 : 0.06 }
      );
      sceneMgr.rootGroup.add(nextArrow);

      // Backward (prev) arrow in Circular Doubly mode
      if (isDoubly) {
        const prevStart = to.clone().addScaledVector(dir, -1.05).add(new THREE.Vector3(0, -0.32, 0));
        const prevEnd = from.clone().addScaledVector(dir, 1.05).add(new THREE.Vector3(0, -0.32, 0));
        const prevMid = new THREE.Vector3().addVectors(prevStart, prevEnd).multiplyScalar(0.5);
        const prevCtrl = prevMid.clone();
        if (n === 2) {
          const perp = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
          prevCtrl.addScaledVector(perp, -2.0);
        } else {
          prevCtrl.addScaledVector(radialOut, -Math.max(0.5, radius * 0.14));
          prevCtrl.y -= 0.55;
        }
        const prevArrow = createCurvedArrow(prevStart, prevEnd, prevCtrl, COLORS.purple, {
          radius: 0.05,
          headLength: 0.3,
          headRadius: 0.13,
        });
        sceneMgr.rootGroup.add(prevArrow);
      }
    }
  }
}

/**
 * Sets highlight color on a single node mesh without rebuilding the entire scene.
 */
function highlightNode(index, color = COLORS.orange, scale = 1.14) {
  nodeVisuals.forEach((nv, i) => {
    const active = i === index;
    nv.mat.color.setHex(active ? color : COLORS.blue);
    nv.mat.emissive.setHex(active ? color : COLORS.blue);
    nv.mat.emissiveIntensity = active ? 0.48 : 0.12;
    nv.group.scale.setScalar(active ? scale : 1);
  });
}

function resetHighlights() {
  highlightNode(-1);
}

/**
 * Creates or moves the glowing traversal pointer sphere along an arc to a node index.
 */
function ensurePointer(startPos) {
  if (!pointerMesh) {
    const group = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 20, 20),
      new THREE.MeshStandardMaterial({
        color: COLORS.yellow,
        emissive: COLORS.orange,
        emissiveIntensity: 0.9,
        roughness: 0.15,
      })
    );
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.48, 0.055, 10, 28),
      new THREE.MeshBasicMaterial({ color: COLORS.cyan, transparent: true, opacity: 0.85 })
    );
    halo.rotation.x = Math.PI / 2;
    group.add(core, halo);
    group.add(createLabel('PTR', 'ds-marker ds-marker-tail', [0, 0.65, 0]));
    sceneMgr.rootGroup.add(group);
    pointerMesh = group;
  }
  pointerMesh.position.copy(startPos).add(new THREE.Vector3(0, 1.35, 0));
  return pointerMesh;
}

async function movePointerTo(fromIdx, toIdx, token) {
  if (!nodeVisuals[fromIdx] || !nodeVisuals[toIdx]) return;
  const ptr = ensurePointer(nodeVisuals[fromIdx].pos);
  const start = nodeVisuals[fromIdx].pos.clone().add(new THREE.Vector3(0, 1.35, 0));
  const end = nodeVisuals[toIdx].pos.clone().add(new THREE.Vector3(0, 1.35, 0));
  const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
  mid.y += 1.0;

  await sceneMgr.tween(
    speed.duration(460),
    (t) => {
      // Quadratic arc interpolation
      const inv = 1 - t;
      ptr.position.set(
        inv * inv * start.x + 2 * inv * t * mid.x + t * t * end.x,
        inv * inv * start.y + 2 * inv * t * mid.y + t * t * end.y,
        inv * inv * start.z + 2 * inv * t * mid.z + t * t * end.z
      );
      ptr.rotation.y += 0.08;
    },
    () => runner.isStale(token)
  );
}

// ---------- Operations ----------

async function insertHead(rawVal = null, externalToken = null) {
  const val = rawVal !== null ? rawVal : parseIntInput(valInput, { label: 'Value' });
  if (rawVal === null) {
    if (!val.ok) {
      status.set(val.error, 'error');
      return;
    }
  }
  const value = rawVal !== null ? rawVal : val.value;

  if (items.length >= MAX_NODES) {
    status.set(`Maximum limit of ${MAX_NODES} nodes reached for classroom clarity.`, 'warning');
    return;
  }

  const token = externalToken ?? runner.begin();
  setAlgo('insertHead', 1);
  status.set(`Creating new node (${value}) to insert at HEAD...`, 'info');
  await runner.sleep(speed.duration(260), token);

  const wasEmpty = items.length === 0;
  setAlgo('insertHead', wasEmpty ? 3 : 5);
  items.unshift(value);
  renderRing(new Map([[0, COLORS.green]]));

  if (isDoubly && !wasEmpty) {
    await runner.sleep(speed.duration(220), token);
    pseudo.highlight(6);
  }
  await runner.sleep(speed.duration(360), token);
  pseudo.highlight(wasEmpty ? 3 : 7);

  status.set(
    wasEmpty
      ? `Inserted ${value} as HEAD & TAIL — points back to itself (no NULL).`
      : `Inserted ${value} at HEAD. TAIL (${items[items.length - 1]}) now wraps around to ${value}.`,
    'success'
  );
  logger.log(`Insert Head(${value}) → [${items.join(' → ')} → HEAD]`, 'success');

  await runner.sleep(speed.duration(450), token);
  resetHighlights();
  if (rawVal === null) valInput.value = '';
}

async function insertTail(rawVal = null, externalToken = null) {
  let value = rawVal;
  if (value === null) {
    const parsed = parseIntInput(valInput, { label: 'Value' });
    if (!parsed.ok) {
      status.set(parsed.error, 'error');
      return;
    }
    value = parsed.value;
  }

  if (items.length >= MAX_NODES) {
    status.set(`Maximum limit of ${MAX_NODES} nodes reached for classroom clarity.`, 'warning');
    return;
  }

  const token = externalToken ?? runner.begin();
  setAlgo('insertTail', 1);
  status.set(`Creating new node (${value}) to insert at TAIL...`, 'info');
  await runner.sleep(speed.duration(260), token);

  const wasEmpty = items.length === 0;
  setAlgo('insertTail', wasEmpty ? 3 : 5);
  items.push(value);
  renderRing(new Map([[items.length - 1, COLORS.green]]));

  if (isDoubly && !wasEmpty) {
    await runner.sleep(speed.duration(220), token);
    pseudo.highlight(6);
  }
  await runner.sleep(speed.duration(360), token);
  pseudo.highlight(wasEmpty ? 3 : 7);

  status.set(
    wasEmpty
      ? `Inserted ${value} as first node — self-linked ring created.`
      : `Inserted ${value} at TAIL. New TAIL links back to HEAD (${items[0]}).`,
    'success'
  );
  logger.log(`Insert Tail(${value}) → [${items.join(' → ')} → HEAD]`, 'success');

  await runner.sleep(speed.duration(450), token);
  resetHighlights();
  if (rawVal === null) valInput.value = '';
}

async function insertAtPos(rawVal = null, rawPos = null, externalToken = null) {
  let value = rawVal;
  let pos = rawPos;
  if (value === null) {
    const parsedV = parseIntInput(valInput, { label: 'Value' });
    if (!parsedV.ok) {
      status.set(parsedV.error, 'error');
      return;
    }
    value = parsedV.value;
  }
  if (pos === null) {
    const parsedP = parseIntInput(posInput, { min: 0, max: items.length, label: 'Position' });
    if (!parsedP.ok) {
      status.set(`Invalid position. Enter an index between 0 and ${items.length}.`, 'error');
      return;
    }
    pos = parsedP.value;
  }

  if (items.length >= MAX_NODES) {
    status.set(`Maximum limit of ${MAX_NODES} nodes reached.`, 'warning');
    return;
  }

  if (pos === 0) return insertHead(value, externalToken);
  if (pos === items.length) return insertTail(value, externalToken);

  const token = externalToken ?? runner.begin();
  setAlgo('insertPos', 3);
  status.set(`Walking from HEAD to position ${pos - 1} to insert ${value}...`, 'info');

  ensurePointer(nodeVisuals[0].pos);
  highlightNode(0, COLORS.orange);
  await runner.sleep(speed.duration(340), token);

  for (let i = 1; i < pos; i++) {
    await movePointerTo(i - 1, i, token);
    highlightNode(i, COLORS.orange);
    await runner.sleep(speed.duration(260), token);
  }

  pseudo.highlight(5);
  items.splice(pos, 0, value);
  renderRing(new Map([[pos, COLORS.green]]));

  if (isDoubly) {
    await runner.sleep(speed.duration(240), token);
    pseudo.highlight(6);
  }

  status.set(`Inserted ${value} at index ${pos}.`, 'success');
  logger.log(`InsertAt(${value}, pos=${pos}) → size ${items.length}`, 'success');
  await runner.sleep(speed.duration(480), token);
  resetHighlights();
  if (rawVal === null) {
    valInput.value = '';
    posInput.value = '';
  }
}

async function deleteHead(externalToken = null) {
  const token = externalToken ?? runner.begin();
  setAlgo('deleteHead', 1);
  if (items.length === 0) {
    status.set('Cannot delete from an empty Circular Linked List.', 'error');
    logger.log('Delete Head failed — list is empty', 'error');
    return;
  }

  highlightNode(0, COLORS.red);
  const removed = items[0];
  status.set(`Highlighting HEAD (${removed}) for removal...`, 'warning');
  await runner.sleep(speed.duration(420), token);

  pseudo.highlight(items.length === 1 ? 2 : 5);
  items.shift();
  renderRing();

  status.set(
    items.length === 0
      ? `Deleted last remaining node (${removed}). List is now empty.`
      : `Deleted HEAD (${removed}). New HEAD is ${items[0]} and TAIL wraps to it.`,
    'success'
  );
  logger.log(`Delete Head() removed ${removed}`, 'warning');
}

async function deleteTail(externalToken = null) {
  const token = externalToken ?? runner.begin();
  setAlgo('deleteTail', 1);
  if (items.length === 0) {
    status.set('Cannot delete from an empty Circular Linked List.', 'error');
    logger.log('Delete Tail failed — list is empty', 'error');
    return;
  }

  const lastIdx = items.length - 1;
  if (!isDoubly && items.length > 1) {
    pseudo.highlight(4);
    status.set('Circular Singly: walking to find node before TAIL (O(n))...', 'info');
    ensurePointer(nodeVisuals[0].pos);
    for (let i = 0; i < lastIdx; i++) {
      if (i > 0) await movePointerTo(i - 1, i, token);
      highlightNode(i, COLORS.cyan);
      await runner.sleep(speed.duration(220), token);
    }
  } else if (isDoubly && items.length > 1) {
    pseudo.highlight(4);
    status.set('Circular Doubly: O(1) direct jump to TAIL.prev!', 'info');
    await runner.sleep(speed.duration(300), token);
  }

  highlightNode(lastIdx, COLORS.red);
  const removed = items[lastIdx];
  await runner.sleep(speed.duration(380), token);

  pseudo.highlight(5);
  items.pop();
  renderRing();

  status.set(
    items.length === 0
      ? `Deleted last node (${removed}). List is now empty.`
      : `Deleted TAIL (${removed}). New TAIL (${items[items.length - 1]}) now wraps to HEAD (${items[0]}).`,
    'success'
  );
  logger.log(`Delete Tail() removed ${removed}`, 'warning');
}

async function deleteByValue(rawVal = null, externalToken = null) {
  let value = rawVal;
  if (value === null) {
    const parsed = parseIntInput(valInput, { label: 'Value' });
    if (!parsed.ok) {
      status.set(parsed.error, 'error');
      return;
    }
    value = parsed.value;
  }

  const token = externalToken ?? runner.begin();
  setAlgo('deleteVal', 1);
  if (items.length === 0) {
    status.set('Cannot delete: Circular Linked List is empty.', 'error');
    logger.log(`Delete(${value}) failed — list empty`, 'error');
    return;
  }

  pseudo.highlight(2);
  ensurePointer(nodeVisuals[0].pos);
  for (let i = 0; i < items.length; i++) {
    if (i > 0) await movePointerTo(i - 1, i, token);
    pseudo.highlight(3);
    highlightNode(i, COLORS.orange);
    status.set(`Checking index ${i}: ${items[i]} == ${value}?`, 'info');
    await runner.sleep(speed.duration(380), token);

    if (items[i] === value) {
      pseudo.highlight(4);
      highlightNode(i, COLORS.red, 1.2);
      status.set(`Found ${value} at index ${i}! Unlinking and rewiring ring pointers...`, 'warning');
      await runner.sleep(speed.duration(480), token);
      items.splice(i, 1);
      renderRing();
      status.set(`Deleted ${value} from the Circular Linked List.`, 'success');
      logger.log(`DeleteByValue(${value}) succeeded`, 'warning');
      if (rawVal === null) valInput.value = '';
      return;
    }
    pseudo.highlight(5);
  }

  pseudo.highlight(7);
  resetHighlights();
  renderRing();
  status.set(`Value ${value} not found after scanning the entire circular ring.`, 'error');
  logger.log(`DeleteByValue(${value}) — not found`, 'error');
}

async function searchValue(rawVal = null, externalToken = null) {
  let value = rawVal;
  if (value === null) {
    const parsed = parseIntInput(valInput, { label: 'Value' });
    if (!parsed.ok) {
      status.set(parsed.error, 'error');
      return;
    }
    value = parsed.value;
  }

  const token = externalToken ?? runner.begin();
  setAlgo('search', 1);
  if (items.length === 0) {
    status.set('List is empty — nothing to search.', 'warning');
    return;
  }

  pseudo.highlight(2);
  ensurePointer(nodeVisuals[0].pos);
  for (let i = 0; i < items.length; i++) {
    if (i > 0) await movePointerTo(i - 1, i, token);
    pseudo.highlight(4);
    const match = items[i] === value;
    highlightNode(i, match ? COLORS.green : COLORS.orange);
    status.set(`Step ${i + 1}: comparing node value ${items[i]} with target ${value}...`, 'info');
    await runner.sleep(speed.duration(420), token);

    if (match) {
      status.set(`Found ${value} at index ${i} (${i + 1} step${i === 0 ? '' : 's'} from HEAD)!`, 'success');
      logger.log(`Search(${value}) → Found at index ${i}`, 'success');
      return;
    }
    pseudo.highlight(5);
  }

  // Show wrap back to HEAD before concluding not found
  if (items.length > 1) {
    await movePointerTo(items.length - 1, 0, token);
  }
  pseudo.highlight(7);
  resetHighlights();
  status.set(`Returned to HEAD — value ${value} is not in the ring.`, 'error');
  logger.log(`Search(${value}) → Not found`, 'error');
}

async function traverseRing(externalToken = null) {
  const token = externalToken ?? runner.begin();
  setAlgo('traverse', 1);
  if (items.length === 0) {
    status.set('List is empty — insert nodes to traverse the ring.', 'warning');
    return;
  }

  const visited = [];
  pseudo.highlight(2);
  ensurePointer(nodeVisuals[0].pos);

  for (let i = 0; i < items.length; i++) {
    if (i > 0) {
      pseudo.highlight(5);
      await movePointerTo(i - 1, i, token);
    }
    pseudo.highlight(4);
    highlightNode(i, COLORS.cyan, 1.18);
    visited.push(items[i]);
    status.set(`Visiting node [${i}] = ${items[i]}  |  Path: ${visited.join(' → ')}`, 'info');
    await runner.sleep(speed.duration(480), token);
  }

  // Follow the wrap-around link TAIL -> HEAD so students see the circular closure!
  pseudo.highlight(6);
  status.set(`Following orange wrap-around link TAIL (${items[items.length - 1]}) → HEAD (${items[0]})...`, 'warning');
  await movePointerTo(items.length - 1, 0, token);
  highlightNode(0, COLORS.green, 1.2);
  pseudo.highlight(7);
  status.set(`Full cycle complete! Visited: ${visited.join(' → ')} → back to HEAD (${items[0]}).`, 'success');
  logger.log(`Traverse: ${visited.join(' → ')} → HEAD`, 'success');

  await runner.sleep(speed.duration(700), token);
  renderRing();
}

function setVariant(doubly) {
  if (isDoubly === doubly) return;
  runner.cancel();
  updateDemoButton(false);
  isDoubly = doubly;
  modeSinglyBtn.classList.toggle('active', !doubly);
  modeSinglyBtn.setAttribute('aria-pressed', String(!doubly));
  modeDoublyBtn.classList.toggle('active', doubly);
  modeDoublyBtn.setAttribute('aria-pressed', String(doubly));
  renderRing();
  status.set(
    doubly
      ? 'Switched to Circular Doubly Linked List — each node now has [prev | data | next] and purple reverse arrows.'
      : 'Switched to Circular Singly Linked List — each node has [data | next] forward links.',
    'info'
  );
  logger.log(`Switched mode to Circular ${doubly ? 'Doubly' : 'Singly'}`, 'info');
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
    renderRing();
    status.set('Demo stopped.', 'info');
    return;
  }

  const token = runner.begin(true);
  updateDemoButton(true);

  try {
    isDoubly = false;
    modeSinglyBtn.classList.add('active');
    modeSinglyBtn.setAttribute('aria-pressed', 'true');
    modeDoublyBtn.classList.remove('active');
    modeDoublyBtn.setAttribute('aria-pressed', 'false');

    items = [15, 30, 45];
    renderRing();
    status.set('🎬 Demo: Starting with a 3-node Circular Singly Linked List [15 → 30 → 45 → HEAD].', 'info');
    await runner.sleep(speed.duration(1100), token);

    await insertHead(5, token);
    await runner.sleep(speed.duration(650), token);

    await insertTail(60, token);
    await runner.sleep(speed.duration(650), token);

    status.set('🎬 Demo: Now traversing the entire ring — watch the pointer follow TAIL → HEAD!', 'info');
    await runner.sleep(speed.duration(700), token);
    await traverseRing(token);

    status.set('🎬 Demo: Switching to Circular Doubly mode to reveal purple backward (prev) links!', 'info');
    isDoubly = true;
    modeSinglyBtn.classList.remove('active');
    modeSinglyBtn.setAttribute('aria-pressed', 'false');
    modeDoublyBtn.classList.add('active');
    modeDoublyBtn.setAttribute('aria-pressed', 'true');
    renderRing();
    await runner.sleep(speed.duration(1200), token);

    await searchValue(45, token);
    await runner.sleep(speed.duration(800), token);

    await deleteByValue(30, token);
    await runner.sleep(speed.duration(600), token);

    status.set('🎬 Demo complete! Try inserting at any position or rotating the 3D ring.', 'success');
  } catch (err) {
    if (!isCancelledError(err)) {
      console.error(err);
      status.set('An error occurred during the demo.', 'error');
    }
  } finally {
    runner.endDemo(token);
    updateDemoButton(false);
  }
}

// Wrap async click handlers to swallow intentional cancellations cleanly
function safeRun(fn) {
  return async () => {
    updateDemoButton(false);
    try {
      await fn();
    } catch (err) {
      if (!isCancelledError(err)) {
        console.error(err);
        status.set('Operation interrupted by an unexpected error.', 'error');
      }
    }
  };
}

// Event bindings
modeSinglyBtn.addEventListener('click', () => setVariant(false));
modeDoublyBtn.addEventListener('click', () => setVariant(true));

document.getElementById('btn-insert-head').addEventListener('click', safeRun(() => insertHead()));
document.getElementById('btn-insert-tail').addEventListener('click', safeRun(() => insertTail()));
document.getElementById('btn-insert-pos').addEventListener('click', safeRun(() => insertAtPos()));
document.getElementById('btn-delete-head').addEventListener('click', safeRun(() => deleteHead()));
document.getElementById('btn-delete-tail').addEventListener('click', safeRun(() => deleteTail()));
document.getElementById('btn-delete-val').addEventListener('click', safeRun(() => deleteByValue()));
document.getElementById('btn-search').addEventListener('click', safeRun(() => searchValue()));
document.getElementById('btn-traverse').addEventListener('click', safeRun(() => traverseRing()));

document.getElementById('btn-sample').addEventListener('click', () => {
  runner.cancel();
  updateDemoButton(false);
  items = [10, 20, 30, 40, 50];
  renderRing();
  status.set('Loaded sample 5-node circular ring [10, 20, 30, 40, 50].', 'info');
  logger.log('Loaded sample ring', 'info');
});

document.getElementById('btn-clear').addEventListener('click', () => {
  runner.cancel();
  updateDemoButton(false);
  items = [];
  renderRing();
  status.set('Cleared Circular Linked List. HEAD = NULL.', 'warning');
  logger.log('Cleared list', 'warning');
});

demoBtn.addEventListener('click', runDemo);

// Enter key submits primary insert (Insert at Position if pos filled, else Insert Tail)
bindEnterKey([valInput, posInput], () => {
  if (posInput.value.trim() !== '') {
    safeRun(() => insertAtPos())();
  } else {
    safeRun(() => insertTail())();
  }
});

// Initial render
setAlgo('traverse', null);
renderRing();
logger.log('Initialized sample Circular Singly Linked List [10, 20, 30, 40, 50]', 'info');
