// Généré par tools/calibrate.js (5000 donnes, 40000 observations, 2026-12-05).
// Points de l'équipe (double mort, dix de der compris) ≈ C0 + W·f(main 1) + W·f(main 2).
export const C0 = -65.548;
export const W = [
  58.783, // valet
  31.744, // neuf
  23.311, // as_atout
  18.919, // dix_atout
  15.743, // roi_atout
  14.468, // dame_atout
  13.563, // petits_atouts
  0.209, // longueur_sup3
  2.445, // valet_et_neuf
  24.595, // as_cote
  4.560, // dix_garde_as
  5.551, // dix_sec_ou_court
  7.715, // dix_long
  -1.356, // roi_cote_avec_as_dix
  5.948, // chicanes
  1.005, // singletons
  3.522, // atouts_x_chicanes
];
// Contribution moyenne d'une main quelconque (W·f).
export const AVG_SUPPORT = 73.274;
// Erreur quadratique moyenne du modèle sur l'échantillon.
export const RMSE = 17.620;
