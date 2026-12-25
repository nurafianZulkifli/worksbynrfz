const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const cheerio = require('cheerio');

const repo = path.resolve(__dirname, '../..');
const sharedSource = fs.readFileSync(path.join(repo, 'js', 'announcements.js'), 'utf8');
const indicatorSource = fs.readFileSync(path.join(repo, 'railbuszy', 'js', 'ann-indicator.js'), 'utf8');
const annSource = fs.readFileSync(path.join(repo, 'railbuszy', 'js', 'ann.js'), 'utf8');
const workerSource = fs.readFileSync(path.join(repo, 'railbuszy', 'service-worker.js'), 'utf8');
const origin = 'https://example.test';
const jsonPath = '/nrfz-dev/announcements.json';
const currentDate = new Date().toISOString().slice(0, 10);
const item = { id: 'new', title: 'New title', body: 'Updated body', date: currentDate, dateLabel: 'Today', icon: 'fa-regular fa-thumbtack', href: 'settings.html', audiences: ['buszy'] };
const flush = () => new Promise(resolve => setImmediate(resolve));
const response = (data, status = 200) => ({ ok: status === 200, status, json: async () => data });

function storage() {
    const values = new Map();
    return {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, String(value))
    };
}

test('the shared renderer fetches fresh JSON and filters, sorts and renders the audience list', async () => {
    const list = { innerHTML: 'Loading announcements...' };
    const handlers = {};
    const requests = [];
    const document = {
        body: { dataset: {} }, currentScript: { src: origin + '/nrfz-dev/js/announcements.js' },
        readyState: 'loading', querySelectorAll: () => [list],
        addEventListener: (name, callback) => { handlers[name] = callback; },
        dispatchEvent: event => { handlers[event.type] = true; }
    };
    vm.runInNewContext(sharedSource, {
        document, location: { pathname: '/nrfz-dev/railbuszy/ann.html' }, URL, Event,
        fetch: async (url, options) => {
            requests.push({ url, cache: options.cache });
            return response([
                { ...item, id: 'older', title: 'Older', date: '2026-01-01', icon: '' },
                { ...item, id: 'rail', title: 'Rail only', audiences: ['rail-buddy'] },
                { ...item, id: 'shared', title: 'Shared', date: '2026-02-01', icon: '', audiences: undefined },
                item
            ]);
        }
    });
    handlers.DOMContentLoaded();
    await flush();
    assert.deepEqual(requests, [{ url: origin + jsonPath + '?live=1', cache: 'no-cache' }]);
    const $ = cheerio.load(list.innerHTML);
    assert.deepEqual($('[data-ann-id]').toArray().map(el => $(el).attr('data-ann-id')), ['new', 'shared', 'older']);
    assert.equal($('[data-ann-id="new"] .lg-ann').text().trim(), 'New title');
    assert.equal($('[data-ann-id="new"] p').text(), 'Updated body');
    assert.equal(handlers.sharedAnnouncementsLoaded, true);
});

test('the shared renderer can use the old canonical cache when a previous worker is offline', async () => {
    const list = { innerHTML: '' };
    const requests = [];
    const document = {
        body: { dataset: {} }, currentScript: { src: origin + '/nrfz-dev/js/announcements.js' },
        readyState: 'complete', querySelectorAll: () => [list], dispatchEvent() {}
    };
    vm.runInNewContext(sharedSource, {
        document, location: { pathname: '/nrfz-dev/railbuszy/ann.html' }, URL, Event,
        fetch: async (url, options) => {
            requests.push({ url, cache: options.cache });
            return url.endsWith('?live=1') ? response(null, 503) : response([item]);
        }
    });
    await flush();
    assert.deepEqual(requests.map(request => request.url), [origin + jsonPath + '?live=1', origin + jsonPath]);
    assert.equal(requests[1].cache, 'force-cache');
    assert.match(list.innerHTML, /New title/);
});

