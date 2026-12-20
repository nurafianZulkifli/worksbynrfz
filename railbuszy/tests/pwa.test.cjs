const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const appDir = path.resolve(__dirname, '..');
const repoDir = path.resolve(appDir, '..');
const workerSource = fs.readFileSync(path.join(appDir, 'service-worker.js'), 'utf8');

function loadWorker(scopePath) {
    const handlers = {};
    const origin = 'https://example.test';
    const context = {
        URL,
        console,
        Response,
        caches: {
            open: async () => ({ put: async () => {} })
        },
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
        assert.equal(options.scope, appPath);
        assert.equal(options.swPath, appPath + 'service-worker.js');
    }
});
