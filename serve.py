#!/usr/bin/env python3
"""Serve Logos Engine with nothing but the Python standard library (no Node.js needed).

Where the files come from, in order of preference:
  1. --dir PATH            an explicit directory containing index.html
  2. ./dist                a local build (``npm run build``); a warning is printed if the sources are newer
  3. ./.site-cache         a copy of the published site, downloaded automatically on first run and
                           verified against a SHA-256 manifest on every start

Usage:
    python serve.py                  # http://127.0.0.1:8300
    python serve.py --open           # also open the browser
    python serve.py --port 9000
    python serve.py --lan            # reachable from other machines on the LAN (same as --host 0.0.0.0)
    python serve.py --lan --cert cert.pem --key key.pem   # LAN over HTTPS (full features)
    python serve.py --update         # re-download the published site, then serve
    python serve.py --verbose        # log every request, not only failures
"""

import argparse
import concurrent.futures
import datetime
import hashlib
import http.client
import http.server
import json
import os
import posixpath
import re
import shutil
import socket
import socketserver
import ssl
import stat
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from functools import partial
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LOCAL_BUILD = ROOT / "dist"
SITE_CACHE = ROOT / ".site-cache"
SITE_URL = "https://toshihiroiguchi.github.io/LogosEngine/"
DEFAULT_PORT = 8300

MANIFEST_NAME = ".site-manifest.json"
EXTRA_FILES = ("coi-serviceworker.js", "logo.png", "vite.svg", "_headers")  # in public/, never referenced by name
FETCH_WORKERS = 8
FETCH_RETRIES = 2
RETRYABLE_CLIENT_ERRORS = (408, 429)  # timeouts and rate limits are worth another try
MAX_SITE_FILES = 2000  # safety cap so a bad crawl cannot run away
HANDSHAKE_TIMEOUT = 10  # seconds a TLS client may take to finish the handshake
CONNECTION_TIMEOUT = 60  # seconds a connection may stay silent

# Names the bundle refers to by relative path, e.g. "assets/foo-3fa9.js" or "./bar.wasm"
ASSET_REF = re.compile(r"""["'(=\s]((?:\./|\.\./|/)?(?:[\w@.\-]+/)*[\w@.\-]+\.(?:js|mjs|css|wasm|woff2?|ttf|png|svg|json|ico|py|txt))["')\s?#]""")
TEXT_SUFFIXES = (".html", ".js", ".mjs", ".css")

DOWNLOAD_ERRORS = (urllib.error.URLError, OSError, RuntimeError, http.client.HTTPException)


def download_failure_hint(error: BaseException) -> str:
    """What to try after a failed download, depending on whether the network or the local disk failed."""
    if isinstance(error, (urllib.error.URLError, http.client.HTTPException, ConnectionError, TimeoutError)):
        return "Check your internet connection and try again."
    if isinstance(error, RuntimeError):
        return "The published site looks unusual; try again later."
    return "If another serve.py is running from this folder, stop it and try again."


def embedder_policy(user_agent: str) -> str:
    """Pick the Cross-Origin-Embedder-Policy value the requesting browser understands.

    ``credentialless`` lets the page keep using CDN resources, but WebKit (Safari and every
    iOS browser) does not support it and needs ``require-corp`` instead.
    """
    webkit = "AppleWebKit" in user_agent and not re.search(r"Chrom(e|ium)/|Edg/", user_agent)
    return "require-corp" if webkit else "credentialless"


def tls_failure_hint(error: Exception) -> str:
    """A pointer for the most common reasons a client aborts the handshake."""
    text = str(error).lower()
    if "unknown ca" in text or "certificate unknown" in text or "bad certificate" in text:
        return " (the client does not trust this certificate: use mkcert, or accept the warning on the device)"
    if "http request" in text or "wrong version number" in text:
        return " (the client used plain http:// on an https:// port)"
    if isinstance(error, TimeoutError) or "timed out" in text:
        return " (the client connected but did not start the handshake)"
    return ""


