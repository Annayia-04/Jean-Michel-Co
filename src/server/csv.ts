// Fichiers CSV lisibles directement par Excel en français : séparateur « ; », encodage UTF-8 avec
// marque d'ordre des octets (BOM) pour les accents.

const BOM = String.fromCharCode(0xfeff);
// Une cellule commençant par l'un de ces caractères serait interprétée comme une formule par Excel.
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(value: unknown) {
  let s = value === null || value === undefined ? "" : String(value);
  if (FORMULA_START.test(s)) s = `'${s}`;
  if (/[";\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(rows: unknown[][]) {
  return BOM + rows.map((row) => row.map(cell).join(";")).join("\r\n") + "\r\n";
}

export function csvResponse(fileName: string, body: string) {
  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

const dateFormat = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatDate(date: Date | null | undefined) {
  return date ? dateFormat.format(date) : "";
}
