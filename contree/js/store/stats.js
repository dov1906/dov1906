// Statistiques personnelles (localStorage).
import { teamOf } from '../engine/cards.js';

const KEY = 'contree.stats';

const EMPTY = {
  games: 0, wins: 0, onlineGames: 0, onlineWins: 0,
  hands: 0, taken: 0, made: 0, teamTaken: 0, teamMade: 0,
  capots: 0, belotes: 0, contresWon: 0, bestGame: 0,
  byLevel: {},
};

export function getStats() {
  try { return { ...EMPTY, ...(JSON.parse(localStorage.getItem(KEY)) || {}) }; } catch { return { ...EMPTY }; }
}

function save(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignoré */ }
}

export function resetStats() { save({ ...EMPTY }); }

export function recordHand(result, mySeat) {
  if (!result || result.passed) return;
  const s = getStats();
  const my = teamOf(mySeat);
  s.hands += 1;
  if (result.contract.seat === mySeat) { s.taken += 1; if (result.made) s.made += 1; }
  if (result.takerTeam === my) { s.teamTaken += 1; if (result.made) s.teamMade += 1; }
  if (result.capot === my) s.capots += 1;
  if (result.belote && result.belote.seat === mySeat) s.belotes += 1;
  if (result.contract.coef > 1 && result.takerTeam !== my && !result.made) s.contresWon += 1;
  save(s);
}

export function recordGame(view, mode, level) {
  const s = getStats();
  const my = teamOf(view.seat);
  const won = view.winner === my;
  s.games += 1;
  if (won) s.wins += 1;
  if (mode === 'online') { s.onlineGames += 1; if (won) s.onlineWins += 1; }
  if (mode === 'solo' && level) {
    const b = s.byLevel[level] || { games: 0, wins: 0 };
    b.games += 1; if (won) b.wins += 1;
    s.byLevel[level] = b;
  }
  s.bestGame = Math.max(s.bestGame, view.scores[my]);
  save(s);
}
