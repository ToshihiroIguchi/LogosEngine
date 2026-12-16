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
            },
            {
                title: "Hard Indefinite Integrals",
                code: `# Integration by parts, twice over: x^2 e^x sin(x)
display(integrate(x**2*exp(x)*sin(x), x))

# Rational function whose denominator has only complex roots
integrate(1/(x**4 + 1), x)`
            },
            {
                title: "Special Improper Integrals",
                code: `# Dirichlet integral (evaluate=False shows the equation instead of testing it)
D = Integral(sin(x)/x, (x, 0, oo))
display(Eq(D, D.doit(), evaluate=False))

# Fresnel integral
F = Integral(sin(x**2), (x, 0, oo))
display(Eq(F, F.doit(), evaluate=False))

# Gamma function: Gamma(3/2)
G = Integral(sqrt(x)*exp(-x), (x, 0, oo))
Eq(G, G.doit(), evaluate=False)`
            },
            {
                title: "Bose-Einstein Integral",
                code: `# Integral of x^3/(e^x - 1) over (0, oo) (Stefan-Boltzmann law), term by term:
# 1/(e^x - 1) is the sum of e^(-n x) for n = 1, 2, 3, ...
n = symbols('n', positive=True, integer=True)
term = integrate(x**3*exp(-n*x), (x, 0, oo))
display(term)

# Summing 6/n^4 gives 6 zeta(4)
summation(term, (n, 1, oo))`
            },
            {
                title: "22/7 Exceeds Pi",
                code: `# The integrand is positive on (0, 1), so the integral proves 22/7 > pi
P = Integral(x**4*(1 - x)**4/(1 + x**2), (x, 0, 1))
Eq(P, P.doit(), evaluate=False)`
            },
            {
                title: "Parametric Integral",
                code: `# Gaussian times cos(x) with a positive parameter a (assumptions guide integrate)
a = symbols('a', positive=True)
G = Integral(exp(-a*x**2)*cos(x), (x, -oo, oo))
Eq(G, G.doit(), evaluate=False)`
            },
            {
                title: "Multiple Integrals",
                code: `# Iterated integral over the triangle 0 <= y <= x <= 1 (inner range first)
display(integrate(x*y, (y, 0, x), (x, 0, 1)))

# Gaussian over the whole plane in polar coordinates (area element r dr dtheta)
r, theta, phi, R = symbols('r theta phi R', positive=True)
display(integrate(exp(-r**2)*r, (r, 0, oo), (theta, 0, 2*pi)))

# Volume of a ball of radius R in spherical coordinates
integrate(r**2*sin(phi), (r, 0, R), (phi, 0, pi), (theta, 0, 2*pi))`
            },
            {
                title: "Partial Derivatives",
                code: `# Mixed partial derivative d^2g/dxdy
g = exp(x*y)*sin(x + y)
display(diff(g, x, y))

# Schwarz's theorem: the order of differentiation does not matter
simplify(diff(g, x, y) - diff(g, y, x))`
            },
            {
                title: "Hessian & Jacobian",
                code: `# Hessian matrix of a scalar function
display(hessian(x**3 - 3*x*y**2 + y**4, (x, y)))

# Jacobian of the polar-to-Cartesian map and its determinant
r, theta = symbols('r theta', positive=True)
J = Matrix([r*cos(theta), r*sin(theta)]).jacobian([r, theta])
display(J)
simplify(J.det())`
            },
            {
                title: "Implicit Differentiation",
                code: `# dy/dx on the folium of Descartes x^3 + y^3 = 3xy
display(idiff(x**3 + y**3 - 3*x*y, y, x))

# Second derivative y'' on the unit circle x^2 + y^2 = 1
idiff(x**2 + y**2 - 1, y, x, 2)`
            },
            {
                title: "Critical Points",
                code: `# Critical points of g(x, y) = x^3 - 3x + y^2, classified by the Hessian
g = x**3 - 3*x + y**2
points = solve([g.diff(x), g.diff(y)], [x, y], dict=True)
H = hessian(g, (x, y))

# Eigenvalues of mixed sign: saddle point; all positive: local minimum
{(p[x], p[y]): list(H.subs(p).eigenvals()) for p in points}`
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
            },
            {
                title: "Initial Value Problem",
                code: `# Damped, driven oscillator f'' + 2f' + 5f = cos(x) with f(0) = 0, f'(0) = 1
f = Function('f')
ode = Eq(f(x).diff(x, 2) + 2*f(x).diff(x) + 5*f(x), cos(x))
dsolve(ode, f(x), ics={f(0): 0, f(x).diff(x).subs(x, 0): 1})`
            },
            {
                title: "Logistic Equation",
                code: `# Nonlinear logistic growth f' = f (1 - f) with f(0) = 1/2: the sigmoid curve
f = Function('f')
dsolve(Eq(f(x).diff(x), f(x)*(1 - f(x))), f(x), ics={f(0): Rational(1, 2)})`
            },
            {
                title: "Bernoulli Equation",
                code: `# Bernoulli equation f' + f = x f^2 (nonlinear, reducible to a linear ODE)
f = Function('f')
dsolve(f(x).diff(x) + f(x) - x*f(x)**2, f(x))`
            },
            {
                title: "Euler-Cauchy Equation",
                code: `# Euler-Cauchy equation x^2 f'' + x f' - f = 0 (power-law solutions x^r)
f = Function('f')
dsolve(x**2*f(x).diff(x, 2) + x*f(x).diff(x) - f(x), f(x))`
            },
            {
                title: "Resonance",
                code: `# Forcing at the natural frequency: f'' + f = sin(x) gives a growing x cos(x) term
f = Function('f')
dsolve(f(x).diff(x, 2) + f(x) - sin(x), f(x))`
            },
            {
                title: "Airy & Bessel Equations",
                code: `# Airy equation f'' = x f: solutions are Airy functions
f = Function('f')
display(dsolve(f(x).diff(x, 2) - x*f(x), f(x)))

# Bessel equation of order n: solutions are Bessel functions J_n and Y_n
n = symbols('n', nonnegative=True)
dsolve(x**2*f(x).diff(x, 2) + x*f(x).diff(x) + (x**2 - n**2)*f(x), f(x))`
            },
            {
                title: "Classify & Verify ODE",
                code: `# Which solution methods (hints) apply to f' = 2x f + x?
f = Function('f')
ode = f(x).diff(x) - 2*x*f(x) - x
display(classify_ode(ode, f(x)))

sol = dsolve(ode, f(x))
display(sol)

# checkodesol substitutes the solution back: (True, 0) means it is verified
checkodesol(ode, sol)`
            }
        ]
    },
    {
        category: "Partial Differential Equations",
        items: [
            {
                title: "First-Order Linear PDE",
                code: `# Solve 2 u_x + 3 u_y + u = 0 by the method of characteristics (F is arbitrary)
u = Function('u')
pde = 2*u(x, y).diff(x) + 3*u(x, y).diff(y) + u(x, y)
sol = pdsolve(pde)
display(sol)

# Verify the solution: (True, 0)
checkpdesol(pde, sol)`
            },
            {
                title: "Separation of Variables",
                code: `# Heat equation u_t = k u_xx with the product ansatz u = X(x) T(t)
k, lam = symbols('k lambda', positive=True)
u, X, T = symbols('u X T', cls=Function)
heat = Eq(u(x, t).diff(t), k*u(x, t).diff(x, 2))
display(pde_separate_mul(heat, u(x, t), [X(x), T(t)]))

# Both separated sides equal a constant -lambda^2: solve the two ODEs
display(dsolve(X(x).diff(x, 2) + lam**2*X(x), X(x)))
dsolve(T(t).diff(t) + k*lam**2*T(t), T(t))`
            },
            {
                title: "Heat Equation",
                code: `# A decaying Fourier mode solves u_t = k u_xx (the residual simplifies to 0)
k = symbols('k', positive=True)
n = symbols('n', integer=True, positive=True)
u = exp(-k*n**2*pi**2*t)*sin(n*pi*x)
simplify(u.diff(t) - k*u.diff(x, 2))`
            },
            {
                title: "Wave Equation",
                code: `# d'Alembert: F(x - ct) + G(x + ct) solves u_tt = c^2 u_xx for any F and G
c = symbols('c', positive=True)
F, G = symbols('F G', cls=Function)
u = F(x - c*t) + G(x + c*t)
simplify(u.diff(t, 2) - c**2*u.diff(x, 2))`
            },
            {
                title: "Laplace & Poisson Equations",
                code: `# Harmonic functions satisfy Laplace's equation u_xx + u_yy = 0
harmonic = [exp(x)*sin(y), log(x**2 + y**2), x**3 - 3*x*y**2, atan(y/x)]
display([simplify(h.diff(x, 2) + h.diff(y, 2)) for h in harmonic])

# Poisson equation u_xx + u_yy = -2 on the unit disk with u = 0 on the circle
u = (1 - x**2 - y**2)/2
(u.diff(x, 2) + u.diff(y, 2), simplify(u.subs({x: cos(t), y: sin(t)})))`
            },
            {
                title: "Fourier Series Solution",
                code: `# Heat equation u_t = u_xx on [0, pi], u(0, t) = u(pi, t) = 0, u(x, 0) = x (pi - x)
n = symbols('n', integer=True, positive=True)
b = simplify(2/pi*integrate(x*(pi - x)*sin(n*x), (x, 0, pi)))
display(b)

# Truncated series solution: each mode sin(n x) decays like exp(-n^2 t)
summation(b*exp(-n**2*t)*sin(n*x), (n, 1, 5))`
            }
        ]
    },
    {
        category: "Transforms & Series",
        items: [
            {
                title: "Laplace Transform",
                code: `# Laplace transforms of common functions
s = symbols('s')
a, w = symbols('a omega', positive=True)
display(laplace_transform(t**3, t, s, noconds=True))
display(laplace_transform(exp(-a*t)*cos(w*t), t, s, noconds=True))

# Inverse transform (Heaviside(t) means the result is zero for t < 0)
inverse_laplace_transform(w/((s + a)**2 + w**2), s, t)`
            },
            {
                title: "Solve ODE by Laplace",
                code: `# f'' + 3f' + 2f = exp(-3t), f(0) = 1, f'(0) = 0: transform, solve, invert
s = symbols('s')
f, F = symbols('f F', cls=Function)
ode = f(t).diff(t, 2) + 3*f(t).diff(t) + 2*f(t) - exp(-3*t)

# Transform the ODE, write F(s) for the transform of f and insert the initial values
L = laplace_transform(ode, t, s, noconds=True)
L = laplace_initial_conds(laplace_correspondence(L, {f: F}), t, {f: [1, 0]})
display(L)

# Solve the algebraic equation for F(s), then invert using partial fractions
Fs = solve(L, F(s))[0]
display(apart(Fs, s))
inverse_laplace_transform(Fs, s, t)`
            },
            {
                title: "Fourier Transform",
                code: `# Fourier transform, convention F(k) = integral of f(x) exp(-2 pi i k x) dx
k = symbols('k', real=True)

# A Gaussian transforms into a Gaussian
display(fourier_transform(exp(-x**2), x, k))

# A two-sided exponential transforms into a Lorentzian
fourier_transform(exp(-Abs(x)), x, k)`
            },
            {
                title: "Fourier Series",
                code: `# Fourier series of the sawtooth x on [-pi, pi], first five terms
display(fourier_series(x, (x, -pi, pi)).truncate(5))

# General cosine term of x^2: at x = pi it is 4/n^2, which gives sum 1/n^2 = pi^2/6
n = symbols('n', integer=True, positive=True)
fourier_series(x**2, (x, -pi, pi)).an.coeff(n)`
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
            },
            {
                title: "Fourier Partial Sums",
                code: `# Square wave and its Fourier partial sums (Gibbs overshoot near the jumps)
fs = fourier_series(sign(x), (x, -pi, pi))
plot(sign(x), fs.truncate(2), fs.truncate(5), fs.truncate(15), (x, -pi, pi), title='Fourier partial sums of a square wave')`
            }
        ]
    }
];
