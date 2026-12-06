/**
 * DS Visualizer 3D — Sparse Matrix Visualizer
 * Renders a 3D grid of bars (flat dim zero tiles vs tall glowing non-zero bars),
 * supports clicking cells to edit, animated Convert-to-Triplet scan,
 * animated 3D Transpose arcs, animated Sparse Matrix Addition (A + B),
 * live Triplet/CSR views, and real-time Memory Savings % calculation.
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
  createLabel,
  createSceneManager,
} from './three-core.js';

const ALGORITHMS = {
  convert: {
    title: 'Pseudocode — Convert to Triplet Form',
    lines: [
      'triplets = []',
      'for r = 0 to rows - 1:',
      '    for c = 0 to cols - 1:',
      '        if matrix[r][c] != 0:',
      '            triplets.append((r, c, matrix[r][c]))',
      'return triplets  // O(R × C) scan, O(NNZ) space',
    ],
  },
  transpose: {
    title: 'Pseudocode — Sparse Transpose',
    lines: [
      'transposed = []',
      'for each (r, c, val) in triplets:',
      '    swap coordinates -> (c, r, val)',
      '    arc bar in 3D from (r, c) to (c, r)',
      'sort transposed by (new_row, new_col)',
      'return transposed  // Fast Transpose: O(C + NNZ)',
    ],
  },
  add: {
    title: 'Pseudocode — Add Two Sparse Matrices (A + B)',
    lines: [
      'i = 0; j = 0; result = []',
      'while i < len(A) and j < len(B):',
      '    if (A[i].r, A[i].c) == (B[j].r, B[j].c):',
      '        sum = A[i].v + B[j].v; if sum != 0: append(r, c, sum)',
      '    else if A[i] comes before B[j]: append(A[i++])',
      '    else: append(B[j++])',
      'append remaining entries  // O(k₁ + k₂) merge',
    ],
  },
  setCell: {
    title: 'Pseudocode — Update Matrix Cell',
    lines: [
      'validate 0 <= r < rows and 0 <= c < cols',
      'matrix[r][c] = value',
      'if value == 0: remove (r, c) from triplet table',
      'else: insert or update (r, c, value) in triplet table',
      'recalculate memory saved %',
    ],
  },
};

// State
let size = 5;
let matrix = [];

// DOM
const canvasMount = document.getElementById('sm-canvas');
const hudSize = document.getElementById('hud-size');
const hudNnz = document.getElementById('hud-nnz');
const hudDensity = document.getElementById('hud-density');
const hudSaved = document.getElementById('hud-saved');

const rowInput = document.getElementById('sm-row');
const colInput = document.getElementById('sm-col');
const valInput = document.getElementById('sm-val');
const sizeSelect = document.getElementById('sm-size');
const densitySlider = document.getElementById('sm-density');
const densityLabel = document.getElementById('sm-density-val');
const demoBtn = document.getElementById('btn-run-demo');

const tripletTbody = document.getElementById('triplet-tbody');
const tripletBadge = document.getElementById('triplet-count-badge');
const csrValuesEl = document.getElementById('csr-values');
const csrColsEl = document.getElementById('csr-cols');
const csrRowPtrEl = document.getElementById('csr-rowptr');

const statFullBytes = document.getElementById('stat-full-bytes');
const statSparseBytes = document.getElementById('stat-sparse-bytes');
const statSavedPct = document.getElementById('stat-saved-pct');
const formulaFull = document.getElementById('formula-full');
const formulaSparse = document.getElementById('formula-sparse');
const barFull = document.getElementById('bar-full');
const barSparse = document.getElementById('bar-sparse');
const barFullLabel = document.getElementById('bar-full-label');
const barSparseLabel = document.getElementById('bar-sparse-label');
const memVerdictBadge = document.getElementById('mem-verdict-badge');
const memExplanation = document.getElementById('mem-explanation');

const status = createStatusBar(document.getElementById('status-bar'));
const logger = createLogger(document.getElementById('op-log'), document.getElementById('btn-clear-log'));
const pseudo = createPseudocode(document.getElementById('pseudo-box'), document.getElementById('pseudo-title'));
const speed = createSpeedController(document.getElementById('sm-speed'), document.getElementById('sm-speed-val'));
const runner = createAsyncRunner();

// Three.js Scene
const sceneMgr = createSceneManager(canvasMount, {
  cameraPosition: [9.5, 9.5, 11.5],
  cameraTarget: [0, 0.8, 0],
  gridY: -0.15,
});

bindSceneToolbar(sceneMgr, {
  resetBtn: document.getElementById('btn-reset-view'),
  rotateBtn: document.getElementById('btn-auto-rotate'),
  defaultPos: [9.5, 9.5, 11.5],
  defaultTarget: [0, 0.8, 0],
});

// Track cell meshes for picking & animations
let cellMeshes = []; // 2D array cellMeshes[r][c] = { mesh, mat, label, isNonZero, r, c }
let pickableMeshes = [];

function setAlgo(key, line = null) {
  const algo = ALGORITHMS[key];
  if (!algo) return;
  pseudo.setAlgorithm(algo.title, algo.lines);
  pseudo.highlight(line);
}

function createEmptyMatrix(n) {
  return Array.from({ length: n }, () => Array(n).fill(0));
}

function getTriplets(mat = matrix) {
  const list = [];
  for (let r = 0; r < mat.length; r++) {
    for (let c = 0; c < mat[r].length; c++) {
      if (mat[r][c] !== 0) {
        list.push({ r, c, val: mat[r][c] });
      }
    }
  }
  return list;
}

function getCellSpacing(n) {
  return n >= 8 ? 1.15 : n >= 6 ? 1.4 : 1.65;
}

function cellToWorld(r, c, n = size) {
  const sp = getCellSpacing(n);
  const half = ((n - 1) * sp) / 2;
  return new THREE.Vector3(c * sp - half, 0, r * sp - half);
}

function valueToHeight(val) {
  if (val === 0) return 0.14;
  return 0.55 + Math.min(Math.abs(val), 99) * 0.055;
}

function valueToColor(val, overrideColor = null) {
  if (overrideColor !== null) return overrideColor;
  if (val === 0) return 0x334155;
  if (val < 0) return COLORS.orange;
  return val >= 50 ? COLORS.blue : COLORS.cyan;
}

/**
 * Updates Triplet table, CSR arrays, HUD, and Memory Savings statistics.
 */
