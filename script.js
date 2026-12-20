"use strict";

// ============================================
// 1. DOM ELEMENTS
// ============================================

const board = document.getElementById("circuitBoard");
const nodeLayer = document.getElementById("nodeLayer");
const wireLayer = document.getElementById("wireLayer");
const previewLayer = document.getElementById("previewLayer");

const emptyMessage = document.getElementById("emptyMessage");
const selectionInfo = document.getElementById("selectionInfo");
const deleteBtn = document.getElementById("deleteBtn");
const deleteWireBtn = document.getElementById("deleteWireBtn");

const tickCountElement = document.getElementById("tickCount");
const nodeCountElement = document.getElementById("nodeCount");
const wireCountElement = document.getElementById("wireCount");

const simulationStatus = document.getElementById("simulationStatus");
const statusDot = document.getElementById("statusDot");

const saveStatus = document.getElementById("saveStatus");
const connectionHint = document.getElementById("connectionHint");

const speedInput = document.getElementById("speedInput");
const speedValue = document.getElementById("speedValue");

const STORAGE_KEY = "gatecraft-circuit-v1";

const BOARD_WIDTH = 1200;
const BOARD_HEIGHT = 760;
const NODE_WIDTH = 116;
const NODE_HEIGHT = 74;
const GRID_SIZE = 24;

// ============================================
// 2. CIRCUIT STATE
// ============================================

let nodes = [];
let wires = [];

let selectedNodeId = null;
let selectedWireId = null;

let pendingConnection = null;
let dragState = null;
let suppressNodeClickId = null;

let tickCount = 0;
let simulationRunning = false;
let simulationTimer = null;

let idCounter = 0;
let saveTimer = null;

// ============================================
// 3. NODE CONFIGURATION
// ============================================

const NODE_CONFIG = {
  INPUT: { inputs: 0, label: "TOGGLE INPUT" },
  AND: { inputs: 2, label: "AND GATE" },
  OR: { inputs: 2, label: "OR GATE" },
  NOT: { inputs: 1, label: "NOT GATE" },
  XOR: { inputs: 2, label: "XOR GATE" },
  NOR: { inputs: 2, label: "NOR GATE" },
  LED: { inputs: 1, label: "LED OUTPUT" },
};

// ============================================
// 4. UNIQUE ID GENERATOR
// ============================================

function generateId(prefix) {
  const existingIds = new Set([
    ...nodes.map((node) => node.id),
    ...wires.map((wire) => wire.id),
  ]);

  let id;

  do {
    id = `${prefix}-${++idCounter}`;
  } while (existingIds.has(id));

  return id;
}

// ============================================
// 5. GRID HELPERS
// ============================================

