const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const cheerio = require('cheerio');

const app = path.resolve(__dirname, '..');
const transportSource = fs.readFileSync(path.join(app, 'js', 'transport-mode.js'), 'utf8');
const timingsSource = fs.readFileSync(path.join(app, 'js', 'train-timings.js'), 'utf8');
const locations = JSON.parse(fs.readFileSync(path.join(app, 'json', 'rail-station-locations.json'), 'utf8'));

function element() {
    const attributes = new Map();
    const listeners = new Map();
    const children = [];
    const classes = new Set();
    return {
        style: { setProperty() {} }, dataset: {}, hidden: false, textContent: '', innerHTML: '', value: '',
        classList: { add: name => classes.add(name), toggle(name, force) { if (force ?? !classes.has(name)) classes.add(name); else classes.delete(name); } },
        get href() { return attributes.get('href'); },
        set href(value) { attributes.set('href', String(value)); },
        get title() { return attributes.get('title'); },
        set title(value) { attributes.set('title', String(value)); },
        setAttribute(name, value) { attributes.set(name, String(value)); },
        getAttribute(name) { return attributes.get(name) ?? null; },
        removeAttribute(name) { attributes.delete(name); },
        addEventListener(name, handler) { listeners.set(name, handler); },
        fire(name, event = {}) { listeners.get(name)?.(event); },
        appendChild(child) { children.push(child); },
        get children() { return children; },
        querySelector() { return this.placeholder; },
        focus() {}
    };
}

function storage(saved) {
    const values = new Map(saved ? [['buszy_tt_station', saved]] : []);
    return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
}

function transport({ search = '?transport=rail', savedMode } = {}) {
    const ids = new Map();
    const get = id => { if (!ids.has(id)) ids.set(id, element()); return ids.get(id); };
    const tabs = ['rail', 'bus'].map(mode => { const tab = element(); tab.dataset.transportMode = mode; return tab; });
    const positions = [];
    const events = [];
    const listeners = {};
    const window = {
        location: { hostname: 'example.test', search },
        dispatchEvent(event) { events.push(event); },
        addEventListener(name, handler) { (listeners[name] ||= []).push(handler); }
    };
    const navigator = { geolocation: { getCurrentPosition(success, error, options) { positions.push({ success, error, options }); } } };
    const document = {
        getElementById: get,
        querySelector: () => null,
        querySelectorAll: selector => selector === '[data-transport-mode]' ? tabs : []
    };
    const localStorage = storage();
    if (savedMode) localStorage.setItem('buszy-transport-mode', savedMode);
    const fetch = async url => ({ ok: true, json: async () => url.includes('rail-station-locations') ? locations : [] });
    vm.runInNewContext(transportSource, {
        document, window, navigator, localStorage, fetch, URLSearchParams, console,
        CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } }
    });
    return {
        get, tabs, positions, events, localStorage,
        emit(name, event) { (listeners[name] || []).forEach(handler => handler(event)); }
    };
}

function timings(search = '', saved) {
    const ids = new Map();
    const get = id => { if (!ids.has(id)) ids.set(id, element()); return ids.get(id); };
    get('emptyStatePlaceholder').placeholder = element();
    const window = {
        location: new URL('https://example.test/railbuszy/train-timings.html' + search),
        addEventListener() {},
        history: { replaceState(state, title, url) { window.location = new URL(url); } }
    };
    const data = { services: [], stops: { NS5: 'Yew Tee', NS4: 'Choa Chu Kang' }, tt: { NS5: [], NS4: [] } };
    const fetch = async url => ({
        ok: true, headers: { get: () => new Date().toUTCString() },
        json: async () => url.endsWith('train-timetable.json') ? data : url.endsWith('smrt-station-codes.json') ? {} : []
    });
    const localStorage = storage(saved);
    vm.runInNewContext(timingsSource, {
        window, localStorage, fetch, URL, URLSearchParams, AbortController, console,
        document: { getElementById: get, addEventListener() {}, createElement: element },
        setTimeout() {}, clearTimeout() {}, setInterval() {}
    });
    return { get, window, localStorage };
}

test('nearby title contains the station code and name and starts as a disabled link', () => {
    const $ = cheerio.load(fs.readFileSync(path.join(app, 'index.html'), 'utf8'));
    const link = $('.train-nearby-station-title');
    assert.equal(link.prop('tagName'), 'A');
    assert.equal(link.attr('id'), 'nearest-train-link');
    assert.equal(link.attr('aria-disabled'), 'true');
    assert.equal(link.attr('href'), undefined);
    assert.equal(link.find('#nearest-train-code').length, 1);
    assert.equal(link.find('#nearest-train-name').length, 1);
});

test('the nearest station title links directly to its timings and is disabled during lookup', async () => {
    const fixture = transport();
    const link = fixture.get('nearest-train-link');
    assert.equal(link.getAttribute('aria-disabled'), 'true');
    fixture.positions[0].success({ coords: { latitude: 1.397535069362989, longitude: 103.7474051502354 } });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(fixture.get('nearest-train-name').textContent, 'Yew Tee');
    assert.equal(fixture.get('nearest-train-code').textContent, 'NS 5');
    assert.equal(link.href, 'train-timings.html?station=Yew%20Tee');
    assert.equal(link.title, 'View train timings for Yew Tee');
    assert.equal(link.getAttribute('aria-disabled'), 'false');
    fixture.get('train-locate-button').fire('click');
    assert.equal(link.getAttribute('href'), null);
    assert.equal(link.getAttribute('aria-disabled'), 'true');
    fixture.positions[1].error({ code: 1 });
    assert.equal(link.getAttribute('aria-disabled'), 'true');
    assert.match(fixture.get('nearest-train-status').textContent, /permission/);
});

