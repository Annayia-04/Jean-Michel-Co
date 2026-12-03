// Génère le corpus de test fictif dans corpus-fictif/ : 10 CV, un contrat de travail (PDF + Word),
// un contrat d'assurance scanné, un devis avec logo, et la vérité terrain (verite-terrain.json).
// Usage : npm run corpus

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { createCanvas, loadImage, GlobalFonts } from "@napi-rs/canvas";
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  ImageRun,
  Footer,
  Tab,
  TabStopType,
  PageNumber,
} from "docx";
import { cvs, contrat, assurance, devis, entitesPartagees } from "./donnees.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.join(ROOT, "corpus-fictif");

// ---------- Mise en page commune (unités : points PDF, y compté depuis le haut) ----------

const A4 = { w: 595.28, h: 841.89 };
const M = 56;
const W = A4.w - 2 * M;
const BAS = A4.h - M - 18; // place réservée au pied de page

const STYLE = {
  h1: { size: 16, bold: true, before: 4, after: 6 },
  h2: { size: 12, bold: true, before: 10, after: 3 },
  p: { size: 10.5, before: 0, after: 4 },
  li: { size: 10.5, before: 0, after: 2, indent: 14 },
  small: { size: 9, before: 0, after: 3 },
  row: { size: 10.5, before: 0, after: 3 },
};

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function metriques() {
  const doc = await PDFDocument.create();
  return {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
  };
}

function couper(text, font, size, max) {
  const lignes = [];
  let ligne = "";
  for (const mot of text.split(" ")) {
    const essai = ligne ? `${ligne} ${mot}` : mot;
    if (ligne && font.widthOfTextAtSize(essai, size) > max) {
      lignes.push(ligne);
      ligne = mot;
    } else ligne = essai;
  }
  lignes.push(ligne);
  return lignes;
}

// Transforme les blocs en pages d'opérations de dessin, indépendantes du rendu (PDF texte ou scan).
function mettreEnPage(blocs, f, piedDePage) {
  const pages = [[]];
  let y = M;
  const page = () => pages[pages.length - 1];
  const place = (h) => {
    if (y + h > BAS) {
      pages.push([]);
      y = M;
    }
  };
  for (const b of blocs) {
    if (b.t === "sp") {
      y += 10;
      continue;
    }
    if (b.t === "image" || b.t === "signature") {
      const w = b.w ?? 120;
      const h = b.h ?? 45;
      place(h);
      page().push({ k: "img", ref: b.ref, seed: b.seed, x: M + b.x, y, w, h });
      if (b.advance) y += h + 6;
      continue;
    }
    const st = STYLE[b.t];
    const font = b.bold || st.bold ? f.bold : f.regular;
    const lh = st.size * 1.35;
    y += st.before;
    if (b.t === "row") {
      const cellules = b.cells.map((c) => ({
        ...c,
        lignes: c.wrap ? couper(c.text, font, st.size, c.wrap) : [c.text],
      }));
      const h = Math.max(...cellules.map((c) => c.lignes.length)) * lh;
      place(h);
      for (const c of cellules) {
        c.lignes.forEach((l, i) => {
          const x = c.align === "right" ? M + c.x - font.widthOfTextAtSize(l, st.size) : M + c.x;
          page().push({
            k: "txt",
            s: l,
            x,
            y: y + st.size + i * lh,
            size: st.size,
            bold: font === f.bold,
          });
        });
      }
      y += h + st.after;
      continue;
    }
    const indent = st.indent ?? 0;
    couper(b.text, font, st.size, W - indent).forEach((l, i) => {
      place(lh);
      if (b.t === "li" && i === 0)
        page().push({ k: "txt", s: "-", x: M + 3, y: y + st.size, size: st.size });
      page().push({
        k: "txt",
        s: l,
        x: M + indent,
        y: y + st.size,
        size: st.size,
        bold: font === f.bold,
      });
      y += lh;
    });
    y += st.after;
  }
  if (piedDePage) {
    pages.forEach((ops, i) =>
      ops.push({ k: "txt", s: piedDePage(i + 1, pages.length), x: M, y: A4.h - 30, size: 8 }),
    );
  }
  return pages;
}

