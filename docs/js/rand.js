// rand.js - the original's random numbers: the Watcom rand() at 0x5153c, one stream for the whole demo, never seeded (it starts at 1).
// Every effect draws from it when the original does (re/rand_trace.py lists who draws, when and how many), so each gets the original's own numbers.
let state = 1;
export function rand() { state = (Math.imul(state, 0x41c64e6d) + 0x3039) >>> 0; return (state >>> 16) & 0x7fff; }
/** Start of the demo: the program draws two values before the first picture (0x387f1). */
export function restartRand() { state = 1; rand(); rand(); }
export const randState = () => state;
export function setRandState(s) { state = s; }