function snapToGrid(value) {
  return Math.round(value / GRID_SIZE) * GRID_SIZE;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function getBoardPoint(event) {
  const rect = board.getBoundingClientRect();

  return {
    x: clamp(
      ((event.clientX - rect.left) / rect.width) * BOARD_WIDTH,
      0,
      BOARD_WIDTH,
    ),
    y: clamp(
      ((event.clientY - rect.top) / rect.height) * BOARD_HEIGHT,
      0,
      BOARD_HEIGHT,
    ),
  };
}

function getNode(nodeId) {
  return nodes.find((node) => node.id === nodeId);
}

// ============================================
// 6. PIN POSITIONS
// ============================================

function getInputPinPosition(node, inputIndex) {
  if (node.type === "INPUT") return null;

  if (node.type === "LED") {
    return {
      x: node.x,
      y: node.y + NODE_HEIGHT / 2,
    };
  }

  const inputCount = NODE_CONFIG[node.type].inputs;

  const y =
    inputCount === 1 ? node.y + NODE_HEIGHT / 2 : node.y + 26 + inputIndex * 22;

  return {
    x: node.x,
    y,
  };
}

function getOutputPinPosition(node) {
  if (node.type === "LED") return null;

  return {
    x: node.x + NODE_WIDTH,
    y: node.y + NODE_HEIGHT / 2,
  };
}

// ============================================
// 7. CREATE NODE
// ============================================

function createNode(type, x, y, options = {}) {
  if (!NODE_CONFIG[type]) {
    throw new Error(`Unknown component type: ${type}`);
  }

  const node = {
    id: options.id || generateId("node"),
    type,
    x: clamp(snapToGrid(x), 0, BOARD_WIDTH - NODE_WIDTH),
    y: clamp(snapToGrid(y), 0, BOARD_HEIGHT - NODE_HEIGHT),
    inputs: Array(NODE_CONFIG[type].inputs).fill(0),
    output: options.output === 1 ? 1 : 0,
  };

  nodes.push(node);

  renderAll();
  scheduleSave();

  return node;
}

// ============================================
// 8. CREATE WIRE
// ============================================

function createWire(sourceId, targetId, inputIndex) {
  const source = getNode(sourceId);
  const target = getNode(targetId);

  if (!source || !target) return false;

  if (source.type === "LED" || target.type === "INPUT") {
    return false;
  }

  if (source.id === target.id) {
    connectionHint.textContent = "Self-connections are not supported.";
    return false;
  }

  const inputCount = NODE_CONFIG[target.type].inputs;

  if (
    !Number.isInteger(inputIndex) ||
    inputIndex < 0 ||
    inputIndex >= inputCount
  ) {
    return false;
  }

  // One wire per input pin.
  wires = wires.filter(
    (wire) => !(wire.targetId === targetId && wire.inputIndex === inputIndex),
  );

  wires.push({
    id: generateId("wire"),
    sourceId,
    targetId,
    inputIndex,
    value: source.output,
  });

  renderAll();
  scheduleSave();

  connectionHint.textContent = "Wire connected successfully.";

  return true;
}

// ============================================
// 9. DELETE WIRE
// ============================================

function deleteWire(wireId) {
  const originalLength = wires.length;

  wires = wires.filter((wire) => wire.id !== wireId);

  if (wires.length === originalLength) return;

  if (selectedWireId === wireId) {
    selectedWireId = null;
  }

  renderAll();
  scheduleSave();
}

// ============================================
// 10. DELETE NODE AND CONNECTED WIRES
// ============================================

function deleteNode(nodeId) {
  const node = getNode(nodeId);

  if (!node) return;

  // Remove incoming and outgoing wires.
  wires = wires.filter(
    (wire) => wire.sourceId !== nodeId && wire.targetId !== nodeId,
  );

  // Remove component.
  nodes = nodes.filter((item) => item.id !== nodeId);

  if (selectedNodeId === nodeId) {
    selectedNodeId = null;
  }

  if (selectedWireId && !wires.some((wire) => wire.id === selectedWireId)) {
    selectedWireId = null;
  }

  if (pendingConnection?.nodeId === nodeId) {
    pendingConnection = null;
  }

  renderAll();
  scheduleSave();

  connectionHint.textContent = "Component and connected wires removed.";
}

// ============================================
// 11. EVALUATE LOGIC GATES
// ============================================

function evaluateGate(type, inputs) {
  const a = inputs[0] ?? 0;
  const b = inputs[1] ?? 0;

  switch (type) {
    case "AND":
      return a && b ? 1 : 0;

    case "OR":
      return a || b ? 1 : 0;

    case "NOT":
      return a ? 0 : 1;

    case "XOR":
      return a !== b ? 1 : 0;

    case "NOR":
      return a || b ? 0 : 1;

    case "LED":
      return a ? 1 : 0;

    case "INPUT":
      return 0;

    default:
      return 0;
  }
}

// ============================================
// 12. DOUBLE-BUFFERED TICK ENGINE
// ============================================

function stepSimulation() {
  // BUFFER 1: Previous wire states.
  const previousWireStates = new Map();

  for (const wire of wires) {
    previousWireStates.set(wire.id, wire.value);
  }

  // BUFFER 2: Next node outputs and inputs.
  const nextStates = new Map();
  const nextInputs = new Map();

  // Evaluate every node from previous wire values.
  for (const node of nodes) {
    if (node.type === "INPUT") {
      nextStates.set(node.id, node.output);
      nextInputs.set(node.id, []);
      continue;
    }

    const inputs = [];

    const inputCount = NODE_CONFIG[node.type].inputs;

    for (let i = 0; i < inputCount; i++) {
      const connectedWire = wires.find(
        (wire) => wire.targetId === node.id && wire.inputIndex === i,
      );

      const value = connectedWire
        ? (previousWireStates.get(connectedWire.id) ?? 0)
        : 0;

      inputs.push(value);
    }

    nextInputs.set(node.id, [...inputs]);

    nextStates.set(node.id, evaluateGate(node.type, inputs));
  }

  // Calculate all next wire values.
  const nextWireStates = new Map();

  for (const wire of wires) {
    nextWireStates.set(wire.id, nextStates.get(wire.sourceId) ?? 0);
  }

  // COMMIT: Update nodes after every evaluation is complete.
  for (const node of nodes) {
    node.output = nextStates.get(node.id) ?? 0;
    node.inputs = nextInputs.get(node.id) ?? node.inputs;
  }

  // COMMIT: Update wires.
  for (const wire of wires) {
    wire.value = nextWireStates.get(wire.id) ?? 0;
  }

  tickCount++;

  tickCountElement.textContent = tickCount;

  renderAll();
  scheduleSave();
}

// ============================================
// 13. TOGGLE INPUT
// ============================================

function toggleInput(nodeId) {
  const node = getNode(nodeId);

  if (!node || node.type !== "INPUT") return;

  node.output = node.output ? 0 : 1;

  // Update outgoing wires from the input source.
  for (const wire of wires) {
    if (wire.sourceId === nodeId) {
      wire.value = node.output;
    }
  }

  renderAll();
  scheduleSave();
}

// ============================================
// 14. SVG HELPER
// ============================================

function svgElement(tag, attributes = {}) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);

  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, value);
  }

  return element;
}

