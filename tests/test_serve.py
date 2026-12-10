"""Tests for serve.py. Run with: python -m unittest discover -s tests -v"""

import argparse
import http.client
import io
import json
import os
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
from functools import partial
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import serve  # noqa: E402

SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"
CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
EDGE = CHROME + " Edg/130.0"
FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:130.0) Gecko/20100101 Firefox/130.0"
CHROME_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1"


class TempDirCase(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp, ignore_errors=True)


def make_junction(case: unittest.TestCase, link: Path, target: Path) -> Path:
    """Create a Windows directory junction (needs no privileges) and remove only the link afterwards."""
    result = subprocess.run(["cmd", "/c", "mklink", "/J", str(link), str(target)], capture_output=True)
    if result.returncode != 0:
        case.skipTest("could not create a junction")
    case.addCleanup(lambda: subprocess.run(["cmd", "/c", "rmdir", str(link)], capture_output=True))
    return link


class EmbedderPolicyTest(unittest.TestCase):
    def test_webkit_browsers_need_require_corp(self):
        for agent in (SAFARI, CHROME_IOS):
            self.assertEqual(serve.embedder_policy(agent), "require-corp", agent)

    def test_other_browsers_use_credentialless(self):
        for agent in (CHROME, EDGE, FIREFOX, ""):
            self.assertEqual(serve.embedder_policy(agent), "credentialless", agent)