class Handler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # keep-alive: the app loads dozens of files
    timeout = CONNECTION_TIMEOUT
    verbose = False
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        # Windows registries sometimes map these to text/plain, which browsers refuse to run
        ".js": "application/javascript",
        ".mjs": "application/javascript",
        ".wasm": "application/wasm",
        ".svg": "image/svg+xml",
    }

    def end_headers(self):
        # Cross-origin isolation enables SharedArrayBuffer (stopping running code without
        # losing variables). Browsers honor it on localhost and HTTPS only.
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        # Errors for malformed requests are sent before the base class has parsed any headers
        headers = getattr(self, "headers", None)
        self.send_header("Cross-Origin-Embedder-Policy", embedder_policy(headers.get("User-Agent", "") if headers else ""))
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_error(self, format, *args):
        # Browsers keep idle keep-alive connections open; their timeout is routine, not an error
        if not self.verbose and args and isinstance(args[0], TimeoutError):
            return
        super().log_error(format, *args)

    def log_request(self, code="-", size="-"):
        try:
            failed = int(code) >= 400
        except (TypeError, ValueError):
            failed = True
        if self.verbose or failed:
            super().log_request(code, size)


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    # On Windows SO_REUSEADDR lets a second process bind a port that is already in use,
    # which would hide "port in use" errors. Elsewhere it only skips TIME_WAIT.
    allow_reuse_address = sys.platform != "win32"
    ssl_context: ssl.SSLContext | None = None

    def server_bind(self):
        if self.address_family == socket.AF_INET6:
            try:
                self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)  # also accept IPv4 clients
            except (OSError, AttributeError):
                pass
        # HTTPServer.server_bind would also call socket.getfqdn(), a reverse DNS lookup that can be slow.
        socketserver.TCPServer.server_bind(self)
        self.server_name = self.server_address[0]
        self.server_port = self.server_address[1]

    def finish_request(self, request, client_address):
        # The TLS handshake runs here, on the per-connection thread with a timeout. Doing it
        # in accept() would let one silent client block every other connection.
        if self.ssl_context is None:
            super().finish_request(request, client_address)
            return
        request.settimeout(HANDSHAKE_TIMEOUT)
        try:
            secured = self.ssl_context.wrap_socket(request, server_side=True)
        except (ssl.SSLError, OSError) as error:
            # plain-HTTP probe, untrusted certificate, or a client that never finished
            if Handler.verbose:
                print(f"TLS handshake with {client_address[0]} failed: {error}{tls_failure_hint(error)}", file=sys.stderr)
            return
        try:
            super().finish_request(secured, client_address)
        finally:
            secured.close()

    def handle_error(self, request, client_address):
        # Browsers drop connections all the time (tab closed, reload); that is not an error
        if isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError, ssl.SSLError)):
            return
        super().handle_error(request, client_address)


def make_server(host: str, port: int, handler) -> Server:
    """Create a server whose address family matches ``host`` (IPv4 unless an IPv6 address is asked for)."""
    family = socket.AF_INET
    if ":" in host:
        family = socket.AF_INET6
    elif host not in ("", "0.0.0.0"):
        try:
            infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM, flags=socket.AI_PASSIVE)
        except socket.gaierror as error:
            raise OSError(f"cannot resolve '{host}': {error}") from error
        families = [info[0] for info in infos]
        family = socket.AF_INET if socket.AF_INET in families else families[0]
    server_class = type("BoundServer", (Server,), {"address_family": family})
    return server_class((host, port), handler)


def format_host(host: str) -> str:
    return f"[{host}]" if ":" in host else host


def lan_addresses() -> list[str]:
    """Best-effort list of this machine's LAN IPv4 addresses, the one used for outgoing traffic first."""
    found: list[str] = []

    def add(ip: str) -> None:
        if not ip.startswith(("127.", "169.254.")) and ip not in found:  # skip loopback and link-local
            found.append(ip)

    try:
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        probe.connect(("192.0.2.1", 9))  # TEST-NET address: nothing is sent, it only selects a route
        add(probe.getsockname()[0])
        probe.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            add(info[4][0])
    except OSError:
        pass
    return found