// ============================================
// 15. RENDER WIRES
// ============================================

function renderWires() {
  wireLayer.innerHTML = "";

  for (const wire of wires) {
    const source = getNode(wire.sourceId);
    const target = getNode(wire.targetId);

    if (!source || !target) continue;

    const start = getOutputPinPosition(source);
    const end = getInputPinPosition(target, wire.inputIndex);

    if (!start || !end) continue;

    const middleX = (start.x + end.x) / 2;

    const pathData =
      `M ${start.x} ${start.y} ` +
      `C ${middleX} ${start.y}, ` +
      `${middleX} ${end.y}, ${end.x} ${end.y}`;

    const selected = selectedWireId === wire.id;
    const stateClass = wire.value ? "high" : "low";

    const visiblePath = svgElement("path", {
      d: pathData,
      class: `wire ${stateClass} ${selected ? "selected" : ""}`,
    });

    const hitPath = svgElement("path", {
      d: pathData,
      class: "wire-hit",
    });

    hitPath.dataset.wireId = wire.id;
    visiblePath.dataset.wireId = wire.id;

    wireLayer.append(hitPath, visiblePath);
  }
}

// ============================================
// 16. CREATE PIN
// ============================================

function createPin(node, kind, index, x, y, value) {
  const group = svgElement("g");

  const circle = svgElement("circle", {
    cx: x,
    cy: y,
    r: 6,
    class: `pin ${value ? "high" : "low"}`,
  });

  circle.dataset.nodeId = node.id;
  circle.dataset.pinKind = kind;
  circle.dataset.inputIndex = index ?? "";

  group.appendChild(circle);

  return group;
}

// ============================================
// 17. RENDER NODE
// ============================================

