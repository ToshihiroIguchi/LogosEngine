import pytest


def run(ns, ctx, code, count=1):
    return ns['execute_cell'](code, ctx, count)


def stdout_of(res):
    return ''.join(i['text'] for i in res['items'] if i['kind'] == 'stream' and i['stream'] == 'stdout')


def test_result_and_latex(ns, ctx):
    res = run(ns, ctx, 'expand((x + 1)**2)')
    assert res['error'] is None
    assert res['result']['text'] == 'x**2 + 2*x + 1'
    assert res['result']['latex'] == 'x^{2} + 2 x + 1'
    assert ctx['Out'][1] is not None


def test_caret_syntax(ns, ctx):
    res = run(ns, ctx, 'solve(x^2 = 4, x)')
    assert res['error'] is None
    assert res['result']['text'] == '[-2, 2]'


def test_fstring_debug_preserved_in_cell(ns, ctx):
    res = run(ns, ctx, 'a = 3\nprint(f"{a=}", 2^3)')
    assert stdout_of(res).strip() == 'a=3 8'


def test_display_orders_outputs(ns, ctx):
    res = run(ns, ctx, 'print("a")\ndisplay(expand((x+1)**2), factor(x**2-1))\nprint("b")\nx + 1')
    kinds = [i['kind'] for i in res['items']]
    assert kinds == ['stream', 'display', 'display', 'stream']
    assert res['items'][1]['text'] == 'x**2 + 2*x + 1'
    assert res['items'][2]['text'] == '(x - 1)*(x + 1)'
    assert res['result']['text'] == 'x + 1'


def test_stderr_captured(ns, ctx):
    res = run(ns, ctx, 'import sys\nsys.stderr.write("warn")')
    assert any(i['kind'] == 'stream' and i['stream'] == 'stderr' for i in res['items'])


def test_non_sympy_result_is_text_only(ns, ctx):
    res = run(ns, ctx, 'object()')
    assert res['result']['latex'] is None


def test_string_result_is_repr_text(ns, ctx):
    res = run(ns, ctx, '"hi"')
    assert res['result']['text'] == "'hi'" and res['result']['latex'] is None


def test_none_result_has_no_output(ns, ctx):
    assert run(ns, ctx, 'None')['result'] is None


def test_matrix_tsv(ns, ctx):
    res = run(ns, ctx, 'Matrix([[1, 2], [3, 4]])')
    assert res['result']['tsv'] == '1\t2\n3\t4'


@pytest.mark.parametrize('code, expected', [
    ('expand((x + 1)**2)', True),
    ('sqrt(2)', True),
    ('Rational(1, 3)', True),
    ('Matrix([[1, 2], [3, 4]])', True),
    ('pi', True),
    ('x', False),  # a bare symbol: every action is a no-op
    ('__import__("sympy").Poly(x**2 - 1, x)', False),  # expand() and N() raise on a Poly
    ('oo', False),
    ('nan', False),
    ('__import__("sympy").MatrixSymbol("A", 2, 2)', False),
    ('Integer(3)', False),  # every action is a no-op on plain numbers
    ('3', False),
    ('2.5', False),
    ('Float(2.5)', False),
    ('solve([x + y - 3, x - y - 1], [x, y])', False),  # dict of solutions
    ('solve(x^2 = 4, x)', False),
    ('solve(x**2 - 2)', False),  # N() raises on a list
    ('Eq(x, 1)', False),
    ('x > 1', False),
    ('[x, y]', False),
    ('{x, y}', False),
    ('True', False),
    ('"text"', False),
])
def test_math_actions_only_for_scalar_expressions(ns, ctx, code, expected):
    res = run(ns, ctx, code)
    assert res['error'] is None
    assert res['result']['math_actions'] is expected


def test_error_line_and_name(ns, ctx):
    res = run(ns, ctx, 'a = 1\nb = 1/0')
    err = res['error']
    assert err['errorName'] == 'ZeroDivisionError' and err['lineNo'] == 2


def test_error_with_empty_message_still_reported(ns, ctx):
    err = run(ns, ctx, 'assert False')['error']
    assert err['errorName'] == 'AssertionError' and err['message'] == ''


def test_syntax_error_line(ns, ctx):
    err = run(ns, ctx, 'x = 1\ny = (')['error']
    assert err['errorName'] == 'SyntaxError' and err['lineNo'] == 2


