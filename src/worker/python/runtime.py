"""LogosEngine runtime: cell execution, error reporting, docs, completions, variables.

Executed inside Pyodide after preprocess.py, in the same global namespace.
The core import list in CORE_SYMPY_IMPORTS is substituted by the worker.
"""
import ast
import base64
import builtins
import html as _html
import inspect
import io
import keyword
import linecache
import re as _re
import sys
import traceback

CORE_SYMPY_IMPORTS = "__CORE_SYMPY_IMPORTS__"

EQUATION_FUNCS = ('solve', 'dsolve', 'nsolve', 'solveset', 'nonlinsolve', 'linsolve')


# ---------------------------------------------------------------------------
# Output collection
# ---------------------------------------------------------------------------

# Characters of printed and displayed text per cell, and of the text of one value. More would
# freeze the page and bloat the saved notebook.
_OUTPUT_LIMIT = 100_000
# A displayed value counts for at least this much, which also limits their number
_DISPLAY_MIN_COST = 100
_TSV_LIMIT = 1_000_000
# Python refuses to print integers above 4300 digits by default; factorial(2000) already has 5736
_INT_DIGITS_LIMIT = 100_000
if hasattr(sys, 'set_int_max_str_digits'):
    sys.set_int_max_str_digits(_INT_DIGITS_LIMIT)


class _Sink(io.TextIOBase):
    """Ordered text sink shared by stdout and stderr.

    Text is collected in chunks and joined once by _join_streams(): appending to
    a string for every write takes quadratic time.

    A sink can outlive its cell, for example in a logging handler. After close_cell()
    it passes writes on to the sink of the cell that is running then.
    """

    def __init__(self, items, stream, budget):
        self._items = items
        self._stream = stream
        self._budget = budget  # [characters left], shared by both streams

    def writable(self):
        return True

    def close_cell(self):
        self._items = None

    def write(self, s):
        if not s:
            return 0
        if self._items is None:
            live = _live_sinks.get(self._stream)
            return live.write(s) if live is not None else len(s)
        room = self._budget[0]
        if room < 0:
            return len(s)  # already truncated
        self._append(self._stream, s[:room])
        if len(s) > room:
            _truncate(self._items, self._budget)
        else:
            self._budget[0] = room - len(s)
        return len(s)

    def _append(self, stream, text):
        if not text:
            return
        items = self._items
        if items and items[-1].get('kind') == 'stream' and items[-1]['stream'] == stream:
            items[-1]['chunks'].append(text)
        else:
            items.append({'kind': 'stream', 'stream': stream, 'chunks': [text]})

    def flush(self):
        pass


def _truncate(items, budget):
    """Notes once that the rest of the cell's output is dropped."""
    budget[0] = -1
    notice = f'\n[Output truncated after {_OUTPUT_LIMIT:,} characters]\n'
    items.append({'kind': 'stream', 'stream': 'stderr', 'chunks': [notice]})


def _join_streams(items):
    for item in items:
        if 'chunks' in item:
            item['text'] = ''.join(item.pop('chunks'))


_current_items = None  # set while a cell is running; used by display()
_current_budget = None  # the running cell's output budget
_live_sinks = {}  # stream name -> sink of the running cell


def display(*objs):
    """Show one or more values in order, like Jupyter's display()."""
    for obj in objs:
        if _current_items is not None and _current_budget[0] <= 0:
            if _current_budget[0] == 0:
                _truncate(_current_items, _current_budget)
            break
        rendered = render_value(obj)
        if rendered is not None and _current_items is not None:
            rendered['kind'] = 'display'
            _current_items.append(rendered)
            cost = max(len(rendered['text']), _DISPLAY_MIN_COST)
            _current_budget[0] = max(_current_budget[0] - cost, 0)
        elif rendered is not None:
            print(rendered['text'])
    return None


def _is_hidden_value(val, depth=0):
    """Values that are side-effect handles, not results (plots, matplotlib artists)."""
    module = getattr(type(val), '__module__', '') or ''
    if module.startswith('matplotlib') or module.startswith('sympy.plotting'):
        return True
    # The depth limit also covers lists that contain themselves
    if depth <= 4 and isinstance(val, (list, tuple)) and val and all(_is_hidden_value(v, depth + 1) for v in val):
        return True
    return False


def _latexable(val, depth=0):
    """True if sympy's latex() renders this value meaningfully."""
    import sympy
    if depth > 4:
        return False
    if isinstance(val, (sympy.Basic, sympy.MatrixBase, int, float, complex)):
        return True
    if isinstance(val, (list, tuple, set, frozenset)):
        return len(val) <= 500 and all(_latexable(v, depth + 1) for v in val)
    if isinstance(val, dict):
        return len(val) <= 500 and all(
            _latexable(k, depth + 1) and _latexable(v, depth + 1) for k, v in val.items()
        )
    return False


