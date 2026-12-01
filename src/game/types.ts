import type { Dir } from './dirs';

/** Everything that can sit on the floor. */
export type BType =
  | 'belt' | 'merger' | 'splitter' | 'router' | 'well' | 'hub'
  | 'adder' | 'multiplier' | 'subtractor' | 'divider' | 'combine'   // two inputs: A (left) and B (right), output in front (Adder: + C on the back)
  | 'square' | 'cube' | 'negate' | 'root' | 'mirror' | 'incdec' // converters: one input on the back, output in front
  | 'repeater'                                                       // one in the back, each number sent out twice (v0.5)
  | 'sink';                                              // TESTS ONLY (not a tool): swallows numbers and counts them in `value`

/** What the player can pick from the toolbar. Wells are NOT placeable: the board generates them. */
export type ToolId = 'belt' | 'adder' | 'multiplier' | 'root' | 'mirror' | 'splitter' | 'merger' | 'router' | 'incdec'
  | 'subtractor' | 'repeater' | 'negate' | 'divider' | 'combine' | 'square' | 'cube';

/**
 * A number riding on a trace.
 * `p` is progress across its tile: 0 = entry edge, 0.5 = tile center, 1 = exit edge.
 * `from` is the side of the tile it came in through. `out` is used by splitters and routers.
 * `px/py` remember where it was drawn at the start of the tick so drawing can glide smoothly.
 */
export interface Token {
  v: number;
  p: number;
  from: Dir;
  out: Dir;
  px: number;
  py: number;
  m: boolean; // true if a TOOL made this number. The CPU only takes tool-made numbers (except the raw 0 at Stage 1 Level 1).
  src?: number; // id of the well that poured it (raw numbers only): tells which well the player picked as the 0-well
}

/** The last thing a machine did (for the on-chip preview and the MAX flash). */
export interface MachineOp { a: number; b: number | null; c: number | null; raw: number; r: number; tick: number }

export interface Building {
  id: number;
  type: BType;
  x: number;            // top-left grid square
  y: number;
  size: number;         // 1 for everything except the CPU hub
  dir: Dir;             // facing = the output side (belts: where tokens leave)
  inDir: Dir;           // belts only: the side tokens come in from
  token: Token | null;  // belts, mergers, splitters, routers: one slot
  a: number | null;     // machine input A (left pin) / converter input (back)
  b: number | null;     // machine input B (right pin)
  c: number | null;     // Adder: optional third input on the back
  out: number | null;   // finished number waiting to leave (machines and wells)
  timer: number;        // seconds of work done toward the next craft / well token
  value: number;        // wells: the number they pour out
  outs: Dir[];          // wells: active output sides (in the order they were connected)
  rr: number;           // wells / routers: round-robin pointer
  toggle: number;       // splitter: index of the output that goes next
  mode: number;         // subtractor / combine: 0 = A op B, 1 = B op A (T flips). divider: 0 round down, 1 round up. incdec: 0 = +1, 1 = −1
  filters: (number | null)[]; // router: [left, straight, right]; null = "everything else"
  blocked: boolean;     // divider: dividing by 0 (holds its inputs and shows ÷0 until fixed)
  rep: number;          // repeater: copies of `out` still to send (2 per number)
  am: boolean;          // repeater: the number waiting in `a` was tool-made (the repeater only copies, it is not a tool)
  om: boolean;          // repeater: the number in `out` was tool-made
  lastSide: number;     // merger: side that went last (for alternating)
  waitMask: number;     // (unused since v0.4, kept for old code paths)
  wt: number[];         // merger: tick of the last time each side tried to hand in a number (round-robin fairness)
  stamp: number;        // tick number of the last update (update-order bookkeeping)
  tint: string | null;  // belts: a hint of the color of the last number that passed
  last: MachineOp | null;
  flash: number;        // tick of the last delivery / event (for glow pulses)
  auto?: boolean;       // v0.8: a trace the game drew (glitch digits, the Stage 1 "0"): not counted as the player's parts in scores
}
