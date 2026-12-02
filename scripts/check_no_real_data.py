#!/usr/bin/env python3
"""Contrôle des chemins interdits : données réelles, tables de correspondance, secrets.

Usage :
  check_no_real_data.py          fichiers ajoutés/modifiés dans l'index (hook pre-commit)
  check_no_real_data.py --all    tous les fichiers suivis par git (CI)

Codes de sortie :
  0  rien d'interdit
  1  au moins un fichier interdit
  2  erreur technique (git absent, hors dépôt, commande git en échec, chemin illisible…)
     Une erreur ne renvoie jamais 0.

Limites (à dire honnêtement) : ce contrôle examine les CHEMINS des fichiers et cherche
quelques motifs de secrets évidents dans les fichiers texte. Il ne vérifie ni le contenu
métier (un vrai nom dans un .md passe), ni l'historique git, ni ce qui est hors du dépôt.

La politique ci-dessous est la même que celle de `.gitignore` ; les deux sont comparées
par `tests/harness/`. Python 3.8+, bibliothèque standard uniquement.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import unicodedata

EXIT_OK, EXIT_FORBIDDEN, EXIT_ERROR = 0, 1, 2

# Dossiers où les documents/exports/audio sont tolérés parce que leur contenu est INVENTÉ.
#  - data/fictif/ : exemples écrits à la main ;
#  - corpus-fictif/ : corpus généré par `npm run corpus`. Chaque document y doit en plus être
#    listé dans corpus-fictif/verite-terrain.json (preuve de provenance, voir check_corpus_provenance).
FICTIF_PREFIXES = ("data/fictif/", "corpus-fictif/")
CORPUS_PREFIX = "corpus-fictif/"
CORPUS_MANIFEST = "corpus-fictif/verite-terrain.json"

# Exceptions NOMINATIVES : chemin exact (sensible à la casse) -> motif. Elles ne lèvent que les
# règles de NOM de fichier ; le contenu texte reste analysé (secrets). Ne jamais y mettre un
# dossier, un joker ou un fichier de données : un nouveau cas passe par une PR `chore:` relue.
NAMED_EXCEPTIONS = {
    "src/server/correspondance.ts": "module de code de la table de correspondance chiffrée (pas des données)",
    "drizzle/0011_table_correspondance.sql": "migration de schéma de la table de correspondance (pas des données)",
    "A-LIRE_Brief-equipe-hackathon_Signarama.docx": "brief du hackathon (non confidentiel), doublon de la version .md ; à confirmer par la propriétaire",
}

# --- A. Toujours interdit, y compris sous data/fictif/ ---------------------------------
# Noms comparés après repli (minuscules, sans accents) : « Données-Réelles » = « donnees-reelles ».
FORBIDDEN_DIRS = {
    "donnees-reelles": "documents réels du client",
    "cv-candidats_source-client": "documents réels du client",
    "contrats_source-client": "documents réels du client",
    "mapping": "table de correspondance",
    "secrets": "secrets",
    "runtime": "état d'exécution de l'application (tables, sessions, journaux)",
    ".data": "base embarquée de développement (PGlite : peut contenir la table de correspondance)",
    "valides": "versions validées des documents (dossier des données de l'application)",
}
FORBIDDEN_DIR_PREFIXES = {"mon-kit": "documents réels du client"}
DATABASE_EXT = {"sqlite", "sqlite3", "db"}
SECRET_EXT = {"pem", "key", "p12", "pfx"}
SECRET_NAME_PREFIXES = ("id_rsa", "id_ed25519", "id_ecdsa", "id_dsa")
# Seul modèle d'environnement autorisé : un fichier nommé exactement `.env.example`,
# à n'importe quelle profondeur (ex. `config/.env.example`), avec des valeurs vides.
ENV_TEMPLATE = ".env.example"

# --- B. Interdit partout SAUF sous data/fictif/ (exemples inventés) -------------------
EXPORT_DIRS = {"exports", "extractions"}
DOCUMENT_EXT = {
    "pdf", "doc", "docx", "odt", "rtf", "xls", "xlsx", "ods", "ppt", "pptx", "odp",
    "msg", "eml",
}
AUDIO_EXT = {"wav", "mp3", "m4a", "ogg", "oga", "opus", "flac", "aac", "wma", "webm", "amr"}
LOG_EXT = {"log"}

# --- Motifs de secrets cherchés dans les fichiers texte (≤ 1 Mio) ---------------------
# La valeur trouvée n'est jamais affichée.
SECRET_PATTERNS = [
    ("clé privée", re.compile(rb"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----")),
    ("clé API Anthropic", re.compile(rb"\bsk-ant-[A-Za-z0-9_\-]{20,}")),
    ("clé API de type sk-", re.compile(rb"\bsk-(?:proj-)?[A-Za-z0-9_\-]{32,}")),
    ("clé AWS", re.compile(rb"\bAKIA[0-9A-Z]{16}\b")),
    ("jeton GitHub", re.compile(rb"\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{22,})")),
    ("jeton Slack", re.compile(rb"\bxox[abposr]-[A-Za-z0-9\-]{10,}")),
    ("clé API Google", re.compile(rb"\bAIza[0-9A-Za-z_\-]{35}")),
]
ENV_SECRET_LINE = re.compile(
    rb"^[ \t]*(?:export[ \t]+)?[A-Za-z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD|PASSWD|PWD)[A-Za-z0-9_]*"
    rb"[ \t]*=[ \t]*['\"]?([^'\"\s#]+)",
    re.IGNORECASE | re.MULTILINE,
)
MAX_SCAN_BYTES = 1024 * 1024


class CheckError(Exception):
    """Erreur technique : le contrôle n'a pas pu être fait (code 2)."""