def _supports_math_actions(val):
    """True if expand/factor/simplify/N can be applied to this value.

    Scalar expressions and matrices qualify. Lists, dicts and sets (for example
    solution lists) make N() and expand() raise, and equations mean something
    else. Plain integers and floats, bare symbols, infinities, nan and symbolic
    matrices are skipped because every action is a no-op or fails on them.
    """
    import sympy
    if isinstance(val, sympy.MatrixBase):
        return True
    if isinstance(val, sympy.Expr) and not isinstance(val, sympy.MatrixExpr):
        if val.is_Integer or val.is_Float or val.is_Symbol:
            return False
        return val not in (sympy.oo, -sympy.oo, sympy.zoo, sympy.nan)
    return False


def render_value(val):
    """Convert a Python value into {'text', 'latex', 'tsv', 'math_actions'}; None when nothing to show."""
    if val is None or _is_hidden_value(val):
        return None
    try:
        text = repr(val) if isinstance(val, str) else str(val)
    except RecursionError:
        text = f'<{type(val).__name__}: too deeply nested to display>'
    except ValueError as e:
        text = (f'<{type(val).__name__}: too large to display>' if 'integer string conversion' in str(e)
                else object.__repr__(val))
    except Exception:
        text = object.__repr__(val)
    if len(text) > _OUTPUT_LIMIT:
        text = text[:_OUTPUT_LIMIT] + f'... [truncated, {len(text):,} characters in total]'
    latex_res = None
    if _latexable(val):
        try:
            from sympy import latex
            latex_res = latex(val)
        except Exception:
            latex_res = None
        if latex_res is not None and len(latex_res) > _OUTPUT_LIMIT:
            latex_res = None
    try:
        math_actions = _supports_math_actions(val)
    except Exception:
        math_actions = False
    tsv = get_tsv(val)
    if tsv is not None and len(tsv) > _TSV_LIMIT:
        tsv = None
    return {'text': text, 'latex': latex_res, 'tsv': tsv, 'math_actions': math_actions}


def get_tsv(val):
    if val is None:
        return None
    try:
        if hasattr(val, 'rows') and hasattr(val, 'cols'):
            return "\n".join(
                "\t".join(str(val[r, c]) for c in range(val.cols)) for r in range(val.rows)
            )
        if isinstance(val, (list, tuple)) and len(val) > 0 and isinstance(val[0], (list, tuple)):
            return "\n".join("\t".join(str(x) for x in row) for row in val)
        if isinstance(val, (list, tuple)):
            return "\n".join(str(x) for x in val)
    except Exception:
        pass
    return None


# ---------------------------------------------------------------------------
# Context
# ---------------------------------------------------------------------------

class _OutHistory(dict):
    """Out[n] with a useful message: results are not restored after a page reload."""

    def __missing__(self, key):
        raise KeyError(
            f"Out[{key}] is not available in this session. "
            "Run the cell again to recreate its result."
        )


def setup_context(ctx):
    exec("from sympy import " + CORE_SYMPY_IMPORTS, {}, ctx)
    ctx['display'] = display

    # Snapshot system objects BEFORE the default symbols so user redefinitions are visible
    ctx['_system_objects'] = dict(ctx)

    ctx['x'], ctx['y'], ctx['z'], ctx['t'] = ctx['symbols']('x y z t')
    ctx['Out'] = _OutHistory()
    ctx['_'] = None


def load_extended_context(ctx):
    """Add the full SymPy namespace and plotting. Never overwrites user definitions."""
    import warnings
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt

    # sympy's plot() calls plt.show(); on the headless Agg backend that only warns
    warnings.filterwarnings('ignore', message='FigureCanvasAgg is non-interactive')

    system = ctx.setdefault('_system_objects', {})
    # Names set by an earlier scope of this load win: sympy.vector's Point must not replace
    # sympy's geometry Point
    injected = set()

    def inject(scope):
        for k, v in scope.items():
            if k in injected:
                continue
            if k in ctx:
                if k not in system or ctx[k] is not system[k]:
                    # Defined or changed by the user; remembered so that deleting it restores this one
                    system.setdefault(k, v)
                    continue
            ctx[k] = v
            system[k] = v
            injected.add(k)

    for code in ("from sympy import *", "from sympy.vector import *"):
        scope = {}
        try:
            exec(code, {}, scope)
        except ImportError:
            continue
        inject(scope)

    try:
        from sympy.plotting import plot, plot3d, plot_parametric, plot_implicit, plot3d_parametric_surface
        inject({
            'plot': plot, 'plot3d': plot3d, 'plot_parametric': plot_parametric,
            'plot_implicit': plot_implicit, 'plot3d_parametric_surface': plot3d_parametric_surface,
        })
    except ImportError:
        pass

    inject({'plt': plt, 'matplotlib': matplotlib})


