const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const cheerio = require('cheerio');

const root = path.join(__dirname, '..');
const indicator = fs.readFileSync(path.join(root, 'js', 'alerts-indicator.js'), 'utf8');
const source = fs.readFileSync(path.join(root, 'js', 'train-alerts.js'), 'utf8');

function element(tag = 'div') {
    return {
        tag, children: [], attrs: {}, handlers: {}, text: '',
        set textContent(value) { this.text = String(value); this.children = []; },
        get textContent() { return this.text + this.children.map(child => child.textContent).join(''); },
        appendChild(child) { this.children.push(child); return child; },
        append(...children) { this.children.push(...children); },
        replaceChildren(...children) { this.children = children; this.text = ''; },
        setAttribute(name, value) { this.attrs[name] = value; },
        addEventListener(name, callback) { this.handlers[name] = callback; }
    };
}

function setup(options = {}) {
    const content = element();
    const updated = element();
    const events = {};
    const timers = new Map();
    const requests = [];
    const warnings = [];
    let timerId = 0;
    let now = 0;
    const document = {
        hidden: false, readyState: 'loading',
        getElementById(id) { return id === 'train-alerts-content' ? content : id === 'train-alerts-last-updated' ? updated : null; },
        createElement: element,
        createTextNode: value => ({ textContent: value }),
        addEventListener(name, callback) { (events[name] ||= []).push(callback); }
    };
    const window = { location: options.location || { hostname: 'example.com', origin: 'https://example.com', port: '' }, addEventListener(name, callback) { (events[name] ||= []).push(callback); } };
    const context = {
        document, window, console: { warn: (...args) => warnings.push(args) },
        AbortController: options.noAbort ? undefined : AbortController,
        fetch(url, settings) {
            const request = { url, settings };
            requests.push(request);
            return options.fetch ? options.fetch(request, requests.length) : new Promise(resolve => { request.resolve = resolve; });
        },
        setTimeout(callback, delay) { const id = ++timerId; timers.set(id, { callback, due: now + delay }); return id; },
        clearTimeout(id) { timers.delete(id); },
        setInterval(callback, delay) { const id = ++timerId; timers.set(id, { callback, due: now + delay, delay }); return id; },
        clearInterval(id) { timers.delete(id); }
    };
    vm.runInNewContext(indicator, context);
    vm.runInNewContext(source, context);
    return {
        content, updated, requests, warnings, context,
        select() { (events['buszy:train-alerts-selected'] || []).forEach(callback => callback()); },
        deselect() { (events['buszy:train-alerts-deselected'] || []).forEach(callback => callback()); },
        visibility(hidden) { document.hidden = hidden; (events.visibilitychange || []).forEach(callback => callback()); },
        advance(ms) {
            now += ms;
            for (const [id, timer] of timers) {
                if (timer.due <= now) {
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
const alert = (Status, content, date = '2026-12-23T10:00:00+08:00') => ({ Status, Message: { Content: content, CreatedDate: date } });

test('matches Rail Buddy line and severity logic, groups lines and excludes bus/general messages', async () => {
    const app = setup({ fetch: async () => response({ value: [
        alert(1, 'NSL major delay: https://example.com/updates'),
        alert(2, 'North-South Line minor delay'),
        alert(2, 'Bus services 2B and 8 are affected.'),
        alert(1, 'Train services are operating normally.'),
        alert(0, 'EWL major delay'),
        alert(2, 'BPLRT minor delay'),
        alert(1, 'Punggol LRT: service advisory'),
        alert(2, 'NSL major delay: https://example.com/updates')
    ] }) });
    app.select();
    await flush();
    assert.equal(app.content.attrs['aria-busy'], 'false');
    assert.deepEqual(app.content.children.map(card => card.className), [
        'list-group-item train-service-alert train-service-alert-major',
        'list-group-item train-service-alert train-service-alert-minor',
        'list-group-item train-service-alert train-service-alert-info'
    ]);
    assert.equal(app.content.children[0].children[0].children[1].textContent, 'North-South Line');
    assert.equal(app.content.children[0].children[0].children[0].src, './assets/caplets/NSLCap.png');
    assert.equal(app.content.children[0].children[1].textContent, 'Major service disruption');
    assert.equal(app.content.children[0].children.filter(child => child.className === 'train-service-alert-message').length, 2);
    const message = app.content.children[0].children[2];
    assert.equal(message.children[1].href, 'https://example.com/updates');
    assert.equal(message.children[1].target, '_blank');
    assert.equal(app.content.children[1].children[0].children[1].textContent, 'Bukit Panjang LRT');
    assert.equal(app.content.children[1].children[1].textContent, 'Minor service disruption');
    assert.equal(app.content.children[2].children[1].textContent, 'Service advisory');
    assert.match(app.updated.textContent, /^Last updated:/);
    assert.equal(app.context.hasTrainServiceAlerts({ value: [alert(2, 'Bus services 8 are affected.')] }), false);
    assert.equal(app.context.hasTrainServiceAlerts({ value: [alert(1, 'Sengkang LRT minor delay')] }), true);
});

test('preserves successful alerts through failed refreshes and clears them on a valid empty response', async () => {
    let count = 0;
    const app = setup({ fetch: async () => {
        count++;
        if (count === 1) return response([alert(2, 'EWL major delay')]);
        if (count === 2) return { ok: false, status: 503 };
        if (count === 3) return response({ unexpected: true });
        return response({ value: [] });
    } });
    app.select();
    await flush();
    const lastUpdated = app.updated.textContent;
    app.advance(5 * 60 * 1000);
    await flush();
    app.advance(5 * 60 * 1000);
    await flush();
    assert.equal(app.content.children[0].children[0].children[1].textContent, 'East-West Line');
    assert.equal(app.updated.textContent, lastUpdated);
    assert.equal(app.warnings.length, 2);
    app.advance(5 * 60 * 1000);
    await flush();
    assert.match(app.content.textContent, /No alerts at the moment\./);
    assert.equal(app.content.children.length, 1);
});

test('an empty train feed uses the same no-alerts design as bus alerts', async () => {
    for (const data of [{ value: [] }, { value: [alert(2, 'Bus services 8 are affected.')] }]) {
        const app = setup({ fetch: async () => response(data) });
        app.select();
        assert.equal(app.content.children[0].className, 'train-alert-status');
        assert.equal(app.content.children[0].textContent, 'Loading train service alerts...');
        await flush();
        const status = app.content.children[0];
        assert.equal(status.tag, 'div');
        assert.equal(status.className, 'no-alerts');
        assert.equal(status.children[0].className, 'fa-regular fa-check-circle');
        assert.equal(status.children[0].attrs['aria-hidden'], 'true');
        assert.equal(status.textContent.trim(), 'No alerts at the moment.');
        assert.equal(app.content.children.length, 1);
        assert.equal(app.content.attrs['aria-busy'], 'false');
    }
    const busAlerts = fs.readFileSync(path.join(root, 'js', 'bs-alerts.js'), 'utf8');
    assert.match(busAlerts, /class="no-alerts"[^>]*><i class="fa-regular fa-check-circle"><\/i>&nbsp;No alerts at the moment\./);
    const css = fs.readFileSync(path.join(root, 'css', 'updates.css'), 'utf8');
    assert.match(css, /body\.dark-mode \.no-alerts\s*\{[^}]*background-color:\s*#2b3e49/);
});

test('localhost fallback and stalled requests retain a retry path', async () => {
    const app = setup({ location: { hostname: 'localhost', port: '5500', origin: 'http://localhost:5500' }, fetch: async (request, count) => {
        if (count === 1) throw new Error('local unavailable');
        return response({ value: [] });
    } });
    app.select();
    await flush();
    assert.deepEqual(app.requests.map(request => request.url), ['http://localhost:3000/train-service-alerts', 'https://bat-lta-9eb7bbf231a2.herokuapp.com/train-service-alerts']);
    assert.match(app.content.textContent, /No alerts at the moment\./);

    const stalled = setup({ noAbort: true });
    stalled.select();
    stalled.advance(15000);
    await flush();
    assert.match(stalled.content.textContent, /unavailable/);
    const retry = stalled.content.children.find(child => child.tag === 'button');
    retry.handlers.click();
    assert.equal(stalled.requests.length, 2);
    stalled.requests[1].resolve(response({ value: [] }));
    await flush();
    assert.match(stalled.content.textContent, /No alerts at the moment\./);
});

test('reselecting restarts a stalled request and ignores a late response', async () => {
    const app = setup();
    app.select();
    app.select();
    assert.equal(app.requests.length, 2);
    assert.equal(app.requests[0].settings.signal.aborted, true);
    app.requests[1].resolve(response({ value: [] }));
    await flush();
    app.requests[0].resolve(response({ value: alert(2, 'TEL major delay') }));
    await flush();
    assert.match(app.content.textContent, /No alerts at the moment\./);
    app.deselect();
    app.advance(5 * 60 * 1000);
    assert.equal(app.requests.length, 2);
    app.select();
    app.visibility(true);
    app.visibility(false);
    assert.equal(app.requests.length, 4);
});

test('the updates page loads the shared indicator before train alerts and precaches both', () => {
    const $ = cheerio.load(fs.readFileSync(path.join(root, 'ann.html'), 'utf8'));
    const scripts = $('script[src]').toArray().map(el => $(el).attr('src'));
    assert.ok(scripts.indexOf('js/alerts-indicator.js?v=20261223-3') < scripts.indexOf('js/train-alerts.js?v=20261225-1'));
    assert.equal($('#train-alerts-last-updated').length, 1);
    assert.equal($('#train-alerts-last-updated').parent().attr('class'), 'ann-alerts-actions');
    assert.equal($('#alerts-last-updated-top').parent().attr('class'), 'ann-alerts-actions');
    assert.equal($('#train-alerts-last-updated').attr('style'), 'display: none;');
    assert.equal($('#train-alerts-last-updated').parent().parent().attr('class'), 'ann-alerts-header');
    const css = fs.readFileSync(path.join(root, 'css', 'updates.css'), 'utf8');
    assert.match(css, /\.ann-alerts-timestamp\s*\{[^}]*text-align:\s*right/);
    assert.match(css, /@media \(max-width: 768px\)\s*\{\s*\.page-title-wrapper \.ann-alerts-header\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
    assert.match(css, /\.ann-alerts-actions\s*\{[^}]*justify-content:\s*flex-end/);
    const serviceWorker = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
    assert.match(serviceWorker, /js\/train-alerts\.js\?v=20261225-1/);
    assert.match(serviceWorker, /js\/alerts-indicator\.js\?v=20261223-3/);
});