test('transport mode remembers explicit Bus and Rail choices across home loads', () => {
    const html = fs.readFileSync(path.join(app, 'index.html'), 'utf8');
    assert.ok(html.indexOf('js/mob-navtabs.js') < html.indexOf('js/transport-mode.js'));
    assert.ok(html.indexOf('js/transport-mode.js') < html.indexOf('js/nbs.js'));
    const initial = transport({ search: '', savedMode: 'bus' });
    assert.equal(initial.get('pinned').hidden, false);
    assert.equal(initial.get('train-content').hidden, true);
    assert.equal(initial.positions.length, 0);
    initial.tabs[0].fire('click');
    assert.equal(initial.localStorage.getItem('buszy-transport-mode'), 'rail');
    assert.equal(initial.get('train-content').hidden, false);
    assert.equal(initial.events[0].detail.mode, 'rail');
    assert.equal(initial.positions.length, 1);
    const rail = transport({ search: '', savedMode: initial.localStorage.getItem('buszy-transport-mode') });
    assert.equal(rail.get('pinned').hidden, true);
    assert.equal(rail.get('train-content').hidden, false);
    assert.equal(rail.tabs[0].getAttribute('aria-selected'), 'true');
    assert.equal(rail.positions.length, 1);
    rail.tabs[1].fire('click');
    assert.equal(rail.localStorage.getItem('buszy-transport-mode'), 'bus');
    assert.equal(rail.get('pinned').hidden, false);
    assert.equal(rail.events[0].detail.mode, 'bus');
    const bus = transport({ search: '', savedMode: rail.localStorage.getItem('buszy-transport-mode') });
    assert.equal(bus.get('pinned').hidden, false);
    assert.equal(bus.tabs[1].getAttribute('aria-selected'), 'true');
    assert.equal(bus.positions.length, 0);
});

test('explicit transport links override a saved choice and synchronize other home tabs', () => {
    const fixture = transport({ search: '?transport=bus', savedMode: 'rail' });
    assert.equal(fixture.get('pinned').hidden, false);
    assert.equal(fixture.localStorage.getItem('buszy-transport-mode'), 'bus');
    fixture.localStorage.setItem('buszy-transport-mode', 'rail');
    fixture.emit('storage', { key: 'buszy-transport-mode' });
    assert.equal(fixture.get('train-content').hidden, false);
    assert.equal(fixture.positions.length, 1);
    fixture.localStorage.setItem('buszy-transport-mode', 'bus');
    fixture.emit('storage', { key: 'unrelated' });
    assert.equal(fixture.get('train-content').hidden, false);
    fixture.emit('pageshow', { persisted: true });
    assert.equal(fixture.get('pinned').hidden, false);
    assert.equal(fixture.positions.length, 1);
    fixture.localStorage.setItem('buszy-transport-mode', 'rail');
    fixture.emit('pageshow', { persisted: true });
    assert.equal(fixture.get('train-content').hidden, false);
    assert.equal(fixture.positions.length, 2);
    fixture.localStorage.removeItem('buszy-transport-mode');
    fixture.emit('storage', { key: null });
    assert.equal(fixture.get('pinned').hidden, false);
    const invalid = transport({ search: '?transport=other', savedMode: 'rail' });
    assert.equal(invalid.get('train-content').hidden, false);
    assert.equal(invalid.positions.length, 1);
});

test('nearby stations request fresh location automatically when rail is opened', async () => {
    const fixture = transport({ search: '', savedMode: 'rail' });
    assert.equal(fixture.positions.length, 1);
    assert.equal(fixture.positions[0].options.enableHighAccuracy, true);
    assert.equal(fixture.positions[0].options.maximumAge, 0);
    fixture.positions[0].success({ coords: { latitude: 1.397535069362989, longitude: 103.7474051502354 } });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(fixture.get('nearest-train-name').textContent, 'Yew Tee');
    assert.equal(fixture.get('nearest-train-code').textContent, 'NS 5');
});

test('train timings selects a linked station ahead of a saved station and supports manual selection', async () => {
    const fixture = timings('?station=Yew%20Tee', 'Choa Chu Kang');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(fixture.get('stationSearch').value, 'Yew Tee');
    assert.match(fixture.get('stationTitle').innerHTML, /Yew Tee/);
    assert.equal(fixture.get('contentSection').style.display, 'block');
    assert.equal(fixture.localStorage.getItem('buszy_tt_station'), 'Yew Tee');
    assert.equal(fixture.window.location.search, '?station=Yew%20Tee');
    fixture.get('stationSearch').value = 'Choa';
    fixture.get('stationSearch').fire('input');
    fixture.get('stationResults').children[0].fire('click');
    assert.equal(fixture.get('stationSearch').value, 'Choa Chu Kang');
    assert.equal(fixture.window.location.searchParams.get('station'), 'Choa Chu Kang');
    fixture.get('clearSearch').fire('click');
    assert.equal(fixture.window.location.searchParams.has('station'), false);
    assert.equal(fixture.localStorage.getItem('buszy_tt_station'), null);
});

test('train timings preserves saved selection without a link and reports an unknown linked station', async () => {
    const saved = timings('', 'Choa Chu Kang');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(saved.get('stationSearch').value, 'Choa Chu Kang');
    assert.equal(saved.window.location.search, '');
    const unknown = timings('?station=Missing', 'Choa Chu Kang');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(unknown.get('stationSearch').value, 'Missing');
    assert.equal(unknown.get('contentSection').style.display, 'none');
    assert.match(unknown.get('emptyStatePlaceholder').placeholder.textContent, /No station found for "Missing"/);
});