# ---------------------------------------------------------------------------
# Static analysis helpers
# ---------------------------------------------------------------------------

_COMPREHENSION_SCOPES = frozenset({'listcomp', 'setcomp', 'dictcomp', 'genexp'})
# Scopes whose reads of unbound names resolve in the cell's namespace
_MODULE_LEVEL_SCOPES = _COMPREHENSION_SCOPES | {'global'}


class CodeAnalyzer(ast.NodeVisitor):
    """Finds names read at module level that are never defined (for the quick-fix button)."""

    def __init__(self, ctx_keys):
        self.ctx_keys = set(ctx_keys) if ctx_keys else set()
        self.scope_stack = ['global']
        self.defined_in_scope = {'global': set()}
        self.candidates = set()
        self.excluded = set()
        self.comprehension_targets = []
        self.reserved = set(keyword.kwlist)
        self.reserved.update(dir(builtins))
        self.reserved.update({'I', 'E', 'N', 'S', 'O', 'pi', 'oo', 'zoo', 'nan', 'true', 'false'})

    def enter_scope(self, scope_name):
        self.scope_stack.append(scope_name)
        self.defined_in_scope.setdefault(scope_name, set())

    def exit_scope(self):
        self.scope_stack.pop()

    def visit_FunctionDef(self, node):
        self.defined_in_scope['global'].add(node.name)
        for decorator in node.decorator_list:
            self._exclude_complex_node(decorator)
        self.enter_scope('function')
        args = node.args
        for arg in args.posonlyargs + args.args + args.kwonlyargs:
            self.defined_in_scope['function'].add(arg.arg)
        for extra in (args.vararg, args.kwarg):
            if extra:
                self.defined_in_scope['function'].add(extra.arg)
        self.generic_visit(node)
        self.exit_scope()

    visit_AsyncFunctionDef = visit_FunctionDef

    def visit_ClassDef(self, node):
        self.defined_in_scope['global'].add(node.name)
        for decorator in node.decorator_list:
            self._exclude_complex_node(decorator)
        for base in node.bases:
            self._exclude_complex_node(base)
        self.enter_scope('class')
        self.generic_visit(node)
        self.exit_scope()

    def visit_Import(self, node):
        for alias in node.names:
            self.defined_in_scope['global'].add((alias.asname or alias.name).split('.')[0])

    def visit_ImportFrom(self, node):
        for alias in node.names:
            self.defined_in_scope['global'].add(alias.asname or alias.name)

    def visit_AnnAssign(self, node):
        self._exclude_complex_node(node.annotation)
        self.generic_visit(node)

    def visit_ExceptHandler(self, node):
        if node.type:
            self._exclude_complex_node(node.type)
        if node.name:
            self.defined_in_scope.setdefault(self.scope_stack[-1], set()).add(node.name)
        self.generic_visit(node)

    def visit_Lambda(self, node):
        self.enter_scope('lambda')
        for arg in node.args.args:
            self.defined_in_scope['lambda'].add(arg.arg)
        self.generic_visit(node)
        self.exit_scope()

    def _comp(self, node, name):
        # Collected up front: the element is visited before the "for" clauses that bind its names
        self.comprehension_targets.append({
            n.id for gen in node.generators for n in ast.walk(gen.target) if isinstance(n, ast.Name)
        })
        self.enter_scope(name)
        self.generic_visit(node)
        self.exit_scope()
        self.comprehension_targets.pop()

    def visit_ListComp(self, node):
        self._comp(node, 'listcomp')

    def visit_SetComp(self, node):
        self._comp(node, 'setcomp')

    def visit_DictComp(self, node):
        self._comp(node, 'dictcomp')

    def visit_GeneratorExp(self, node):
        self._comp(node, 'genexp')

    def visit_NamedExpr(self, node):
        # ":=" inside a comprehension binds in the scope around it
        scope = next(s for s in reversed(self.scope_stack) if s not in _COMPREHENSION_SCOPES)
        self.defined_in_scope.setdefault(scope, set()).add(node.target.id)
        self.visit(node.value)

    def visit_Name(self, node):
        current_scope = self.scope_stack[-1]
        if isinstance(node.ctx, (ast.Store, ast.Del)):
            self.defined_in_scope.setdefault(current_scope, set()).add(node.id)
        elif isinstance(node.ctx, ast.Load) and all(s in _MODULE_LEVEL_SCOPES for s in self.scope_stack):
            if not any(node.id in names for names in self.comprehension_targets):
                self.candidates.add(node.id)

    def visit_Call(self, node):
        self._exclude_complex_node(node.func)
        self.generic_visit(node)

    def visit_Attribute(self, node):
        if isinstance(node.value, ast.Name):
            self.excluded.add(node.value.id)
        self.generic_visit(node)

    def _exclude_complex_node(self, node):
        if isinstance(node, ast.Name):
            self.excluded.add(node.id)
        elif isinstance(node, ast.Attribute):
            self._exclude_complex_node(node.value)

    def analyze(self):
        valid_vars = set()
        for var in self.candidates:
            if var in self.defined_in_scope['global']:
                continue
            if var in self.excluded or var in self.reserved or var in self.ctx_keys:
                continue
            valid_vars.add(var)
        return sorted(valid_vars)