// ---------- Images : signatures et logo ----------

function signaturePng(seed) {
  const r = rng(seed);
  const c = createCanvas(360, 135);
  const ctx = c.getContext("2d");
  ctx.strokeStyle = "#1b2a6b";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  let x = 20;
  let y = 80;
  ctx.moveTo(x, y);
  for (let i = 0; i < 7; i++) {
    const nx = x + 30 + r() * 25;
    const ny = 40 + r() * 60;
    ctx.bezierCurveTo(x + 10, y - 60 * r(), nx - 10, ny + 60 * r(), nx, ny);
    x = nx;
    y = ny;
  }
  ctx.moveTo(30, 105);
  ctx.quadraticCurveTo(180, 90 + r() * 30, 330, 100);
  ctx.stroke();
  return c.encode("png");
}

async function logoPng({ texte1, texte2, sousTitre }) {
  const c = createCanvas(600, 300);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#7a3e1d";
  ctx.beginPath();
  ctx.roundRect(10, 10, 580, 280, 40);
  ctx.fill();
  ctx.fillStyle = "#f2d48f";
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.ellipse(70, 70 + i * 32, 16, 9, -0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#fff7e6";
  ctx.font = "italic bold 62px Georgia, serif";
  ctx.fillText(texte1, 120, 120);
  ctx.fillText(texte2, 300, 200);
  ctx.font = "bold 26px Arial, sans-serif";
  ctx.fillText(sousTitre, 120, 260);
  return c.encode("png");
}

async function imagesPour(pages, extra = {}) {
  const out = {};
  for (const op of pages.flat()) {
    if (op.k !== "img") continue;
    const cle = op.ref ?? `sig${op.seed}`;
    if (!out[cle]) out[cle] = op.ref ? extra[op.ref] : await signaturePng(op.seed);
  }
  return out;
}

// ---------- Rendu PDF texte ----------

function appliquerMeta(doc, meta = {}) {
  if (meta.auteur) doc.setAuthor(meta.auteur);
  if (meta.titre) doc.setTitle(meta.titre);
  if (meta.sujet) doc.setSubject(meta.sujet);
  doc.setCreator(meta.createur ?? "Générateur de corpus fictif");
  doc.setProducer(meta.producteur ?? "Générateur de corpus fictif");
}

async function pdfTexte(pages, meta, images) {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const emb = {};
  for (const [k, buf] of Object.entries(images)) emb[k] = await doc.embedPng(buf);
  for (const ops of pages) {
    const p = doc.addPage([A4.w, A4.h]);
    for (const op of ops) {
      if (op.k === "txt") {
        p.drawText(op.s, {
          x: op.x,
          y: A4.h - op.y,
          size: op.size,
          font: op.bold ? bold : regular,
          color: rgb(0.1, 0.1, 0.1),
        });
      } else {
        p.drawImage(emb[op.ref ?? `sig${op.seed}`], {
          x: op.x,
          y: A4.h - op.y - op.h,
          width: op.w,
          height: op.h,
        });
      }
    }
  }
  appliquerMeta(doc, meta);
  return doc.save();
}

// ---------- Rendu « scanné » : chaque page devient une image JPEG, sans aucun texte extractible ----------

const POLICE_SCAN = (() => {
  for (const p of [
    "C:/Windows/Fonts/arial.ttf",
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  ]) {
    try {
      if (GlobalFonts.registerFromPath(p, "PoliceScan")) return "PoliceScan";
    } catch {}
  }
  return "sans-serif";
})();

async function pdfScanne(pages, meta, images, seed) {
  const r = rng(seed);
  const k = 150 / 72;
  const doc = await PDFDocument.create();
  for (const ops of pages) {
    const c = createCanvas(Math.round(A4.w * k), Math.round(A4.h * k));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#f3f1ea";
    ctx.fillRect(0, 0, c.width, c.height);
    const ombre = ctx.createLinearGradient(0, 0, 40, 0);
    ombre.addColorStop(0, "rgba(0,0,0,0.25)");
    ombre.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = ombre;
    ctx.fillRect(0, 0, 40, c.height);
    ctx.save();
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((r() - 0.5) * 0.014);
    ctx.translate(-c.width / 2, -c.height / 2);
    ctx.fillStyle = "#1e1e1e";
    for (const op of ops) {
      if (op.k === "txt") {
        ctx.font = `${op.bold ? "bold " : ""}${op.size * k}px ${POLICE_SCAN}`;
        ctx.fillText(op.s, op.x * k, op.y * k);
      } else {
        const img = await loadImage(images[op.ref ?? `sig${op.seed}`]);
        ctx.drawImage(img, op.x * k, op.y * k, op.w * k, op.h * k);
      }
    }
    ctx.restore();
    for (let i = 0; i < 3000; i++) {
      const g = Math.floor(80 + r() * 120);
      ctx.fillStyle = `rgba(${g},${g},${g},${0.15 + r() * 0.35})`;
      ctx.fillRect(r() * c.width, r() * c.height, 1 + r() * 1.5, 1 + r() * 1.5);
    }
    const jpg = await doc.embedJpg(await c.encode("jpeg", 62));
    doc.addPage([A4.w, A4.h]).drawImage(jpg, { x: 0, y: 0, width: A4.w, height: A4.h });
  }
  appliquerMeta(doc, meta);
  return doc.save();
}

// ---------- Rendu Word ----------

async function docx(blocs, meta, piedDePage) {
  const enfants = [];
  let signatures = [];
  const taille = { h1: 32, h2: 24, p: 21, li: 21, small: 18, row: 21 };
  for (const b of blocs) {
    if (b.t === "sp") {
      enfants.push(new Paragraph({}));
    } else if (b.t === "signature") {
      if (signatures.length) signatures.push(new TextRun({ children: [new Tab()] }));
      signatures.push(
        new ImageRun({
          type: "png",
          data: await signaturePng(b.seed),
          transformation: { width: 160, height: 60 },
        }),
      );
      if (b.advance) {
        enfants.push(
          new Paragraph({
            children: signatures,
            tabStops: [{ type: TabStopType.LEFT, position: 270 * 20 }],
          }),
        );
        signatures = [];
      }
    } else if (b.t === "row") {
      const runs = [];
      b.cells.forEach((c, i) => {
        if (i > 0) runs.push(new TextRun({ children: [new Tab()] }));
        runs.push(new TextRun({ text: c.text, bold: b.bold, size: taille.row }));
      });
      const tabStops = b.cells.slice(1).map((c) => ({
        type: c.align === "right" ? TabStopType.RIGHT : TabStopType.LEFT,
        position: Math.round(c.x * 20),
      }));
      enfants.push(new Paragraph({ children: runs, tabStops }));
    } else if (b.t !== "image") {
      const gras = b.bold || STYLE[b.t].bold;
      enfants.push(
        new Paragraph({
          children: [new TextRun({ text: b.text, bold: gras, size: taille[b.t] })],
          bullet: b.t === "li" ? { level: 0 } : undefined,
          spacing: { before: b.t === "h2" ? 200 : 0, after: b.t === "h1" ? 160 : 60 },
        }),
      );
    }
  }
  const footers = piedDePage
    ? {
        default: new Footer({
          children: [
            new Paragraph({
              children: [
                new TextRun({ text: piedDePage("§", "¤").split("§")[0], size: 16 }),
                new TextRun({ children: [PageNumber.CURRENT], size: 16 }),
                new TextRun({ text: " / ", size: 16 }),
                new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16 }),
              ],
            }),
          ],
        }),
      }
    : undefined;
  const doc = new Document({
    creator: meta.createur ?? meta.auteur ?? "",
    lastModifiedBy: meta.modifiePar ?? meta.auteur ?? "",
    title: meta.titre ?? "",
    subject: meta.sujet ?? "",
    sections: [{ children: enfants, footers }],
  });
  return Packer.toBuffer(doc);
}

