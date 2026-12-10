/**
 * Ruban décoratif de l'accueil (charte Ezial, demande du 10 déc. 2026) : deux fines lignes ondulées qui
 * descendent sans interruption du haut au bas de la page. Elles passent derrière les parties foncées
 * (rubis, bordeaux) et réapparaissent sur les parties claires : on suit une même ligne, pas des motifs isolés.
 * Étiré à la taille de la page (téléphone, iPad, ordinateur) ; le trait garde la même finesse partout.
 */
export default function HomeRibbon() {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 -left-4 -right-4 z-0 h-full w-[calc(100%+2rem)] sm:-left-6 sm:w-[calc(100%+3rem)] lg:-left-10 lg:w-[calc(100%+5rem)]"
      viewBox="0 0 100 1000"
      preserveAspectRatio="none"
    >
      <path
        d="M 8 0 C 8 35.7, 92 35.7, 92 71.4 C 92 107.1, 8 107.1, 8 142.9 C 8 178.6, 92 178.6, 92 214.3 C 92 250.0, 8 250.0, 8 285.7 C 8 321.4, 92 321.4, 92 357.1 C 92 392.9, 8 392.9, 8 428.6 C 8 464.3, 92 464.3, 92 500.0 C 92 535.7, 8 535.7, 8 571.4 C 8 607.1, 92 607.1, 92 642.9 C 92 678.6, 8 678.6, 8 714.3 C 8 750.0, 92 750.0, 92 785.7 C 92 821.4, 8 821.4, 8 857.1 C 8 892.9, 92 892.9, 92 928.6 C 92 964.3, 8 964.3, 8 1000.0"
        fill="none" stroke="#8C1024" strokeOpacity="0.32" strokeWidth="1.6" vectorEffect="non-scaling-stroke"
      />
      <path
        d="M 84 0 C 84 35.7, 16 35.7, 16 71.4 C 16 107.1, 84 107.1, 84 142.9 C 84 178.6, 16 178.6, 16 214.3 C 16 250.0, 84 250.0, 84 285.7 C 84 321.4, 16 321.4, 16 357.1 C 16 392.9, 84 392.9, 84 428.6 C 84 464.3, 16 464.3, 16 500.0 C 16 535.7, 84 535.7, 84 571.4 C 84 607.1, 16 607.1, 16 642.9 C 16 678.6, 84 678.6, 84 714.3 C 84 750.0, 16 750.0, 16 785.7 C 16 821.4, 84 821.4, 84 857.1 C 84 892.9, 16 892.9, 16 928.6 C 16 964.3, 84 964.3, 84 1000.0"
        fill="none" stroke="#C4A46B" strokeOpacity="0.55" strokeWidth="1.3" vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