function renderNode(node) {
  const group = svgElement("g", {
    class: `node ${selectedNodeId === node.id ? "selected" : ""}`,
    "data-node-id": node.id,
  });

  const body = svgElement("rect", {
    x: node.x,
    y: node.y,
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
    rx: 10,
    class: "node-body",
  });

  group.appendChild(body);

  const label = svgElement("text", {
    x: node.x + NODE_WIDTH / 2,
    y: node.y + 29,
    class: "node-label",
  });

  label.textContent = node.type;
  group.appendChild(label);

  const subtitle = svgElement("text", {
    x: node.x + NODE_WIDTH / 2,
    y: node.y + 46,
    class: "node-subtitle",
  });

  if (node.type === "INPUT") {
    subtitle.textContent = `OUTPUT: ${node.output}`;
  } else if (node.type === "LED") {
    subtitle.textContent = `INPUT: ${node.inputs[0] ?? 0}`;
  } else {
    subtitle.textContent = `OUTPUT: ${node.output}`;
  }

  group.appendChild(subtitle);

  // Toggle input indicator.
  if (node.type === "INPUT") {
    const indicator = svgElement("circle", {
      cx: node.x + NODE_WIDTH / 2,
      cy: node.y + 59,
      r: 4,
      class: `pin ${node.output ? "high" : "low"}`,
    });

    group.appendChild(indicator);
  }

  // LED indicator.
  if (node.type === "LED") {
    const light = svgElement("circle", {
      cx: node.x + NODE_WIDTH / 2,
      cy: node.y + 59,
      r: 5,
      class: `led-light ${node.output ? "high" : ""}`,
    });

    group.appendChild(light);
  }

  // Input pins.
  const inputCount = NODE_CONFIG[node.type].inputs;

  for (let i = 0; i < inputCount; i++) {
    const position = getInputPinPosition(node, i);

    const connectedWire = wires.find(
      (wire) => wire.targetId === node.id && wire.inputIndex === i,
    );

    const pinValue = connectedWire ? connectedWire.value : 0;

    group.appendChild(
      createPin(node, "input", i, position.x, position.y, pinValue),
    );
  }

  // Output pin.
  const outputPosition = getOutputPinPosition(node);

  if (outputPosition) {
    group.appendChild(
      createPin(
        node,
        "output",
        null,
        outputPosition.x,
        outputPosition.y,
        node.output,
      ),
    );
  }

  return group;
}

// ============================================
// 18. RENDER NODES
// ============================================

function renderNodes() {
  nodeLayer.innerHTML = "";

  for (const node of nodes) {
    nodeLayer.appendChild(renderNode(node));
  }
}

// ============================================
// 19. CONNECTION PREVIEW
// ============================================

function renderConnectionPreview(point) {
  previewLayer.innerHTML = "";

  if (!pendingConnection) return;

  const source = getNode(pendingConnection.nodeId);

  if (!source) {
    pendingConnection = null;
    return;
  }

  const start = getOutputPinPosition(source);

  if (!start) return;

  const path = svgElement("path", {
    d: `M ${start.x} ${start.y} L ${point.x} ${point.y}`,
    class: "wire-preview",
  });

  previewLayer.appendChild(path);
}

// ============================================
// 20. RENDER EVERYTHING
// ============================================

function renderAll() {
  renderWires();
  renderNodes();

  emptyMessage.classList.toggle("hidden", nodes.length > 0);

  nodeCountElement.textContent = `${nodes.length} Components`;

  wireCountElement.textContent = `${wires.length} Wires`;

  deleteBtn.disabled = !selectedNodeId;
  deleteWireBtn.disabled = !selectedWireId;

  if (selectedNodeId) {
    const node = getNode(selectedNodeId);

    selectionInfo.textContent = node
      ? `${node.type} · ${node.id} · Output: ${node.output}`
      : "Nothing selected";
  } else if (selectedWireId) {
    selectionInfo.textContent = `Wire · ${selectedWireId}`;
  } else {
    selectionInfo.textContent = "Nothing selected";
  }
}

// ============================================
// 21. ADD COMPONENT BUTTONS
// ============================================

document.querySelectorAll(".component-btn").forEach((button) => {
  button.addEventListener("click", () => {
    const type = button.dataset.type;
    const offset = nodes.length % 5;

    const node = createNode(type, 120 + offset * 48, 120 + offset * 48);

    selectedNodeId = node.id;
    selectedWireId = null;

    renderAll();
  });
});

// ============================================
// 22. BOARD POINTER EVENTS
// ============================================

