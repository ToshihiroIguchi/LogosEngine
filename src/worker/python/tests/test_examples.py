"""Runs every sidebar example from src/constants/examples.ts through the runtime."""
import pathlib
import re
import time

import pytest

EXAMPLES_TS = pathlib.Path(__file__).resolve().parents[3] / 'constants' / 'examples.ts'

# `title: "...", code: `...`` pairs; the template literal may contain escaped characters
_ITEM_RE = re.compile(r'title:\s*"((?:[^"\\]|\\.)*)",\s*code:\s*`((?:[^`\\]|\\.)*)`', re.S)
_ESCAPES = {'n': '\n', 't': '\t', 'r': '\r'}

# Examples that need matplotlib (mirrors src/utils/graphicsDetect.ts without the vector part)
_PLOTTING_RE = re.compile(r'\b(?:plt|matplotlib)\b|\bplot\w*\s*\(')

# Seconds an example may take on CPython; Pyodide in the browser is several times slower
TIME_BUDGET = 5.0


def _unescape(text):
    return re.sub(r'\\(.)', lambda m: _ESCAPES.get(m.group(1), m.group(1)), text, flags=re.S)


def load_examples():
    source = EXAMPLES_TS.read_text(encoding='utf-8')
    examples = []
    for title, code in _ITEM_RE.findall(source):
        # Interpolation would change the code at runtime; examples never use it
        assert '${' not in code, f'{title}: template literal interpolation is not supported'
        examples.append((_unescape(title), _unescape(code)))
    return examples


EXAMPLES = load_examples()


def test_examples_are_found():
    # Guards against a parser regression that would silently skip every example
    assert len(EXAMPLES) >= 40
    titles = [title for title, _ in EXAMPLES]
    assert len(titles) == len(set(titles)), 'example titles must be unique (they are the test ids)'


@pytest.fixture
def full_ctx(ns, ctx, monkeypatch):
    """A context with the extended namespace, as cells get once the extensions have loaded."""
    try:
        import matplotlib  # noqa: F401
    except ImportError:
        # Only the sympy part of the load is needed for non-plotting examples
        import sys
        import types
        fake = types.ModuleType('matplotlib')
        fake.use = lambda *_: None
        fake.pyplot = types.ModuleType('matplotlib.pyplot')
        monkeypatch.setitem(sys.modules, 'matplotlib', fake)
        monkeypatch.setitem(sys.modules, 'matplotlib.pyplot', fake.pyplot)
    ns['load_extended_context'](ctx)
    return ctx


@pytest.mark.parametrize('code', [code for _, code in EXAMPLES], ids=[title for title, _ in EXAMPLES])
def test_example_runs(ns, code, request):
    if _PLOTTING_RE.search(code):
        pytest.importorskip('matplotlib')
    ctx = request.getfixturevalue('full_ctx')

    start = time.perf_counter()
    res = ns['execute_cell'](code, ctx, 1)
    elapsed = time.perf_counter() - start

    assert res['error'] is None, res['error']
    assert res['result'] is not None or res['items'] or res['images'], 'the example shows nothing'
    assert elapsed < TIME_BUDGET, f'took {elapsed:.1f} s'
