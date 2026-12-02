// Passation d'un fichier entre l'écran de dépôt et le parcours du Sas.
// Le fichier vit en mémoire du navigateur, le temps d'une navigation : rien n'est écrit, rien
// n'est envoyé. Un rechargement de page l'oublie, ce qui est le comportement voulu.
let enAttente: File | null = null;

export function confierFichier(fichier: File) {
  enAttente = fichier;
}

export function prendreFichier(): File | null {
  const fichier = enAttente;
  enAttente = null;
  return fichier;
}
