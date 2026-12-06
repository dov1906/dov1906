// Contenu de la page « Règles ».
import { suitIcon } from './table.js';

export function rulesHtml() {
  const sp = suitIcon(0, 16), he = suitIcon(1, 16);
  return `
<p>La contrée se joue à quatre, en deux équipes de deux joueurs assis face à face, avec un jeu de 32 cartes.
Chaque donne, une équipe s'engage sur un nombre de points : c'est le <b>contrat</b>. La première équipe qui atteint
le score fixé (1000 points par défaut) gagne la partie.</p>

<h2>Valeur des cartes</h2>
<table class="grid">
  <thead><tr><th>Carte</th><th class="num">Atout</th><th class="num">Hors atout</th></tr></thead>
  <tbody>
    <tr><td>Valet</td><td class="num">20</td><td class="num">2</td></tr>
    <tr><td>Neuf</td><td class="num">14</td><td class="num">0</td></tr>
    <tr><td>As</td><td class="num">11</td><td class="num">11</td></tr>
    <tr><td>Dix</td><td class="num">10</td><td class="num">10</td></tr>
    <tr><td>Roi</td><td class="num">4</td><td class="num">4</td></tr>
    <tr><td>Dame</td><td class="num">3</td><td class="num">3</td></tr>
    <tr><td>Huit, Sept</td><td class="num">0</td><td class="num">0</td></tr>
  </tbody>
</table>
<p>Ordre à l'atout : Valet, 9, As, 10, Roi, Dame, 8, 7. Hors atout : As, 10, Roi, Dame, Valet, 9, 8, 7.
Le dernier pli rapporte 10 points de plus (« dix de der ») : il y a 162 points dans chaque donne.</p>

<h2>Distribution</h2>
<p>Comme à une vraie table, les cartes ne sont pas battues entre deux donnes : on ramasse les plis, on coupe,
puis le donneur distribue 3, 2 puis 3 cartes à chacun. Le donneur change à chaque donne.</p>

<h2>Enchères</h2>
<ul>
  <li>Le joueur placé après le donneur parle en premier. Chacun peut <b>passer</b> ou annoncer un contrat
  supérieur au précédent : de 80 à 160 par paliers de 10, puis <b>Capot</b> (faire tous les plis, 250)
  et <b>Générale</b> (un seul joueur fait tous les plis, 500), en choisissant la couleur d'atout.</li>
  <li>Après une enchère, trois « passe » consécutifs fixent le contrat. Si les quatre joueurs passent d'entrée,
  on redistribue.</li>
  <li>Un adversaire de l'équipe qui a la dernière enchère peut <b>contrer</b> : les enchères s'arrêtent et les
  points du contrat sont doublés. L'équipe contrée peut alors <b>surcontrer</b> : ils sont quadruplés.</li>
</ul>

<h2>Jeu de la carte</h2>
<ul>
  <li>Le joueur placé après le donneur entame. Il faut toujours <b>fournir</b> à la couleur demandée.</li>
  <li>À l'atout, il faut <b>monter</b> (jouer un atout plus fort) si on le peut, même sur son partenaire.</li>
  <li>Si on ne peut pas fournir et que le partenaire est maître du pli, on joue ce qu'on veut.</li>
  <li>Sinon, il faut <b>couper</b> avec un atout, et <b>surcouper</b> si un adversaire a déjà coupé.</li>
  <li><b>Pas de sous-coupe obligatoire</b> : si un adversaire a coupé et qu'on n'a pas d'atout plus fort,
  on joue ce qu'on veut (on peut aussi mettre un petit atout).</li>
  <li>Sans atout et sans la couleur demandée, on se défausse librement.</li>
</ul>

<h2>Belote et rebelote</h2>
<p>Le joueur qui possède le Roi et la Dame d'atout annonce « Belote » en jouant le premier et « Rebelote »
en jouant le second : son équipe gagne 20 points, qui comptent aussi pour réaliser le contrat.</p>

<h2>Décompte</h2>
<p>Le contrat est réussi si l'équipe preneuse atteint la valeur annoncée (belote comprise). Capot :
faire les 8 plis (le dernier vaut alors 100 au lieu de 10). Générale : un seul joueur fait les 8 plis.</p>
<table class="grid">
  <thead><tr><th>Cas</th><th>Preneurs</th><th>Défense</th></tr></thead>
  <tbody>
    <tr><td>Réussi</td><td>points faits + contrat</td><td>points faits</td></tr>
    <tr><td>Chuté</td><td>0</td><td>162 + contrat</td></tr>
    <tr><td>Contré réussi</td><td>points faits + contrat × 2</td><td>0</td></tr>
    <tr><td>Contré chuté</td><td>0</td><td>162 + contrat × 2</td></tr>
    <tr><td>Surcontré</td><td colspan="2">même chose avec le contrat × 4</td></tr>
  </tbody>
</table>
<p>La belote reste toujours acquise à l'équipe qui l'a annoncée. En cas d'égalité au-delà du score fixé,
l'équipe qui a gagné la dernière donne l'emporte.</p>

<h2>Exemple</h2>
<p>Nord annonce 110 ${he}. Son équipe fait 118 points de plis avec la belote (20) : 118 + 20 = 138 ≥ 110,
le contrat est réussi. Elle marque 118 + 110 + 20 = 248, la défense marque ses 44 points.
Si Est avait contré, Nord-Sud auraient marqué 118 + 220 + 20 = 358 et Est-Ouest 0.</p>
<p class="muted small">Atout ${sp} ou ${he} : seule la couleur change, pas les règles. Pas d'annonces de
tierce, cinquante ou cent dans ce mode, comme sur belote.com.</p>
`;
}