def has_unresolved_names(code, ctx):
    """True if the cell reads names that are not defined yet in ctx or builtins.

    Used to wait for background extensions BEFORE running, instead of re-running
    the cell after a NameError (which would repeat side effects)."""
    try:
        if '^' in code or any(f in code for f in EQUATION_FUNCS):
            code = preprocess_equation_syntax(code)
        tree = ast.parse(code)
    except Exception:
        return False
    assigned = set()
    for n in ast.walk(tree):
        if isinstance(n, ast.Name) and isinstance(n.ctx, (ast.Store, ast.Del)):
            assigned.add(n.id)
        elif isinstance(n, (ast.FunctionDef, ast.ClassDef, ast.AsyncFunctionDef)):
            assigned.add(n.name)
        elif isinstance(n, ast.arguments):
            for a in n.posonlyargs + n.args + n.kwonlyargs:
                assigned.add(a.arg)
            for extra in (n.vararg, n.kwarg):
                if extra:
                    assigned.add(extra.arg)
        elif isinstance(n, (ast.Import, ast.ImportFrom)):
            for al in n.names:
                assigned.add((al.asname or al.name).split('.')[0])
        elif isinstance(n, ast.ExceptHandler) and n.name:
            assigned.add(n.name)
    for node in ast.walk(tree):
        if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Load):
            if node.id not in ctx and node.id not in assigned and not hasattr(builtins, node.id):
                return True
    return False


# ---------------------------------------------------------------------------
# Execution
# ---------------------------------------------------------------------------

_NOISE_MARKERS = ('File "/lib/', '/site-packages/', 'File "<exec>"', 'File "/tokenize.py"')


def format_error(e, code=None, ctx_keys=None, filename=None):
    exc_type, exc_value, exc_traceback = sys.exc_info()
    error_name = exc_type.__name__
    message = str(exc_value)

    line_no = None
    if isinstance(e, SyntaxError) and (e.filename in (filename, None) or filename is None):
        line_no = e.lineno
    else:
        for frame in reversed(traceback.extract_tb(exc_traceback)):
            if filename is None and frame.filename in ('<string>', '<exec>'):
                line_no = frame.lineno
                break
            if frame.filename == filename:
                line_no = frame.lineno
                break

    # Drop the runner's own frames: start at the first frame that belongs to a cell
    tb = exc_traceback
    while tb is not None and not str(tb.tb_frame.f_code.co_filename).startswith('<cell'):
        tb = tb.tb_next
    tb_lines = traceback.format_exception(exc_type, exc_value, tb if tb is not None else None)
    filtered = [ln for ln in tb_lines if not any(m in ln for m in _NOISE_MARKERS)]
    formatted_tb = "".join(filtered)

    missing_vars = []
    if error_name == 'NameError' and code is not None:
        try:
            analyzer = CodeAnalyzer(ctx_keys)
            analyzer.visit(ast.parse(code))
            missing_vars = analyzer.analyze()
        except Exception:
            pass

    return {
        "errorName": error_name,
        "message": message,
        "lineNo": line_no,
        "traceback": formatted_tb,
        "missingVariables": missing_vars,
    }


def _show_original_line(e, code, original_code):
    """Point a SyntaxError at what the user typed, not at the rewritten source.

    The rewrite keeps line numbers but not columns, so on a rewritten line the
    caret position is unknown and is dropped rather than shown in the wrong place.
    """
    new_lines = code.splitlines()
    old_lines = original_code.splitlines()
    i = e.lineno - 1
    if not (0 <= i < len(old_lines)) or i >= len(new_lines) or new_lines[i] == old_lines[i]:
        return
    e.text = old_lines[i] + '\n'
    e.offset = None
    if hasattr(e, 'end_offset'):
        e.end_offset = None