function updatePanels(highlightRowIdx = -1, customTriplets = null) {
  const triplets = customTriplets ?? getTriplets();
  const totalCells = size * size;
  const nnz = triplets.length;
  const densityPct = Math.round((nnz / totalCells) * 100);

  // Memory comparison (32-bit int = 4 bytes)
  const fullBytes = totalCells * 4;
  const sparseBytes = (nnz + 1) * 3 * 4; // +1 for header row (rows, cols, nnz)
  const savedPct = Math.round(((fullBytes - sparseBytes) / fullBytes) * 100);

  hudSize.textContent = `${size} × ${size}`;
  hudNnz.textContent = String(nnz);
  hudDensity.textContent = `${densityPct}%`;
  hudSaved.textContent = `${savedPct}%`;

  rowInput.max = String(size - 1);
  colInput.max = String(size - 1);

  // Memory card
  statFullBytes.textContent = `${fullBytes} B`;
  statSparseBytes.textContent = `${sparseBytes} B`;
  statSavedPct.textContent = `${savedPct}%`;
  statSavedPct.style.color = savedPct >= 0 ? 'var(--accent-green)' : 'var(--accent-red)';

  formulaFull.textContent = `${size} × ${size} × 4 B`;
  formulaSparse.textContent = `(${nnz} + 1) × 3 × 4 B`;

  const ratio = Math.round((sparseBytes / fullBytes) * 100);
  barFull.style.width = '100%';
  barFullLabel.textContent = `${fullBytes} B`;
  barSparse.style.width = `${Math.min(100, Math.max(6, ratio))}%`;
  barSparseLabel.textContent = `${sparseBytes} B`;

  if (savedPct > 0) {
    memVerdictBadge.textContent = `Saves ${savedPct}% RAM`;
    memVerdictBadge.className = 'mono-badge good';
    memExplanation.textContent = `Sparse Triplet uses ${fullBytes - sparseBytes} fewer bytes than a full ${size}×${size} 2D array.`;
  } else if (savedPct === 0) {
    memVerdictBadge.textContent = 'Break-Even (0%)';
    memVerdictBadge.className = 'mono-badge warn';
    memExplanation.textContent = 'Full 2D array and Triplet table use the exact same memory at this density.';
  } else {
    memVerdictBadge.textContent = `Overhead (${Math.abs(savedPct)}% more)`;
    memVerdictBadge.className = 'mono-badge warn';
    memExplanation.textContent =
      'Matrix is too dense (>30% non-zero)! Storing (row, col) metadata costs more than a dense 2D array.';
  }

  // Triplet table
  tripletBadge.textContent = `${nnz} non-zero`;
  tripletTbody.innerHTML = '';

  const headerTr = document.createElement('tr');
  headerTr.innerHTML = `<td><span class="mono-badge">HDR</span></td><td>${size}</td><td>${size}</td><td>${nnz}</td>`;
  tripletTbody.appendChild(headerTr);

  if (nnz === 0) {
    const emptyTr = document.createElement('tr');
    emptyTr.innerHTML = '<td colspan="4" style="color: var(--text-muted); text-align: center;">All cells are zero — no non-zero entries.</td>';
    tripletTbody.appendChild(emptyTr);
  } else {
    triplets.forEach((t, idx) => {
      const tr = document.createElement('tr');
      if (idx === highlightRowIdx) tr.className = 'row-highlight';
      tr.innerHTML = `<td>${idx}</td><td>${t.r}</td><td>${t.c}</td><td><strong>${t.val}</strong></td>`;
      tripletTbody.appendChild(tr);
    });
  }

  // CSR Arrays (values, col_idx, row_ptr)
  const values = [];
  const colIdx = [];
  const rowPtr = [0];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (matrix[r][c] !== 0) {
        values.push(matrix[r][c]);
        colIdx.push(c);
      }
    }
    rowPtr.push(values.length);
  }

  const renderChips = (el, arr) => {
    el.innerHTML = '';
    if (arr.length === 0) {
      el.innerHTML = '<span style="color: var(--text-muted); font-size: 0.85rem;">[ empty ]</span>';
      return;
    }
    arr.forEach((v) => {
      const span = document.createElement('span');
      span.className = 'seq-chip';
      span.textContent = String(v);
      el.appendChild(span);
    });
  };

  renderChips(csrValuesEl, values);
  renderChips(csrColsEl, colIdx);
  renderChips(csrRowPtrEl, rowPtr);
}

