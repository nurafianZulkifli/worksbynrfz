const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const express = require('express');
const puppeteer = require('puppeteer');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '..');
const workerSource = fs.readFileSync(path.join(appDir, 'service-worker.js'), 'utf8');

function loadWorker(scopePath, cacheApi = { open: async () => ({ put: async () => {} }) }) {
    const handlers = {};
    const origin = 'https://example.test';
    const context = {
        URL,
        console,
        Response,
        fetch: (...args) => global.fetch(...args),
        caches: cacheApi,
        self: {
            registration: { scope: origin + scopePath },
            location: { origin },
            addEventListener(type, handler) { handlers[type] = handler; },
            skipWaiting() {},
            clients: { claim() {} }
        }
    };
    vm.runInNewContext(workerSource + '\nglobalThis.workerInfo = { APP_PATH, BASE_PATH, CACHE_NAME, STATIC_ASSETS };', context);
    return { handlers, info: context.workerInfo, self: context.self };
}

for (const [scopePath, basePath] of [['/railbuszy/', '/'], ['/nrfz-dev/railbuszy/', '/nrfz-dev/']]) {
    test(`service worker isolates the app at ${scopePath}`, () => {
        const { handlers, info } = loadWorker(scopePath);
        assert.equal(info.APP_PATH, scopePath);
        assert.equal(info.BASE_PATH, basePath);
        assert.match(info.CACHE_NAME, /^railbuszy-cache-/);
        assert.ok(info.STATIC_ASSETS.includes(scopePath + 'index.html'));
        assert.ok(info.STATIC_ASSETS.includes(basePath + 'img/core-img/logo.png'));
        assert.ok(!info.STATIC_ASSETS.some(asset => asset.startsWith(basePath + 'buszy/')));

        for (const asset of info.STATIC_ASSETS) {
            const relativePath = asset.slice(basePath.length).split('?')[0];
            assert.ok(fs.existsSync(path.join(repoDir, relativePath)), `Missing precache asset: ${asset}`);
        }

        for (const url of [
            'https://example.test' + basePath + 'buszy/index.html',
            'https://other.test' + scopePath + 'index.html'
        ]) {
            let handled = false;
            handlers.fetch({
                request: { method: 'GET', url },
                respondWith() { handled = true; }
            });
            assert.equal(handled, false, `Worker should not intercept ${url}`);
        }
    });
}

test('service alerts display a notification for iOS web push', async () => {
    const { handlers, self } = loadWorker('/railbuszy/');
    let notification;
    self.registration.showNotification = async (title, options) => { notification = { title, options }; };
    let pending;
    handlers.push({
        data: { json: () => ({ title: 'Service alert', body: 'Update', data: { type: 'service-alert' } }) },
        waitUntil(promise) { pending = promise; }
    });
    assert.ok(pending);
    await pending;
    assert.equal(notification.title, 'Service alert');
    assert.equal(notification.options.tag, 'buszy-service-alert');
});

test('PWA initialization registers the current Railbuszy directory', () => {
    for (const pathname of ['/railbuszy/', '/nrfz-dev/railbuszy/search-buszy.html']) {
        let onLoad;
        let options;
        const window = {
            location: { href: 'https://example.test' + pathname },
            PWAHelper: class {
                constructor(config) { options = config; }
            },
            addEventListener(type, callback) { if (type === 'load') onLoad = callback; }
        };
        const source = fs.readFileSync(path.join(appDir, 'js', 'pwa-init.js'), 'utf8');
        vm.runInNewContext(source, { window, URL, console, PWAHelper: window.PWAHelper });
        onLoad();
        const appPath = new URL('./', window.location.href).pathname;
        assert.equal(options.appName, 'Railbuszy');
        assert.equal(options.scope, appPath);
        assert.equal(options.swPath, appPath + 'service-worker.js');
    }
});

