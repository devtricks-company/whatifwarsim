/**
 * Web Workers:
 * - sim.worker.ts   runs @whatifsim/sim for live play and posts snapshots to the UI (protocol.ts)
 * - bake.worker.ts  bakes the theater grid from elevation and vector tiles (bakeProtocol.ts)
 * - batch.worker.ts runs one scenario to its outcome with many seeds, a pool of them in parallel, for the odds (batchProtocol.ts)
 */
export {};