def execute_cell(code, ctx, execution_count=None):
    global _current_items, _current_budget
    if 'plt' in ctx:
        try:
            ctx['plt'].close('all')
        except KeyboardInterrupt as e:
            # Stopped before the cell ran: report it as an interrupted run
            return {"items": [], "result": None, "images": [], "error": format_error(e, filename='<cell>')}
        except Exception:
            pass

    filename = f'<cell-{execution_count}>' if execution_count is not None else '<cell>'
    items = []
    old_out, old_err = sys.stdout, sys.stderr
    budget = [_OUTPUT_LIMIT]
    sinks = {name: _Sink(items, name, budget) for name in ('stdout', 'stderr')}
    sys.stdout, sys.stderr = sinks['stdout'], sinks['stderr']
    _live_sinks.update(sinks)
    _current_items = items
    _current_budget = budget
    error_data = None
    result_val = None

    original_code = code
    # Let tracebacks show the user's own source lines
    linecache.cache[filename] = (len(original_code), None, original_code.splitlines(True), filename)

    try:
        if '^' in code or any(f in code for f in EQUATION_FUNCS):
            try:
                code = preprocess_equation_syntax(code)
            except Exception:
                code = original_code

        tree = ast.parse(code, filename)

        if tree.body:
            last_node = tree.body[-1]
            if isinstance(last_node, ast.Expr):
                if len(tree.body) > 1:
                    exec_mod = ast.Module(body=tree.body[:-1], type_ignores=[])
                    exec(compile(exec_mod, filename, 'exec'), ctx)
                eval_expr = ast.Expression(body=last_node.value)
                result_val = eval(compile(eval_expr, filename, 'eval'), ctx)
            else:
                exec(compile(tree, filename, 'exec'), ctx)

            if result_val is not None:
                ctx['_'] = result_val
                if execution_count is not None:
                    # The user may have rebound Out to something of their own
                    history = ctx.setdefault('Out', _OutHistory())
                    if isinstance(history, _OutHistory):
                        history[execution_count] = result_val
                    ctx[f'_{execution_count}'] = result_val
    except BaseException as e:
        if isinstance(e, SyntaxError) and code != original_code and e.lineno:
            _show_original_line(e, code, original_code)
        error_data = format_error(e, code=code, ctx_keys=list(ctx.keys()), filename=filename)
        result_val = None
    finally:
        sys.stdout, sys.stderr = old_out, old_err
        _current_items = None
        _current_budget = None
        _live_sinks.clear()
        for sink in sinks.values():
            sink.close_cell()
        _join_streams(items)

    # Rendering a large result or saving plots can take long, so Stop may land here as well;
    # it must still come back as an interrupted result with the output captured so far
    result = None
    try:
        result = render_value(result_val)
    except BaseException as e:
        if error_data is None:
            error_data = format_error(e, code=code, ctx_keys=list(ctx.keys()), filename=filename)

    images = []
    if 'plt' in ctx:
        plt_local = ctx['plt']
        try:
            try:
                fignums = plt_local.get_fignums()
            except Exception:
                fignums = []  # "plt" is a name of the user's own
            for fignum in fignums:
                try:
                    plt_local.figure(fignum)
                    buf = io.BytesIO()
                    plt_local.savefig(buf, format='png', bbox_inches='tight')
                    images.append(base64.b64encode(buf.getvalue()).decode('utf-8'))
                except Exception as e:
                    # Report it, and still draw the remaining figures
                    if error_data is None:
                        error_data = format_error(e, filename=filename)
        except KeyboardInterrupt as e:
            if error_data is None:
                error_data = format_error(e, code=code, ctx_keys=list(ctx.keys()), filename=filename)
        finally:
            try:
                plt_local.close('all')
            except KeyboardInterrupt as e:
                if error_data is None:
                    error_data = format_error(e, code=code, ctx_keys=list(ctx.keys()), filename=filename)
            except Exception:
                pass

    return {
        "items": items,
        "result": result,
        "images": images,
        "error": error_data,
    }


def transpile_code(code):
    """Equation / caret syntax -> plain Python with Eq(...), for notebook export."""
    return preprocess_equation_syntax(code, 'eq')


# ---------------------------------------------------------------------------
# Documentation
# ---------------------------------------------------------------------------

# Sphinx-only cross-reference roles that plain docutils does not know, e.g. :func:`~.dsolve`
_SPHINX_ROLE_RE = _re.compile(
    r':(?:py:)?(func|class|meth|obj|mod|attr|exc|data|const|ref|doc|term|any|numref):`([^`\n]+)`'
)
_SPHINX_CODE_ROLES = {'func', 'class', 'meth', 'obj', 'mod', 'attr', 'exc', 'data', 'const', 'any'}