board.addEventListener("pointerdown", (event) => {
  const pin = event.target.closest(".pin");

  // Output and input pin interactions.
  if (pin && pin.dataset.nodeId) {
    const nodeId = pin.dataset.nodeId;
    const kind = pin.dataset.pinKind;
    const inputIndex = Number(pin.dataset.inputIndex);

    if (kind === "output") {
      const node = getNode(nodeId);

      if (!node || node.type === "LED") return;

      pendingConnection = { nodeId };

      connectionHint.textContent =
        "Now click an input pin to complete the wire.";

      selectedNodeId = nodeId;
      selectedWireId = null;

      renderAll();
      return;
    }

    if (kind === "input") {
      if (!pendingConnection) {
        connectionHint.textContent = "First click an output pin.";

        return;
      }

      const success = createWire(pendingConnection.nodeId, nodeId, inputIndex);

      pendingConnection = null;
      previewLayer.innerHTML = "";

      if (success) {
        selectedNodeId = nodeId;
        selectedWireId = null;
      }

      renderAll();
      return;
    }
  }

  // Wire selection.
  const wireElement = event.target.closest("[data-wire-id]");

  if (wireElement) {
    selectedWireId = wireElement.dataset.wireId;
    selectedNodeId = null;
    pendingConnection = null;

    renderAll();

    connectionHint.textContent =
      "Wire selected. Delete it using the button or Delete key.";

    return;
  }

  // Node selection and dragging.
  const nodeElement = event.target.closest(".node");

  if (nodeElement) {
    const nodeId = nodeElement.dataset.nodeId;
    const node = getNode(nodeId);

    if (!node) return;

    selectedNodeId = nodeId;
    selectedWireId = null;

    const point = getBoardPoint(event);

    dragState = {
      nodeId,
      pointerId: event.pointerId,
      offsetX: point.x - node.x,
      offsetY: point.y - node.y,
      moved: false,
    };

    board.setPointerCapture(event.pointerId);

    renderAll();
    return;
  }

  // Empty board.
  selectedNodeId = null;
  selectedWireId = null;
  pendingConnection = null;

  previewLayer.innerHTML = "";

  renderAll();
});

board.addEventListener("pointermove", (event) => {
  const point = getBoardPoint(event);

  if (dragState && dragState.pointerId === event.pointerId) {
    const node = getNode(dragState.nodeId);

    if (!node) return;

    const nextX = clamp(
      snapToGrid(point.x - dragState.offsetX),
      0,
      BOARD_WIDTH - NODE_WIDTH,
    );

    const nextY = clamp(
      snapToGrid(point.y - dragState.offsetY),
      0,
      BOARD_HEIGHT - NODE_HEIGHT,
    );

    if (nextX !== node.x || nextY !== node.y) {
      dragState.moved = true;

      node.x = nextX;
      node.y = nextY;

      renderAll();
    }
  }

  if (pendingConnection) {
    renderConnectionPreview(point);
  }
});

function finishDrag(event) {
  if (!dragState) return;

  if (dragState.pointerId !== event.pointerId) return;

  const movedNodeId = dragState.nodeId;
  const wasMoved = dragState.moved;

  dragState = null;

  if (wasMoved) {
    suppressNodeClickId = movedNodeId;
    scheduleSave();
  }
}

board.addEventListener("pointerup", finishDrag);
board.addEventListener("pointercancel", finishDrag);

// ============================================
// 23. BOARD CLICK — INPUT TOGGLE
// ============================================

board.addEventListener("click", (event) => {
  const nodeElement = event.target.closest(".node");

  if (!nodeElement) return;

  const nodeId = nodeElement.dataset.nodeId;

  // Ignore the synthetic click after a drag.
  if (nodeId === suppressNodeClickId) {
    suppressNodeClickId = null;
    return;
  }

  const node = getNode(nodeId);

  if (node && node.type === "INPUT") {
    toggleInput(node.id);
  }
});

// ============================================
// 24. DELETE SELECTED
// ============================================

