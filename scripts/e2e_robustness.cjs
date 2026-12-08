/*
 * E2E checks for engine recovery, stopping runs across notebooks, persistence and related UI.
 * Usage: node scripts/e2e_robustness.cjs [baseUrl]
 *   baseUrl defaults to $LOGOS_URL or http://localhost:5173
 *   The page must be cross-origin isolated (npm run dev, or serve.py after a build).
 * Every scenario runs in its own browser context, i.e. with an empty profile.
 * Exits with code 1 if any check fails.
 */
const puppeteer = require('puppeteer-core');

const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = process.argv[2] || process.env.LOGOS_URL || 'http://localhost:5173';

const results = [];
function check(name, passed, details = '') {
    results.push({ name, passed });
    console.log(`${passed ? 'PASS' : 'FAIL'} ${name}${details ? ' - ' + String(details).slice(0, 300) : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForEngine(page) {
    await page.waitForFunction(
        () => [...document.querySelectorAll('header span')].some((s) => s.textContent.trim() === 'Ready')
            && !!window.monaco && window.monaco.editor.getEditors().length > 0,
        { timeout: 180000 }
    );
}

const cellText = (page, idx) =>
    page.evaluate((i) => (document.querySelectorAll('main > .space-y-4 > .group')[i]?.innerText || '').replace(/\s+/g, ' '), idx);

async function setCode(page, idx, code) {
    await page.evaluate((i, c) => window.monaco.editor.getEditors()[i].setValue(c), idx, code);
    await sleep(400);
}

const trigger = (page, idx) =>
    page.evaluate((i) => window.monaco.editor.getEditors()[i].trigger('e2e', 'execute-cell', null), idx);

async function waitForIdle(page, idx, timeout = 60000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        await sleep(250);
        const text = await cellText(page, idx);
        if (!text.includes('In [*]')) break;
    }
    await sleep(500);
    return cellText(page, idx);
}

async function runCell(page, idx, code) {
    await setCode(page, idx, code);
    await trigger(page, idx);
    await sleep(300);
    return waitForIdle(page, idx);
}

const clickButton = (page, label) =>
    page.evaluate((x) => {
        const b = [...document.querySelectorAll('button')].find((e) => e.innerText.trim() === x || e.title === x);
        if (b) b.click();
        return !!b;
    }, label);

const hasStopButton = (page) =>
    page.evaluate(() => [...document.querySelectorAll('header button')].some((b) => b.innerText.trim() === 'Stop'));

const openFromExplorer = (page, title) =>
    page.evaluate((t) => {
        const item = [...document.querySelectorAll('div.cursor-pointer')]
            .find((d) => d.querySelector('button[title="Delete Notebook"]') && d.innerText.includes(t));
        if (item) item.click();
        return !!item;
    }, title);

// --- Scenarios ----------------------------------------------------------------

async function engineCrashRecovery(page) {
    // Overflows the WebAssembly stack, which is fatal for the interpreter
    const crashed = await runCell(page, 0, [
        'import sys',
        'sys.setrecursionlimit(10**8)',
        'class R:',
        '    def __getattr__(self, name):',
        '        return getattr(self, name)',
        'R().a',
    ].join('\n'));
    check('crash is reported on the cell', /ENGINECRASH/i.test(crashed), crashed);
    await sleep(1000);
    await waitForEngine(page);
    const after = await runCell(page, 1, '1 + 1');
    check('engine works again after a fatal crash', /Out \[\d+\]: 2/.test(after), after);
}

async function stopAcrossNotebooks(page) {
    await setCode(page, 0, 'i = 0\nwhile i < 10**12:\n    i += 1');
    await trigger(page, 0);
    await sleep(1500);
    await clickButton(page, 'New Notebook');
    await sleep(1500);
    check('Stop stays available after switching notebooks', await hasStopButton(page));
    await openFromExplorer(page, 'Welcome Notebook');
    await sleep(1500);
    const back = await cellText(page, 0);
    check('returning shows the cell as running', back.includes('In [*]'), back);
    await clickButton(page, 'Stop');
    const stopped = await waitForIdle(page, 0, 15000);
    check('the run can be stopped after returning', /KEYBOARDINTERRUPT/i.test(stopped), stopped);
}

async function backgroundResult(page) {
    await setCode(page, 0, 'import time\ntime.sleep(3)\n6 * 7');
    await trigger(page, 0);
    await sleep(500);
    await clickButton(page, 'New Notebook');
    await sleep(4500);
    check('Stop disappears once the background run ended', !(await hasStopButton(page)));
    await openFromExplorer(page, 'Welcome Notebook');
    await sleep(1500);
    const back = await cellText(page, 0);
    check('a result finished in the background is kept', /Out \[\d+\]: 42/.test(back.replace(/(\d)\s+(?=\d)/g, '$1')), back);
}

async function engineOutput(page) {
    let t = await runCell(page, 0, ['plt.plot([1, 2])', "plt.title(r'$\\foo$')"].join('\n'));
    check('a figure that cannot be drawn reports an error', /VALUEERROR/i.test(t), t);

    t = await runCell(page, 0, 'factorial(2000)');
    check('integers above 4300 digits are displayed', !t.includes('object at 0x') && /Out \[\d+\]:/.test(t), t.slice(0, 120));

    t = await runCell(page, 0, ["print('kept')", 'a = []', 'a.append(a)', 'a'].join('\n'));
    check('a self-containing list is displayed', t.includes('[[...]]') && !/ERROR/.test(t), t.slice(0, 200));

    const started = Date.now();
    t = await runCell(page, 0, ['for i in range(200000):', '    print(i)'].join('\n'));
    check('flooding output is truncated quickly', t.includes('Output truncated') && Date.now() - started < 15000,
        `${Date.now() - started}ms`);
}

async function variableInspector(page) {
    await runCell(page, 0, 'E = 5');
    await clickButton(page, 'Variable Inspector');
    await sleep(500);
    await page.evaluate(() => {
        const row = [...document.querySelectorAll('button[title="Delete variable"]')]
            .map((b) => b.closest('.p-4'))
            .find((r) => r.querySelector('span.font-mono')?.textContent === 'E');
        row.querySelector('button[title="Delete variable"]').click();
    });
    await sleep(1000);
    const t = await runCell(page, 0, 'log(E)');
    check('deleting a variable restores the built-in it shadowed', /Out \[\d+\]: 1/.test(t), t);

    await clickButton(page, 'Define Variable');
    await sleep(500);
    await clickButton(page, '+ Specify individual assumptions');
    await sleep(300);
    for (const key of ['positive (', 'nonnegative (', 'nonpositive (', 'nonzero (']) {
        await page.evaluate((k) => {
            const label = [...document.querySelectorAll('[role="dialog"] label')].find((l) => l.innerText.startsWith(k));
            label.querySelector('input').click();
        }, key);
        await sleep(150);
    }
    await clickButton(page, 'Apply to Session');
    await sleep(1500);
    const dialog = await page.evaluate(() => document.querySelector('[role="dialog"]')?.innerText || '');
    check('a rejected definition shows a short message', dialog.includes('contradict') && !dialog.includes('Traceback'), dialog.slice(-200));
}

const SCENARIOS = [engineCrashRecovery, stopAcrossNotebooks, backgroundResult, engineOutput, variableInspector];

async function main() {
    console.log(`Robustness E2E against ${URL}`);
    const browser = await puppeteer.launch({
        executablePath: CHROME_PATH,
        headless: true,
        args: ['--no-sandbox', '--window-size=1440,900'],
    });
    try {
        for (const scenario of SCENARIOS) {
            const context = await browser.createBrowserContext();
            try {
                const page = await context.newPage();
                await page.setViewport({ width: 1440, height: 900 });
                page.on('dialog', (d) => void d.accept());
                await page.goto(URL, { waitUntil: 'domcontentloaded' });
                await waitForEngine(page);
                await sleep(1000);
                await scenario(page);
            } catch (err) {
                check(`${scenario.name} completed`, false, err.message);
            } finally {
                await context.close();
            }
        }
    } finally {
        await browser.close();
        const failed = results.filter((r) => !r.passed).length;
        console.log(`\n${results.length - failed}/${results.length} passed`);
        if (failed > 0) process.exitCode = 1;
    }
}

main();
