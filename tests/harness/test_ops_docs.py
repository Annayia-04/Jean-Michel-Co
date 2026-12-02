"""Cohérence de la gouvernance : références annoncées, propriétaires, manifeste, politique.

Ce que ces tests prouvent : les fichiers cités existent, le manifeste a le bon format,
les propriétaires sont des comptes connus, les règles de la CI et la politique de données
sont alignées. Ce qu'ils ne prouvent pas : que le contenu d'un document du Drive est à jour
ou validé, ni que les réglages GitHub ou Hermes sont appliqués.

Lancer : python3 -m unittest discover tests/harness
"""
from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OPS = ROOT / "docs" / "ops"
KNOWN_OWNERS = {"@Annayia-04"}
CHECKED_PREFIXES = ("docs/", "scripts/", "tests/", ".github/", ".claude/", ".githooks/")


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


class RulesEntryPointTests(unittest.TestCase):
    def test_agents_is_concise_and_has_no_absolute_priority(self):
        text = read(ROOT / "AGENTS.md")
        self.assertLessEqual(len(text.splitlines()), 150)
        lowered = text.lower()
        for phrase in ("priorité absolue", "prime sur toute instruction", "s'impose à toute"):
            self.assertNotIn(phrase, lowered)
        self.assertIn("docs/ops/CONTEXT_INDEX.md", text)

    def test_claude_imports_agents(self):
        self.assertIn("\n@AGENTS.md\n", "\n" + read(ROOT / "CLAUDE.md"))

    def test_claude_has_no_obsolete_directions(self):
        text = read(ROOT / "CLAUDE.md")
        self.assertNotIn("commit + push sur `dev`", text)
        self.assertNotIn("copie temporaire dans `public/__test-*`", text)
        self.assertNotIn("sont notés en commentaire dans `.env.local`", text)


class OpsReferencesTests(unittest.TestCase):
    def test_paths_cited_in_ops_docs_exist(self):
        missing = []
        docs = [ROOT / "AGENTS.md", ROOT / "CLAUDE.md", ROOT / "README.md", *OPS.glob("*.md"),
                ROOT / "docs" / "TACHES.md", ROOT / "docs" / "WORKFLOW.md", ROOT / "docs" / "SECURITE.md"]
        for doc in docs:
            for ref in re.findall(r"`([^`\s]+)`", read(doc)):
                ref = ref.rstrip(".,;:")
                if (not ref.startswith(CHECKED_PREFIXES) or any(c in ref for c in "*<>{}$")
                        or ref.endswith(".local.json")):       # réglage local, ignoré par git
                    continue
                if not (ROOT / ref).exists():
                    missing.append(f"{doc.relative_to(ROOT)} -> {ref}")
        self.assertEqual(missing, [])

    def test_reference_manifest_format(self):
        text = read(OPS / "REFERENCE_PROJET.md")
        rows = re.findall(r"^\| `(\d\d_[^`]+\.md)` \|.*\| `([0-9a-f]{64})` \|$", text, re.M)
        self.assertEqual(len(rows), 9, "neuf documents de référence attendus")
        self.assertEqual(len({h for _, h in rows}), 9, "empreintes dupliquées")
        self.assertEqual(sorted(n[:2] for n, _ in rows), [f"{i:02d}" for i in range(9)])
        self.assertIn("ne prouve aucune validation", text)
        for status in ("PROPOSITION", "À CONFIRMER", "NON VÉRIFIÉ"):
            self.assertIn(status, text)

    def test_cdc_not_presented_as_signed(self):
        text = read(OPS / "REFERENCE_PROJET.md")
        self.assertIn("**À obtenir**", text)

    def test_index_covers_task_types(self):
        text = read(OPS / "CONTEXT_INDEX.md")
        for topic in ("Moteur", "Interface", "Stockage", "Confidentialité", "Packaging", "Harnais"):
            self.assertIn(topic, text)

    def test_tasks_register_keeps_gaps_visible(self):
        text = read(ROOT / "docs" / "TACHES.md")
        for needle in ("EF-13", "EF-24", "EF-120", "EF-43", "R9", "L6", "H-01"):
            self.assertIn(needle, text)


