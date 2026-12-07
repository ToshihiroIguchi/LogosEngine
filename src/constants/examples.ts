export const WELCOME_NOTEBOOK_DATA = [
    {
        type: 'code' as const,
        content: `# Welcome to LogosCalc!
# Press Shift + Enter (or the Play button) to run this cell.
# 'x', 'y', 'z', 't' are predefined symbolic variables.

expand((x + 1)**5)`
    },
    {
        type: 'code' as const,
        content: ``
    }
];

// Maintaining backward compatibility for a moment if needed, but Context will update to use DATA.
export const WELCOME_CODE = WELCOME_NOTEBOOK_DATA[1].content;

export type ExampleCategory = {
    category: string;
    items: {
        title: string;
        code: string;
        description?: string;
    }[];
};

export const EXAMPLES: ExampleCategory[] = [
    {
        category: "Notebook Basics",
        items: [
            {
                title: "Reuse Results",
                code: `# Assign a result to a variable to use it in later cells.
# The name stays the same however often the cells are run again.
roots = solve(x**2 - 5*x + 6, x)

# In a later cell you can also use:
#   Out[n] or _n  the result labelled "Out [n]:" (click the label to copy it)
#   _             the most recent result
# Running a cell again gives it a new n. After a page reload, run
# the cells again (Run All); restored cells keep their numbers.
sum(roots)`
            }
        ]
    },
    {
        category: "Algebra",
        items: [
            {
                title: "Solve Equations",
                code: `# Quadratic Equation
solve(x**2 - 5*x + 6, x)`
            },
            {
                title: "System of Equations",
                code: `# System of Linear Equations
solve([x + y - 10, x - y - 2], (x, y))`
            },
            {
                title: "Inequalities",
                code: `# Solve Inequalities
solve(x**2 - 4 > 0, x)`
            },
            {
                title: "Partial Fractions",
                code: `# Partial Fraction Decomposition
apart(1/((x+1)*(x+2)), x)`
            }
        ]
    },
    {
        category: "Simplification",
        items: [
            {
                title: "Simplify Expression",
                code: `# Simplify logical or algebraic expressions
simplify(sin(x)**2 + cos(x)**2)`
            },
            {
                title: "Expand & Factor",
                code: `# Expand (display() shows intermediate values; the last expression is shown automatically)
display(expand((x + 1)**3))

# Factor
factor(x**3 + 3*x**2 + 3*x + 1)`
            },
            {
                title: "Trig Simplification",
                code: `# Trigonometric Simplification
trigsimp(sin(x)*cos(y) + cos(x)*sin(y))`
            }
        ]
    },
    {
        category: "Calculus",
        items: [
            {
                title: "Indefinite Integral",
                code: `# Basic indefinite integral of polynomial x^2
# Syntax: integrate(expression, variable)
integrate(x**2, x)`
            },
            {
                title: "Definite Integral (Area)",
                code: `# Definite integral from 0 to 1
# Syntax: integrate(expression, (variable, lower_bound, upper_bound))
integrate(x**2, (x, 0, 1))`
            },
            {
                title: "Differentiation",
                code: `# Differentiation of composite function
diff(sin(x)*exp(-x), x)`
            },
            {
                title: "Advanced Integration",
                code: `# Rational function
display(integrate(1/(1 + x**2), x))

# Gaussian integral (improper integral)
integrate(exp(-x**2), (x, -oo, oo))`
            },
            {
                title: "Limits",
                code: `# Limit at zero
display(limit(sin(x)/x, x, 0))

# Limit at infinity
limit((1 + 1/x)**x, x, oo)`
            },
            {
                title: "Series Expansion",
                code: `# Taylor Series
display(series(tan(x), x, 0, 6))

# Laurent Series
series(1/sin(x), x, 0, 4)`
            }
        ]
    },
    {
        category: "Linear Algebra",
        items: [
            {
                title: "Matrix Operations",
                code: `# Define Matrices
A = Matrix([[1, 2], [3, 4]])
B = Matrix([[2, 0], [0, 2]])

# Addition and Multiplication
(A + B, A * B)`
            },
            {
                title: "Eigenvalues & Vectors",
                code: `M = Matrix([[1, 2], [2, 1]])

# (Eigenvalues, Eigenvectors)
(M.eigenvals(), M.eigenvects())`
            },
            {
                title: "Determinant & Inverse",
                code: `M = Matrix([[1, 2], [3, 4]])
(M.det(), M.inv())`
            }
        ]
    },
    {
        category: "Differential Equations",
        items: [
            {
                title: "1st Order ODE",
                code: `# Solve y' + y = e^x
f = Function('f')
dsolve(Derivative(f(x), x) + f(x) - exp(x), f(x))`
            },
            {
                title: "2nd Order ODE",
                code: `# Solve Damped Harmonic Oscillator: y'' + 2y' + y = 0
f = Function('f')
dsolve(Derivative(f(x), x, x) + 2*Derivative(f(x), x) + f(x), f(x))`
            },
            {
                title: "System of ODEs",
                code: `# Solve system: x' = y, y' = -x
x_func = Function('x')
y_func = Function('y')
dsolve([Derivative(x_func(t), t) - y_func(t), Derivative(y_func(t), t) + x_func(t)])`
            }
        ]
    },
    {
        category: "Vector Analysis",
        items: [
            {
                title: "Vector Fields",
                code: `# Define a coordinate system and vector field
C = CoordSys3D('C')
v = C.x*C.i + C.y*C.j + C.z*C.k

# Divergence
divergence(v)`
            },
            {
                title: "Gradient & Curl",
                code: `# (Gradient, Curl)
C = CoordSys3D('C')
scalar_field = C.x*C.y*C.z
vector_field = C.x*C.i + C.y*C.j + C.z*C.k
(gradient(scalar_field), curl(vector_field))`
            },
            {
                title: "Dot & Cross Product",
                code: `C = CoordSys3D('C')
v1 = C.i + 2*C.j
v2 = 3*C.i + 4*C.k

# (Dot product, Cross product)
(v1.dot(v2), v1.cross(v2))`
            }
        ]
    },
    {
        category: "Discrete Math",
        items: [
            {
                title: "Number Theory",
                code: `# (Prime factorization of 2026, Is 2^31 - 1 prime?)
(factorint(2026), isprime(2**31 - 1))`
            },
            {
                title: "Summation",
                code: `# Summation
n, k = symbols('n k')
summation(k**2, (k, 1, n))`
            },
            {
                title: "Logic",
                code: `# Satisfiability
from sympy.logic.inference import satisfiable
satisfiable((x | y) & (~x | z))`
            },
            {
                title: "Recurrence Relations",
                code: `# Fibonacci (Recurrence)
fib = Function('fib')
n = symbols('n', integer=True)
rsolve(fib(n) - fib(n-1) - fib(n-2), fib(n), {fib(0): 0, fib(1): 1})`
            }
        ]
    },
    {
        category: "Plotting",
        items: [
            {
                title: "2D Plot",
                code: `# Plot with range and style
plot(sin(x), cos(x), (x, -2*pi, 2*pi), title='Trigonometric Functions')`
            },
            {
                title: "3D Surface (Sombrero)",
                code: `# Sombrero Function
r = sqrt(x**2 + y**2)
plot3d(sin(r)/r, (x, -10, 10), (y, -10, 10), points=80)`
            },
            {
                title: "Parametric Plot",
                code: `# Butterfly Curve (Parametric 2D)
u = symbols('u')
plot_parametric(
    sin(u)*(exp(cos(u)) - 2*cos(4*u) - sin(u/12)**5),
    cos(u)*(exp(cos(u)) - 2*cos(4*u) - sin(u/12)**5),
    (u, 0, 12*pi)
)`
            },
            {
                title: "Klein Bottle",
                code: `# Klein Bottle (Figure-8 Immersion)
u, v = symbols('u v')
plot3d_parametric_surface(
    (2 + cos(u/2)*sin(v) - sin(u/2)*sin(2*v)) * cos(u),
    (2 + cos(u/2)*sin(v) - sin(u/2)*sin(2*v)) * sin(u),
    sin(u/2)*sin(v) + cos(u/2)*sin(2*v),
    (u, 0, 2*pi), (v, 0, 2*pi)
)`
            }
        ]
    }
];
