const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const cheerio = require('cheerio');
const express = require('express');
const puppeteer = require('puppeteer');

const repo = path.resolve(__dirname, '../..');
const app = path.join(repo, 'railbuszy');
const pages = [
    ...fs.readdirSync(app).filter(file => file.endsWith('.html')),
    ...fs.readdirSync(path.join(app, 'networks')).filter(file => file.endsWith('.html')).map(file => `networks/${file}`)
];

test('all Railbuszy pages provide an early theme and media fallbacks', () => {
    for (const page of pages) {
        const $ = cheerio.load(fs.readFileSync(path.join(app, page), 'utf8').replace(/^\uFEFF/, ''));
        const theme = $('head script[src$="js/browser-theme.js"]');
        assert.equal(theme.length, 1, page);
        assert.equal(theme.attr('defer'), undefined, page);
        assert.equal(theme.attr('async'), undefined, page);
        assert.equal($('meta[name="color-scheme"]').attr('content'), 'light dark', page);
        assert.deepEqual($('meta[name="theme-color"]').map((_, meta) => [$(meta).attr('content'), $(meta).attr('media')]).get(),
            ['#f5faff', '(prefers-color-scheme: light)', '#0f222c', '(prefers-color-scheme: dark)'], page);
        const head = $.html($('head'));
        assert.ok(head.indexOf('js/browser-theme.js') < head.indexOf('<link rel="stylesheet"'), page);
        assert.ok(head.indexOf('js/browser-theme.js') < head.indexOf('kit.fontawesome.com'), page);
        assert.equal($('link[href*="ios-safari.css"]').attr('href').includes('v=20261225-1'), true, page);
    }
    const worker = fs.readFileSync(path.join(app, 'service-worker.js'), 'utf8');
    assert.match(worker, /APP_PATH \+ 'js\/browser-theme\.js'/);
    assert.match(worker, /APP_PATH \+ 'css\/ios-safari\.css\?v=20261225-1'/);
});

test('Safari surfaces stay in sync on cold loads, reloads, system changes and restored pages', { timeout: 30000 }, async t => {
    const serverApp = express();
    serverApp.use(express.static(repo));
    const server = await new Promise(resolve => {
        const listener = serverApp.listen(0, '127.0.0.1', () => resolve(listener));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    t.after(() => browser.close());
    const origin = `http://127.0.0.1:${server.address().port}`;
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.setBypassServiceWorker(true);
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await page.evaluateOnNewDocument(() => {
        if (!sessionStorage.getItem('theme-test-initialized')) {
            localStorage.setItem('theme-preference', 'dark');
            sessionStorage.setItem('theme-test-initialized', '1');
        }
        document.cookie = 'cookiebanner-accepted=1; path=/';
    });
    await page.setRequestInterception(true);
    page.on('request', request => request.url().startsWith(origin) ? request.continue() : request.abort());

    const theme = () => page.evaluate(() => ({
        mode: document.documentElement.style.colorScheme,
        bodyMode: document.body.style.colorScheme,
        rootDark: document.documentElement.classList.contains('dark-mode'),
        rootLight: document.documentElement.classList.contains('light-mode'),
        bodyDark: document.body.classList.contains('dark-mode'),
        colorScheme: document.querySelector('meta[name="color-scheme"]').content,
        colors: Array.from(document.querySelectorAll('meta[name="theme-color"]'), meta => [meta.content, meta.getAttribute('media')]),
        root: getComputedStyle(document.documentElement).backgroundColor,
        body: getComputedStyle(document.body).backgroundColor,
        status: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.content
    }));

    function expectTheme(actual, dark, status) {
        assert.equal(actual.mode, dark ? 'dark' : 'light');
        assert.equal(actual.bodyMode, actual.mode);
        assert.equal(actual.rootDark, dark);
        assert.equal(actual.rootLight, !dark);
        assert.equal(actual.bodyDark, dark);
        assert.equal(actual.colorScheme, actual.mode);
        assert.deepEqual(actual.colors, [[dark ? '#0f222c' : '#f5faff', null]]);
        assert.equal(actual.root, dark ? 'rgb(15, 34, 44)' : 'rgb(245, 250, 255)');
        assert.equal(actual.body, actual.root);
        if (status) assert.equal(actual.status, dark ? 'black-translucent' : 'default');
    }

    for (const name of ['bus-service', 'search-buszy', 'history', 'networks/bp']) {
        await page.goto(`${origin}/railbuszy/${name}.html`, { waitUntil: 'load' });
        expectTheme(await theme(), true, name === 'history');
        await page.reload({ waitUntil: 'domcontentloaded' });
        expectTheme(await theme(), true, name === 'history');
    }

    await page.goto(`${origin}/railbuszy/bus-service.html`, { waitUntil: 'load' });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
    expectTheme(await theme(), true);
    await page.evaluate(() => window.RailbuszyTheme.apply('system'));
    expectTheme(await theme(), false);
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await page.waitForFunction(() => document.documentElement.classList.contains('dark-mode'));
    expectTheme(await theme(), true);
    await page.evaluate(() => window.RailbuszyTheme.apply('light'));
    expectTheme(await theme(), false);
    await page.reload({ waitUntil: 'load' });
    expectTheme(await theme(), false);
    await page.evaluate(() => {
        localStorage.setItem('theme-preference', 'dark');
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    expectTheme(await theme(), true);

    await page.goto(`${origin}/railbuszy/settings.html`, { waitUntil: 'load' });
    await page.click('[data-theme-preference="light"]');
    expectTheme(await theme(), false);
    await page.click('[data-theme-preference="system"]');
    expectTheme(await theme(), true);
});