/**
 * Rebuilds the entire 3D bar grid cleanly.
 */
function renderMatrix3D(colorOverrides = new Map()) {
  clearGroup(sceneMgr.rootGroup);
  cellMeshes = Array.from({ length: size }, () => Array(size).fill(null));
  pickableMeshes = [];

  const sp = getCellSpacing(size);
  const barWidth = sp * 0.72;
  const half = ((size - 1) * sp) / 2;

  // Base tray frame
  const baseW = size * sp + 0.5;
  const baseGeo = new THREE.BoxGeometry(baseW, 0.14, baseW);
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.7,
    metalness: 0.15,
    transparent: true,
    opacity: 0.75,
  });
  const baseMesh = new THREE.Mesh(baseGeo, baseMat);
  baseMesh.position.y = -0.08;
  sceneMgr.rootGroup.add(baseMesh);

  // Row and Column axis labels
  for (let i = 0; i < size; i++) {
    const offset = i * sp - half;
    sceneMgr.rootGroup.add(createLabel(`R${i}`, 'ds-axis-label', [-half - sp * 0.78, 0.1, offset]));
    sceneMgr.rootGroup.add(createLabel(`C${i}`, 'ds-axis-label', [offset, 0.1, -half - sp * 0.78]));
  }

  // Cell bars
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const val = matrix[r][c];
      const key = `${r},${c}`;
      const isNonZero = val !== 0;
      const h = valueToHeight(val);
      const col = valueToColor(val, colorOverrides.get(key) ?? null);

      const geo = new THREE.BoxGeometry(barWidth, h, barWidth);
      const mat = new THREE.MeshStandardMaterial({
        color: col,
        roughness: isNonZero ? 0.25 : 0.75,
        metalness: isNonZero ? 0.22 : 0.05,
        transparent: !isNonZero,
        opacity: isNonZero ? 0.96 : 0.36,
        emissive: isNonZero ? col : 0x000000,
        emissiveIntensity: colorOverrides.has(key) ? 0.45 : isNonZero ? 0.2 : 0,
      });

      const mesh = new THREE.Mesh(geo, mat);
      const world = cellToWorld(r, c);
      mesh.position.set(world.x, h / 2, world.z);
      mesh.userData = { r, c, val };

      let label = null;
      if (isNonZero) {
        label = createLabel(String(val), 'ds-label ds-label-node', [0, h / 2 + 0.45, 0]);
        mesh.add(label);
      }

      sceneMgr.rootGroup.add(mesh);
      cellMeshes[r][c] = { mesh, mat, label, isNonZero, r, c };
      pickableMeshes.push(mesh);
    }
  }

  updatePanels();
}