def test_error_in_function_from_other_cell_uses_current_cell_line(ns, ctx):
    run(ns, ctx, 'def boom():\n    pass\n    pass\n    pass\n    return 1/0', count=1)
    err = run(ns, ctx, '# one\n# two\nboom()', count=2)['error']
    assert err['lineNo'] == 3
    assert '<cell-2>' in err['traceback'] and '<cell-1>' in err['traceback']


def test_traceback_hides_runner_frames(ns, ctx):
    tb = run(ns, ctx, '1/0')['error']['traceback']
    assert 'execute_cell' not in tb


def test_name_error_suggests_variables(ns, ctx):
    err = run(ns, ctx, 'a + b*c')['error']
    assert err['errorName'] == 'NameError'
    assert err['missingVariables'] == ['a', 'b', 'c']


def test_sys_exit_is_error_not_crash(ns, ctx):
    err = run(ns, ctx, 'import sys\nsys.exit(1)')['error']
    assert err['errorName'] == 'SystemExit'
    assert run(ns, ctx, '1 + 1')['result']['text'] == '2'


def test_stdout_restored_after_error(ns, ctx):
    import sys
    before = sys.stdout
    run(ns, ctx, 'raise ValueError("x")')
    assert sys.stdout is before


def test_keyboard_interrupt_reported(ns, ctx):
    err = run(ns, ctx, 'raise KeyboardInterrupt()')['error']
    assert err['errorName'] == 'KeyboardInterrupt'


def test_has_unresolved_names(ns, ctx):
    f = ns['has_unresolved_names']
    assert f('plot3d(x)', ctx)
    assert not f('x + 1', ctx)
    assert not f('def g(*args, **kw):\n    return args, kw\ng()', ctx)
    assert not f('lambda p, /, q: p + q', ctx)
    assert not f('import math\nmath.pi', ctx)


def test_transpile_code(ns):
    assert ns['transpile_code']('solve(x^2 = 4)') == 'solve(Eq(x**2, 4))'


# ---- variables ---------------------------------------------------------------

def test_variables_hide_system_and_show_user(ns, ctx):
    run(ns, ctx, 'a = 5\nm = Matrix([[1]])')
    names = {v['name'] for v in ns['_get_variables'](ctx)}
    assert {'a', 'm', 'x', 'y', 'z', 't'} <= names
    assert 'pi' not in names and 'display' not in names


def test_variable_assumptions_are_only_explicit(ns, ctx):
    ns['_define_variable'](ctx, 'r', {'positive': True})
    v = next(v for v in ns['_get_variables'](ctx) if v['name'] == 'r')
    assert v['assumptions'] == {'positive': True}
    assert v['rangeSummary'] == 'r > 0'


def test_non_symbol_has_no_assumptions(ns, ctx):
    run(ns, ctx, 'a = 5')
    v = next(v for v in ns['_get_variables'](ctx) if v['name'] == 'a')
    assert v['assumptions'] is None


def test_define_variable_validation(ns, ctx):
    with pytest.raises(ValueError):
        ns['_define_variable'](ctx, 'lambda', {})
    with pytest.raises(ValueError):
        ns['_define_variable'](ctx, '1abc', {})
    with pytest.raises(ValueError):
        ns['_define_variable'](ctx, '  ', {})


def test_define_multiple_variables(ns, ctx):
    ns['_define_variable'](ctx, 'p, q', {'integer': True})
    assert ctx['p'].is_integer and ctx['q'].is_integer


# ---- extensions never clobber user data ---------------------------------------

def test_extended_context_keeps_user_definitions(ns, ctx):
    pytest.importorskip('matplotlib')
    run(ns, ctx, 'beta = 123\nN = "mine"')
    ns['load_extended_context'](ctx)
    assert ctx['beta'] == 123 and ctx['N'] == 'mine'
    assert 'gamma' in ctx and 'plt' in ctx
    names = {v['name'] for v in ns['_get_variables'](ctx)}
    assert 'gamma' not in names and 'beta' in names


# ---- completions & docs -------------------------------------------------------

def test_completions_need_prefix(ns, ctx):
    assert ns['_get_completions']('', ctx) == []
    labels = {c['label'] for c in ns['_get_completions']('sol', ctx)}
    assert 'solve' in labels