def _replace_sphinx_role(match):
    role, text = match.group(1), match.group(2).strip()
    titled = _re.match(r'^(.*?)\s*<([^<>]+)>$', text)
    if titled and titled.group(1):
        label = titled.group(1)
    else:
        target = titled.group(2) if titled else text
        short = target.startswith('~')
        target = target.lstrip('~').lstrip('.')
        label = target.rsplit('.', 1)[-1] if short else target
        if role == 'ref':
            # Labels like solve_output are not meant to be read
            label = label.replace('_', ' ')
    if role in _SPHINX_CODE_ROLES:
        return '``' + label.replace('`', '') + '``'
    return label.replace('`', '')


def convert_rst_to_html(rst_text):
    if not rst_text:
        return ""
    try:
        import docutils.core
        processed_rst = _SPHINX_ROLE_RE.sub(_replace_sphinx_role, rst_text)
        # Inline $...$ only: leave ``$...$`` literals and $$...$$ (e.g. latex() doctest output) alone
        processed_rst = _re.sub(r'(?<![`$])\$([^\n$`]+)\$(?![`$])', r':math:`\1`', processed_rst)
        # SymPy docs are built with Sphinx's default_role = 'math': `x^2` is math, not a title
        processed_rst = '.. default-role:: math\n\n' + processed_rst
        settings = {
            'output_encoding': 'unicode',
            'initial_header_level': 3,
            'doctitle_xform': False,
            'report_level': 5,
            'halt_level': 5,
            'math_output': 'MathML',
            'file_insertion_enabled': False,
            'raw_enabled': False,
        }
        parts = docutils.core.publish_parts(
            source=processed_rst, writer_name='html5', settings_overrides=settings
        )
        return parts['html_body']
    except ImportError:
        return "<pre>" + _html.escape(rst_text) + "</pre>"
    except Exception:
        return "<pre>" + _html.escape(rst_text) + "</pre>"


def _doc_entry(name, obj, with_html):
    try:
        sig = str(inspect.signature(obj)) if callable(obj) else ""
    except Exception:
        sig = ""
    doc = inspect.getdoc(obj)
    module = inspect.getmodule(obj)
    return {
        "name": name,
        "signature": sig,
        "docstring": doc or "No documentation found.",
        "htmlContent": convert_rst_to_html(doc) if (with_html and doc) else None,
        "module": module.__name__ if module else None,
    }


def _get_help(name, ctx):
    if name not in ctx:
        return None
    return _doc_entry(name, ctx[name], True)


_COMMON_WORDS = set("the a an and or of to in is it that this for with as by on at from".split())
_search_state = {"analyzed": False, "stop_words": set(_COMMON_WORDS)}


def _analyze_frequencies():
    if _search_state["analyzed"]:
        return
    try:
        import collections
        import random
        import string
        import sympy
        candidates = []
        for name in dir(sympy):
            if not name.startswith('_'):
                try:
                    candidates.append(getattr(sympy, name))
                except Exception:
                    pass
        with_doc = [c for c in candidates if isinstance(getattr(c, '__doc__', None), str)]
        rng = random.Random(0)
        sample = rng.sample(with_doc, 100) if len(with_doc) > 100 else with_doc
        counts = collections.Counter()
        for obj in sample:
            for w in set(obj.__doc__.lower().split()):
                w_clean = w.strip(string.punctuation)
                if len(w_clean) > 2:
                    counts[w_clean] += 1
        threshold = len(sample) * 0.2
        _search_state["stop_words"].update({w for w, c in counts.items() if c > threshold})
        _search_state["analyzed"] = True
    except Exception:
        pass


def _search_docs(query, ctx):
    _analyze_frequencies()
    query = (query or '').strip()
    if not query:
        return {"symbols": [], "mentions": []}
    query_lower = query.lower()
    skip_mentions = query_lower in _search_state["stop_words"] or len(query) < 3
    targets = {n: o for n, o in ctx.items() if not n.startswith('_')}

    matches = [n for n in targets if query_lower in n.lower()]

    def sort_key(n):
        low = n.lower()
        return (low != query_lower, not low.startswith(query_lower), len(n), n)

    matches.sort(key=sort_key)
    symbols = []
    for n in matches[:20]:
        try:
            symbols.append(_doc_entry(n, targets[n], False))
        except Exception:
            pass

    mentions = []
    if not skip_mentions:
        for n in sorted(targets):
            if len(mentions) >= 30:
                break
            if query_lower in n.lower():
                continue
            try:
                doc = inspect.getdoc(targets[n])
                if not doc:
                    continue
                idx = doc.lower().find(query_lower)
                if idx == -1:
                    continue
                start = max(0, idx - 40)
                end = min(len(doc), idx + 40 + len(query))
                entry = _doc_entry(n, targets[n], False)
                entry["snippet"] = "..." + doc[start:end].replace('\n', ' ') + "..."
                mentions.append(entry)
            except Exception:
                pass
    return {"symbols": symbols, "mentions": mentions}