// Enable clicking any 3D bar or zero tile to load its (Row, Col) into inputs
sceneMgr.enablePicking(
  () => pickableMeshes,
  (hitMesh) => {
    const { r, c, val } = hitMesh.userData;
    if (r === undefined || c === undefined) return;
    rowInput.value = String(r);
    colInput.value = String(c);
    valInput.value = String(val === 0 ? 25 : val);
    status.set(`Selected cell (${r}, ${c}) — current value is ${val}. Edit Value and press Enter or Set Cell.`, 'info');
  }
);

function generateRandomSparse(n = size, densityPercent = Number(densitySlider.value)) {
  const mat = createEmptyMatrix(n);
  const total = n * n;
  const targetNnz = Math.max(2, Math.min(total - 1, Math.round((total * densityPercent) / 100)));

  const coords = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) coords.push([r, c]);
  }
  // Fisher-Yates shuffle
  for (let i = coords.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [coords[i], coords[j]] = [coords[j], coords[i]];
  }

  for (let i = 0; i < targetNnz; i++) {
    const [r, c] = coords[i];
    mat[r][c] = Math.floor(Math.random() * 55) + 10; // 10..64 for clear heights
  }
  return mat;
}

// ---------- Operations ----------

function setCell() {
  runner.cancel();
  updateDemoButton(false);

  const rRes = parseIntInput(rowInput, { min: 0, max: size - 1, label: 'Row' });
  if (!rRes.ok) {
    status.set(`Row must be between 0 and ${size - 1}.`, 'error');
    return;
  }
  const cRes = parseIntInput(colInput, { min: 0, max: size - 1, label: 'Column' });
  if (!cRes.ok) {
    status.set(`Column must be between 0 and ${size - 1}.`, 'error');
    return;
  }
  const vRes = parseIntInput(valInput, { min: -99, max: 99, label: 'Value' });
  if (!vRes.ok) {
    status.set(vRes.error, 'error');
    return;
  }

  setAlgo('setCell', 2);
  matrix[rRes.value][cRes.value] = vRes.value;
  const overrides = new Map();
  if (vRes.value !== 0) overrides.set(`${rRes.value},${cRes.value}`, COLORS.green);
  renderMatrix3D(overrides);
  pseudo.highlight(vRes.value === 0 ? 3 : 4);

  status.set(
    vRes.value === 0
      ? `Set cell (${rRes.value}, ${cRes.value}) = 0 — removed from Triplet table.`
      : `Set cell (${rRes.value}, ${cRes.value}) = ${vRes.value} — updated 3D bar and Triplet table.`,
    'success'
  );
  logger.log(`SetCell(${rRes.value}, ${cRes.value}) = ${vRes.value}`, 'success');
}

async function convertToTripletAnimated(externalToken = null) {
  const token = externalToken ?? runner.begin();
  setAlgo('convert', 1);
  renderMatrix3D();

  const collected = [];
  updatePanels(-1, collected);
  status.set('Scanning matrix row-by-row to extract non-zero (row, col, value) triplets...', 'info');

  for (let r = 0; r < size; r++) {
    pseudo.highlight(2);
    for (let c = 0; c < size; c++) {
      const cell = cellMeshes[r][c];
      const val = matrix[r][c];
      pseudo.highlight(4);

      if (val !== 0) {
        cell.mat.color.setHex(COLORS.green);
        cell.mat.emissive.setHex(COLORS.green);
        cell.mat.emissiveIntensity = 0.55;
        collected.push({ r, c, val });
        pseudo.highlight(5);
        updatePanels(collected.length - 1, collected);
        status.set(`Found non-zero at (${r}, ${c}) = ${val} → appended triplet #${collected.length - 1}.`, 'success');
        await runner.sleep(speed.duration(400), token);
        const orig = valueToColor(val);
        cell.mat.color.setHex(orig);
        cell.mat.emissive.setHex(orig);
        cell.mat.emissiveIntensity = 0.2;
      } else {
        // Subtle fast scan pulse on zero tiles
        cell.mat.color.setHex(0x64748b);
        cell.mat.opacity = 0.6;
        await runner.sleep(speed.duration(45), token);
        cell.mat.color.setHex(0x334155);
        cell.mat.opacity = 0.36;
      }
    }
  }

  pseudo.highlight(6);
  updatePanels(-1, collected);
  status.set(`Conversion complete! Extracted ${collected.length} non-zero triplets from ${size * size} cells.`, 'success');
  logger.log(`ConvertToTriplet → ${collected.length} non-zero entries`, 'success');
}