class GovernanceTests(unittest.TestCase):
    def test_codeowners_uses_only_known_accounts_and_existing_paths(self):
        lines = [l for l in read(ROOT / ".github" / "CODEOWNERS").splitlines()
                 if l.strip() and not l.lstrip().startswith("#")]
        self.assertTrue(lines)
        for line in lines:
            pattern, *owners = line.split()
            self.assertTrue(owners, line)
            self.assertTrue(set(owners) <= KNOWN_OWNERS, f"propriétaire inconnu : {line}")
            rel = pattern.lstrip("/")
            if "*" in rel:
                self.assertTrue(list(ROOT.glob(rel)), f"motif sans fichier : {pattern}")
            else:
                self.assertTrue((ROOT / rel).exists(), f"chemin absent : {pattern}")

    def test_no_invented_owner_account_or_approval(self):
        for doc in [*OPS.glob("*.md"), ROOT / ".github" / "CODEOWNERS", ROOT / "AGENTS.md"]:
            text = read(doc)
            self.assertNotIn("@Angelique", text, doc.name)
            self.assertNotIn("@angelique", text.lower().replace("@annayia", ""), doc.name)
        gov = read(OPS / "GOUVERNANCE.md")
        self.assertIn("À CONFIRMER", gov)
        self.assertIn("aucune validation obtenue", gov)

    def test_admin_note_does_not_enable_old_ruleset(self):
        text = read(OPS / "ADMIN_GITHUB.md")
        self.assertIn("Ne pas activer `Controles` tel quel", text)
        self.assertIn("donnees-reelles", text)

    def test_tool_registry_marks_unverified(self):
        text = read(OPS / "OUTILS_IA.md")
        self.assertIn("NON VÉRIFIÉ", text)
        self.assertIn("Hermes", text)
        self.assertNotIn("HERMES.md`", text.replace("pas de deuxième règlement `HERMES.md`", ""))


class CiAndPolicyTests(unittest.TestCase):
    def test_workflow_targets_dev_and_main_with_minimal_permissions(self):
        text = read(ROOT / ".github" / "workflows" / "garde-fous.yml")
        self.assertRegex(text, r"pull_request:\n    branches: \[dev, main\]")
        self.assertRegex(text, r"push:\n    branches: \[dev, main\]")
        self.assertIn("permissions:\n  contents: read", text)
        self.assertIn("  donnees-reelles:", text)       # nom du check exigé par les règles GitHub
        self.assertIn("timeout-minutes:", text)
        self.assertNotIn("pull_request_target", text)
        self.assertNotIn("uses: actions/checkout", text)  # dépôt SHA-256 : clone git direct

    def test_windows_workflow_kept(self):
        wf = ROOT / ".github" / "workflows" / "bureau.yml"
        if not wf.exists():
            self.skipTest("branche sans application")
        self.assertIn("tauri build", read(wf))

    def test_settings_deny_sensitive_zones(self):
        deny = json.loads(read(ROOT / ".claude" / "settings.json"))["permissions"]["deny"]
        for rule in ("Read(./.env)", "Read(./runtime/**)", "Read(./.data/**)", "Read(./valides/**)",
                     "Read(./mapping/**)", "Read(**/*.table.json)", "Bash(git push -f*)"):
            self.assertIn(rule, deny)
        self.assertFalse([r for r in deny if "corpus-fictif" in r],
                         "les fixtures fictives ne doivent pas être interdites à la lecture")

    def test_named_exceptions_are_mirrored_in_gitignore(self):
        import importlib.util
        spec = importlib.util.spec_from_file_location("chk", ROOT / "scripts" / "check_no_real_data.py")
        chk = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(chk)
        ignore = read(ROOT / ".gitignore")
        for path in chk.NAMED_EXCEPTIONS:
            self.assertIn("\n!" + path + "\n", ignore, f"exception non reflétée dans .gitignore : {path}")
            self.assertNotRegex(path, r"[*?\[]")        # chemin exact, jamais de joker
            self.assertNotIn("/", path.rstrip("/").rsplit("/", 1)[-1])
        self.assertLessEqual(len(chk.NAMED_EXCEPTIONS), 5)


if __name__ == "__main__":
    unittest.main()