class ReferencesTest(unittest.TestCase):
    def test_resolves_relative_to_the_referencing_file(self):
        body = b'import("./chunk-1.js"); fetch("../fonts/a.woff2"); x="/abs/skip.js"'
        self.assertEqual(sorted(serve.references("assets/main.js", body)), ["assets/chunk-1.js", "fonts/a.woff2"])

    def test_never_escapes_the_site_root(self):
        self.assertEqual(serve.references("a.js", b'x="../../etc/passwd.txt"'), [])

    def test_store_refuses_to_write_outside_the_directory(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(RuntimeError):
                serve.store(Path(tmp), "../escape.txt", b"x")


class FakeSite:
    """Stands in for serve.fetch with an in-memory site."""

    def __init__(self, files: dict[str, bytes]):
        self.files = files

    def __call__(self, url: str):
        rel = url[len(serve.SITE_URL):]
        return self.files.get(rel)


SITE = {
    "index.html": b'<script src="./assets/app.js"></script>',
    "assets/app.js": b'import("./chunk.js"); load("./missing.js")',
    "assets/chunk.js": b"export default 1",
    "_headers": b"/*",
}


class DownloadTest(TempDirCase):
    def test_download_writes_files_and_a_valid_manifest(self):
        target = self.tmp / "cache"
        with mock.patch.object(serve, "fetch", FakeSite(SITE)):
            serve.download_site(target)
        self.assertTrue((target / "assets" / "chunk.js").is_file())
        self.assertEqual(serve.verify_site_copy(target), [])
        manifest = json.loads((target / serve.MANIFEST_NAME).read_text())
        self.assertEqual(sorted(manifest["files"]), ["_headers", "assets/app.js", "assets/chunk.js", "index.html"])

    def test_failed_update_keeps_the_existing_copy(self):
        target = self.tmp / "cache"
        with mock.patch.object(serve, "fetch", FakeSite(SITE)):
            serve.download_site(target)
        with mock.patch.object(serve, "fetch", side_effect=urllib.error.URLError("offline")):
            with self.assertRaises(urllib.error.URLError):
                serve.download_site(target)
        self.assertEqual(serve.verify_site_copy(target), [])
        self.assertFalse((self.tmp / "cache.tmp").exists())
        self.assertFalse((self.tmp / "cache.old").exists())

    def test_update_replaces_the_existing_copy(self):
        target = self.tmp / "cache"
        with mock.patch.object(serve, "fetch", FakeSite(SITE)):
            serve.download_site(target)
        newer = {**SITE, "assets/chunk.js": b"export default 2"}
        with mock.patch.object(serve, "fetch", FakeSite(newer)):
            serve.download_site(target)
        self.assertEqual((target / "assets" / "chunk.js").read_bytes(), b"export default 2")
        self.assertFalse((self.tmp / "cache.old").exists())

    def test_missing_index_is_an_error(self):
        with mock.patch.object(serve, "fetch", FakeSite({})):
            with self.assertRaises(RuntimeError):
                serve.download_site(self.tmp / "cache")


class VerifyTest(TempDirCase):
    def make_copy(self) -> Path:
        target = self.tmp / "cache"
        with mock.patch.object(serve, "fetch", FakeSite(SITE)):
            serve.download_site(target)
        return target

    def test_detects_modified_and_missing_files(self):
        target = self.make_copy()
        (target / "assets" / "app.js").write_bytes(b"evil()")
        (target / "assets" / "chunk.js").unlink()
        self.assertEqual(sorted(serve.verify_site_copy(target)), ["missing: assets/chunk.js", "modified: assets/app.js"])

    def test_extra_files_are_reported_but_are_not_problems(self):
        target = self.make_copy()
        (target / "extra.js").write_bytes(b"x")
        (target / ".DS_Store").write_bytes(b"finder")
        (target / "Thumbs.db").write_bytes(b"explorer")
        (target / "assets" / "._chunk.js").write_bytes(b"appledouble")
        self.assertEqual(serve.verify_site_copy(target), [])
        self.assertEqual(serve.unexpected_files(target), ["extra.js"])

    def test_resolve_directory_serves_a_cache_with_os_metadata_files(self):
        target = self.make_copy()
        (target / ".DS_Store").write_bytes(b"finder")
        args = argparse.Namespace(dir=None, update=False)
        with mock.patch.object(serve, "SITE_CACHE", target), mock.patch.object(serve, "LOCAL_BUILD", self.tmp / "nodist"):
            self.assertEqual(serve.resolve_directory(args), target)

    def test_resolve_directory_warns_about_extra_files_but_serves_the_cache(self):
        target = self.make_copy()
        (target / "extra.js").write_bytes(b"x")
        args = argparse.Namespace(dir=None, update=False)
        with mock.patch.object(serve, "SITE_CACHE", target), mock.patch.object(serve, "LOCAL_BUILD", self.tmp / "nodist"), \
                mock.patch("sys.stderr") as stderr:
            self.assertEqual(serve.resolve_directory(args), target)
        self.assertIn("extra.js", "".join(call.args[0] for call in stderr.write.call_args_list))

    def test_a_copy_without_a_manifest_is_rejected(self):
        target = self.make_copy()
        (target / serve.MANIFEST_NAME).unlink()
        self.assertEqual(len(serve.verify_site_copy(target)), 1)

    def test_resolve_directory_refuses_a_tampered_cache(self):
        target = self.make_copy()
        (target / "index.html").write_bytes(b"tampered")
        args = argparse.Namespace(dir=None, update=False)
        with mock.patch.object(serve, "SITE_CACHE", target), mock.patch.object(serve, "LOCAL_BUILD", self.tmp / "nodist"):
            with self.assertRaises(SystemExit) as raised:
                serve.resolve_directory(args)
        self.assertIn("does not match its manifest", str(raised.exception))


class FetchTest(unittest.TestCase):
    def http_error(self, code: int) -> urllib.error.HTTPError:
        return urllib.error.HTTPError("http://x", code, "err", {}, None)

    def response(self, body: bytes):
        response = mock.MagicMock()
        response.__enter__.return_value.read.return_value = body
        return response

    def test_missing_files_return_none_without_retrying(self):
        with mock.patch("urllib.request.urlopen", side_effect=self.http_error(404)) as urlopen:
            self.assertIsNone(serve.fetch("http://x/a"))
        self.assertEqual(urlopen.call_count, 1)

    def test_server_errors_are_retried(self):
        errors = [self.http_error(503), self.response(b"ok")]
        with mock.patch("urllib.request.urlopen", side_effect=errors) as urlopen, mock.patch("time.sleep"):
            self.assertEqual(serve.fetch("http://x/a"), b"ok")
        self.assertEqual(urlopen.call_count, 2)

    def test_rate_limits_are_retried(self):
        errors = [self.http_error(429), self.response(b"ok")]
        with mock.patch("urllib.request.urlopen", side_effect=errors) as urlopen, mock.patch("time.sleep"):
            self.assertEqual(serve.fetch("http://x/a"), b"ok")
        self.assertEqual(urlopen.call_count, 2)

    def test_persistent_failures_are_raised(self):
        with mock.patch("urllib.request.urlopen", side_effect=urllib.error.URLError("down")) as urlopen, mock.patch("time.sleep"):
            with self.assertRaises(urllib.error.URLError):
                serve.fetch("http://x/a")
        self.assertEqual(urlopen.call_count, serve.FETCH_RETRIES + 1)

    def test_other_client_errors_mean_the_file_does_not_exist(self):
        for code in (400, 401, 403, 410):
            with mock.patch("urllib.request.urlopen", side_effect=self.http_error(code)) as urlopen:
                self.assertIsNone(serve.fetch("http://x/a"), code)
            self.assertEqual(urlopen.call_count, 1)



class CommandLineTest(unittest.TestCase):
    def test_dir_and_update_cannot_be_combined(self):
        with mock.patch.object(sys, "argv", ["serve.py", "--dir", ".", "--update"]), mock.patch("sys.stderr"):
            with self.assertRaises(SystemExit) as raised:
                serve.main()
        self.assertEqual(raised.exception.code, 2)

    def test_cert_requires_key(self):
        with mock.patch.object(sys, "argv", ["serve.py", "--cert", "c.pem"]), mock.patch("sys.stderr"):
            with self.assertRaises(SystemExit) as raised:
                serve.main()
        self.assertEqual(raised.exception.code, 2)


class BindAddressTest(TempDirCase):
    def bound_address(self, *options: str) -> tuple[str, int]:
        """The address main() would listen on; stops before a socket is opened."""
        argv = ["serve.py", "--dir", str(self.tmp), *options]
        with mock.patch.object(sys, "argv", argv), mock.patch.object(serve, "make_server", side_effect=OSError("stop")) as make_server:
            with self.assertRaises(SystemExit):
                serve.main()
        return make_server.call_args.args[:2]

    def setUp(self):
        super().setUp()
        (self.tmp / "index.html").write_text("<html></html>", encoding="utf-8")

    def test_only_this_machine_can_connect_by_default(self):
        self.assertEqual(self.bound_address(), ("127.0.0.1", serve.DEFAULT_PORT))

    def test_lan_listens_on_every_interface(self):
        self.assertEqual(self.bound_address("--lan"), ("0.0.0.0", serve.DEFAULT_PORT))

    def test_lan_can_be_combined_with_port(self):
        self.assertEqual(self.bound_address("--lan", "--port", "9000"), ("0.0.0.0", 9000))

    def test_host_still_selects_a_specific_address(self):
        self.assertEqual(self.bound_address("--host", "192.0.2.5"), ("192.0.2.5", serve.DEFAULT_PORT))

    def test_lan_and_host_cannot_be_combined(self):
        with mock.patch.object(sys, "argv", ["serve.py", "--lan", "--host", "192.0.2.5"]), mock.patch("sys.stderr"):
            with self.assertRaises(SystemExit) as raised:
                serve.main()
        self.assertEqual(raised.exception.code, 2)


class ResolveDirectoryTest(TempDirCase):
    def test_cache_from_an_older_serve_py_asks_for_an_update(self):
        cache = self.tmp / "cache"
        cache.mkdir()
        (cache / "index.html").write_text("old")
        args = argparse.Namespace(dir=None, update=False)
        with mock.patch.object(serve, "SITE_CACHE", cache), mock.patch.object(serve, "LOCAL_BUILD", self.tmp / "nodist"):
            with self.assertRaises(SystemExit) as raised:
                serve.resolve_directory(args)
        self.assertIn("no integrity manifest", str(raised.exception))

    def test_update_failure_exits_with_a_message_instead_of_a_traceback(self):
        args = argparse.Namespace(dir=None, update=True)
        with mock.patch.object(serve, "download_site", side_effect=urllib.error.URLError("offline")):
            with self.assertRaises(SystemExit) as raised:
                serve.resolve_directory(args)
        self.assertIn("could not update", str(raised.exception))
        self.assertIn("internet connection", str(raised.exception))

    def test_update_failure_on_the_local_disk_does_not_blame_the_network(self):
        args = argparse.Namespace(dir=None, update=True)
        with mock.patch.object(serve, "download_site", side_effect=PermissionError("access denied")):
            with self.assertRaises(SystemExit) as raised:
                serve.resolve_directory(args)
        self.assertIn("another serve.py", str(raised.exception))
        self.assertNotIn("internet connection", str(raised.exception))

    def test_failure_hints(self):
        self.assertIn("internet", serve.download_failure_hint(urllib.error.URLError("x")))
        self.assertIn("internet", serve.download_failure_hint(ConnectionResetError()))
        self.assertIn("internet", serve.download_failure_hint(TimeoutError()))
        self.assertIn("unusual", serve.download_failure_hint(RuntimeError("x")))
        self.assertIn("another serve.py", serve.download_failure_hint(PermissionError()))

    def test_file_names_that_are_not_valid_unicode_never_stop_the_server(self):
        (self.tmp / "dist").mkdir()
        (self.tmp / "dist" / "index.html").write_text("built")
        error = UnicodeEncodeError("utf-8", "\udcff", 0, 1, "surrogates not allowed")
        with mock.patch.object(serve, "source_fingerprint", side_effect=error), \
                mock.patch.object(serve, "ROOT", self.tmp), mock.patch("sys.stderr"):
            serve.warn_if_build_is_stale(self.tmp / "dist")  # must not raise

    @unittest.skipUnless(sys.platform == "win32", "directory junctions exist on Windows only")
    def test_directory_junctions_do_not_change_the_fingerprint(self):
        (self.tmp / "public").mkdir()
        (self.tmp / "public" / "asset.txt").write_text("x")  # would be hashed twice if the junction were followed
        build = self.make_project(stamp=True)  # stamped before the junction exists
        junction = make_junction(self, self.tmp / "src" / "linked", self.tmp / "public")
        self.assertTrue(serve.is_link(junction))
        self.assertNotIn("src/linked/asset.txt", serve.source_files(self.tmp))
        self.assertEqual(self.stderr_text(build), "")  # the stamp still matches with the junction in place

    def test_regular_files_and_directories_are_not_links(self):
        (self.tmp / "a.txt").write_text("x")
        self.assertFalse(serve.is_link(self.tmp / "a.txt"))
        self.assertFalse(serve.is_link(self.tmp))
        self.assertFalse(serve.is_link(self.tmp / "missing"))

    def make_project(self, stamp: bool) -> Path:
        """A checkout with sources and a build, optionally carrying a build-info stamp."""
        (self.tmp / "src" / "tests").mkdir(parents=True, exist_ok=True)
        (self.tmp / "public").mkdir(exist_ok=True)
        (self.tmp / "dist").mkdir(exist_ok=True)
        (self.tmp / "index.html").write_text("<html>")
        (self.tmp / "src" / "main.tsx").write_text("main")
        (self.tmp / "dist" / "index.html").write_text("built")
        if stamp:
            fingerprint = serve.source_fingerprint(self.tmp)
            (self.tmp / "dist" / serve.BUILD_INFO_NAME).write_text(json.dumps({"sourceHash": fingerprint}))
        return self.tmp / "dist"

    def stderr_text(self, build: Path) -> str:
        with mock.patch.object(serve, "ROOT", self.tmp), mock.patch("sys.stderr") as stderr:
            serve.warn_if_build_is_stale(build)
        return "".join(call.args[0] for call in stderr.write.call_args_list)

    def set_age(self, path: Path, seconds_ago: int):
        moment = time.time() - seconds_ago
        os.utime(path, (moment, moment))

    def test_stamped_build_with_unchanged_sources_prints_nothing_even_if_files_were_touched(self):
        build = self.make_project(stamp=True)
        self.set_age(build / "index.html", 1000)
        self.set_age(self.tmp / "src" / "main.tsx", 10)  # e.g. rewritten by git checkout
        self.assertEqual(self.stderr_text(build), "")

    def test_stamped_build_warns_when_the_sources_changed(self):
        build = self.make_project(stamp=True)
        (self.tmp / "src" / "main.tsx").write_text("edited")
        self.assertIn("npm run build", self.stderr_text(build))

    def test_tests_caches_and_dotfiles_do_not_change_the_fingerprint(self):
        build = self.make_project(stamp=True)
        (self.tmp / "src" / "tests" / "a.py").write_text("x")
        (self.tmp / "src" / "main.test.ts").write_text("x")
        (self.tmp / "src" / ".DS_Store").write_text("x")
        (self.tmp / "src" / "__pycache__").mkdir()
        (self.tmp / "src" / "__pycache__" / "a.pyc").write_text("x")
        self.assertEqual(self.stderr_text(build), "")

    def test_lockfile_tsconfig_and_env_files_count_as_sources(self):
        for name in ("package-lock.json", "tsconfig.json", ".env.production"):
            with self.subTest(name=name):
                (self.tmp / name).write_text("one")
                build = self.make_project(stamp=True)  # stamped with the file as it is now
                self.assertEqual(self.stderr_text(build), "")
                (self.tmp / name).write_text("two")
                self.assertIn("npm run build", self.stderr_text(build))

    def test_other_dotfiles_in_the_project_root_are_ignored(self):
        build = self.make_project(stamp=True)
        (self.tmp / ".eslintrc").write_text("x")
        self.assertEqual(self.stderr_text(build), "")

    def test_symbolic_links_do_not_change_the_fingerprint(self):
        build = self.make_project(stamp=True)
        try:
            os.symlink(self.tmp / "src" / "main.tsx", self.tmp / "src" / "alias.tsx")
            os.symlink(self.tmp / "public", self.tmp / "src" / "linked-dir", target_is_directory=True)
        except (OSError, NotImplementedError):
            self.skipTest("symbolic links are not available")
        self.assertEqual(self.stderr_text(build), "")

    def test_unreadable_sources_never_stop_the_server(self):
        build = self.make_project(stamp=True)
        with mock.patch.object(serve, "source_fingerprint", side_effect=PermissionError("locked")):
            self.assertEqual(self.stderr_text(build), "")
        with mock.patch.object(serve, "source_files", side_effect=PermissionError("locked")):
            (build / serve.BUILD_INFO_NAME).unlink()  # forces the modification time fallback
            self.assertEqual(self.stderr_text(build), "")

    def test_unstamped_build_falls_back_to_modification_times(self):
        build = self.make_project(stamp=False)
        self.set_age(build / "index.html", 1000)
        self.set_age(self.tmp / "src" / "main.tsx", 10)
        self.assertIn("npm run build", self.stderr_text(build))

    def test_unstamped_build_newer_than_the_sources_prints_nothing(self):
        build = self.make_project(stamp=False)
        self.set_age(self.tmp / "src" / "main.tsx", 1000)
        self.set_age(self.tmp / "index.html", 1000)
        self.set_age(build / "index.html", 10)
        self.assertEqual(self.stderr_text(build), "")


NODE = shutil.which("node")
# Skipped locally without Node, but a failure on CI, where a missing Node must not go unnoticed.
needs_node = unittest.skipUnless(NODE or not os.environ.get("CI"), "node is needed to compare with vite.config.ts's implementation")

class NodeAvailableOnCI(unittest.TestCase):
    @unittest.skipUnless(os.environ.get("CI"), "only enforced on CI")
    def test_node_is_installed(self):
        self.assertTrue(NODE, "node is required on CI to compare the fingerprint implementations")


SHARED_MODULE = serve.ROOT / "scripts" / "sourceFingerprint.mjs"


def node_fingerprint(root: Path) -> str:
    """The fingerprint as vite.config.ts computes it (through the shared module)."""
    code = f"import {{ sourceFingerprint }} from {SHARED_MODULE.as_uri()!r}; console.log(sourceFingerprint(process.argv[1]))"
    result = subprocess.run([NODE, "--input-type=module", "-e", code, "--", str(root)], capture_output=True, text=True, encoding="utf-8", timeout=60)
    if result.returncode != 0:
        raise AssertionError(result.stderr)
    return result.stdout.strip()


def node_files(root: Path) -> list[str]:
    code = f"import {{ sourceFiles }} from {SHARED_MODULE.as_uri()!r}; console.log(JSON.stringify(sourceFiles(process.argv[1])))"
    result = subprocess.run([NODE, "--input-type=module", "-e", code, "--", str(root)], capture_output=True, text=True, encoding="utf-8", timeout=60)
    if result.returncode != 0:
        raise AssertionError(result.stderr)
    return json.loads(result.stdout)


def populate(root: Path) -> None:
    """A project tree with every kind of file the fingerprint has a rule for."""
    for folder in ("src/components", "src/tests", "src/__pycache__", "src/.hidden", "public"):
        (root / folder).mkdir(parents=True, exist_ok=True)
    texts = {
        "index.html": "<html>\r\n</html>\r\n",
        "package.json": '{"name": "x"}\n',
        "package-lock.json": "{}\n",
        "vite.config.ts": "export default {}\r\n",
        "tsconfig.json": "{}\n",
        ".env": "A=1\r\n",
        ".env.local": "B=2\n",
        ".eslintrc": "ignored dotfile\n",
        "src/main.tsx": "import 'x'\r\nconsole.log(1)\n",
        "src/components/Button.tsx": "export {}\n",
        "src/main.test.ts": "ignored test\n",
        "src/tests/helper.py": "ignored\n",
        "src/__pycache__/a.pyc": "ignored\n",
        "src/.hidden/x.ts": "ignored\n",
        "src/.DS_Store": "ignored\n",
        "public/logo.svg": "<svg/>\r\n",
        # Sorting by UTF-8 bytes differs from sorting by UTF-16 units for these three
        "src/é.ts": "combining\n",
        "src/ｚ.ts": "fullwidth z\n",
        "src/\U0001d4b3.ts": "astral x\n",
    }
    for rel, text in texts.items():
        (root / rel).write_bytes(text.encode("utf-8"))
    (root / "public" / "logo.png").write_bytes(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\r\n")  # binary: CRLF must survive


class FingerprintTest(TempDirCase):
    def test_crlf_and_lf_checkouts_give_the_same_fingerprint(self):
        populate(self.tmp)
        crlf = serve.source_fingerprint(self.tmp)
        converted = []
        for path in self.tmp.rglob("*"):  # every text file, whatever its name: .env, dotfiles, lockfile, sources
            data = path.read_bytes() if path.is_file() else b""
            if b"\r\n" in data and b"\0" not in data:
                path.write_bytes(data.replace(b"\r\n", b"\n"))
                converted.append(path.name)
        self.assertEqual(serve.source_fingerprint(self.tmp), crlf)
        for name in (".env", "index.html", "main.tsx", "logo.svg", "vite.config.ts"):
            self.assertIn(name, converted)  # the test really exercised these files

    def test_binary_files_are_hashed_as_they_are(self):
        populate(self.tmp)
        before = serve.source_fingerprint(self.tmp)
        (self.tmp / "public" / "logo.png").write_bytes(b"\x89PNG\n\x1a\n\0\0\0\nIHDR\n")  # same bytes with LF
        self.assertNotEqual(serve.source_fingerprint(self.tmp), before)

    def test_content_changes_are_detected(self):
        populate(self.tmp)
        before = serve.source_fingerprint(self.tmp)
        (self.tmp / "src" / "main.tsx").write_text("changed", encoding="utf-8")
        self.assertNotEqual(serve.source_fingerprint(self.tmp), before)

    def test_ignored_files_are_not_listed(self):
        populate(self.tmp)
        listed = serve.source_files(self.tmp)
        for ignored in (".eslintrc", "src/main.test.ts", "src/tests/helper.py", "src/__pycache__/a.pyc", "src/.hidden/x.ts", "src/.DS_Store"):
            self.assertNotIn(ignored, listed)
        for counted in (".env", ".env.local", "package-lock.json", "tsconfig.json", "public/logo.png"):
            self.assertIn(counted, listed)

    def test_order_is_by_utf8_bytes(self):
        populate(self.tmp)
        listed = [name for name in serve.source_files(self.tmp) if name.startswith("src/") and not name.startswith("src/components")]
        self.assertEqual(listed, sorted(listed, key=lambda name: name.encode("utf-8")))
        self.assertLess(listed.index("src/ｚ.ts"), listed.index("src/\U0001d4b3.ts"))  # UTF-16 order would be the other way

    @needs_node
    def test_python_and_node_agree_on_a_constructed_tree(self):
        populate(self.tmp)
        self.assertEqual(node_files(self.tmp), serve.source_files(self.tmp))
        self.assertEqual(node_fingerprint(self.tmp), serve.source_fingerprint(self.tmp))

    @needs_node
    def test_python_and_node_agree_when_links_are_present(self):
        populate(self.tmp)
        before = serve.source_fingerprint(self.tmp)
        linked = False
        try:
            os.symlink(self.tmp / "src" / "main.tsx", self.tmp / "src" / "alias.tsx")
            os.symlink(self.tmp / "public", self.tmp / "src" / "linked-dir", target_is_directory=True)
            linked = True
        except (OSError, NotImplementedError):
            pass
        if sys.platform == "win32":
            make_junction(self, self.tmp / "src" / "junction", self.tmp / "public")
            linked = True
        if not linked:
            self.skipTest("neither symbolic links nor junctions can be created here")
        self.assertEqual(serve.source_fingerprint(self.tmp), before)
        self.assertEqual(node_fingerprint(self.tmp), before)

    @needs_node
    def test_python_and_node_agree_on_this_repository(self):
        # The check that keeps the two implementations from drifting apart
        self.assertEqual(node_files(serve.ROOT), serve.source_files(serve.ROOT))
        self.assertEqual(node_fingerprint(serve.ROOT), serve.source_fingerprint(serve.ROOT))


class RunningServer:
    def __init__(self, directory: Path, cert: tuple[str, str] | None = None, host: str = "127.0.0.1"):
        handler = partial(serve.Handler, directory=str(directory))
        self.server = serve.make_server(host, 0, handler)
        if cert:
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.load_cert_chain(*cert)
            self.server.ssl_context = context
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.server.shutdown()
        self.server.server_close()


class ServerTest(TempDirCase):
    def setUp(self):
        super().setUp()
        (self.tmp / "index.html").write_text("<h1>hi</h1>")
        (self.tmp / "app.wasm").write_bytes(b"\0asm")

    def get(self, port: int, path: str = "/", agent: str = CHROME):
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
        conn.request("GET", path, headers={"User-Agent": agent})
        response = conn.getresponse()
        body = response.read()
        conn.close()
        return response, body

    def test_isolation_headers_depend_on_the_browser(self):
        with RunningServer(self.tmp) as running:
            response, body = self.get(running.port, "/", CHROME)
            self.assertEqual(body, b"<h1>hi</h1>")
            self.assertEqual(response.getheader("Cross-Origin-Opener-Policy"), "same-origin")
            self.assertEqual(response.getheader("Cross-Origin-Embedder-Policy"), "credentialless")
            self.assertEqual(self.get(running.port, "/", SAFARI)[0].getheader("Cross-Origin-Embedder-Policy"), "require-corp")

    def test_wasm_mime_type(self):
        with RunningServer(self.tmp) as running:
            self.assertEqual(self.get(running.port, "/app.wasm")[0].getheader("Content-Type"), "application/wasm")

    def test_keep_alive_serves_several_requests_on_one_connection(self):
        with RunningServer(self.tmp) as running:
            conn = http.client.HTTPConnection("127.0.0.1", running.port, timeout=5)
            for _ in range(3):
                conn.request("GET", "/")
                response = conn.getresponse()
                self.assertEqual(response.read(), b"<h1>hi</h1>")
            conn.close()

    def test_path_traversal_is_not_served(self):
        secret = self.tmp.parent / "serve-test-secret.txt"
        secret.write_text("secret")
        self.addCleanup(secret.unlink)
        with RunningServer(self.tmp) as running:
            conn = http.client.HTTPConnection("127.0.0.1", running.port, timeout=5)
            conn.request("GET", "/../serve-test-secret.txt")
            self.assertNotEqual(conn.getresponse().read(), b"secret")
            conn.close()

    def test_idle_connection_timeouts_are_logged_only_in_verbose_mode(self):
        self.addCleanup(setattr, serve.Handler, "verbose", serve.Handler.verbose)
        handler = serve.Handler.__new__(serve.Handler)
        handler.client_address = ("127.0.0.1", 1)
        for verbose, expected in ((False, False), (True, True)):
            serve.Handler.verbose = verbose
            with mock.patch("sys.stderr") as stderr:
                handler.log_error("Request timed out: %r", TimeoutError("timed out"))
            self.assertEqual(stderr.write.called, expected, verbose)
        serve.Handler.verbose = False
        with mock.patch("sys.stderr") as stderr:  # the decision is made on the exception type, not on the wording
            handler.log_error("Request timeout (%r)", TimeoutError("reworded"))
        self.assertFalse(stderr.write.called)
        with mock.patch("sys.stderr") as stderr:  # other errors are always shown, even with similar text
            handler.log_error("Request timed out: %s", "not an exception")
            handler.log_error("code %d, message %s", 404, "File not found")
        self.assertEqual(stderr.write.call_count, 2)

    def test_malformed_requests_get_an_error_response_not_a_crash(self):
        with RunningServer(self.tmp) as running:
            # The base class answers these in the old HTTP/0.9 style (an error page without headers)
            for raw, status in ((b"GET / HTTP/9.9\r\n\r\n", b"Error code: 505"), (b"NONSENSE\r\n\r\n", b"Error code: 400")):
                with socket.create_connection(("127.0.0.1", running.port), timeout=3) as client:
                    client.sendall(raw)
                    reply = client.recv(2000)
                self.assertIn(status, reply)

    def test_errors_sent_before_the_headers_are_parsed_still_carry_the_isolation_headers(self):
        # Driven through a fake socket: a real client sending an oversized request can lose the
        # reply to a TCP reset when the server closes with unread data.
        class FakeSocket:
            def __init__(self, raw):
                self.raw, self.sent = raw, bytearray()

            def makefile(self, mode, bufsize=None):
                return io.BytesIO(self.raw)

            def sendall(self, data):
                self.sent += data

            def settimeout(self, timeout):
                pass

        fake = FakeSocket(b"GET /" + b"a" * 70000 + b" HTTP/1.1\r\n\r\n")
        with mock.patch("sys.stderr"):
            serve.Handler(fake, ("127.0.0.1", 1), None, directory=str(self.tmp))
        self.assertTrue(fake.sent.startswith(b"HTTP/1.1 414"), bytes(fake.sent[:60]))
        self.assertIn(b"Cross-Origin-Opener-Policy: same-origin", fake.sent)
        self.assertIn(b"Cross-Origin-Embedder-Policy: credentialless", fake.sent)

    def test_binding_a_port_that_is_in_use_fails(self):
        with RunningServer(self.tmp) as running:
            with self.assertRaises(OSError):
                serve.make_server("127.0.0.1", running.port, partial(serve.Handler, directory=str(self.tmp)))

    def test_ipv6_loopback(self):
        try:
            running = RunningServer(self.tmp, host="::1")
        except OSError:
            self.skipTest("IPv6 loopback is not available")
        with running:
            conn = http.client.HTTPConnection("::1", running.port, timeout=5)
            conn.request("GET", "/")
            self.assertEqual(conn.getresponse().status, 200)
            conn.close()


@unittest.skipUnless(shutil.which("openssl"), "openssl is needed to create a test certificate")
class TlsTest(TempDirCase):
    def setUp(self):
        super().setUp()
        (self.tmp / "index.html").write_text("secure")
        self.cert, self.key = str(self.tmp / "cert.pem"), str(self.tmp / "key.pem")
        subprocess.run(
            ["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-keyout", self.key, "-out", self.cert,
             "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"],
            check=True, capture_output=True,
        )
        self.context = ssl.create_default_context(cafile=self.cert)

    def fetch(self, port: int) -> bytes:
        conn = http.client.HTTPSConnection("127.0.0.1", port, timeout=5, context=self.context)
        conn.request("GET", "/")
        body = conn.getresponse().read()
        conn.close()
        return body

    def test_https_serves_the_page(self):
        with RunningServer(self.tmp, cert=(self.cert, self.key)) as running:
            self.assertEqual(self.fetch(running.port), b"secure")

    def test_a_silent_client_does_not_block_other_connections(self):
        with RunningServer(self.tmp, cert=(self.cert, self.key)) as running:
            stalled = socket.create_connection(("127.0.0.1", running.port))  # connects, never starts the handshake
            self.addCleanup(stalled.close)
            started = time.monotonic()
            self.assertEqual(self.fetch(running.port), b"secure")
            self.assertLess(time.monotonic() - started, 3)

    def test_plain_http_probe_does_not_break_the_server(self):
        with RunningServer(self.tmp, cert=(self.cert, self.key)) as running:
            probe = socket.create_connection(("127.0.0.1", running.port))
            probe.sendall(b"GET / HTTP/1.0\r\n\r\n")
            probe.close()
            self.assertEqual(self.fetch(running.port), b"secure")

    def logged(self, stderr) -> str:
        return "".join(call.args[0] for call in stderr.write.call_args_list)

    def test_failed_handshakes_are_logged_in_verbose_mode_with_a_hint(self):
        self.addCleanup(setattr, serve.Handler, "verbose", serve.Handler.verbose)
        serve.Handler.verbose = True
        with RunningServer(self.tmp, cert=(self.cert, self.key)) as running, mock.patch("sys.stderr") as stderr:
            probe = socket.create_connection(("127.0.0.1", running.port))
            probe.sendall(b"GET / HTTP/1.0\r\n\r\n")  # plain http:// to an https:// port
            deadline = time.monotonic() + 5
            while "TLS handshake" not in self.logged(stderr) and time.monotonic() < deadline:
                time.sleep(0.05)
            probe.close()
        text = self.logged(stderr)
        self.assertIn("TLS handshake with 127.0.0.1 failed", text)
        self.assertIn("plain http://", text)

    def test_failed_handshakes_are_silent_by_default(self):
        self.addCleanup(setattr, serve.Handler, "verbose", serve.Handler.verbose)
        serve.Handler.verbose = False
        with RunningServer(self.tmp, cert=(self.cert, self.key)) as running, mock.patch("sys.stderr") as stderr:
            probe = socket.create_connection(("127.0.0.1", running.port))
            probe.sendall(b"GET / HTTP/1.0\r\n\r\n")
            probe.close()
            self.assertEqual(self.fetch(running.port), b"secure")  # the failed handshake was handled by now
        self.assertNotIn("TLS handshake", self.logged(stderr))

    def test_hint_for_an_untrusted_certificate(self):
        error = ssl.SSLError("[SSL: TLSV1_ALERT_UNKNOWN_CA] tlsv1 alert unknown ca")
        self.assertIn("does not trust this certificate", serve.tls_failure_hint(error))


if __name__ == "__main__":
    unittest.main()