function deleteSelected() {
  if (selectedNodeId) {
    deleteNode(selectedNodeId);
    return;
  }

  if (selectedWireId) {
    deleteWire(selectedWireId);
  }
}

deleteBtn.addEventListener("click", deleteSelected);

deleteWireBtn.addEventListener("click", () => {
  if (selectedWireId) {
    deleteWire(selectedWireId);
  }
});

document.addEventListener("keydown", (event) => {
  const activeTag = document.activeElement?.tagName;

  if (
    activeTag === "INPUT" ||
    activeTag === "TEXTAREA" ||
    activeTag === "SELECT"
  ) {
    return;
  }

  if (event.key === "Delete" || event.key === "Backspace") {
    deleteSelected();
  }

  if (event.key === "Escape") {
    pendingConnection = null;
    previewLayer.innerHTML = "";

    connectionHint.textContent = "Connection cancelled.";
  }
});

// ============================================
// 25. SIMULATION CONTROLS
// ============================================

function updateSimulationStatus() {
  simulationStatus.textContent = simulationRunning
    ? "Simulation running"
    : "Simulation paused";

  statusDot.classList.toggle("running", simulationRunning);
}

function pauseSimulation() {
  simulationRunning = false;

  if (simulationTimer !== null) {
    clearInterval(simulationTimer);
    simulationTimer = null;
  }

  updateSimulationStatus();
}

function playSimulation() {
  pauseSimulation();

  simulationRunning = true;

  const ticksPerSecond = Number(speedInput.value);
  const interval = 1000 / ticksPerSecond;

  simulationTimer = setInterval(() => {
    stepSimulation();
  }, interval);

  updateSimulationStatus();
}

document.getElementById("playBtn").addEventListener("click", playSimulation);

document.getElementById("pauseBtn").addEventListener("click", pauseSimulation);

document.getElementById("stepBtn").addEventListener("click", () => {
  pauseSimulation();
  stepSimulation();
});

speedInput.addEventListener("input", () => {
  const speed = Number(speedInput.value);

  speedValue.textContent = `${speed} ticks/sec`;

  if (simulationRunning) {
    playSimulation();
  }
});

// ============================================
// 26. PRESET HELPERS
// ============================================

function resetCircuit() {
  pauseSimulation();

  nodes = [];
  wires = [];

  selectedNodeId = null;
  selectedWireId = null;
  pendingConnection = null;
  dragState = null;
  suppressNodeClickId = null;

  previewLayer.innerHTML = "";

  tickCount = 0;
  tickCountElement.textContent = "0";
}

function addPresetNode(type, x, y, output = 0) {
  return createNode(type, x, y, { output });
}

function connectPreset(source, target, inputIndex) {
  return createWire(source.id, target.id, inputIndex);
}

function initializePresetWires() {
  for (const wire of wires) {
    const source = getNode(wire.sourceId);
    wire.value = source?.output ?? 0;
  }
}

// ============================================
// 27. HALF ADDER PRESET
// ============================================

function loadHalfAdder() {
  resetCircuit();

  const inputA = addPresetNode("INPUT", 120, 300);
  const inputB = addPresetNode("INPUT", 120, 480);

  const xor = addPresetNode("XOR", 430, 280);
  const and = addPresetNode("AND", 430, 460);

  const sumLED = addPresetNode("LED", 790, 280);
  const carryLED = addPresetNode("LED", 790, 460);

  connectPreset(inputA, xor, 0);
  connectPreset(inputB, xor, 1);

  connectPreset(inputA, and, 0);
  connectPreset(inputB, and, 1);

  connectPreset(xor, sumLED, 0);
  connectPreset(and, carryLED, 0);

  initializePresetWires();

  selectedNodeId = null;
  selectedWireId = null;

  renderAll();
  scheduleSave();

  connectionHint.textContent =
    "Half Adder loaded. Toggle A and B, then step the simulation.";
}

// ============================================
// 28. SR-LATCH PRESET
// ============================================