// ---------- Génération ----------

async function ecrire(rel, data) {
  const cible = path.join(OUT, rel);
  await fs.mkdir(path.dirname(cible), { recursive: true });
  await fs.writeFile(cible, data);
  console.log(`  ${rel}`);
}

const f = await metriques();
for (const d of ["cv", "contrats", "devis", "verite-terrain.json"]) {
  await fs.rm(path.join(OUT, d), { recursive: true, force: true }); // README.md conservé
}
console.log("Corpus fictif :");

for (const [i, cv] of cvs.entries()) {
  if (cv.format === "docx") {
    await ecrire(cv.fichier, await docx(cv.blocs, cv.meta));
  } else {
    const pages = mettreEnPage(cv.blocs, f);
    const imgs = await imagesPour(pages);
    const bytes =
      cv.format === "scan"
        ? await pdfScanne(pages, cv.meta, imgs, 100 + i)
        : await pdfTexte(pages, cv.meta, imgs);
    await ecrire(cv.fichier, bytes);
  }
}

{
  const pages = mettreEnPage(contrat.blocs, f, contrat.piedDePage);
  await ecrire(contrat.fichiers[0], await pdfTexte(pages, contrat.meta, await imagesPour(pages)));
  await ecrire(contrat.fichiers[1], await docx(contrat.blocs, contrat.meta, contrat.piedDePage));
}
{
  const pages = mettreEnPage(
    assurance.blocs,
    f,
    (i, n) => `CDV-2026-004718  -  Conditions particulières  -  page ${i}/${n}`,
  );
  await ecrire(
    assurance.fichier,
    await pdfScanne(pages, assurance.meta, await imagesPour(pages), 42),
  );
}
{
  const pages = mettreEnPage(devis.blocs, f, () => "Devis D-2026-0142  -  SIGNALÉTIQUE DU LEZ");
  const logo = await logoPng(devis.logo);
  await ecrire(devis.fichier, await pdfTexte(pages, devis.meta, await imagesPour(pages, { logo })));
}

