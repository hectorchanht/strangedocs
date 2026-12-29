#!/usr/bin/env python3
"""Seam tests for the dawn-gate tree rules: banned folders, dot folders, internal markdown.

test_name_rule.py covers secret file names. This covers the other ways internal
content leaks. Each case runs the real check.py on a temporary tree.
"""
import os
import subprocess
import sys
import tempfile
import unittest

CHECK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "check.py")

MUST_FAIL = {
    ".planning/STATE.txt": "banned directory: .planning/",
    "plans/next.txt": "banned directory: plans/",
    "doc/x/.planning/a.txt": "banned directory: doc/x/.planning/",
    ".claude/settings.json": "dotfile directory: .claude/",
    "doc/.cache/a.txt": "dotfile directory: doc/.cache/",
    "CLAUDE.md": "internal markdown: CLAUDE.md",
    "doc/x/notes.md": "internal markdown: doc/x/notes.md",
    "NOTES.MD": "internal markdown: NOTES.MD",
    "READMENOT.md": "internal markdown: READMENOT.md",
    ".github/credentials.json": "secret-pattern file: .github/credentials.json",
}
MUST_PASS = [
    "README.md", "README.en.md", "README-zh.md", "doc/README.md", "LICENSE.md", "LICENSE-MIT.md",
    "NOTICE.md", "index.html", "planning/index.html", ".gitignore",
    ".github/workflows/ci.yml", ".githooks/pre-push", ".well-known/security.txt",
]


def gate(*paths):
    with tempfile.TemporaryDirectory() as root:
        for p in paths:
            full = os.path.join(root, p)
            os.makedirs(os.path.dirname(full), exist_ok=True)
            open(full, "w").close()
        r = subprocess.run([sys.executable, "-B", CHECK, root], capture_output=True, text=True)
        return r.returncode, r.stdout + r.stderr


class TreeRules(unittest.TestCase):
    def test_internal_content_fails(self):
        for path, line in MUST_FAIL.items():
            with self.subTest(path=path):
                code, out = gate(path)
                self.assertEqual(code, 1, out)
                self.assertIn(line, out.replace("  - ", "").splitlines())

    def test_public_content_passes(self):
        for path in MUST_PASS:
            with self.subTest(path=path):
                code, out = gate(path)
                self.assertEqual(code, 0, out)

    def test_every_violation_is_reported(self):
        code, out = gate("CLAUDE.md", "plans/a.txt", ".env", "index.html")
        self.assertEqual(code, 1)
        self.assertEqual(out.count("  - "), 3, out)


if __name__ == "__main__":
    unittest.main()
