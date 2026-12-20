# GateCraft — Digital Logic Simulator

A browser-based digital logic simulator built using Vanilla HTML, CSS, JavaScript, and SVG.

GateCraft allows users to create digital circuits, connect logic gates, simulate signal propagation, and save or import circuits using JSON.

## Features

### Checkpoint 1 — Workspace & Wiring

- Fixed 1200 × 760 SVG workspace.
- Grid-snapped component placement.
- Drag-and-drop components.
- AND, OR, NOT, XOR, NOR gates.
- Toggle Input components.
- LED Output components.
- Click output pin → input pin to create connections.
- Click wires to select and delete them.
- HIGH (1) and LOW (0) visual signal indicators.
- Automatic cleanup of connected wires when deleting a component.

### Checkpoint 2 — Feedback-Safe Simulation

- Double-buffered tick evaluation.
- Play and Pause controls.
- Single-step simulation.
- Adjustable tick speed.
- Cross-connected NOR gates for SR-Latch simulation.
- No recursive gate evaluation.

### Checkpoint 3 — Save, Load & Presets

- Export circuits as JSON files.
- Import JSON circuit files.
- Automatic localStorage saving.
- Automatic workspace restoration.
- Half Adder preset.
- SR-Latch preset.
- Unique IDs after importing circuits.

## Technologies

- HTML5
- CSS3
- Vanilla JavaScript (ES6+)
- SVG
- Pointer Events
- JSON
- localStorage

No external libraries or graph frameworks are used.

---

## How to Run

1. Clone or download this repository.
2. Open the project folder in VS Code.
3. Open `index.html` using Live Server.
4. Add components from the left sidebar.
5. Connect output pins to input pins.
6. Use Play, Pause, or Single-Step to simulate.

---

## Simulation Engine

The main simulation function is:

`stepSimulation()`

It uses two separate buffers:

- `nextStates`: stores the next output of every node.
- `nextWireStates`: stores the next signal value of every wire.

The engine first reads the previous wire values. It then calculates all next gate outputs without changing the existing circuit state.

After every node has been evaluated, it calculates the next wire values and commits both buffers.

This prevents one gate from changing another gate's input halfway through the same tick.

### Question 01 — Explain two ticks of an SR-Latch

The SR-Latch preset uses two cross-connected NOR gates:

- `norQ` calculates Q = NOR(R, Qbar).
- `norQBar` calculates Qbar = NOR(S, Q).

The initial state is Q = 1 and Qbar = 0, with S = 0 and R = 0.

**Tick 1:**

The `previousWireStates` Map contains the signals from the previous state.

- `norQ` reads R = 0 and Qbar = 0, so its next output is 1.
- `norQBar` reads S = 0 and Q = 1, so its next output is 0.
- The results are stored in `nextStates`.

The new wire signals are calculated in `nextWireStates`.

Both buffers are committed after evaluation.

**Tick 2:**

The gates now read the newly committed wire values.

- `norQ` again evaluates NOR(0, 0) = 1.
- `norQBar` again evaluates NOR(0, 1) = 0.

The circuit remains in its previous state.

If wire values were updated directly while evaluating each gate, a later gate could read a value calculated earlier in the same tick. The result would depend on node evaluation order rather than a consistent previous-tick state.

The two-buffer approach avoids that order-dependent behavior.

---

### Question 02 — Deleting a gate and preventing ID collisions

The `deleteNode(nodeId)` function removes the selected component and all its connected wires.

It filters the `wires` array using both conditions:

- `wire.sourceId !== nodeId`
- `wire.targetId !== nodeId`

This removes incoming and outgoing wires.

It also updates:

- The `nodes` array.
- The `wires` array.
- `selectedNodeId`.
- `selectedWireId`.
- `pendingConnection`, when applicable.

Finally, `renderAll()` redraws the workspace, and `scheduleSave()` saves the updated circuit.

For imported circuits, `importCircuit(data)` restores the imported IDs and recalculates `idCounter`.

The `generateId(prefix)` function also checks all existing node and wire IDs before returning a new ID. If an ID already exists, it generates another one.

This prevents newly created components from accidentally reusing an imported ID.

---

## JSON Circuit Structure

A saved circuit follows this structure:

```json
{
  "app": "GateCraft",
  "version": 1,
  "tickCount": 10,
  "idCounter": 12,
  "nodes": [
    {
      "id": "node-1",
      "type": "AND",
      "x": 240,
      "y": 240,
      "inputs": [1, 1],
      "output": 1
    }
  ],
  "wires": [
    {
      "id": "wire-2",
      "sourceId": "node-3",
      "targetId": "node-1",
      "inputIndex": 0,
      "value": 1
    }
  ]
}
```

The `nodes` array stores component information, while the `wires` array stores directed connections between output and input pins.

---

## Screenshots / Demo Recording

Add screenshots of the following:

1. Empty workspace.
2. Half Adder circuit.
3. SR-Latch circuit.
4. HIGH and LOW signal indicators.
5. JSON export and import.

Suggested screenshot folder:

`assets/screenshots/`

Add your actual screenshots here before submitting the project.

---

## Project Structure

```text
GateCraft/
├── index.html
├── style.css
├── script.js
├── README.md
└── assets/
    └── screenshots/
```

## License

Created as a Vanilla JavaScript digital logic simulator project.