def _completions(ns, ctx, text):
    return {c['label']: c for c in ns['_get_completions'](text, ctx)}


def test_attribute_completions_follow_name_chains(ns, ctx):
    run(ns, ctx, "M = Matrix([[1, 2], [3, 4]])\nx = symbols('x')")
    det = _completions(ns, ctx, 'M.de')['det']
    assert det['kind'] == 'Function' and det['call'] and not det['detail'].startswith('(self')
    assert 'subs' in _completions(ns, ctx, 'x.su')
    assert 'Half' in _completions(ns, ctx, 'S.Ha')
    # Right after the dot every public attribute is offered, private ones only on request
    everything = _completions(ns, ctx, 'M.')
    assert 'transpose' in everything and not any(n.startswith('_') for n in everything)
    assert '__class__' in _completions(ns, ctx, 'M.__cl')


def test_attribute_completions_never_run_properties(ns, ctx):
    calls = []

    class Slow:
        @property
        def heavy(self):
            calls.append(1)
            return 'abc'

    ctx['obj'] = Slow()
    entry = _completions(ns, ctx, 'obj.hea')['heavy']
    assert entry['kind'] == 'Property' and not entry['call']
    # A property is not followed further: its value is unknown without running it
    assert ns['_get_completions']('obj.heavy.', ctx) == []
    assert calls == []


def test_attribute_completions_reject_unknown_or_invalid(ns, ctx):
    assert ns['_get_completions']('nosuchname.a', ctx) == []
    assert ns['_get_completions']('1.5', ctx) == []
    assert ns['_get_completions']('M.(', ctx) == []


def test_completions_mark_calls(ns, ctx):
    run(ns, ctx, "x = symbols('x')")
    names = _completions(ns, ctx, 'so')
    assert names['solve']['call']
    assert not _completions(ns, ctx, 'x')['x']['call']
    # S is callable but mostly used as a namespace (S.Half)
    assert not _completions(ns, ctx, 'S')['S']['call']


def test_search_docs_defers_html(ns, ctx):
    res = ns['_search_docs']('integrate', ctx)
    assert res['symbols'] and res['symbols'][0]['name'] == 'integrate'
    assert res['symbols'][0]['htmlContent'] is None


def test_get_help_returns_docstring(ns, ctx):
    h = ns['_get_help']('simplify', ctx)
    assert h['name'] == 'simplify' and h['docstring']


def test_rst_fallback_is_escaped(ns):
    out = ns['convert_rst_to_html']('a <b> & c')
    assert '<b>' not in out


def test_sphinx_roles_become_plain_names(ns):
    replace = ns['_SPHINX_ROLE_RE'].sub
    fn = ns['_replace_sphinx_role']
    assert replace(fn, 'use :func:`~.dsolve` now') == 'use ``dsolve`` now'
    assert replace(fn, ':obj:`~sympy.core.basic.Basic.subs`') == '``subs``'
    assert replace(fn, ':py:meth:`sympy.Expr.subs`') == '``sympy.Expr.subs``'
    assert replace(fn, 'see :ref:`solve_output`') == 'see solve output'
    assert replace(fn, ':ref:`the guide <solve_output>`') == 'the guide'


def test_rst_single_backticks_are_math(ns):
    pytest.importorskip('docutils')
    out = ns['convert_rst_to_html'](r'The `\pi` constant and :func:`~.dsolve`.')
    assert '<cite>' not in out and '<math' in out
    assert ':func:' not in out and 'dsolve' in out


def test_missing_out_entry_has_helpful_message(ns, ctx):
    err = run(ns, ctx, 'expand(Out[99])')['error']
    assert err['errorName'] == 'KeyError' and 'Run the cell again' in err['message']


def test_variables_named_like_builtins_are_listed(ns, ctx):
    run(ns, ctx, 'sum = x + y\nmax = 3\nid = 7')
    names = {v['name'] for v in ns['_get_variables'](ctx)}
    assert {'sum', 'max', 'id'} <= names


