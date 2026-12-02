// Fichiers choisis sur l'accueil, confiés à l'assistant qui les relit avant de les joindre.
// Ils restent en mémoire de la page (navigation sans rechargement) : jamais écrits, ni sur le
// disque ni dans le stockage du navigateur. Un rechargement les oublie, ce qui est voulu.
let enAttente: File[] = [];

export function confierFichiers(files: File[]) {
  enAttente = files;
}

export function reprendreFichiers(): File[] {
  const files = enAttente;
  enAttente = [];
  return files;
}
