const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const cheerio = require('cheerio');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'js', 'bs-alerts.js'), 'utf8');
const cacheKey = 'buszy_alerts_api_data';
const timestampKey = 'buszy_alerts_api_updated';

function createElement() {
    const element = {
        children: [], attributes: {}, handlers: {}, style: {}, textContent: '',
        set innerHTML(value) {
            this.markup = value;
            this.children = [];
            if (value.includes('class="error-message"')) {
                this.children.push({ tag: 'span', textContent: '' }, { tag: 'button', textContent: '', disabled: false, ...createElement() });
            }
        },
        get innerHTML() { return this.markup || ''; },
        setAttribute(key, value) { this.attributes[key] = value; },
        appendChild(child) { this.children.push(child); },
        addEventListener(name, callback) { this.handlers[name] = callback; },
        querySelector(selector) { return this.children.find(child => child.tag === selector) || null; }
    };
    return element;
}

function setup(options = {}) {
    const content = createElement();
    content.innerHTML = '<div class="alerts-loading">Loading Alerts...</div>';
    const updated = createElement();
    const stored = new Map(Object.entries(options.storage || {}));
    const documentEvents = {};
    const windowEvents = {};
    const timers = new Map();
    const requests = [];
    const dots = [];
    let timerId = 0;
    let time = 0;
    const localStorage = {
        getItem: key => stored.get(key) ?? null,
        setItem: (key, value) => stored.set(key, String(value))
    };
    const document = {
        hidden: false,
        getElementById: id => id === 'alerts-content' ? content : id === 'alerts-last-updated-top' ? updated : null,
        querySelector: () => null,
        createElement,
        addEventListener(name, callback) { (documentEvents[name] ||= []).push(callback); }
    };
    const window = {
        addEventListener(name, callback) { (windowEvents[name] ||= []).push(callback); }
    };
    const fetch = (url, settings) => {
        const request = { url, settings };
        requests.push(request);
        return options.fetch ? options.fetch(request, requests.length) : new Promise(resolve => { request.resolve = resolve; });
    };
    const context = {
        document, window, localStorage, fetch, console: { error() {}, warn() {} },
        AbortController: options.noAbort ? undefined : AbortController,
        ALERTS_CACHE_KEY: 'buszy_alerts_cache', ALERTS_HAS_ACTIVE_KEY: 'buszy_alerts_has_active',
        hasTrainServiceAlerts: records => records.some(record => Number(record.Status) === 1 && record.Message?.Content?.includes('train')),
        applyAlertsDots: value => dots.push(value),
        setTimeout(callback, delay) { const id = ++timerId; timers.set(id, { callback, due: time + delay }); return id; },
        clearTimeout(id) { timers.delete(id); },
        setInterval(callback, delay) { const id = ++timerId; timers.set(id, { callback, due: time + delay, delay }); return id; },
        clearInterval(id) { timers.delete(id); }
    };
    vm.runInNewContext(source, context);
    return {
        content, updated, stored, requests, dots, context, document, windowEvents,
        ready() { (documentEvents.DOMContentLoaded || []).forEach(callback => callback()); },
        visibility(hidden) { document.hidden = hidden; (documentEvents.visibilitychange || []).forEach(callback => callback()); },
        advance(ms) {
            time += ms;
            for (const [id, timer] of timers) {
                if (timer.due <= time) {
                    if (timer.delay) timer.due += timer.delay;
                    else timers.delete(id);
                    timer.callback();
                }
            }
        }
    };
}

const flush = () => new Promise(resolve => setImmediate(resolve));
const response = data => ({ ok: true, status: 200, json: async () => data });
const alert = (content, date = '2026-12-23T10:00:00+08:00') => ({ Status: 1, Message: { Content: content, CreatedDate: date } });
const bus = 'Bus services 2B and 8 are affected by a diversion.';

test('initial fetch is deduplicated and renders single-message bus alerts and updates indicators', async () => {
    const app = setup();
    app.ready();
    assert.equal(app.requests.length, 1);
    assert.equal(app.content.attributes['aria-busy'], 'true');
    assert.equal(app.requests[0].settings.cache, 'no-store');
    assert.ok(app.requests[0].settings.signal);
    assert.equal(app.context.fetchAndUpdateAlerts(), app.context.fetchAndUpdateAlerts());
    assert.equal(app.requests.length, 1);
    app.requests[0].resolve(response({ value: alert(bus) }));
    await flush();
    assert.equal(app.content.attributes['aria-busy'], 'false');
    assert.equal(app.content.children.length, 1);
    assert.match(app.content.children[0].innerHTML, /data-service-code="2B"/);
    assert.match(app.content.children[0].innerHTML, /data-service-code="8"/);
    assert.match(app.updated.textContent, /^Last updated:/);
    assert.deepEqual(app.dots, [true]);
    assert.equal(app.stored.get('buszy_alerts_has_active'), 'true');
    assert.ok(app.stored.get(timestampKey));
});

test('empty and train-only feeds clear loading without showing a bus alert', async () => {
    for (const data of [{ value: [] }, { value: null }, [alert('Train service is affected.')]]) {
        const app = setup({ fetch: async () => response(data) });
        app.ready();
        await flush();
        assert.match(app.content.innerHTML, /No alerts at the moment/);
        assert.equal(app.content.attributes['aria-busy'], 'false');
    }
});