def test_extended_context_keeps_geometry_point(ns, ctx, monkeypatch):
    try:
        import matplotlib  # noqa: F401
    except ImportError:
        # Only the sympy part of the load matters here
        import sys
        import types
        fake = types.ModuleType('matplotlib')
        fake.use = lambda *_: None
        fake.pyplot = types.ModuleType('matplotlib.pyplot')
        monkeypatch.setitem(sys.modules, 'matplotlib', fake)
        monkeypatch.setitem(sys.modules, 'matplotlib.pyplot', fake.pyplot)
    ns['load_extended_context'](ctx)
    res = run(ns, ctx, 'Point(1, 2)')
    assert res['error'] is None
    assert res['result']['text'] == 'Point2D(1, 2)'


def test_interrupt_while_rendering_returns_interrupted(ns, ctx):
    run(ns, ctx, 'class Slow:\n    def __str__(self):\n        raise KeyboardInterrupt\n    __repr__ = __str__\n', 1)
    res = run(ns, ctx, 'print("side effect")\nSlow()', 2)
    assert res['error']['errorName'] == 'KeyboardInterrupt'
    assert stdout_of(res).strip() == 'side effect'


def test_syntax_error_on_rewritten_line_shows_typed_source(ns, ctx):
    res = run(ns, ctx, 'solve(x = 1 +)')
    err = res['error']
    assert err['errorName'] == 'SyntaxError'
    assert 'solve(x = 1 +)' in err['traceback']
    assert ')-(' not in err['traceback']


def test_printed_output_is_limited(ns, ctx):
    res = run(ns, ctx, 'for i in range(100000):\n    print(i)\n"done"')
    limit = ns['_OUTPUT_LIMIT']
    assert len(stdout_of(res)) == limit
    assert stdout_of(res).startswith('0\n1\n2\n')
    assert 'truncated' in res['items'][-1]['text'] and res['items'][-1]['stream'] == 'stderr'
    assert res['error'] is None and res['result']['text'] == "'done'"


def test_many_small_writes_are_joined(ns, ctx):
    res = run(ns, ctx, 'for i in range(3):\n    print(i, end="")')
    assert [i['text'] for i in res['items']] == ['012']


def test_huge_result_text_is_limited(ns, ctx):
    res = run(ns, ctx, '"a" * 10**6')
    assert len(res['result']['text']) < ns['_OUTPUT_LIMIT'] + 100
    assert 'truncated' in res['result']['text']


@pytest.mark.parametrize('code', ['a = []\na.append(a)\na', 'a = [1]\nfor _i in range(10**5):\n    a = [a]\na'])
def test_recursive_values_do_not_break_the_cell(ns, ctx, code):
    res = run(ns, ctx, 'print("kept")\n' + code)
    assert res['error'] is None
    assert stdout_of(res) == 'kept\n'
    assert res['result']['text']


def test_failure_while_rendering_keeps_output(ns, ctx, monkeypatch):
    def boom(_):
        raise RuntimeError('render failed')

    monkeypatch.setitem(ns, 'render_value', boom)
    res = run(ns, ctx, 'print("kept")\n1')
    assert res['error']['errorName'] == 'RuntimeError'
    assert stdout_of(res) == 'kept\n'


def test_integers_beyond_pythons_default_digit_limit(ns, ctx):
    res = run(ns, ctx, 'factorial(2000)')
    assert res['result']['text'].startswith('33162750') and res['result']['latex']
    assert run(ns, ctx, 'print(2**20000)', 2)['error'] is None


def test_integer_too_large_to_print_is_described(ns, ctx):
    res = run(ns, ctx, '10**200000')
    assert 'too large to display' in res['result']['text']


def test_figure_save_errors_are_reported(ns, ctx):
    class FakePlt:
        def __init__(self):
            self.saved = []

        def close(self, *_):
            pass

        def get_fignums(self):
            return [1, 2]

        def figure(self, number):
            self.current = number

        def savefig(self, buf, **_):
            if self.current == 1:
                raise ValueError('bad mathtext')
            buf.write(b'png')

    ctx['plt'] = FakePlt()
    res = run(ns, ctx, 'None')
    assert res['error']['errorName'] == 'ValueError'
    assert res['error']['message'] == 'bad mathtext'
    assert len(res['images']) == 1


def test_plt_rebound_by_the_user_is_ignored(ns, ctx):
    assert run(ns, ctx, 'plt = 5\nplt')['error'] is None


def test_rebinding_out_does_not_break_later_cells(ns, ctx):
    run(ns, ctx, 'Out = 5', 1)
    res = run(ns, ctx, '1 + 1', 2)
    assert res['error'] is None and res['result']['text'] == '2'
    assert ctx['Out'] == 5