def fetch(url: str) -> bytes | None:
    """Download ``url``; None means the server says it does not exist (any 4xx except 408/429). Transient failures are retried."""
    request = urllib.request.Request(url, headers={"User-Agent": "logos-engine-serve.py"})
    for attempt in range(FETCH_RETRIES + 1):
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            if 400 <= error.code < 500 and error.code not in RETRYABLE_CLIENT_ERRORS:
                return None  # 403, 404, 400, ...: there is no such file
            if attempt == FETCH_RETRIES:
                raise
        except (urllib.error.URLError, OSError, http.client.HTTPException):
            if attempt == FETCH_RETRIES:
                raise
        time.sleep(1 + attempt)
    return None  # unreachable; keeps type checkers happy


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def references(rel: str, body: bytes) -> list[str]:
    """Site-relative paths that a text file (HTML/JS/CSS) refers to."""
    base = posixpath.dirname(rel)
    found = []
    for match in ASSET_REF.finditer(body.decode("utf-8", errors="ignore")):
        ref = match.group(1)
        if ref.startswith("/"):
            continue
        resolved = posixpath.normpath(posixpath.join(base, ref))
        if resolved != ".." and not resolved.startswith("../"):
            found.append(resolved)
    return found


def store(directory: Path, rel: str, body: bytes) -> None:
    destination = (directory / rel).resolve()
    if directory.resolve() not in destination.parents:
        raise RuntimeError(f"refusing to write outside the download directory: {rel}")
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(body)


def download_site(target: Path) -> None:
    """Crawl the published site starting at index.html and store every referenced file.

    The copy replaces ``target`` only after the whole download succeeded, and a SHA-256
    manifest is written next to it so later runs can detect modified files.
    """
    print(f"Downloading Logos Engine from {SITE_URL} ...")
    staging = target.with_name(target.name + ".tmp")
    backup = target.with_name(target.name + ".old")
    shutil.rmtree(staging, ignore_errors=True)
    shutil.rmtree(backup, ignore_errors=True)
    staging.mkdir(parents=True)

    hashes: dict[str, str] = {}
    seen = {"index.html"}
    pending = ["index.html"]
    skipped = 0
    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=FETCH_WORKERS) as pool:
            while pending:
                bodies = list(pool.map(lambda rel: fetch(urllib.parse.urljoin(SITE_URL, rel)), pending))
                following: list[str] = []
                for rel, body in zip(pending, bodies):
                    if body is None:
                        if rel == "index.html":
                            raise RuntimeError("index.html was not found on the published site")
                        skipped += 1  # a string that merely looked like a path
                        continue
                    store(staging, rel, body)
                    hashes[rel] = sha256(body)
                    if rel.endswith(TEXT_SUFFIXES):
                        for ref in references(rel, body):
                            if ref not in seen:
                                seen.add(ref)
                                following.append(ref)
                if len(seen) > MAX_SITE_FILES:
                    raise RuntimeError(f"the site references more than {MAX_SITE_FILES} files; giving up")
                pending = following

            # Files in public/ that nothing references by name; fetch them so the copy is complete
            extras = [extra for extra in EXTRA_FILES if extra not in hashes]
            for extra, body in zip(extras, pool.map(lambda rel: fetch(urllib.parse.urljoin(SITE_URL, rel)), extras)):
                if body is not None:
                    store(staging, extra, body)
                    hashes[extra] = sha256(body)

        manifest = {
            "source": SITE_URL,
            "fetched": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
            "files": dict(sorted(hashes.items())),
        }
        (staging / MANIFEST_NAME).write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    except BaseException:
        shutil.rmtree(staging, ignore_errors=True)
        raise

    # Swap in the new copy; restore the old one if the swap itself fails
    had_previous = target.exists()
    if had_previous:
        target.rename(backup)
    try:
        staging.rename(target)
    except OSError:
        if had_previous:
            backup.rename(target)
        raise
    shutil.rmtree(backup, ignore_errors=True)
    print(f"Saved {len(hashes)} files to {target} ({skipped} path-like strings did not exist and were skipped)")


