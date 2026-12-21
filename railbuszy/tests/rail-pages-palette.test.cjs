const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const express = require('express');
const puppeteer = require('puppeteer');
const cheerio = require('cheerio');

const repo = path.resolve(__dirname, '../..');
const pages = { history: 'history', statistics: 'stats', 'our-networks': 'our-networks', 'system-map': 'sys-map' };

test('rail menu pages load their local styles and shared palette, and the worker caches them', () => {
    for (const [page, style] of Object.entries(pages)) {
        const $ = cheerio.load(fs.readFileSync(path.join(repo, 'railbuszy', `${page}.html`), 'utf8'));
        const styles = $('link[rel="stylesheet"]').map((index, link) => $(link).attr('href')).get();
        const local = `./css/${style}.css`;
        assert.ok(styles.indexOf(local) > styles.indexOf('./css/style-buszy.css'), page);
        assert.ok(styles.indexOf('./css/rail-palette.css') > styles.indexOf(local), page);
        assert.equal(styles.some(href => href.includes('rail-buddy/css/' + style)), false, page);
        assert.equal(fs.readFileSync(path.join(repo, 'railbuszy', 'css', `${style}.css`), 'utf8'),
            fs.readFileSync(path.join(repo, 'rail-buddy', 'css', `${style}.css`), 'utf8'), page);
    }
    const worker = fs.readFileSync(path.join(repo, 'railbuszy', 'service-worker.js'), 'utf8');
    assert.match(worker, /'history\.css', 'stats\.css', 'our-networks\.css', 'sys-map\.css', 'rail-palette\.css'\]/);
    for (const file of fs.readdirSync(path.join(repo, 'railbuszy', 'assets', 'caplets'))) {
        assert.deepEqual(fs.readFileSync(path.join(repo, 'railbuszy', 'assets', 'caplets', file)),
            fs.readFileSync(path.join(repo, 'rail-buddy', 'assets', 'caplets', file)), file);
    }
});

test('rail menu pages match Railbuszy surfaces in light and dark modes', { timeout: 30000 }, async t => {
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
    await page.evaluateOnNewDocument(() => {
        localStorage.setItem('theme-preference', 'light');
        window.Chart = class { destroy() {} };
    });
    await page.setRequestInterception(true);
    page.on('request', request => request.url().startsWith(origin) ? request.continue() : request.abort());

    for (const name of Object.keys(pages)) {
        await page.goto(`${origin}/railbuszy/${name}.html`, { waitUntil: 'load' });
        const selector = name === 'history' ? '.no-incidents-reported'
            : name === 'statistics' ? '#delays-bar-chart > div'
            : name === 'our-networks' ? '.single-post-area .post-thumbnail'
            : '.sys-map img';
        await page.waitForSelector(selector);
        const colors = () => page.evaluate(({ name, selector }) => {
            const style = getComputedStyle(document.querySelector(selector));
            const root = getComputedStyle(document.documentElement).backgroundColor;
            if (name === 'history') return {
                root, card: style.backgroundColor, button: getComputedStyle(document.querySelector('#prev-month')).backgroundColor,
                text: style.color
            };
            if (name === 'statistics') return {
                root, chart: style.backgroundColor,
                mrt: getComputedStyle(document.querySelector('#mkbf-line-chart-mrt > div')).backgroundColor,
                lrt: getComputedStyle(document.querySelector('#mkbf-line-chart-lrt > div')).backgroundColor,
                caplet: getComputedStyle(document.querySelector('.chart-caplet')).borderColor
            };
            if (name === 'our-networks') return {
                root, title: getComputedStyle(document.querySelector('.post-title')).color,
                caplet: getComputedStyle(document.querySelector('.line-nsl')).backgroundImage
            };
            return { root, border: style.borderColor, src: document.querySelector(selector).getAttribute('src') };
        }, { name, selector });
        const light = await colors();
        assert.equal(light.root, 'rgb(245, 250, 255)', name);
        if (name === 'history') {
            assert.equal(light.card, 'rgb(255, 255, 255)');
            assert.equal(light.button, 'rgb(31, 132, 162)');
            assert.equal(light.text, 'rgb(19, 47, 59)');
        } else if (name === 'statistics') {
            assert.equal(light.chart, 'rgb(255, 255, 255)');
            assert.equal(light.mrt, light.chart);
            assert.equal(light.lrt, light.chart);
            assert.equal(light.caplet, 'rgb(255, 255, 255)');
        } else if (name === 'our-networks') {
            assert.equal(light.title, 'rgb(255, 255, 255)');
            assert.match(light.caplet, /\/railbuszy\/assets\/caplets\/NSLCap\.png/);
        } else {
            assert.equal(light.border, 'rgb(220, 229, 235)');
            assert.match(light.src, /system-map-lta\.png$/);
        }

        await page.evaluate(() => {
            localStorage.setItem('theme-preference', 'dark');
            document.documentElement.classList.add('dark-mode');
            document.body.classList.add('dark-mode');
        });
        if (name === 'history' || name === 'statistics') {
            await page.waitForFunction(selector => getComputedStyle(document.querySelector(selector)).backgroundColor === 'rgb(43, 62, 73)',
                { timeout: 2000 }, selector);
        }
        const dark = await colors();
        assert.equal(dark.root, 'rgb(15, 34, 44)', name);
        if (name === 'history') {
            assert.equal(dark.card, 'rgb(43, 62, 73)');
            assert.equal(dark.button, 'rgb(27, 94, 114)');
            assert.equal(dark.text, 'rgb(226, 237, 242)');
        } else if (name === 'statistics') {
            assert.equal(dark.chart, 'rgb(43, 62, 73)');
            assert.equal(dark.mrt, dark.chart);
            assert.equal(dark.lrt, dark.chart);
            assert.equal(dark.caplet, dark.chart);
        } else if (name === 'our-networks') {
            assert.equal(dark.title, light.title);
            assert.equal(dark.caplet, light.caplet);
        } else {
            assert.equal(dark.border, 'rgb(64, 84, 94)');
            await page.waitForFunction(() => document.querySelector('.sys-map img').getAttribute('src').endsWith('system-map-lta-dark.png'));
        }
    }
});