@pytest.mark.parametrize('code, missing', [
    ('[a*i for i in range(3)]', ['a']),
    ('{i: b for i in range(3)}', ['b']),
    ('sum(c*i*j for i in range(3) for j in range(i))', ['c']),
    ('[[d*i for i in range(2)] for j in range(2)]', ['d']),
])
def test_missing_names_inside_comprehensions(ns, ctx, code, missing):
    assert run(ns, ctx, code)['error']['missingVariables'] == missing


def test_define_variable_error_is_a_short_message(ns, ctx):
    contradiction = {'nonnegative': True, 'nonpositive': True, 'nonzero': True}
    message = ns['_try_define_variable'](ctx, 'a', contradiction)
    assert 'contradict' in message and '\n' not in message
    assert 'a' not in ctx
    assert ns['_try_define_variable'](ctx, '1a', {}) == "Invalid variable name: '1a'"
    assert ns['_try_define_variable'](ctx, 'a', {'positive': True}) is None
    assert ctx['a'].is_positive


def test_deleting_a_shadowing_variable_restores_the_builtin(ns, ctx):
    run(ns, ctx, 'E = 5\nsolve = 1\nmine = 2')
    for name in ('E', 'solve', 'mine'):
        ns['_delete_variable'](ctx, name)
    assert 'mine' not in ctx
    assert run(ns, ctx, 'solve(log(x) - 1, x)')['result']['text'] == '[E]'
    names = {v['name'] for v in ns['_get_variables'](ctx)}
    assert not names & {'E', 'solve'}


def test_deleting_a_default_symbol_removes_it(ns, ctx):
    ns['_delete_variable'](ctx, 'x')
    ns['_delete_variable'](ctx, 'not_there')
    assert 'x' not in ctx


def test_names_shadowed_before_the_extensions_loaded_can_be_restored(ns, ctx, monkeypatch):
    try:
        import matplotlib  # noqa: F401
    except ImportError:
        import sys
        import types
        fake = types.ModuleType('matplotlib')
        fake.use = lambda *_: None
        fake.pyplot = types.ModuleType('matplotlib.pyplot')
        monkeypatch.setitem(sys.modules, 'matplotlib', fake)
        monkeypatch.setitem(sys.modules, 'matplotlib.pyplot', fake.pyplot)
    run(ns, ctx, 'Point = 5')
    ns['load_extended_context'](ctx)
    assert ctx['Point'] == 5
    ns['_delete_variable'](ctx, 'Point')
    assert run(ns, ctx, 'Point(1, 2)')['result']['text'] == 'Point2D(1, 2)'


def test_a_stream_kept_from_an_earlier_cell_writes_to_the_running_one(ns, ctx):
    first = run(ns, ctx, 'import sys\nout = sys.stdout\nprint("a")', 1)
    second = run(ns, ctx, 'print("b", file=out)', 2)
    assert second['error'] is None
    assert stdout_of(second) == 'b\n'
    assert stdout_of(first) == 'a\n'


def test_a_logging_handler_keeps_working_in_later_cells(ns, ctx):
    run(ns, ctx, '\n'.join([
        'import logging',
        'log = logging.getLogger("logos-test")',
        'log.handlers = [logging.StreamHandler()]',
        'log.propagate = False',
        'log.warning("a")',
    ]), 1)
    res = run(ns, ctx, 'log.warning("b")', 2)
    assert [(i['stream'], i['text']) for i in res['items']] == [('stderr', 'b\n')]


def test_display_calls_are_limited(ns, ctx):
    res = run(ns, ctx, 'for i in range(100000):\n    display(i)\n"done"')
    assert len(res['items']) <= 1001
    assert 'truncated' in res['items'][-1]['text']
    assert res['error'] is None and res['result']['text'] == "'done'"


def test_one_large_display_is_still_shown(ns, ctx):
    res = run(ns, ctx, 'display("a" * 10**6)')
    assert [i['kind'] for i in res['items']] == ['display']


def test_walrus_in_a_comprehension_is_not_reported_as_missing(ns, ctx):
    # The error comes first, so m is not in the namespace yet
    res = run(ns, ctx, 'undefined_name\n[(m := i, m + 1) for i in range(3)]')
    assert res['error']['missingVariables'] == ['undefined_name']