def fold(text: str) -> str:
    """Minuscules sans accents, pour comparer les noms de façon robuste."""
    decomposed = unicodedata.normalize("NFKD", text)
    return "".join(c for c in decomposed if not unicodedata.combining(c)).casefold()


def extension(name: str) -> str:
    return name.rsplit(".", 1)[1] if "." in name.lstrip(".") else ""


def classify(path: str) -> str | None:
    """Renvoie la raison du refus, ou None si le chemin est autorisé."""
    folded = fold(path)
    parts = folded.split("/")
    dirs, name = parts[:-1], parts[-1]
    ext = extension(name)

    for d in dirs:
        if "correspondance" in d and path not in NAMED_EXCEPTIONS:
            return f"dossier « {d}/ » : table de correspondance (nom de dossier)"
        if d in FORBIDDEN_DIRS:
            return f"dossier « {d}/ » : {FORBIDDEN_DIRS[d]}"
        for prefix, reason in FORBIDDEN_DIR_PREFIXES.items():
            if d.startswith(prefix):
                return f"dossier « {d}/ » : {reason}"
    if path in NAMED_EXCEPTIONS:
        # Exception nominative : on saute les règles de nom, pas l'analyse du contenu.
        return None
    if (".mapping." in name or "correspondance" in name or name.endswith(".table.json")
            or ("mapping" in name and ext == "json")):
        return "table de correspondance (nom de fichier)"
    if ext in DATABASE_EXT:
        return "base de données (peut contenir la table de correspondance)"
    if name != ENV_TEMPLATE and (name == ".env" or name.startswith(".env.") or ext == "env"):
        return "fichier d'environnement (seul « .env.example » est autorisé)"
    if ext in SECRET_EXT or name.startswith(SECRET_NAME_PREFIXES):
        return "clé ou certificat"

    if folded.startswith(FICTIF_PREFIXES):
        return None
    for d in dirs:
        if d in EXPORT_DIRS:
            return f"dossier d'export « {d}/ » (autorisé seulement sous data/fictif/ ou corpus-fictif/)"
    if ext in DOCUMENT_EXT:
        return f"document .{ext} (autorisé seulement sous data/fictif/ ou corpus-fictif/)"
    if ext in AUDIO_EXT:
        return f"enregistrement audio .{ext} (autorisé seulement sous data/fictif/ ou corpus-fictif/)"
    if ext in LOG_EXT:
        return f"journal .{ext} (autorisé seulement sous data/fictif/ ou corpus-fictif/)"
    return None


