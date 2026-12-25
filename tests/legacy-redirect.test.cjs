const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const cheerio = require('cheerio');
const express = require('express');
const puppeteer = require('puppeteer');
const redirects = require('../js/legacy-redirect');

const root = path.resolve(__dirname, '..');

test('legacy roots, filenames, and deep links resolve to Railbuszy and preserve their suffix', () => {
    for (const alias of ['buszy', 'railbuddy', 'rail-buddy']) {
        for (const suffix of ['', '/', '/index.html', '.html']) {
            assert.equal(redirects.resolve(`/${alias}${suffix}`, '?from=old', '#section'), '/railbuszy/?from=old#section');
            assert.equal(redirects.resolve(`/nrfz-dev/${alias}${suffix}`), '/nrfz-dev/railbuszy/');
        }
    }
    assert.equal(redirects.resolve('/buszy/bus-service.html', '?service=12', '#stops'), '/railbuszy/bus-service.html?service=12#stops');
    assert.equal(redirects.resolve('/buszy/first-last.html'), '/railbuszy/first-last.html');
    assert.equal(redirects.resolve('/railbuddy/first-last.html'), '/railbuszy/rail-first-last.html');
    assert.equal(redirects.resolve('/rail-buddy/ann.html'), '/railbuszy/rail-announcements.html');
    assert.equal(redirects.resolve('/railbuddy/networks/nsl.html', '?line=NSL'), '/railbuszy/networks/nsl.html?line=NSL');
    assert.equal(redirects.resolve('/BUSZY/settings.html'), '/railbuszy/settings.html');
    for (const pathname of ['/railbuszy/', '/fin-track/', '/buszy-other/', '/railbuddyish/', '/missing/']) {
        assert.equal(redirects.resolve(pathname), null);
    }
});

test('all static alias entry points and the GitHub Pages fallback are published', () => {
    for (const alias of ['buszy', 'railbuddy', 'rail-buddy']) {
        for (const file of [`${alias}/index.html`, `${alias}.html`]) {
            const $ = cheerio.load(fs.readFileSync(path.join(root, file), 'utf8'));
            assert.equal($('link[rel="canonical"]').attr('href'), file.endsWith('/index.html') ? '../railbuszy/' : './railbuszy/');
            assert.match($('script').text(), /location\.search \+ location\.hash/);
        }
        assert.ok(fs.existsSync(path.join(root, alias, 'service-worker.js')));
    }
    const fallback = fs.readFileSync(path.join(root, '404.html'), 'utf8');
    assert.match(fallback, /js\/legacy-redirect\.js/);
    assert.match(fallback, /RailbuszyLegacyRedirect\.resolve/);
    assert.match(fs.readFileSync(path.join(root, 'server.js'), 'utf8'), /app\.use\(legacyRedirect\.middleware\)/);
    const finTrack = fs.readFileSync(path.join(root, 'fin-track', 'menu.html'), 'utf8');
    assert.match(finTrack, /\.\.\/railbuszy\/assets\/icon-512\.png/);
    assert.doesNotMatch(finTrack, /\.\.\/(?:buszy|rail-buddy)\/assets/);
});

test('Express sends permanent redirects while keeping legacy service workers at their own scope', async t => {
    const app = express();
    app.use(redirects.middleware);
    app.use(express.static(root));
    const server = await new Promise(resolve => {
        const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const origin = `http://127.0.0.1:${server.address().port}`;
    for (const alias of ['buszy', 'railbuddy', 'rail-buddy']) {
        for (const suffix of ['', '/', '/index.html', '.html']) {
            const response = await fetch(`${origin}/${alias}${suffix}?from=old`, { redirect: 'manual' });
            assert.equal(response.status, 301);
            assert.equal(response.headers.get('location'), '/railbuszy/?from=old');
        }
        const head = await fetch(`${origin}/${alias}/settings.html?from=old`, { method: 'HEAD', redirect: 'manual' });
        assert.equal(head.status, 301);
        assert.equal(head.headers.get('location'), '/railbuszy/settings.html?from=old');
        const worker = await fetch(`${origin}/${alias}/service-worker.js`);
        assert.equal(worker.status, 200);
        assert.equal(worker.headers.get('service-worker-allowed'), `/${alias}/`);
        assert.match(await worker.text(), /registration\.unregister/);
    }
    const deep = await fetch(`${origin}/railbuddy/first-last.html?station=ABC`, { redirect: 'manual' });
    assert.equal(deep.headers.get('location'), '/railbuszy/rail-first-last.html?station=ABC');
    assert.equal((await fetch(`${origin}/railbuszy/`)).status, 200);
    assert.equal((await fetch(`${origin}/fin-track/`)).status, 200);
    assert.equal((await fetch(`${origin}/missing/`)).status, 404);
});

test('GitHub Pages-style 404 redirects legacy deep links and leaves unrelated URLs alone', { timeout: 30000 }, async t => {
    const app = express();
    app.use(express.static(root));
    app.use((req, res) => res.status(404).sendFile(path.join(root, '404.html')));
    const server = await new Promise(resolve => {
        const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    t.after(() => browser.close());
    const origin = `http://127.0.0.1:${server.address().port}`;
    const page = await browser.newPage();
    await page.setBypassServiceWorker(true);
    await page.setRequestInterception(true);
    page.on('request', request => request.url().startsWith(origin) ? request.continue() : request.abort());
    for (const [oldPath, newPath] of [
        ['/buszy/?from=old#section', '/railbuszy/?from=old#section'],
        ['/railbuddy/index.html?from=old#section', '/railbuszy/?from=old#section'],
        ['/rail-buddy.html?from=old#section', '/railbuszy/?from=old#section'],
        ['/buszy/bus-service.html?service=12#stops', '/railbuszy/bus-service.html?service=12#stops'],
        ['/railbuddy/first-last.html?station=ABC', '/railbuszy/rail-first-last.html?station=ABC'],
        ['/rail-buddy/networks/nsl.html', '/railbuszy/networks/nsl.html']
    ]) {
        await page.goto(origin + oldPath, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(pathname => location.pathname + location.search + location.hash === pathname, {}, newPath);
    }
    const response = await page.goto(origin + '/unrelated/missing.html', { waitUntil: 'load' });
    assert.equal(response.status(), 404);
    assert.equal(await page.$eval('h1', element => element.textContent), 'Page not found');
    assert.equal(await page.$eval('#legacy-home', element => element.getAttribute('href')), '/');
});

test('legacy service workers unregister and navigate controlled windows to Railbuszy', async () => {
    for (const alias of ['buszy', 'railbuddy', 'rail-buddy']) {
        const handlers = {};
        let unregistered = false;
        let destination;
        const self = {
            registration: { scope: `https://example.test/${alias}/`, unregister: async () => { unregistered = true; } },
            clients: { matchAll: async () => [{ navigate: async url => { destination = url; } }] },
            skipWaiting: async () => {},
            addEventListener(name, handler) { handlers[name] = handler; }
        };
        vm.runInNewContext(fs.readFileSync(path.join(root, alias, 'service-worker.js'), 'utf8'), { self, URL });
        let install;
        handlers.install({ waitUntil(promise) { install = promise; } });
        await install;
        let activate;
        handlers.activate({ waitUntil(promise) { activate = promise; } });
        await activate;
        assert.equal(unregistered, true);
        assert.equal(destination, 'https://example.test/railbuszy/');
    }
});
