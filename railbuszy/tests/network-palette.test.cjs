const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const express = require('express');
const puppeteer = require('puppeteer');
const cheerio = require('cheerio');

const repo = path.resolve(__dirname, '../..');
const lines = { bp: '#708472', ccl: '#fa9e0d', dtl: '#005ec8', ewl: '#009645', nel: '#9d27b5',
    nsl: '#e2211c', pg: '#708472', sk: '#708472', tel: '#926437' };

test('all individual networks load their local line and palette styles after the shared theme', () => {
    for (const line of Object.keys(lines)) {
        const $ = cheerio.load(fs.readFileSync(path.join(repo, 'railbuszy', 'networks', `${line}.html`), 'utf8'));
        const styles = $('link[rel="stylesheet"]').map((index, link) => $(link).attr('href')).get();
        const local = `../css/networks/${line}.css`;
        const palette = '../css/networks/palette.css';
        assert.ok(styles.indexOf(local) > styles.indexOf('../css/style-buszy.css'), line);
        assert.ok(styles.indexOf(palette) > styles.indexOf(local), line);
        assert.equal(styles.some(style => style.includes('rail-buddy/css/networks')), false, line);
        assert.equal(fs.readFileSync(path.join(repo, 'railbuszy', 'css', 'networks', `${line}.css`), 'utf8'),
            fs.readFileSync(path.join(repo, 'rail-buddy', 'css', 'networks', `${line}.css`), 'utf8'), line);
    }
    const worker = fs.readFileSync(path.join(repo, 'railbuszy', 'service-worker.js'), 'utf8');
    assert.match(worker, /'palette\.css'\]\.map\(path => APP_PATH \+ 'css\/networks\/' \+ path\)/);
});

test('individual networks use Railbuszy surfaces in both themes without changing line accents', { timeout: 30000 }, async t => {
    const app = express();
    app.use(express.static(repo));
    const server = await new Promise(resolve => {
        const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    t.after(() => browser.close());
    const origin = `http://127.0.0.1:${server.address().port}`;
    const page = await browser.newPage();
    await page.setViewport({ width: 1200, height: 900 });
    await page.setBypassServiceWorker(true);
    await page.evaluateOnNewDocument(() => localStorage.setItem('theme-preference', 'light'));
    await page.setRequestInterception(true);
    page.on('request', request => request.url().startsWith(origin) ? request.continue() : request.abort());

    for (const [line, accent] of Object.entries(lines)) {
        await page.goto(`${origin}/railbuszy/networks/${line}.html`, { waitUntil: 'load' });
        await page.waitForSelector('.station-code');
        const rgb = hex => `rgb(${hex.slice(1).match(/../g).map(value => parseInt(value, 16)).join(', ')})`;
        const colors = () => page.evaluate(() => {
            const style = selector => getComputedStyle(document.querySelector(selector));
            return {
                root: getComputedStyle(document.documentElement).backgroundColor,
                diagram: style('.line-diagram').backgroundColor,
                description: style('.line-description').backgroundColor,
                summary: style('.port-summary').backgroundColor,
                dot: style('.station-dot').backgroundColor,
                accent: style('.station-code').backgroundColor,
                name: style('.station-name').color,
                link: style('.line-description .hyperlink').color
            };
        });
        const light = await colors();
        assert.equal(light.root, 'rgb(245, 250, 255)', line);
        assert.equal(light.diagram, 'rgb(255, 255, 255)', line);
        assert.equal(light.description, light.diagram, line);
        assert.equal(light.summary, light.diagram, line);
        assert.equal(light.dot, light.diagram, line);
        assert.equal(light.accent, rgb(accent), line);
        assert.equal(light.name, 'rgb(0, 0, 0)', line);
        assert.equal(light.link, 'rgb(27, 94, 114)', line);
        await page.evaluate(() => {
            localStorage.setItem('theme-preference', 'dark');
            document.documentElement.classList.add('dark-mode');
            document.body.classList.add('dark-mode');
        });
        await page.waitForFunction(() => getComputedStyle(document.querySelector('.line-diagram')).backgroundColor === 'rgb(43, 62, 73)', { timeout: 2000 });
        const dark = await colors();
        assert.equal(dark.root, 'rgb(15, 34, 44)', line);
        assert.equal(dark.diagram, 'rgb(43, 62, 73)', line);
        assert.equal(dark.description, dark.diagram, line);
        assert.equal(dark.summary, dark.diagram, line);
        assert.equal(dark.dot, dark.diagram, line);
        assert.equal(dark.accent, rgb(accent), line);
        assert.equal(dark.name, 'rgb(226, 237, 242)', line);
        assert.equal(dark.link, 'rgb(139, 211, 229)', line);
    }
});