def is_zone_b(path: str) -> bool:
    """Document, audio, journal ou dossier d'export : tolérés seulement dans un dossier fictif."""
    folded = fold(path)
    parts = folded.split("/")
    ext = extension(parts[-1])
    return (ext in DOCUMENT_EXT or ext in AUDIO_EXT or ext in LOG_EXT
            or any(d in EXPORT_DIRS for d in parts[:-1]))


def check_corpus_provenance(paths: list[str], blobs: dict[str, str], root: str) -> dict[str, str]:
    """Un document de corpus-fictif/ n'est accepté que s'il est listé dans verite-terrain.json.

    Un vrai CV déposé là par erreur n'y figure pas : il est refusé. Si le manifeste est absent
    ou illisible, tous les documents du corpus sont refusés (échec fermé). Limite : cela prouve
    que le fichier est annoncé par le manifeste, pas que son contenu est inventé.
    """
    candidates = [p for p in paths
                  if fold(p).startswith(CORPUS_PREFIX) and is_zone_b(p) and p not in NAMED_EXCEPTIONS]
    if not candidates:
        return {}
    listed: set[str] | None = None
    oid = blobs.get(CORPUS_MANIFEST)
    if oid:
        raw = read_blobs(root, [oid]).get(oid)
        try:
            data = json.loads(raw.decode("utf-8")) if raw is not None else None
            listed = {CORPUS_PREFIX + doc["fichier"] for doc in data["documents"]}
        except (ValueError, KeyError, TypeError, AttributeError):
            listed = None
    out: dict[str, str] = {}
    for p in candidates:
        if listed is None:
            out[p] = f"{CORPUS_MANIFEST} absent ou illisible : provenance du document non prouvée"
        elif p not in listed:
            out[p] = f"document absent de {CORPUS_MANIFEST} : provenance fictive non prouvée"
    return out


def scan_content(path: str, data: bytes) -> str | None:
    """Cherche un motif de secret ; renvoie le type trouvé (jamais la valeur)."""
    if b"\0" in data:
        return None  # fichier binaire : non analysé
    for label, pattern in SECRET_PATTERNS:
        if pattern.search(data):
            return f"contenu : {label} détectée"
    if path.rsplit("/", 1)[-1] == ENV_TEMPLATE and ENV_SECRET_LINE.search(data):
        return "contenu : valeur renseignée pour une clé/un mot de passe (laisser vide dans .env.example)"
    return None


# --- Accès git -------------------------------------------------------------------------

