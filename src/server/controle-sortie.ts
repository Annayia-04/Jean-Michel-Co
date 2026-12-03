import { examinerSortie, SortieBloquee, type Canal } from "../lib/controle-sortie";
import type { Table } from "../lib/pseudonymize";
import { loadTable } from "./correspondance";

// Contrôle unique avant tout envoi à une IA : voir src/lib/controle-sortie.ts pour les règles.
export { SortieBloquee, suspectWords, type Canal } from "../lib/controle-sortie";

// Lève `SortieBloquee` si un canal ne peut pas partir. La table est relue si elle n'est pas fournie.
export async function controlerSortie(canaux: Canal[], table?: Table) {
  const blocages = examinerSortie(canaux, table ?? (await loadTable()));
  if (blocages.length) throw new SortieBloquee(blocages);
}
