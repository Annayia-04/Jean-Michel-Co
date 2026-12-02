"""Tests du contrôle des chemins interdits (scripts/check_no_real_data.py).

Chaque test crée un dépôt git temporaire (SHA-1 et, si git le permet, SHA-256),
y indexe des fichiers au contenu INVENTÉ, puis lance le contrôle en mode hook
(fichiers indexés) et en mode --all (fichiers suivis).

Les fichiers sont placés directement dans l'index (hash-object + update-index),
sans passer par le disque : on peut ainsi tester des noms impossibles à créer
sous Windows (guillemet, retour à la ligne).

Lancer : python3 -m unittest discover tests/harness
"""
from __future__ import annotations

import importlib.util
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CHECKER = ROOT / "scripts" / "check_no_real_data.py"
LAUNCHER = ROOT / "scripts" / "check-no-real-data.sh"
GITIGNORE = ROOT / ".gitignore"

OK, FORBIDDEN, ERROR = 0, 1, 2
MODES = {"hook": [], "--all": ["--all"]}

# Valeurs de secrets factices, découpées pour que ce fichier ne déclenche pas lui-même le contrôle.
FAKE_ANTHROPIC_KEY = b"sk-" + b"ant-" + b"FICTIF" * 6
FAKE_PRIVATE_KEY = b"-----BEGIN " + b"PRIVATE KEY-----\nFICTIF\n-----END " + b"PRIVATE KEY-----\n"

ACCEPTED = [
    "src/demo.txt",
    ".env.example",
    "config/.env.example",
    "data/fictif/exemple.md",
    "data/fictif/cv-fictif.pdf",
    "data/fictif/exports/liste-fictive.csv",
    "src/export_utils.py",
    # Branche applicative : corpus fictif (provenance contrôlée à part) et exceptions nominatives
    "corpus-fictif/cv/CV_exemple.pdf",
    "corpus-fictif/README.md",
    "src/server/correspondance.ts",
    "drizzle/0011_table_correspondance.sql",
    "A-LIRE_Brief-equipe-hackathon_Signarama.docx",
]
REFUSED = [
    "donnees-reelles/demo.txt",
    "mapping/demo.json",
    "demo.pdf",
    "cv-démo.pdf",
    "mon cv.pdf",
    'rapport "final".pdf',
    "notes\nrapport.pdf",
    "session_mapping.json",
    "runtime/state.sqlite",
    ".env",
    "config/.env.local",
    "secrets/acces.txt",
    "cle-serveur.pem",
    "exports/clients.csv",
    "audio/message-vocal.m4a",
    "tableau-correspondance.csv",
    "data/fictif/mapping/table.json",
    "data/fictif/x.mapping.pdf",
    # Branche applicative : une exception nominative ne s'étend ni aux voisins ni aux dossiers
    "src/server/correspondance.json",
    "src/server/correspondance.ts.bak",
    "src/correspondance.ts",
    "src/server/correspondance/table.ts",
    "drizzle/0012_table_correspondance.sql",
    "corpus-fictif/mapping/table.json",
    "corpus-fictif/runtime/session.json",
    "corpus-fictif/cv/session.sqlite",
    "corpus-fictif/cv/exemple.table.json",
    "A-LIRE_Brief-autre.docx",
    ".data/pglite/base",
    "valides/contrat.txt",
]
# Refusés grâce au repli casse/accents du contrôle (plus strict que .gitignore, sensible à la casse).
REFUSED_FOLDED = [
    "Données-Réelles/notes.txt",
    "Mon-Kit Démo/fiche.txt",
    "DEMO.PDF",
]


def printable(path: str) -> str:
    """Même échappement que le contrôle pour afficher un nom (retour à la ligne -> \\n)."""
    return "".join(c if c.isprintable() else repr(c)[1:-1] for c in path)