test('home precaches its versioned navigation assets and does not override page theme colors', () => {
    const { info } = loadWorker('/railbuszy/');
    const home = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8');
    const manifest = JSON.parse(fs.readFileSync(path.join(appDir, 'manifest.json'), 'utf8'));
    for (const asset of ['css/style-buszy.css', 'css/ios-safari.css', 'js/mob-navtabs.js', 'buszy-subp.js', 'js/browser-theme.js']) {
        const reference = home.match(new RegExp(`(?:\\./)?${asset.replace('.', '\\.')}(?:\\?v=[\\d-]+)?`));
        assert.ok(reference, asset);
        const assetPath = reference[0].replace(/^\.\//, '');
        assert.ok(info.STATIC_ASSETS.includes(`/railbuszy/${assetPath}`), asset);
    }
    assert.ok(home.includes('css/main-page.css?v=20261222-3'));
    assert.ok(info.STATIC_ASSETS.includes('/railbuszy/css/main-page.css?v=20261222-3'));
    for (const asset of ['js/mob-navtabs.js', 'js/abs.js', 'js/pinned.js']) {
        assert.ok(info.STATIC_ASSETS.includes(`/railbuszy/${asset}?v=20261221-2`), asset);
    }
    assert.match(home, /manifest\.json\?v=[\d-]+/);
    assert.equal(manifest.name, 'Railbuszy');
    assert.equal(manifest.short_name, 'Railbuszy');
    assert.equal(manifest.id, 'buszy-v20260912');
    assert.equal(manifest.background_color, '#f5faff');
    assert.equal(manifest.theme_color, undefined);
    assert.match(home, /<script src="\.\/js\/browser-theme\.js"><\/script>/);
    assert.ok(home.indexOf('js/browser-theme.js') < home.indexOf('kit.fontawesome.com'));
});

test('the splash and install identity consistently use Railbuszy', () => {
    const home = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8');
    assert.match(home, /<span class="splash-name">Railbuszy<\/span>/);
    assert.match(home, /<img src="\.\/assets\/icon-512\.png" alt="Railbuszy" class="splash-icon" aria-hidden="true">/);
    assert.match(home, /<meta name="apple-mobile-web-app-title" content="Railbuszy">/);
    assert.match(home, /<title>Pinned Bus Stops \| Railbuszy<\/title>/);
    for (const page of ['history', 'our-networks', 'system-map', 'statistics', 'rail-announcements', 'rail-first-last']) {
        const html = fs.readFileSync(path.join(appDir, page + '.html'), 'utf8');
        assert.match(html, /<meta name="apple-mobile-web-app-title" content="Railbuszy">/, page);
        assert.match(html, /<link rel="manifest" href="\.\/manifest\.json">/, page);
    }
    const init = fs.readFileSync(path.join(appDir, 'js', 'pwa-init.js'), 'utf8');
    assert.match(init, /app_name: 'Railbuszy'/);
});

test('the home splash shows Railbuszy on a fresh visit and stays hidden on subsequent visits', { timeout: 30000 }, async t => {
    const app = express();
    app.use(express.static(repoDir));
    const server = await new Promise(resolve => {
        const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    t.after(() => browser.close());
    const origin = `http://127.0.0.1:${server.address().port}`;
    const page = await browser.newPage();
    await page.setBypassServiceWorker(true);
    await page.evaluateOnNewDocument(() => {
        localStorage.setItem('buszy-guide-done', '1');
        document.cookie = 'cookiebanner-accepted=1; path=/';
    });
    await page.setRequestInterception(true);
    page.on('request', request => request.url().startsWith(origin) ? request.continue() : request.abort());
    await page.goto(`${origin}/railbuszy/index.html`, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.$eval('#pwa-splash .splash-name', element => element.textContent), 'Railbuszy');
    assert.equal(await page.$eval('#pwa-splash', element => getComputedStyle(element).display), 'flex');
    await page.waitForFunction(() => !document.getElementById('pwa-splash'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    assert.equal(await page.$eval('#pwa-splash', element => getComputedStyle(element).display), 'none');
});

test('service worker revalidates home HTML and navigation assets online', async () => {
    const { handlers } = loadWorker('/railbuszy/');
    const originalFetch = global.fetch;
    const requests = [];
    global.fetch = async (request, options) => {
        requests.push({ request, options });
        return { status: 200, clone: () => ({}) };
    };
    try {
        for (const asset of ['index.html', 'css/style-buszy.css?v=20261221-1', 'js/mob-navtabs.js']) {
            let response;
            handlers.fetch({
                request: { method: 'GET', url: `https://example.test/railbuszy/${asset}` },
                respondWith(promise) { response = promise; }
            });
            await response;
        }
        assert.equal(requests.length, 3);
        assert.ok(requests.every(({ options }) => options.cache === 'no-cache'));
    } finally {
        global.fetch = originalFetch;
    }
});

test('offline navigation falls back only to the current app cache', async () => {
    const opened = [];
    const cached = { marker: 'current cache' };
    const { handlers, info } = loadWorker('/railbuszy/', {
        open: async name => {
            opened.push(name);
            return { match: async request => request.url.endsWith('index.html') ? cached : undefined };
        },
        match: async () => { throw new Error('must not search stale caches'); }
    });
    const originalFetch = global.fetch;
    global.fetch = async () => { throw new Error('offline'); };
    try {
        let response;
        handlers.fetch({
            request: { method: 'GET', url: 'https://example.test/railbuszy/index.html' },
            respondWith(promise) { response = promise; }
        });
        assert.equal(await response, cached);
        assert.deepEqual(opened, [info.CACHE_NAME]);
    } finally {
        global.fetch = originalFetch;
    }
});