# ---------------------------------------------------------------------------
# Completions and variables
# ---------------------------------------------------------------------------

_COMPLETION_LIMIT = 200
# Objects such as Matrix have ~350 attributes; all are sent so the editor can filter them
_ATTRIBUTE_LIMIT = 1000
_SIGNATURE_LIMIT = 40
_IDENTIFIER_RE = _re.compile(r'[A-Za-z_]\w*\Z')
# Callable objects that are used as namespaces (S.Half), so a call should not be suggested
_NAMESPACE_CALLABLES = {'SingletonRegistry'}
_METHOD_TYPES = (staticmethod, classmethod)
_CHEAP_DESCRIPTORS = ('member_descriptor', 'getset_descriptor')


def _wants_call(obj):
    """Whether accepting the completion should insert a call: name(|)."""
    if inspect.ismodule(obj) or not callable(obj):
        return False
    return type(obj).__name__ not in _NAMESPACE_CALLABLES


def _describe(name, obj, with_signature):
    kind = 'Variable'
    if inspect.ismodule(obj):
        kind = 'Module'
    elif callable(obj):
        kind = 'Class' if inspect.isclass(obj) else 'Function'
    detail = ''
    if kind == 'Function' and with_signature:
        try:
            detail = str(inspect.signature(obj))
        except Exception:
            pass
    elif kind == 'Variable':
        detail = type(obj).__name__
    is_dunder = name.startswith('__') and name.endswith('__')
    return {'label': name, 'kind': kind, 'detail': detail, 'call': not is_dunder and _wants_call(obj)}


def _resolve_static(obj, name):
    """Looks up an attribute without running property code, so completion can never be slow.

    Raises LookupError for a computed attribute (property and the like), which is not followed.
    """
    try:
        value = inspect.getattr_static(obj, name)
    except AttributeError:
        # Dynamic attributes (__getattr__), e.g. lazily loaded submodules
        if inspect.ismodule(obj):
            return getattr(obj, name)
        raise LookupError(name)
    if _is_computed(value):
        raise LookupError(name)
    if isinstance(value, _METHOD_TYPES) or inspect.isroutine(value) or type(value).__name__ in _CHEAP_DESCRIPTORS:
        # Binding a method or reading a slot runs no user code
        return value if inspect.isfunction(value) else getattr(obj, name)
    if inspect.isclass(value) or inspect.ismodule(value) or not hasattr(type(value), '__get__'):
        return value
    # Any other descriptor may run arbitrary code
    raise LookupError(name)


def _is_computed(value):
    """property and cached_property: reading them may be expensive (e.g. Matrix.is_positive_definite)."""
    return isinstance(value, property) or type(value).__name__ == 'cached_property'


def _describe_attribute(owner, name, with_signature):
    """Completion entry for owner.name, classified without evaluating properties."""
    try:
        raw = inspect.getattr_static(owner, name)
    except AttributeError:
        raw = None
    if raw is not None and _is_computed(raw):
        return {'label': name, 'kind': 'Property', 'detail': 'property', 'call': False}
    try:
        value = _resolve_static(owner, name)
    except Exception:
        return {'label': name, 'kind': 'Property', 'detail': '', 'call': False}
    entry = _describe(name, value, with_signature)
    # Methods looked up on an instance are shown as bound: drop "self"
    if entry['detail'].startswith('(self') and not inspect.isclass(owner):
        entry['detail'] = '(' + entry['detail'][5:].lstrip(', ')
    return entry


def _get_attribute_completions(path, prefix, ctx):
    head, *rest = path
    if head in ctx:
        obj = ctx[head]
    elif hasattr(builtins, head):
        obj = getattr(builtins, head)
    else:
        return []
    for part in rest:
        obj = _resolve_static(obj, part)
    show_private = prefix.startswith('_')
    names = sorted(
        n for n in dir(obj)
        if n.startswith(prefix) and (show_private or not n.startswith('_'))
    )[:_ATTRIBUTE_LIMIT]
    completions = []
    for name in names:
        try:
            completions.append(_describe_attribute(obj, name, len(completions) < _SIGNATURE_LIMIT))
        except Exception:
            pass
    return completions


def _get_completions(text, ctx):
    """Completions for a name ("sol") or an attribute chain ("M.de", "np.linalg.").

    Only names are looked up, nothing is called, so a completion never runs user code.
    """
    *path, prefix = text.split('.')
    if prefix and not _IDENTIFIER_RE.match(prefix):
        return []
    if path:
        if not all(_IDENTIFIER_RE.match(p) for p in path):
            return []
        try:
            return _get_attribute_completions(path, prefix, ctx)
        except Exception:
            return []
    if not prefix:
        return []
    names = sorted(
        n for n in (set(dir(builtins)) | set(ctx.keys()))
        if not n.startswith('_') and n.startswith(prefix)
    )[:_COMPLETION_LIMIT]
    completions = []
    for name in names:
        try:
            obj = ctx[name] if name in ctx else getattr(builtins, name, None)
            if obj is None:
                continue
            completions.append(_describe(name, obj, len(completions) < _SIGNATURE_LIMIT))
        except Exception:
            pass
    return completions