function loadSRLatch() {
  resetCircuit();

  // Active-HIGH S and R.
  const setInput = addPresetNode("INPUT", 100, 200, 0);
  const resetInput = addPresetNode("INPUT", 100, 500, 0);

  // Cross-coupled NOR gates.
  // Initial stable state Q=1, Qbar=0.
  const norQ = addPresetNode("NOR", 470, 200, 1);
  const norQBar = addPresetNode("NOR", 470, 500, 0);

  const qLED = addPresetNode("LED", 850, 200);
  const qBarLED = addPresetNode("LED", 850, 500);

  connectPreset(resetInput, norQ, 0);
  connectPreset(norQBar, norQ, 1);

  connectPreset(setInput, norQBar, 0);
  connectPreset(norQ, norQBar, 1);

  connectPreset(norQ, qLED, 0);
  connectPreset(norQBar, qBarLED, 0);

  initializePresetWires();

  selectedNodeId = null;
  selectedWireId = null;

  renderAll();
  scheduleSave();

  connectionHint.textContent =
    "SR-Latch loaded. Toggle Set or Reset and advance simulation ticks.";
}

// ============================================
// 29. PRESET BUTTONS
// ============================================

document
  .getElementById("halfAdderBtn")
  .addEventListener("click", loadHalfAdder);

document.getElementById("srLatchBtn").addEventListener("click", loadSRLatch);

// ============================================
// 30. CLEAR BOARD
// ============================================

document.getElementById("clearBtn").addEventListener("click", () => {
  resetCircuit();
  renderAll();
  scheduleSave();

  connectionHint.textContent = "Workspace cleared.";
});

// ============================================
// 31. SERIALIZE CIRCUIT
// ============================================

function serializeCircuit() {
  return {
    app: "GateCraft",
    version: 1,
    tickCount,
    idCounter,

    nodes: nodes.map((node) => ({
      id: node.id,
      type: node.type,
      x: node.x,
      y: node.y,
      inputs: [...node.inputs],
      output: node.output,
    })),

    wires: wires.map((wire) => ({
      id: wire.id,
      sourceId: wire.sourceId,
      targetId: wire.targetId,
      inputIndex: wire.inputIndex,
      value: wire.value,
    })),
  };
}

// ============================================
// 32. VALIDATE IMPORTED CIRCUIT
// ============================================

function validateCircuit(data) {
  if (
    !data ||
    typeof data !== "object" ||
    !Array.isArray(data.nodes) ||
    !Array.isArray(data.wires)
  ) {
    throw new Error("Invalid circuit JSON structure.");
  }

  const nodeIds = new Set();
  const allIds = new Set();

  for (const node of data.nodes) {
    if (
      !node ||
      typeof node.id !== "string" ||
      !NODE_CONFIG[node.type] ||
      !Number.isFinite(node.x) ||
      !Number.isFinite(node.y)
    ) {
      throw new Error("Invalid node found in JSON.");
    }

    if (allIds.has(node.id)) {
      throw new Error("Duplicate component ID found.");
    }

    allIds.add(node.id);
    nodeIds.add(node.id);
  }

  const wireIds = new Set();
  const occupiedInputs = new Set();

  for (const wire of data.wires) {
    if (
      !wire ||
      typeof wire.id !== "string" ||
      !nodeIds.has(wire.sourceId) ||
      !nodeIds.has(wire.targetId)
    ) {
      throw new Error("Invalid wire reference found.");
    }

    if (allIds.has(wire.id)) {
      throw new Error("Duplicate component or wire ID found.");
    }

    allIds.add(wire.id);
    wireIds.add(wire.id);

    const source = data.nodes.find((node) => node.id === wire.sourceId);

    const target = data.nodes.find((node) => node.id === wire.targetId);

    if (
      source.type === "LED" ||
      target.type === "INPUT" ||
      source.id === target.id ||
      !Number.isInteger(wire.inputIndex) ||
      wire.inputIndex < 0 ||
      wire.inputIndex >= NODE_CONFIG[target.type].inputs
    ) {
      throw new Error("Invalid wire connection.");
    }

    const pinKey = `${wire.targetId}:${wire.inputIndex}`;

    if (occupiedInputs.has(pinKey)) {
      throw new Error("An input pin has multiple wires.");
    }

    occupiedInputs.add(pinKey);
  }

  return true;
}

