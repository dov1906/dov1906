// IA de secours (si le module d'IA ne se charge pas) : coups légaux simples.
function pick(view) {
  const legal = view.legal || [];
  if (view.phase === 'bidding') return legal.find((a) => a.type === 'pass') || legal[0];
  const plays = legal.filter((a) => a.belote !== false);
  return plays[Math.floor(Math.random() * plays.length)] || legal[0];
}

export const ai = {
  decide: async (view) => pick(view),
  hint: async (view) => pick(view),
};
