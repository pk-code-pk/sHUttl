import { DEFAULT_LOOK } from './character.js';

// Everything worth remembering between visits. Storage can be missing or throw (private
// windows, embedded previews), so the game always works without it.
const KEY = 'harvard-sim-v1';

export const QUESTS = [
  { id: 'shoe', text: 'Rub John Harvard\'s shoe for luck' },
  { id: 'widener', text: 'Climb the Widener steps' },
  { id: 'houses', text: 'Visit all twelve Houses', total: 12 },
  { id: 'shuttle', text: 'Ride a shuttle' },
  { id: 'quad', text: 'Make it out to the Quad' },
  { id: 'weeks', text: 'Cross the Weeks Footbridge' },
  { id: 'fifty', text: 'Stand on the 50-yard line at the Stadium' },
  { id: 'roof', text: 'See the view from the top of William James Hall' },
  { id: 'glide', text: 'Float down from a rooftop on your umbrella' },
  { id: 'bike', text: 'Hit top speed on a bike' },
  { id: 'turkey', text: 'Meet a campus turkey' },
  { id: 'remy', text: 'Find Remy the cat' },
  { id: 'late', text: 'Make it from the Quad to Sever in gold time' },
  { id: 'climb', text: 'Climb a building by hand' },
  { id: 'swim', text: 'Fall in the Charles', secret: true },
  { id: 'veritas', text: 'Find out what wakes after dark', secret: true },
  { id: 'crimes', text: 'Foil five pranks as the Night Proctor', secret: true, total: 5 },
  { id: 'all', text: 'Discover every landmark', total: 0 },
];

export function loadState() {
  const state = {
    look: { ...DEFAULT_LOOK }, discovered: [], quests: {}, season: 'autumn', time: 'live', quality: null, muted: false, luck: 0, seenHelp: false, proctor: false, crimes: 0, bestCombo: 0, watch: false, fun: true, best: {},
  };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && typeof raw === 'object') {
      Object.assign(state, raw);
      state.look = { ...DEFAULT_LOOK, ...(raw.look || {}) };
      if (!Array.isArray(state.discovered)) state.discovered = [];
      if (!state.quests || typeof state.quests !== 'object') state.quests = {};
      state.watch = false; // always start off duty
      if (!state.best || typeof state.best !== 'object') state.best = {};
    }
  } catch { /* start fresh */ }
  let timer = null;
  state.save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        const { save, reset, ...rest } = state;
        localStorage.setItem(KEY, JSON.stringify(rest));
      } catch { /* not persisted this session */ }
    }, 250);
  };
  state.reset = () => { state.discovered = []; state.quests = {}; state.luck = 0; state.crimes = 0; state.bestCombo = 0; state.save(); };
  return state;
}