test('the service worker revalidates shared JSON and keeps a canonical offline copy', async () => {
    const handlers = {};
    const stored = new Map();
    const requests = [];
    let online = true;
    let current = response(item);
    const context = {
        URL, Response, Headers, console,
        self: { registration: { scope: origin + '/nrfz-dev/railbuszy/' }, location: { origin },
            addEventListener: (name, callback) => { handlers[name] = callback; }, skipWaiting() {}, clients: { claim() {} } },
        caches: { open: async () => ({
            put: async (key, value) => { stored.set(key, value); },
            match: async key => stored.get(key)
        }) },
        fetch: async (request, options) => {
            requests.push({ url: request.url, cache: options.cache });
            if (!online) throw new Error('offline');
            return current;
        }
    };
    vm.runInNewContext(workerSource, context);
    const run = async url => {
        let result;
        handlers.fetch({ request: { method: 'GET', url: origin + url }, respondWith: promise => { result = promise; } });
        return result;
    };

    stored.set(jsonPath, response({ id: 'stale' }));
    current.clone = () => current;
    assert.equal(await run(jsonPath + '?live=1'), current);
    assert.equal(stored.get(jsonPath), current);
    assert.deepEqual(requests, [{ url: origin + jsonPath + '?live=1', cache: 'no-cache' }]);

    online = false;
    assert.equal(await run(jsonPath), current);
    assert.equal(await run(jsonPath + '?live=1'), current);
    stored.clear();
    assert.equal((await run(jsonPath + '?live=1')).status, 503);
});

test('the unread indicator reads JSON, filters audiences and matches hashes from rendered announcements', async () => {
    const store = storage();
    const dots = [{ classList: { add() { this.visible = true; }, remove() { this.visible = false; } } }];
    const handlers = {};
    const requests = [];
    const document = {
        currentScript: { src: origin + '/nrfz-dev/railbuszy/js/ann-indicator.js' },
        readyState: 'loading', querySelector: () => null, querySelectorAll: () => dots,
        addEventListener: (name, callback) => { handlers[name] = callback; }
    };
    const window = { addEventListener() {} };
    const context = { document, window, localStorage: store, URL, console, fetch: async (url, options) => {
        requests.push({ url, cache: options.cache });
        return response([item, { ...item, id: 'rail', audiences: ['rail-buddy'] }]);
    } };
    vm.runInNewContext(indicatorSource, context);
    handlers.DOMContentLoaded();
    await flush();
    assert.deepEqual(requests, [{ url: origin + jsonPath + '?live=1', cache: 'no-cache' }]);
    assert.equal(store.getItem('buszy_has_unread'), 'true');
    assert.equal(dots[0].classList.visible, true);

    const heading = { textContent: ' New titleNEW', querySelector: () => ({ remove() { heading.textContent = ' New title'; } }) };
    const rendered = {
        getAttribute: key => key === 'data-ann-id' ? item.id : item.date,
        querySelector: selector => selector === '.lg-ann' ? { cloneNode: () => heading } : { textContent: item.body }
    };
    const annContext = { document: { addEventListener() {}, readyState: 'loading' }, localStorage: store };
    vm.runInNewContext(annSource + '\nglobalThis.itemHash = getItemHash;', annContext);
    store.setItem('buszy_ann_state', JSON.stringify({ new: { hash: annContext.itemHash(rendered) } }));
    handlers.DOMContentLoaded();
    await flush();
    assert.equal(store.getItem('buszy_has_unread'), 'false');
    assert.equal(dots[0].classList.visible, false);
});

test('the announcements page leaves unread state to the rendered list', async () => {
    const store = storage();
    const handlers = {};
    const requests = [];
    const document = {
        currentScript: { src: origin + '/nrfz-dev/railbuszy/js/ann-indicator.js' },
        readyState: 'loading', querySelector: () => ({}), querySelectorAll: () => [],
        addEventListener: (name, callback) => { handlers[name] = callback; }
    };
    vm.runInNewContext(indicatorSource, {
        document, window: { addEventListener() {} }, localStorage: store, URL, console,
        fetch: async url => { requests.push(url); }
    });
    handlers.DOMContentLoaded();
    await flush();
    assert.deepEqual(requests, []);
    assert.equal(store.getItem('buszy_has_unread'), null);
});