// ============================================
// 33. IMPORT CIRCUIT
// ============================================

function importCircuit(data) {
  validateCircuit(data);

  pauseSimulation();

  const importedNodes = data.nodes.map((node) => ({
    id: node.id,
    type: node.type,

    x: clamp(node.x, 0, BOARD_WIDTH - NODE_WIDTH),

    y: clamp(node.y, 0, BOARD_HEIGHT - NODE_HEIGHT),

    inputs: Array(NODE_CONFIG[node.type].inputs).fill(0),

    output: node.output === 1 ? 1 : 0,
  }));

  const importedWires = data.wires.map((wire) => ({
    id: wire.id,
    sourceId: wire.sourceId,
    targetId: wire.targetId,
    inputIndex: wire.inputIndex,
    value: wire.value === 1 ? 1 : 0,
  }));

  // Replace old circuit only after successful validation.
  nodes = importedNodes;
  wires = importedWires;

  // Recalculate ID counter.
  const numericSuffixes = [
    ...nodes.map((node) => node.id),
    ...wires.map((wire) => wire.id),
  ]
    .map((id) => Number(id.split("-").pop()))
    .filter(Number.isFinite);

  idCounter = Math.max(Number(data.idCounter) || 0, ...numericSuffixes, 0);

  tickCount = Number.isInteger(data.tickCount)
    ? Math.max(0, data.tickCount)
    : 0;

  selectedNodeId = null;
  selectedWireId = null;
  pendingConnection = null;
  dragState = null;

  tickCountElement.textContent = tickCount;

  renderAll();
  scheduleSave();

  connectionHint.textContent = "Circuit imported successfully.";
}

// ============================================
// 34. EXPORT JSON
// ============================================

document.getElementById("exportBtn").addEventListener("click", () => {
  const data = serializeCircuit();

  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });

  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");

  link.href = url;
  link.download = "gatecraft-circuit.json";

  link.click();

  URL.revokeObjectURL(url);
});

// ============================================
// 35. IMPORT JSON FILE
// ============================================

const fileInput = document.getElementById("fileInput");

document.getElementById("importBtn").addEventListener("click", () => {
  fileInput.click();
});

fileInput.addEventListener("change", async (event) => {
  const file = event.target.files[0];

  if (!file) return;

  try {
    const text = await file.text();
    const data = JSON.parse(text);

    importCircuit(data);
  } catch (error) {
    console.error("Circuit import failed:", error);
    alert(`Import failed: ${error.message}`);
  }

  fileInput.value = "";
});

// ============================================
// 36. LOCAL STORAGE AUTOSAVE
// ============================================

function scheduleSave() {
  clearTimeout(saveTimer);

  saveStatus.textContent = "Saving...";

  saveTimer = setTimeout(() => {
    try {
      const data = serializeCircuit();

      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));

      saveStatus.textContent = "All changes saved";
    } catch (error) {
      console.error("Autosave failed:", error);
      saveStatus.textContent = "Save failed";
    }
  }, 250);
}

// ============================================
// 37. RESTORE SAVED CIRCUIT
// ============================================

function restoreCircuit() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);

    if (!saved) return false;

    const data = JSON.parse(saved);

    importCircuit(data);

    connectionHint.textContent =
      "Previous workspace restored from local storage.";

    return true;
  } catch (error) {
    console.error("Could not restore saved circuit:", error);

    saveStatus.textContent = "Restore failed";

    return false;
  }
}

// ============================================
// 38. INITIALIZE APPLICATION
// ============================================

function initializeApp() {
  speedValue.textContent = `${speedInput.value} ticks/sec`;

  const restored = restoreCircuit();

  if (!restored) {
    renderAll();
  }

  updateSimulationStatus();

  console.log("GateCraft initialized successfully.");
  console.log("Simulation: double-buffered tick evaluation.");
  console.log("Available gates:", Object.keys(NODE_CONFIG));
}

initializeApp();