def read_manifest(directory: Path) -> dict | None:
    try:
        manifest = json.loads((directory / MANIFEST_NAME).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(manifest, dict) or not isinstance(manifest.get("files"), dict):
        return None
    return manifest


OS_METADATA_NAMES = {".ds_store", "thumbs.db", "desktop.ini"}  # files file managers add on their own


def unexpected_files(directory: Path) -> list[str]:
    """Files in a downloaded copy that its manifest does not list (OS metadata such as .DS_Store is ignored)."""
    manifest = read_manifest(directory)
    if manifest is None:
        return []
    known = set(manifest["files"]) | {MANIFEST_NAME}
    extra = []
    for path in directory.rglob("*"):
        if path.is_file() and path.name.lower() not in OS_METADATA_NAMES and not path.name.startswith("._"):
            rel = path.relative_to(directory).as_posix()
            if rel not in known:
                extra.append(rel)
    return sorted(extra)


def verify_site_copy(directory: Path) -> list[str]:
    """Compare a downloaded copy with its manifest; returns a list of problems (empty when intact).

    Only files the manifest lists can be a problem (modified or missing). Extra files are reported
    separately by ``unexpected_files``.
    """
    manifest = read_manifest(directory)
    if manifest is None:
        return ["the integrity manifest is missing or unreadable"]
    files: dict[str, str] = manifest["files"]
    problems = []
    for rel, expected in files.items():
        try:
            actual = sha256((directory / rel).read_bytes())
        except OSError:
            problems.append(f"missing: {rel}")
            continue
        if actual != expected:
            problems.append(f"modified: {rel}")
    return problems


SOURCE_ROOT_FILES = (
    "index.html", "package.json", "package-lock.json", "vite.config.ts",
    "tsconfig.json", "tsconfig.app.json", "tsconfig.node.json",
)
SOURCE_DIRS = ("src", "public")
BUILD_INFO_NAME = "build-info.json"
FINGERPRINT_PROBE_BYTES = 8192  # a file with a NUL byte in this prefix counts as binary
FINGERPRINT_BINARY_MARK = b"\0"


def is_link(path: Path) -> bool:
    """True for symbolic links and, on Windows, directory junctions (Node's fs reports both as links)."""
    try:
        info = os.lstat(path)
    except OSError:
        return False
    if stat.S_ISLNK(info.st_mode):
        return True
    reparse_tags = (
        getattr(stat, "IO_REPARSE_TAG_SYMLINK", 0xA000000C),
        getattr(stat, "IO_REPARSE_TAG_MOUNT_POINT", 0xA0000003),
    )
    return getattr(info, "st_reparse_tag", 0) in reparse_tags


def is_regular_file(path: Path) -> bool:
    return path.is_file() and not is_link(path)


def source_files(root: Path) -> list[str]:
    """Site-relative paths of the files a build is made from.

    Must stay in step with ``sourceFiles`` in scripts/sourceFingerprint.mjs (tests/test_serve.py
    compares the two). Inside src/ and public/ tests,
    caches, dotfiles, symbolic links and junctions are ignored; at the top level ``.env*`` files count too
    because Vite reads them.
    """
    env_files = [path.name for path in root.iterdir() if path.name.startswith(".env")]
    files = [name for name in (*SOURCE_ROOT_FILES, *env_files) if is_regular_file(root / name)]
    for folder in SOURCE_DIRS:
        for current, dirs, names in os.walk(root / folder):
            dirs[:] = [
                d for d in dirs
                if d not in ("tests", "__pycache__") and not d.startswith(".") and not is_link(Path(current) / d)
            ]
            for name in names:
                path = Path(current) / name
                if not name.startswith(".") and ".test." not in name and is_regular_file(path):
                    files.append(path.relative_to(root).as_posix())
    return sorted(files, key=lambda rel: rel.encode("utf-8"))  # by UTF-8 bytes, like the JS side


def read_normalized(path: Path) -> bytes:
    """File content as hashed for the fingerprint: text files get LF line endings, binary files stay as they are."""
    data = path.read_bytes()
    if FINGERPRINT_BINARY_MARK in data[:FINGERPRINT_PROBE_BYTES]:
        return data
    return data.replace(b"\r\n", b"\n")


def source_fingerprint(root: Path) -> str | None:
    """SHA-256 over the build's source files (same recipe as scripts/sourceFingerprint.mjs); None if there are none."""
    files = source_files(root)
    if not files:
        return None
    digest = hashlib.sha256()
    for rel in files:
        digest.update(rel.encode("utf-8") + b"\0" + read_normalized(root / rel) + b"\0")
    return digest.hexdigest()


def newest_source_time(root: Path) -> float | None:
    """Latest modification time among the source files (None if there are none)."""
    times = []
    for rel in source_files(root):
        try:
            times.append((root / rel).stat().st_mtime)
        except OSError:
            pass
    return max(times) if times else None


def warn_if_build_is_stale(build: Path) -> None:
    """Warn when ``build`` was made from different sources than the ones in this checkout.

    Builds made by ``npm run build`` carry a fingerprint of their sources, so touching files
    (git checkout, pull) does not trigger a false alarm. Older builds without one fall back to
    comparing modification times.
    """
    # This is only a courtesy: an unreadable source file must never stop the server from starting
    try:
        current = source_fingerprint(ROOT)
        built = (build / "index.html").stat().st_mtime
    except (OSError, ValueError):  # ValueError: a file name that is not valid Unicode
        return
    if current is None:
        return
    try:
        recorded = json.loads((build / BUILD_INFO_NAME).read_text(encoding="utf-8")).get("sourceHash")
    except (OSError, ValueError, AttributeError):
        recorded = None

    if recorded is not None:
        if recorded != current:
            print(
                f"Warning: the sources changed after {build.name}/ was built.\n"
                "         You are serving the old build. Run 'npm run build' to rebuild it.",
                file=sys.stderr,
            )
        return

    try:
        newest = newest_source_time(ROOT)
    except (OSError, ValueError):
        return
    if newest is not None and newest > built:
        fmt = lambda t: datetime.datetime.fromtimestamp(t).strftime("%Y-%m-%d %H:%M")  # noqa: E731
        print(
            f"Warning: {build.name}/ was built {fmt(built)}, but the sources changed {fmt(newest)}.\n"
            "         You are serving the old build. Run 'npm run build' to rebuild it.",
            file=sys.stderr,
        )


def resolve_directory(args: argparse.Namespace) -> Path:
    if args.dir:
        directory = Path(args.dir).resolve()
        if not (directory / "index.html").is_file():
            sys.exit(f"Error: {directory} does not contain index.html")
        return directory

    if args.update:
        try:
            download_site(SITE_CACHE)
        except DOWNLOAD_ERRORS as error:
            sys.exit(
                f"Error: could not update the site ({error}).\n"
                f"Any existing copy was left untouched. {download_failure_hint(error)}"
            )
        return SITE_CACHE

    if (LOCAL_BUILD / "index.html").is_file():
        warn_if_build_is_stale(LOCAL_BUILD)
        return LOCAL_BUILD

    if not (SITE_CACHE / "index.html").is_file():
        try:
            download_site(SITE_CACHE)
        except DOWNLOAD_ERRORS as error:
            sys.exit(
                f"Error: could not download the site ({error}).\n"
                f"{download_failure_hint(error)} Or build locally with 'npm install && npm run build'."
            )
    else:
        if read_manifest(SITE_CACHE) is None:
            sys.exit(
                f"Error: {SITE_CACHE.name}/ has no integrity manifest (it was probably made by an older serve.py).\n"
                "Run 'python serve.py --update' to download it again."
            )
        problems = verify_site_copy(SITE_CACHE)
        if problems:
            shown = "\n".join(f"  {problem}" for problem in problems[:5])
            more = f"\n  ... and {len(problems) - 5} more" if len(problems) > 5 else ""
            sys.exit(
                f"Error: the copy in {SITE_CACHE.name}/ does not match its manifest:\n{shown}{more}\n"
                "Run 'python serve.py --update' to download it again."
            )
        extra = unexpected_files(SITE_CACHE)
        if extra:
            shown = ", ".join(extra[:5]) + (f" and {len(extra) - 5} more" if len(extra) > 5 else "")
            print(f"Warning: {SITE_CACHE.name}/ contains files that were not downloaded and are not verified: {shown}", file=sys.stderr)
        manifest = read_manifest(SITE_CACHE) or {}
        print(f"Using the copy downloaded at {manifest.get('fetched', 'an unknown time')} (--update refreshes it)")
    return SITE_CACHE


def main() -> None:
    parser = argparse.ArgumentParser(description="Serve Logos Engine using only Python.")
    address = parser.add_mutually_exclusive_group()
    address.add_argument("--host", default="127.0.0.1", help="address to bind (default: 127.0.0.1)")
    address.add_argument("--lan", dest="host", action="store_const", const="0.0.0.0", help="let other devices on the network connect (same as --host 0.0.0.0)")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help=f"port to listen on (default: {DEFAULT_PORT})")
    parser.add_argument("--dir", help="serve this directory instead of ./dist or the downloaded copy")
    parser.add_argument("--update", action="store_true", help="re-download the published site before serving")
    parser.add_argument("--cert", help="TLS certificate (PEM) to serve over HTTPS; requires --key")
    parser.add_argument("--key", help="TLS private key (PEM); requires --cert")
    parser.add_argument("--open", action="store_true", help="open the page in the default browser")
    parser.add_argument("--verbose", action="store_true", help="log every request (default: only failures)")
    args = parser.parse_args()
    if bool(args.cert) != bool(args.key):
        parser.error("--cert and --key must be given together")
    if args.dir and args.update:
        parser.error("--update cannot be combined with --dir (--dir serves your own files as they are)")
    if not 0 <= args.port <= 65535:
        parser.error("--port must be between 0 and 65535")

    directory = resolve_directory(args)
    Handler.verbose = args.verbose
    handler = partial(Handler, directory=str(directory))

    try:
        server = make_server(args.host, args.port, handler)
    except OSError as error:
        sys.exit(f"Error: cannot listen on {args.host}:{args.port} ({error}). Try another --port.")

    scheme = "http"
    if args.cert:
        try:
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.minimum_version = ssl.TLSVersion.TLSv1_2
            context.load_cert_chain(args.cert, args.key)
        except (ssl.SSLError, OSError) as error:
            server.server_close()
            sys.exit(f"Error: cannot load the certificate/key ({error})")
        server.ssl_context = context
        scheme = "https"

    port = server.server_address[1]
    wildcard = args.host in ("0.0.0.0", "", "::")
    loopback = args.host in ("127.0.0.1", "::1")
    shown_host = "localhost" if wildcard or loopback else format_host(args.host)
    url = f"{scheme}://{shown_host}:{port}/"
    print(f"Serving Logos Engine at {url}")
    if wildcard:
        addresses = lan_addresses()
        for ip in addresses:
            print(f"  From other devices on the network: {scheme}://{ip}:{port}/")
        if len(addresses) > 1:
            print("  (several addresses are listed: use the one on the network the other device is connected to)")
        if scheme == "http":
            print("  Note: over plain HTTP from another device, stopping a running cell resets the session.")
            print("        Use --cert/--key for HTTPS to get the full feature set (see README).")
    print(f"Files: {directory}")
    print("Press Ctrl+C to stop.")
    if args.open:
        threading.Timer(0.5, webbrowser.open, args=(url,)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