def load_checker():
    spec = importlib.util.spec_from_file_location("check_no_real_data", CHECKER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def base_env() -> dict[str, str]:
    env = dict(os.environ)
    env.update({
        "GIT_CONFIG_GLOBAL": os.devnull,   # isole des réglages personnels
        "GIT_CONFIG_NOSYSTEM": "1",
        "GIT_CONFIG_COUNT": "1",           # autorise les noms « Windows-invalides » dans l'index
        "GIT_CONFIG_KEY_0": "core.protectNTFS",
        "GIT_CONFIG_VALUE_0": "false",
        "GIT_AUTHOR_NAME": "Test Fictif",
        "GIT_AUTHOR_EMAIL": "test@example.invalid",
        "GIT_COMMITTER_NAME": "Test Fictif",
        "GIT_COMMITTER_EMAIL": "test@example.invalid",
    })
    return env


def git_supports_sha256() -> bool:
    with tempfile.TemporaryDirectory() as tmp:
        proc = subprocess.run(["git", "init", "-q", "--object-format=sha256", tmp],
                              env=base_env(), capture_output=True)
        return proc.returncode == 0


OBJECT_FORMATS = ["sha1"] + (["sha256"] if git_supports_sha256() else [])


class TempRepo:
    """Dépôt git jetable rempli via l'index uniquement."""

    def __init__(self, object_format: str = "sha1"):
        self._tmp = tempfile.TemporaryDirectory(prefix="jm-harnais-")
        self.path = self._tmp.name
        self.env = base_env()
        self.git("init", "-q", f"--object-format={object_format}")
        self.stage("README.md", b"Depot de test fictif.\n")
        self.git("commit", "-q", "-m", "base fictive")

    def git(self, *args: str, stdin: bytes | None = None) -> bytes:
        proc = subprocess.run(["git", *args], cwd=self.path, env=self.env, input=stdin,
                              capture_output=True)
        if proc.returncode != 0:
            raise AssertionError(f"git {args} : {proc.stderr.decode('utf-8', 'replace')}")
        return proc.stdout

    def stage(self, path: str, content: bytes = b"Contenu fictif.\n") -> None:
        oid = self.git("hash-object", "-w", "--stdin", "--no-filters", stdin=content).strip().decode()
        self.git("update-index", "--add", "--cacheinfo", f"100644,{oid},{path}")

    def commit(self, message: str = "ajout fictif") -> None:
        self.git("commit", "-q", "-m", message)

    def check(self, *args: str, env: dict[str, str] | None = None) -> subprocess.CompletedProcess:
        return run_checker(self.path, list(args), env or self.env)

    def close(self) -> None:
        self._tmp.cleanup()


def run_checker(cwd: str, args: list[str], env: dict[str, str]) -> subprocess.CompletedProcess:
    proc = subprocess.run([sys.executable, str(CHECKER), *args], cwd=cwd, env=env,
                          capture_output=True)
    proc.out = proc.stdout.decode("utf-8", "replace")
    proc.err = proc.stderr.decode("utf-8", "replace")
    return proc


class CheckerPathTests(unittest.TestCase):
    """Chemins acceptés / refusés, dans les deux modes et les deux formats d'objets."""

    def check_files(self, files: dict[str, bytes], expected: int) -> None:
        """Indexe tous les fichiers dans un même dépôt ; si refus attendu, chacun doit être cité."""
        for fmt in OBJECT_FORMATS:
            repo = TempRepo(fmt)
            try:
                for path, content in files.items():
                    repo.stage(path, content)
                for mode, args in MODES.items():
                    with self.subTest(format=fmt, mode=mode):
                        proc = repo.check(*args)
                        self.assertEqual(proc.returncode, expected,
                                         f"sortie : {proc.out}\nerreurs : {proc.err}")
                        if expected == FORBIDDEN:
                            reported = [l for l in proc.err.splitlines() if l.startswith("  - ")]
                            self.assertEqual(len(reported), len(files), proc.err)
                            for path in files:
                                self.assertIn(f"  - {printable(path)}  →", proc.err)
            finally:
                repo.close()

    def test_accepted(self):
        files = {p: b"Fictif.\n" for p in ACCEPTED}
        # Modèles d'environnement : valeurs vides, y compris une clé vide suivie d'une autre ligne.
        files[".env.example"] = b"ANTHROPIC_API_KEY=\nMODELE=mistral\n"
        files["config/.env.example"] = b"# Modele fictif\nMISTRAL_API_KEY=\n"
        files["corpus-fictif/verite-terrain.json"] = manifest("cv/CV_exemple.pdf")
        self.check_files(files, OK)

    def test_refused_paths(self):
        self.check_files({p: b"Fictif.\n" for p in REFUSED + REFUSED_FOLDED}, FORBIDDEN)

    def test_refused_secret_contents(self):
        self.check_files({
            "src/config.py": b"CLE = '" + FAKE_ANTHROPIC_KEY + b"'\n",
            "docs/note.md": FAKE_PRIVATE_KEY,
            ".env.example": b"ANTHROPIC_API_KEY=valeur-fictive\n",
            "config/.env.example": b"DB_PASSWORD='fictif'\n",
        }, FORBIDDEN)

    def test_newline_name_is_shown_escaped(self):
        repo = TempRepo()
        try:
            repo.stage("notes\nrapport.pdf")
            proc = repo.check("--all")
            self.assertEqual(proc.returncode, FORBIDDEN)
            self.assertIn("notes\\nrapport.pdf", proc.err)
        finally:
            repo.close()

    def test_secret_value_is_never_printed(self):
        repo = TempRepo()
        try:
            repo.stage("src/config.py", b"CLE = '" + FAKE_ANTHROPIC_KEY + b"'\n")
            proc = repo.check("--all")
            self.assertEqual(proc.returncode, FORBIDDEN)
            self.assertNotIn(FAKE_ANTHROPIC_KEY.decode(), proc.out + proc.err)
        finally:
            repo.close()


MANIFEST = "corpus-fictif/verite-terrain.json"


def manifest(*files: str) -> bytes:
    import json
    return json.dumps({"documents": [{"fichier": f} for f in files]}).encode()


class CorpusProvenanceTests(unittest.TestCase):
    """corpus-fictif/ : un document n'est accepté que s'il est listé dans verite-terrain.json."""

    def run_case(self, files: dict[str, bytes], expected: int, cited: tuple[str, ...] = ()):
        for fmt in OBJECT_FORMATS:
            repo = TempRepo(fmt)
            try:
                for path, content in files.items():
                    repo.stage(path, content)
                for mode, args in MODES.items():
                    with self.subTest(format=fmt, mode=mode):
                        proc = repo.check(*args)
                        self.assertEqual(proc.returncode, expected, proc.out + proc.err)
                        for path in cited:
                            self.assertIn(f"  - {path}  →", proc.err)
            finally:
                repo.close()

    def test_listed_documents_pass(self):
        self.run_case({
            MANIFEST: manifest("cv/CV_exemple.pdf", "contrats/contrat.docx"),
            "corpus-fictif/cv/CV_exemple.pdf": b"%PDF fictif",
            "corpus-fictif/contrats/contrat.docx": b"PK fictif",
            "corpus-fictif/README.md": b"Fictif.\n",
        }, OK)

    def test_unlisted_document_is_refused(self):
        self.run_case({
            MANIFEST: manifest("cv/CV_exemple.pdf"),
            "corpus-fictif/cv/CV_exemple.pdf": b"%PDF fictif",
            "corpus-fictif/cv/CV_inconnu.pdf": b"%PDF fictif",
        }, FORBIDDEN, cited=("corpus-fictif/cv/CV_inconnu.pdf",))

    def test_missing_or_broken_manifest_fails_closed(self):
        self.run_case({"corpus-fictif/cv/CV_exemple.pdf": b"%PDF fictif"}, FORBIDDEN,
                      cited=("corpus-fictif/cv/CV_exemple.pdf",))
        self.run_case({MANIFEST: b"pas du json{", "corpus-fictif/cv/CV_exemple.pdf": b"%PDF fictif"},
                      FORBIDDEN, cited=("corpus-fictif/cv/CV_exemple.pdf",))
        self.run_case({MANIFEST: b'{"documents": 3}', "corpus-fictif/cv/CV_exemple.pdf": b"%PDF fictif"},
                      FORBIDDEN, cited=("corpus-fictif/cv/CV_exemple.pdf",))

    def test_listing_does_not_open_other_zones(self):
        # Même listé dans le manifeste, un nom interdit (zone A) reste refusé.
        self.run_case({
            MANIFEST: manifest("cv/table.sqlite", "mapping/x.pdf"),
            "corpus-fictif/cv/table.sqlite": b"fictif",
            "corpus-fictif/mapping/x.pdf": b"fictif",
        }, FORBIDDEN, cited=("corpus-fictif/cv/table.sqlite", "corpus-fictif/mapping/x.pdf"))

    def test_secret_inside_corpus_is_refused_without_printing_it(self):
        repo = TempRepo()
        try:
            repo.stage("corpus-fictif/notes.md", b"CLE = '" + FAKE_ANTHROPIC_KEY + b"'\n")
            proc = repo.check("--all")
            self.assertEqual(proc.returncode, FORBIDDEN)
            self.assertNotIn(FAKE_ANTHROPIC_KEY.decode(), proc.out + proc.err)
        finally:
            repo.close()

    def test_named_exception_still_scans_content(self):
        repo = TempRepo()
        try:
            repo.stage("src/server/correspondance.ts", b"const k = '" + FAKE_ANTHROPIC_KEY + b"';\n")
            self.assertEqual(repo.check("--all").returncode, FORBIDDEN)
        finally:
            repo.close()

    def test_real_repository_corpus_is_fully_listed(self):
        """Le corpus réellement versionné correspond exactement au manifeste (sans lire les documents)."""
        corpus = ROOT / "corpus-fictif"
        if not (corpus / "verite-terrain.json").exists():
            self.skipTest("pas de corpus-fictif/ sur cette branche (harnais seul)")
        import json
        listed = {d["fichier"] for d in json.loads((corpus / "verite-terrain.json").read_text("utf-8"))["documents"]}
        checker = load_checker()
        present = {p.relative_to(corpus).as_posix() for p in corpus.rglob("*")
                   if p.is_file() and checker.is_zone_b(p.relative_to(ROOT).as_posix())}
        self.assertEqual(present, listed)


class CheckerModeTests(unittest.TestCase):
    def test_hook_mode_only_checks_staged_files(self):
        repo = TempRepo()
        try:
            repo.stage("demo.pdf")
            repo.commit()                      # déjà dans l'historique (hors du périmètre du hook)
            repo.stage("src/demo.txt")
            self.assertEqual(repo.check().returncode, OK)
            self.assertEqual(repo.check("--all").returncode, FORBIDDEN)
        finally:
            repo.close()

    def test_empty_index_change_is_ok(self):
        repo = TempRepo()
        try:
            proc = repo.check()
            self.assertEqual(proc.returncode, OK)
            self.assertIn("ni l'historique git", proc.out)   # message honnête sur les limites
        finally:
            repo.close()

    @unittest.skipUnless(shutil.which("sh"), "sh absent")
    def test_shell_launcher_passes_exit_code(self):
        repo = TempRepo()
        try:
            repo.stage("mapping/demo.json")
            proc = subprocess.run(["sh", str(LAUNCHER), "--all"], cwd=repo.path, env=repo.env,
                                  capture_output=True)
            self.assertEqual(proc.returncode, FORBIDDEN, proc.stderr.decode("utf-8", "replace"))
        finally:
            repo.close()


class CheckerErrorTests(unittest.TestCase):
    """Toute erreur technique renvoie 2, jamais 0."""

    def test_outside_git_repository(self):
        with tempfile.TemporaryDirectory(prefix="jm-hors-depot-") as tmp:
            env = base_env()
            env["GIT_CEILING_DIRECTORIES"] = str(Path(tmp).parent)
            env.pop("GIT_DIR", None)
            for mode, args in MODES.items():
                with self.subTest(mode=mode):
                    proc = run_checker(tmp, args, env)
                    self.assertEqual(proc.returncode, ERROR, proc.err)
                    self.assertIn("Erreur technique", proc.err)

    def test_git_not_found(self):
        repo = TempRepo()
        try:
            env = dict(repo.env, PATH="")
            for mode, args in MODES.items():
                with self.subTest(mode=mode):
                    proc = repo.check(*args, env=env)
                    self.assertEqual(proc.returncode, ERROR, proc.err)
                    self.assertIn("git introuvable", proc.err)
        finally:
            repo.close()

    def test_git_command_fails(self):
        repo = TempRepo()
        try:
            Path(repo.path, ".git", "index").write_bytes(b"index corrompu fictif")
            for mode, args in MODES.items():
                with self.subTest(mode=mode):
                    self.assertEqual(repo.check(*args).returncode, ERROR)
        finally:
            repo.close()

    def test_bad_arguments(self):
        repo = TempRepo()
        try:
            self.assertEqual(repo.check("--tout").returncode, ERROR)
        finally:
            repo.close()

    @unittest.skipIf(os.name == "nt", "noms de fichiers en octets impossibles sous Windows")
    def test_non_utf8_path(self):
        repo = TempRepo()
        try:
            oid = repo.git("hash-object", "-w", "--stdin", stdin=b"Fictif.\n").strip()
            subprocess.run([b"git", b"update-index", b"--add", b"--cacheinfo",
                            b"100644," + oid + b",nom-\xff.txt"],
                           cwd=repo.path, env=repo.env, check=True)
            self.assertEqual(repo.check("--all").returncode, ERROR)
        finally:
            repo.close()


class GitignoreCoherenceTests(unittest.TestCase):
    """.gitignore et le contrôle doivent appliquer la même politique de chemins."""

    def test_same_policy(self):
        checker = load_checker()
        with tempfile.TemporaryDirectory(prefix="jm-gitignore-") as tmp:
            env = base_env()
            subprocess.run(["git", "init", "-q", tmp], env=env, check=True)
            shutil.copyfile(GITIGNORE, Path(tmp, ".gitignore"))
            subprocess.run(["git", "config", "core.ignorecase", "false"], cwd=tmp, env=env, check=True)
            stdin = b"".join(p.encode("utf-8") + b"\0" for p in ACCEPTED + REFUSED)
            proc = subprocess.run(["git", "check-ignore", "--no-index", "-z", "--stdin"],
                                  cwd=tmp, env=env, input=stdin, capture_output=True)
            self.assertIn(proc.returncode, (0, 1), proc.stderr)
            ignored = {p.decode("utf-8") for p in proc.stdout.split(b"\0") if p}
        for path in ACCEPTED:
            with self.subTest(path=path):
                self.assertIsNone(checker.classify(path))
                self.assertNotIn(path, ignored, ".gitignore ignore un chemin autorisé")
        for path in REFUSED:
            with self.subTest(path=path):
                self.assertIsNotNone(checker.classify(path))
                self.assertIn(path, ignored, ".gitignore laisse passer un chemin interdit")


if __name__ == "__main__":
    unittest.main()