async function transposeAnimated(externalToken = null) {
  const token = externalToken ?? runner.begin();
  const triplets = getTriplets();
  setAlgo('transpose', 1);

  if (triplets.length === 0) {
    status.set('Matrix is all zeros — transpose produces the same zero matrix.', 'warning');
    return;
  }

  renderMatrix3D();
  status.set('Transposing: swapping every non-zero bar (r, c) → (c, r) across the diagonal...', 'info');
  pseudo.highlight(3);

  // Capture start & target positions for all non-zero bars
  const moves = triplets.map(({ r, c, val }) => {
    const cell = cellMeshes[r][c];
    const start = cell.mesh.position.clone();
    const targetXZ = cellToWorld(c, r);
    const end = new THREE.Vector3(targetXZ.x, start.y, targetXZ.z);
    cell.mat.color.setHex(COLORS.orange);
    cell.mat.emissive.setHex(COLORS.orange);
    cell.mat.emissiveIntensity = 0.48;
    return { mesh: cell.mesh, start, end, isDiag: r === c, r, c, val };
  });

  await runner.sleep(speed.duration(260), token);
  pseudo.highlight(4);

  // Smoothly arc bars across the diagonal in 3D space
  await sceneMgr.tween(
    speed.duration(950),
    (t) => {
      const arcY = Math.sin(t * Math.PI) * 2.1;
      moves.forEach((m) => {
        m.mesh.position.lerpVectors(m.start, m.end, t);
        if (!m.isDiag) {
          m.mesh.position.y = m.start.y + arcY;
        }
      });
    },
    () => runner.isStale(token)
  );

  // Commit transposed matrix
  const transposed = createEmptyMatrix(size);
  triplets.forEach(({ r, c, val }) => {
    transposed[c][r] = val;
  });
  matrix = transposed;

  pseudo.highlight(5);
  renderMatrix3D();
  pseudo.highlight(6);
  status.set(`Transpose complete! All ${triplets.length} non-zero bars reflected across the main diagonal.`, 'success');
  logger.log(`Transpose(${size}×${size}) — swapped ${triplets.length} triplets`, 'success');
}