const verite = {
  avertissement:
    "Données 100 % fictives, générées par scripts/corpus/generer.mjs. Ne pas modifier à la main : relancer npm run corpus.",
  politiques: {
    masquer: "doit être remplacé par une étiquette avant tout envoi",
    a_decider:
      "identifiant mais utile à l'analyse (ancien employeur, ville) : comportement à décider",
    garder: "ne doit pas être masqué",
  },
  entitesPartagees,
  documents: [
    ...cvs.map((d) => ({
      fichier: d.fichier,
      type: "cv",
      format: d.format,
      adequation: d.adequation,
      pieges: d.pieges,
      sensibles: d.sensibles,
      aGarder: d.aGarder ?? [],
    })),
    ...contrat.fichiers.map((fichier) => ({
      fichier,
      type: "contrat_travail",
      format: fichier.endsWith(".docx") ? "docx" : "pdf",
      pieges: contrat.pieges,
      sensibles: contrat.sensibles,
      aGarder: contrat.aGarder,
    })),
    {
      fichier: assurance.fichier,
      type: "contrat_assurance",
      format: "scan",
      pieges: assurance.pieges,
      sensibles: assurance.sensibles,
      aGarder: [],
    },
    {
      fichier: devis.fichier,
      type: "devis",
      format: "pdf",
      pieges: devis.pieges,
      sensibles: devis.sensibles,
      aGarder: [],
    },
  ],
};
await ecrire("verite-terrain.json", JSON.stringify(verite, null, 2));
console.log("Terminé.");
