# LogosCalc

A computational notebook for symbolic mathematics that runs in the browser. Python and SymPy are executed locally through WebAssembly (Pyodide), so no calculation server is needed.

**[Live demo](https://logosengine.tosihihiroiguchigithub.workers.dev/)**

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Python](https://img.shields.io/badge/python-3.13-yellow.svg)
![React](https://img.shields.io/badge/react-19-cyan.svg)
![WebAssembly](https://img.shields.io/badge/WASM-Pyodide-orange.svg)

---

## Overview

### Local execution
Your code is executed in your own browser and is not sent to a server. An internet connection is still needed to download the application, the code editor and the Python runtime (the latter two from the jsDelivr CDN).

### No Python setup
There is no Python environment to create and no package to install. SymPy and Matplotlib are loaded in the browser through Pyodide.

### User interface
The interface is built with React 19 and Tailwind CSS 4. The sidebar provides:
- **File explorer**: Manage multiple notebooks.
- **Variable inspector**: View, define and delete variables.
- **Documentation search**: Search the documentation of the available functions.
- **Symbols and examples**: Insert common symbols, functions and sample code.

## Features

- **Symbolic mathematics**: Solve equations, differentiate, integrate and manipulate algebraic expressions with SymPy.
- **Plotting**: Create plots with SymPy's plotting functions or Matplotlib.
- **Notebook interface**: Cell-based editing with code completion.
- **Automatic saving**: Notebooks are saved in the browser's storage.

## Usage Examples

### 1. Calculus
Use `diff` for derivatives and `integrate` for integrals.

```python
# Derivative of a composite function
diff(sin(x**2) * exp(x), x)
# Output: 2*x*exp(x)*cos(x**2) + exp(x)*sin(x**2)

# Definite integral
integrate(exp(-x**2), (x, -oo, oo))
# Output: sqrt(pi)
```

### 2. Linear Algebra
Work with matrices.

```python
# Eigenvalues of a matrix
M = Matrix([[1, 2], [2, 1]])
M.eigenvals()
# Output: {3: 1, -1: 1}  (eigenvalue: multiplicity)
```

### 3. Differential Equations
Solve ordinary differential equations (ODEs).

```python
# Solve f''(x) + 9f(x) = 0
f = symbols('f', cls=Function)
dsolve(f(x).diff(x, x) + 9*f(x), f(x))
# Output: Eq(f(x), C1*sin(3*x) + C2*cos(3*x))
```

### 4. Simplification
Simplify trigonometric or algebraic expressions.

```python
expr = sin(x)**2 + cos(x)**2
simplify(expr)
# Output: 1
```

### 5. Reusing Results
Use an earlier result in a new calculation.

```python
roots = solve(x**2 - 5*x + 6, x)   # assign it to a variable
sum(roots)
# Output: 5
```

| Reference | Meaning |
|---|---|
| `Out[n]` or `_n` | The result labelled `Out [n]:` |
| `_` | The most recent result |

- Click an `Out [n]:` label to copy `Out[n]` to the clipboard.
- The result toolbar has **Use in new cell** (adds a cell that starts with `Out[n]`) and **Copy reference**. The **fx** menu applies `expand`, `factor`, `simplify` or `N` to the result and runs it right away.
- Running a cell again gives it a new `n`; cells that refer to the old `Out[n]` keep the old value. Prefer a variable for values you change and reuse.
- After a page reload the engine starts empty: run the cells again (e.g. **Run All**) before using their results or variables. A greyed-out `Out [n]:` label marks a result restored from storage that cannot be referenced yet. The first run of such a cell keeps its number, so cells that use `Out[n]` work again.

## Local Development Setup

To run LogosCalc from source or to contribute:

### Prerequisites
- **Node.js**: 20.19+ or 22.12+
- **npm**

### Quick Start
1.  **Clone**:
    ```bash
    git clone https://github.com/ToshihiroIguchi/LogosEngine.git
    cd LogosEngine
    ```
2.  **Install**:
    ```bash
    npm install
    ```
3.  **Run**:
    ```bash
    npm run dev
    ```
    Access at `http://localhost:5173`.

## Run with Python Only (No Node.js)

`serve.py` starts a local web server using only the Python standard library. Neither `pip install` nor Node.js is required.

### Requirements
- **Python 3.10+**
- **Internet access**: `serve.py` downloads the site files on the first run, and the browser fetches the code editor and the Pyodide runtime from the jsDelivr CDN.

### Quick Start
```bash
git clone https://github.com/ToshihiroIguchi/LogosEngine.git
cd LogosEngine
python serve.py --open
```
Then open `http://localhost:8300` (the `--open` flag does this for you). Stop the server with `Ctrl+C`.

On the first run, `serve.py` downloads the published site into `.site-cache/` (about 70 files, a few MB). Later runs reuse that copy.

### Where the files are served from
`serve.py` picks the first match:

| Priority | Source | When it is used |
|---|---|---|
| 1 | `--dir PATH` | You pass a directory that contains `index.html` |
| 2 | `dist/` | You built the project yourself with `npm run build`. A warning is printed if the sources are newer than the build |
| 3 | `.site-cache/` | Downloaded automatically from the published site and checked against a SHA-256 manifest on every start |

### Options
| Option | Default | Description |
|---|---|---|
| `--port N` | `8300` | Port to listen on |
| `--lan` | off | Allow access from other devices on your network (same as `--host 0.0.0.0`) |
| `--host ADDR` | `127.0.0.1` | Bind to a specific address (cannot be combined with `--lan`) |
| `--cert FILE` / `--key FILE` | – | Serve over HTTPS with this PEM certificate and private key (both are required together) |
| `--open` | off | Open the page in your default browser |
| `--update` | off | Re-download the published site (refreshes `.site-cache/`) before serving |
| `--dir PATH` | – | Serve a specific directory instead (cannot be combined with `--update`) |
| `--verbose` | off | Log every request (by default only failed requests are logged) |

Examples:
```bash
python serve.py --port 9000          # use another port
python serve.py --update             # get the latest version
python serve.py --dir ./dist         # serve your own build
python serve.py --lan                # share on your LAN (plain HTTP)
python serve.py --lan --port 9000    # share on your LAN on another port
python serve.py --lan --cert cert.pem --key key.pem   # share on your LAN over HTTPS
```

See [Sharing on your LAN](#sharing-on-your-lan) for details.

### Sharing on your LAN
Use `--lan` to let phones, tablets, and other PCs on the same network open your server.

```bash
python serve.py --lan
```
The server prints every address it can be reached at, for example:
```
Serving LogosCalc at http://localhost:8300/
  From other devices on the network: http://192.168.1.20:8300/
```
Open the printed `http://<ip>:8300/` address on the other device.

**Plain HTTP vs. HTTPS.** Browsers treat only `localhost` and HTTPS pages as a *secure context*. Some features depend on it:

| Feature | `localhost` | LAN over `http://` | LAN over `https://` |
|---|---|---|---|
| Notebook, SymPy, plots, saving | Yes | Yes | Yes |
| Stop a running cell **keeping your variables** | Yes | No (the engine restarts and variables are lost) | Yes |
| Copy buttons (clipboard) | Yes | No (blocked by the browser) | Yes |

In short, plain HTTP on the LAN works for normal use. If you need to interrupt long computations without losing state, use HTTPS.

**Serving over HTTPS.** Python cannot create certificates by itself, so generate one and pass it with `--cert` and `--key`.

*Option A: [mkcert](https://github.com/FiloSottile/mkcert) (recommended: browsers trust it without warnings on this PC)*
```bash
mkcert -install
mkcert -cert-file cert.pem -key-file key.pem 192.168.1.20 localhost
python serve.py --lan --cert cert.pem --key key.pem
```
Other devices must also trust mkcert's root CA (`mkcert -CAROOT` shows where it is), otherwise they show a certificate warning.

*Option B: self-signed certificate with OpenSSL (browsers show a warning you must accept)*
```bash
openssl req -x509 -newkey rsa:2048 -nodes -days 365 -keyout key.pem -out cert.pem   -subj "/CN=logos-calc" -addext "subjectAltName=DNS:localhost,IP:192.168.1.20"
python serve.py --lan --cert cert.pem --key key.pem
```
Replace `192.168.1.20` with your own address (the one `serve.py` prints). Then open `https://192.168.1.20:8300/` and accept the warning once. Do not commit `key.pem`.

**Firewall.** The first time Python listens on a network address, Windows asks whether to allow it. Allow access on **private networks**. On macOS and Linux, make sure the port (default `8300`) is not blocked by the firewall. If another device cannot connect, check that both are on the same network and that the printed IP address is the one of the correct network adapter.

**Security.** The server has no login and serves static files only, so anyone who can reach the port can open the app. Only use `--lan` on networks you trust, never expose the port to the internet, and stop the server (`Ctrl+C`) when you are done. Notebooks live in each visitor's own browser storage; they are never uploaded to or shared through your server, and each device sees its own notebooks. Calculations run in each visitor's browser, so every device needs internet access to the jsDelivr CDN (code editor and Pyodide runtime) unless those files are cached.

### Notes
- **Interrupt support (SharedArrayBuffer):** the server sends `Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy` headers so that running code can be stopped without losing variables. Browsers only honor these on `localhost` or HTTPS (see the table above).
- **Integrity of the downloaded copy:** while downloading, `serve.py` records the SHA-256 of every file in `.site-cache/.site-manifest.json`. On each start it refuses to serve the copy if a listed file was modified or removed, and tells you to run `--update`. Extra files (for example ones you added yourself) are served but reported with a warning; OS metadata such as `.DS_Store` is ignored. This catches accidental damage only: the manifest lives in the same folder, so anyone who can edit the files can edit it too, and files may change after the start-up check. It also cannot prove that the published site itself was trustworthy at download time. For a fully trusted setup, build from source (`npm run build`) and serve `dist/`.
- **Stale builds:** `dist/` takes priority over the downloaded copy. `npm run build` stores a fingerprint of the sources in `dist/build-info.json`; if the sources differ from it when you start `serve.py`, a warning reminds you to rebuild (the fingerprint covers `src/`, `public/`, `index.html`, `package.json`, `package-lock.json`, `vite.config.ts`, the `tsconfig*.json` files and `.env*` files; tests, caches, other dotfiles, symbolic links and Windows junctions are ignored; text files are hashed with LF line endings, so checkouts with different line-ending settings agree; merely touching files does not trigger the warning; an unreadable source file just skips the check). Builds without a fingerprint fall back to comparing modification times. The recipe is implemented twice, in `scripts/sourceFingerprint.mjs` (used by `vite.config.ts`) and in `serve.py`; the tests run both on the same trees and fail if they ever disagree (this needs Node.js and is skipped without it). Without `dist/`, you always get the published version, not your local source changes.
- **HTTPS problems:** if a device cannot connect over HTTPS, start with `--verbose`; failed TLS handshakes are then logged with the client address and a hint (for example that the client does not trust the certificate).
- **Unreachable files:** a path-like string in the site that the host answers with a client error (400, 403, 404, ...) is treated as "no such file" during the download; timeouts, rate limits (429) and server errors are retried.
- **Safari / iOS:** WebKit does not support `Cross-Origin-Embedder-Policy: credentialless`, so for those browsers the server sends `require-corp` instead. This path is covered by unit tests only; it has not been tried in a real Safari.
- **IPv6:** `--host ::1` or `--host ::` works; `::` also accepts IPv4 clients.
- **Tests:** `python -m unittest discover -s tests` (or `npm run test:serve`) tests the server, download and integrity logic. The HTTPS tests need `openssl` and are skipped without it.
- **Offline use:** after the first successful load, calculations need no server round-trips, but the browser still needs the code editor and Pyodide files from the CDN unless they are cached.
- **Port already in use:** pass another port with `--port`.
- **Download failed:** check your connection and proxy settings, or build locally with `npm install && npm run build` and rerun `python serve.py`.
- **Reset:** delete the `.site-cache/` folder to force a fresh download.

## Technology Stack

- **Core**: TypeScript, WebAssembly (WASM)
- **Frontend**: React 19, Vite, Tailwind CSS 4
- **Python runtime**: Pyodide (CPython 3.13 compiled to WebAssembly)
- **Math Engine**: SymPy (Python)
- **Rendering**: KaTeX (math), Matplotlib (plots)

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Disclaimer

This software is provided "as is", without warranty of any kind. Use it at your own risk. For critical applications, have the results verified by a qualified expert.