async function addTwoMatricesAnimated(externalToken = null) {
  const token = externalToken ?? runner.begin();
  setAlgo('add', 1);
  renderMatrix3D();

  // Generate a clean sparse Matrix B of the same size (ensuring at least 1 overlap if A is non-empty)
  const matB = generateRandomSparse(size, Math.min(25, Number(densitySlider.value)));
  const tripletsA = getTriplets(matrix);
  if (tripletsA.length > 0) {
    // Guarantee an overlap cell so students clearly witness A[r][c] + B[r][c] summing!
    const pick = tripletsA[0];
    matB[pick.r][pick.c] = 15;
  }
  const tripletsB = getTriplets(matB);

  status.set(`Generated sparse Matrix B (${tripletsB.length} non-zero bars in orange). Merging B onto A...`, 'info');
  pseudo.highlight(2);

  // Spawn floating Matrix B bars above the grid and drop them into place
  const sp = getCellSpacing(size);
  const barWidth = sp * 0.62;
  const bGroup = new THREE.Group();
  const bDrops = [];

  tripletsB.forEach(({ r, c, val }) => {
    const h = valueToHeight(val);
    const geo = new THREE.BoxGeometry(barWidth, h, barWidth);
    const mat = new THREE.MeshStandardMaterial({
      color: COLORS.orange,
      emissive: COLORS.orange,
      emissiveIntensity: 0.42,
      roughness: 0.25,
      transparent: true,
      opacity: 0.9,
    });
    const mesh = new THREE.Mesh(geo, mat);
    const w = cellToWorld(r, c);
    const startY = h / 2 + 4.2;
    const endY = matrix[r][c] !== 0 ? valueToHeight(matrix[r][c]) + h / 2 : h / 2;
    mesh.position.set(w.x, startY, w.z);
    mesh.add(createLabel(`+${val}`, 'ds-marker ds-marker-tail', [0, h / 2 + 0.35, 0]));
    bGroup.add(mesh);
    bDrops.push({ mesh, startY, endY, r, c, val });
  });

  sceneMgr.rootGroup.add(bGroup);
  await runner.sleep(speed.duration(550), token);
  pseudo.highlight(4);

  // Drop Matrix B bars smoothly onto Matrix A
  await sceneMgr.tween(
    speed.duration(900),
    (t) => {
      bDrops.forEach((d) => {
        d.mesh.position.y = d.startY + (d.endY - d.startY) * t;
      });
    },
    () => runner.isStale(token)
  );

  // Compute sum and highlight overlaps in purple, newly added B cells in cyan
  const highlights = new Map();
  let overlapCount = 0;
  let newFromB = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const a = matrix[r][c];
      const b = matB[r][c];
      if (a !== 0 && b !== 0) {
        matrix[r][c] = Math.max(-99, Math.min(99, a + b));
        highlights.set(`${r},${c}`, COLORS.purple);
        overlapCount++;
      } else if (b !== 0) {
        matrix[r][c] = b;
        highlights.set(`${r},${c}`, COLORS.green);
        newFromB++;
      }
    }
  }

  pseudo.highlight(7);
  renderMatrix3D(highlights);
  status.set(
    `Sparse Addition complete! ${overlapCount} overlapping cell${overlapCount === 1 ? '' : 's'} summed (purple) + ${newFromB} new cell${newFromB === 1 ? '' : 's'} from B (green).`,
    'success'
  );
  logger.log(`Add(A + B): ${overlapCount} summed, ${newFromB} added from B`, 'success');

  await runner.sleep(speed.duration(1100), token);
  renderMatrix3D();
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
    renderMatrix3D();
    status.set('Demo stopped.', 'info');
    return;
  }

  const token = runner.begin(true);
  updateDemoButton(true);

  try {
    size = 5;
    sizeSelect.value = '5';
    matrix = createEmptyMatrix(5);
    matrix[0][2] = 24;
    matrix[1][0] = 42;
    matrix[2][4] = 18;
    matrix[3][1] = 55;
    matrix[4][3] = 32;
    renderMatrix3D();
    status.set('🎬 Demo: Created a 5×5 Sparse Matrix with only 5 non-zero values (20% density). Notice the memory saved!', 'info');
    await runner.sleep(speed.duration(1300), token);

    await convertToTripletAnimated(token);
    await runner.sleep(speed.duration(900), token);

    await transposeAnimated(token);
    await runner.sleep(speed.duration(1000), token);

    await addTwoMatricesAnimated(token);
    await runner.sleep(speed.duration(700), token);

    status.set('🎬 Demo complete! Try adjusting density to 45% to see when sparse representation loses its memory advantage.', 'success');
  } catch (err) {
    if (!isCancelledError(err)) {
      console.error(err);
      status.set('Demo interrupted by an unexpected error.', 'error');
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
densitySlider.addEventListener('input', () => {
  densityLabel.textContent = `${densitySlider.value}%`;
});

document.getElementById('btn-set-cell').addEventListener('click', setCell);
bindEnterKey([rowInput, colInput, valInput], setCell);

document.getElementById('btn-random').addEventListener('click', () => {
  runner.cancel();
  updateDemoButton(false);
  size = Number(sizeSelect.value) || 5;
  matrix = generateRandomSparse(size, Number(densitySlider.value));
  renderMatrix3D();
  const nnz = getTriplets().length;
  status.set(`Generated random ${size}×${size} sparse matrix with ${nnz} non-zero cells (${densitySlider.value}% target density).`, 'info');
  logger.log(`Generated ${size}×${size} sparse matrix (${nnz} non-zero)`, 'info');
});

document.getElementById('btn-to-triplet').addEventListener('click', safeRun(() => convertToTripletAnimated()));
document.getElementById('btn-transpose').addEventListener('click', safeRun(() => transposeAnimated()));
document.getElementById('btn-add').addEventListener('click', safeRun(() => addTwoMatricesAnimated()));

document.getElementById('btn-clear').addEventListener('click', () => {
  runner.cancel();
  updateDemoButton(false);
  matrix = createEmptyMatrix(size);
  renderMatrix3D();
  status.set(`Cleared all cells in ${size}×${size} matrix to zero.`, 'warning');
  logger.log('Cleared matrix to all zeros', 'warning');
});

demoBtn.addEventListener('click', runDemo);

// Initial sample sparse matrix
matrix = createEmptyMatrix(size);
matrix[0][1] = 28;
matrix[1][3] = 45;
matrix[2][0] = 19;
matrix[3][4] = 62;
matrix[4][2] = 35;
setAlgo('convert', null);
renderMatrix3D();
logger.log('Initialized 5×5 sample sparse matrix (5 non-zero cells)', 'info');