_ASSUMPTION_KEYS = ['positive', 'negative', 'nonnegative', 'nonpositive', 'real', 'integer',
                    'complex', 'nonzero', 'even', 'odd', 'prime']
_HIDDEN_NAMES = {'In', 'Out', 'exit', 'quit', 'get_ipython', 'open', 'help', 'license',
                 'copyright', 'credits', 'display'}


def _range_summary(name, derived):
    if derived.get('integer') and derived.get('positive'):
        return f"{name} ∈ ℤ, {name} > 0"
    if derived.get('integer') and derived.get('negative'):
        return f"{name} ∈ ℤ, {name} < 0"
    if derived.get('positive'):
        return f"{name} > 0"
    if derived.get('nonnegative'):
        return f"{name} ≥ 0"
    if derived.get('negative'):
        return f"{name} < 0"
    if derived.get('nonpositive'):
        return f"{name} ≤ 0"
    if derived.get('integer'):
        return f"{name} ∈ ℤ"
    if derived.get('real'):
        return f"{name} ∈ ℝ"
    if derived.get('nonzero'):
        return f"{name} ≠ 0"
    return None


def _get_variables(ctx):
    variables = []
    system_objects = ctx.get('_system_objects', {})

    for name, val in list(ctx.items()):
        if name.startswith('_') or name in _HIDDEN_NAMES:
            continue
        # Hidden only while the object is still the original system object
        if name in system_objects and val is system_objects[name]:
            continue
        # Only the builtin object itself; a user variable may well be called sum, max or id
        if val is getattr(builtins, name, None):
            continue
        if inspect.ismodule(val) or inspect.isclass(val) or inspect.isfunction(val):
            continue

        try:
            s_val = str(val)
            if len(s_val) > 200:
                s_val = s_val[:200] + '...'
        except Exception:
            s_val = "<unprintable>"

        assumptions = None
        range_summary = None
        if getattr(val, 'is_Symbol', False):
            # Only what the user asked for; derived facts (extended_real, ...) are noise
            explicit = getattr(val, '_assumptions_orig', None)
            if explicit is None:
                explicit = getattr(val, 'assumptions0', {})
            assumptions = {k: explicit[k] for k in _ASSUMPTION_KEYS if explicit.get(k) in (True, False)}
            derived = getattr(val, 'assumptions0', {})
            range_summary = _range_summary(name, derived)

        variables.append({
            "name": name,
            "type": type(val).__name__,
            "value": s_val,
            "assumptions": assumptions,
            "rangeSummary": range_summary,
        })
    return variables


def _define_variable(ctx, name, assumptions):
    names = [n.strip() for n in str(name).replace(',', ' ').split() if n.strip()]
    if not names:
        raise ValueError("Variable name cannot be empty")
    for n in names:
        if not n.isidentifier():
            raise ValueError(f"Invalid variable name: '{n}'")
        if keyword.iskeyword(n):
            raise ValueError(f"'{n}' is a reserved Python keyword")

    kwargs = {}
    if assumptions:
        try:
            items = dict(assumptions).items()
        except Exception:
            items = []
        for k, v in items:
            if v is True or v is False:
                kwargs[str(k)] = v

    symbols_fn = ctx.get('symbols')
    if not symbols_fn:
        from sympy import symbols
        symbols_fn = symbols

    syms = symbols_fn(' '.join(names), **kwargs)
    if len(names) == 1:
        ctx[names[0]] = syms
    else:
        for n, s in zip(names, syms):
            ctx[n] = s
    return True


def _try_define_variable(ctx, name, assumptions):
    """_define_variable for the UI: returns a one-line error message instead of raising."""
    from sympy.core.facts import InconsistentAssumptions
    try:
        _define_variable(ctx, name, assumptions)
    except InconsistentAssumptions:
        return 'These assumptions contradict each other. Remove one of them and try again.'
    except Exception as e:
        return str(e) or type(e).__name__
    return None


def _delete_variable(ctx, name):
    """Removes a user variable. A built-in name that it had shadowed comes back."""
    if name.startswith('_') or name not in ctx:
        return
    system = ctx.get('_system_objects', {})
    if name in system and ctx[name] is not system[name]:
        ctx[name] = system[name]
    else:
        del ctx[name]
