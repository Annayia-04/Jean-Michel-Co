import { discriminatoryMotive } from "../lib/discrimination";
import type { ScoreAxis } from "../lib/scoring";

// Refus d'un axe de notation fondé sur un motif discriminatoire (libellé ou description),
// avant tout enregistrement : renvoie le message d'erreur, ou null.
export function refusedAxis(axes: ScoreAxis[]) {
  for (const axis of axes) {
    const motive = discriminatoryMotive(`${axis.label} ${axis.description}`);
    if (motive) {
      return `Axe « ${axis.label} » refusé : il semble fondé sur ${motive}, ce qui est discriminatoire.`;
    }
  }
  return null;
}
