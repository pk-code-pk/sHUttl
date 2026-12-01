// Where the presence server lives, e.g. 'wss://campus.example.com'. Empty means play alone.
// Set it at build time with the CAMPUS_SERVER environment variable (this is what a Vercel
// project setting does), or without rebuilding: set window.CAMPUS_SERVER before the game loads,
// or open the page with ?server=wss://...
/* global __CAMPUS_SERVER__ */
export const SERVER_URL = typeof __CAMPUS_SERVER__ === 'string' ? __CAMPUS_SERVER__ : '';