test('HTTP and invalid responses show an actionable error instead of no alerts', async () => {
    for (const badResponse of [{ ok: false, status: 503 }, response({ unexpected: true })]) {
        const app = setup({ fetch: async () => badResponse });
        app.ready();
        await flush();
        assert.match(app.content.querySelector('span').textContent, /Failed to load alerts/);
        assert.equal(app.content.querySelector('button').textContent, '');
        assert.equal(app.content.attributes['aria-busy'], 'false');
        assert.equal(app.stored.has(cacheKey), false);
    }
});

test('a stalled request times out and retry can recover even without AbortController', async () => {
    const app = setup({ noAbort: true });
    app.ready();
    app.advance(14999);
    await flush();
    assert.match(app.content.innerHTML, /Loading Alerts/);
    app.advance(1);
    await flush();
    assert.match(app.content.querySelector('span').textContent, /Failed to load alerts/);
    assert.equal(app.content.attributes['aria-busy'], 'false');
    const button = app.content.querySelector('button');
    button.handlers.click({ currentTarget: button });
    assert.equal(button.disabled, true);
    assert.equal(button.textContent, 'Retrying...');
    assert.equal(app.requests.length, 2);
    app.requests[1].resolve(response({ value: [] }));
    await flush();
    assert.match(app.content.innerHTML, /No alerts at the moment/);
});

test('a stalled response body also times out and aborts the request', async () => {
    const app = setup({ fetch: async () => ({ ok: true, status: 200, json: () => new Promise(() => {}) }) });
    app.ready();
    await flush();
    app.advance(15000);
    await flush();
    assert.equal(app.requests[0].settings.signal.aborted, true);
    assert.match(app.content.querySelector('span').textContent, /Failed to load alerts/);
});

test('cached alerts appear immediately and remain visible when a refresh fails', async () => {
    const saved = { value: alert(bus) };
    const app = setup({ storage: { [cacheKey]: JSON.stringify(saved), [timestampKey]: '1700000000000' } });
    app.ready();
    assert.match(app.content.children[0].innerHTML, /data-service-code="2B"/);
    assert.match(app.updated.textContent, /^Saved alerts from:/);
    app.requests[0].resolve({ ok: false, status: 503 });
    await flush();
    assert.match(app.content.children[0].innerHTML, /data-service-code="2B"/);
    assert.match(app.updated.textContent, /^Saved alerts from:/);
    assert.equal(app.content.attributes['aria-busy'], 'false');
});

test('resuming aborts a stale request and ignores its late response', async () => {
    const app = setup();
    app.ready();
    app.visibility(true);
    app.visibility(false);
    assert.equal(app.requests[0].settings.signal.aborted, true);
    assert.equal(app.requests.length, 2);
    app.requests[1].resolve(response({ value: [] }));
    await flush();
    assert.match(app.content.innerHTML, /No alerts at the moment/);
    app.requests[0].resolve(response({ value: alert(bus) }));
    await flush();
    assert.match(app.content.innerHTML, /No alerts at the moment/);
    app.windowEvents.pageshow[0]({ persisted: true });
    assert.equal(app.requests.length, 3);
});

test('pressing Alerts forces a new request even if the previous one is stalled', async () => {
    const app = setup();
    app.ready();
    app.context.fetchAndUpdateAlerts(true);
    assert.equal(app.requests.length, 2);
    assert.equal(app.requests[0].settings.signal.aborted, true);
    app.requests[1].resolve(response({ value: alert(bus) }));
    await flush();
    assert.match(app.content.children[0].innerHTML, /data-service-code="2B"/);
    app.requests[0].resolve(response({ value: [] }));
    await flush();
    assert.match(app.content.children[0].innerHTML, /data-service-code="2B"/);
    const tabs = fs.readFileSync(path.join(root, 'js', 'ann.js'), 'utf8');
    assert.match(tabs, /fetchAndUpdateAlerts\(true\)/);
});

test('an in-memory snapshot survives a failed refresh when storage is unavailable', async () => {
    const app = setup({ fetch: async (request, count) => count === 1 ? response({ value: alert(bus) }) : { ok: false, status: 503 } });
    app.ready();
    await flush();
    app.context.localStorage.setItem = () => { throw new Error('Storage unavailable'); };
    app.context.localStorage.getItem = () => { throw new Error('Storage unavailable'); };
    await app.context.fetchAndUpdateAlerts();
    assert.match(app.content.children[0].innerHTML, /data-service-code="2B"/);
    assert.match(app.updated.textContent, /^Saved alerts from:/);
});

test('updates page uses the dedicated loader and the service worker precaches it', () => {
    const $ = cheerio.load(fs.readFileSync(path.join(root, 'ann.html'), 'utf8'));
    assert.equal($('#alerts-content').attr('aria-busy'), 'true');
    assert.equal($('script[src="js/bs-alerts.js?v=20261223-2"]').length, 1);
    const serviceWorker = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
    assert.match(serviceWorker, /js\/bs-alerts\.js\?v=20261223-2/);
});