def git(args: list[str], cwd: str | None = None, stdin: bytes | None = None) -> bytes:
    try:
        proc = subprocess.run(
            ["git", *args], cwd=cwd, input=stdin,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
    except FileNotFoundError:
        raise CheckError("git introuvable (vérifie le PATH).")
    except OSError as exc:
        raise CheckError(f"impossible de lancer git : {exc}")
    if proc.returncode != 0:
        detail = proc.stderr.decode("utf-8", "replace").strip() or "(aucun message)"
        raise CheckError(f"« git {' '.join(args[:3])} » a échoué (code {proc.returncode}) : {detail}")
    return proc.stdout


def split_nul(raw: bytes) -> list[str]:
    paths = []
    for chunk in raw.split(b"\0"):
        if not chunk:
            continue
        try:
            paths.append(chunk.decode("utf-8"))
        except UnicodeDecodeError:
            raise CheckError(f"chemin non UTF-8 dans le dépôt : {chunk!r} — renomme ce fichier.")
    return paths


def repo_root() -> str:
    inside = git(["rev-parse", "--is-inside-work-tree"]).strip()
    if inside != b"true":
        raise CheckError("pas dans l'arbre de travail d'un dépôt git.")
    root = git(["rev-parse", "--show-toplevel"]).strip()
    if not root:
        raise CheckError("racine du dépôt introuvable.")
    return root.decode("utf-8")


def candidate_paths(root: str, all_files: bool) -> list[str]:
    if all_files:
        raw = git(["ls-files", "-z"], cwd=root)
    else:
        raw = git(["diff", "--cached", "--name-only", "-z", "--no-renames",
                   "--diff-filter=ACMRT", "--no-ext-diff"], cwd=root)
    return sorted(set(split_nul(raw)))


def index_blobs(root: str) -> dict[str, str]:
    """Chemin -> identifiant du blob dans l'index (fichiers normaux et liens)."""
    blobs: dict[str, str] = {}
    for entry in git(["ls-files", "-s", "-z"], cwd=root).split(b"\0"):
        if not entry:
            continue
        meta, _, raw_path = entry.partition(b"\t")
        fields = meta.split()
        if len(fields) != 3 or not raw_path:
            raise CheckError(f"sortie inattendue de git ls-files : {entry[:80]!r}")
        mode, oid, _stage = (f.decode("ascii") for f in fields)
        if mode == "160000":
            continue  # sous-module : pas de contenu ici
        try:
            blobs[raw_path.decode("utf-8")] = oid
        except UnicodeDecodeError:
            raise CheckError(f"chemin non UTF-8 dans le dépôt : {raw_path!r} — renomme ce fichier.")
    return blobs


def read_blobs(root: str, oids: list[str]) -> dict[str, bytes]:
    if not oids:
        return {}
    sizes: dict[str, int] = {}
    for line in git(["cat-file", "--batch-check"], cwd=root,
                    stdin="".join(o + "\n" for o in oids).encode()).splitlines():
        parts = line.decode("ascii", "replace").split()
        if len(parts) != 3:
            raise CheckError(f"objet git illisible : {line[:80]!r}")
        sizes[parts[0]] = int(parts[2])
    small = [o for o in oids if sizes.get(o, MAX_SCAN_BYTES + 1) <= MAX_SCAN_BYTES]
    out = git(["cat-file", "--batch"], cwd=root, stdin="".join(o + "\n" for o in small).encode())
    contents: dict[str, bytes] = {}
    pos = 0
    for oid in small:
        header_end = out.index(b"\n", pos)
        _oid, _type, size = out[pos:header_end].split()
        start = header_end + 1
        contents[oid] = out[start:start + int(size)]
        pos = start + int(size) + 1
    return contents


def printable(path: str) -> str:
    return "".join(c if c.isprintable() else repr(c)[1:-1] for c in path)


def main(argv: list[str]) -> int:
    if argv not in ([], ["--all"]):
        print("Usage : check_no_real_data.py [--all]", file=sys.stderr)
        return EXIT_ERROR
    all_files = argv == ["--all"]
    mode = "tous les fichiers suivis" if all_files else "fichiers indexés pour ce commit"

    root = repo_root()
    paths = candidate_paths(root, all_files)

    problems: dict[str, str] = {}
    for path in paths:
        reason = classify(path)
        if reason:
            problems[path] = reason

    blobs = index_blobs(root)
    for path, reason in check_corpus_provenance(paths, blobs, root).items():
        problems.setdefault(path, reason)
    to_scan = {p: blobs[p] for p in paths if p not in problems and p in blobs}
    contents = read_blobs(root, sorted(set(to_scan.values())))
    for path, oid in to_scan.items():
        if oid in contents:
            reason = scan_content(path, contents[oid])
            if reason:
                problems[path] = reason

    if problems:
        print(f"❌ Fichiers interdits ({mode}) :", file=sys.stderr)
        for path in sorted(problems):
            print(f"  - {printable(path)}  →  {problems[path]}", file=sys.stderr)
        print("Retire-les de l'index : git rm --cached -- <fichier>  (voir docs/SECURITE.md).",
              file=sys.stderr)
        return EXIT_FORBIDDEN

    print(f"✅ Aucun chemin interdit ({len(paths)} fichier(s), {mode}).")
    print("ℹ️  Contrôle des chemins et de quelques motifs de secrets uniquement : "
          "ni le contenu métier, ni l'historique git, ni les fichiers hors dépôt.")
    return EXIT_OK


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    try:
        sys.exit(main(sys.argv[1:]))
    except CheckError as exc:
        print(f"⚠️  Erreur technique, contrôle NON effectué : {exc}", file=sys.stderr)
        sys.exit(EXIT_ERROR)
    except Exception as exc:  # toute surprise = erreur technique, jamais 0 ni 1
        print(f"⚠️  Erreur inattendue, contrôle NON effectué : {exc!r}", file=sys.stderr)
        sys.exit(EXIT_ERROR)
