const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const cheerio = require('cheerio');

const repo = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(__dirname, '../js/nbs.js'), 'utf8');
const sharedSource = fs.readFileSync(path.join(__dirname, '../js/shared-arrivals.js'), 'utf8');
const mainSource = fs.readFileSync(path.join(__dirname, '../js/buszy-main.js'), 'utf8');
const server = fs.readFileSync(path.join(repo, 'server.js'), 'utf8');
const preloader = fs.readFileSync(path.join(__dirname, '../js/bus-stops-preloader.js'), 'utf8');
const mainStyles = fs.readFileSync(path.join(__dirname, '../css/main-page.css'), 'utf8');
const artStyles = fs.readFileSync(path.join(__dirname, '../css/art.css'), 'utf8');
const indexHtml = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const position = { latitude: 1.265311398584666, longitude: 103.8205573166953 };
const harbourFront = { BusStopCode: '14009', Description: 'HarbourFront Int', RoadName: 'Seah Im Rd', Latitude: 1.26703502614245, Longitude: 103.81901469907409 };
const stops = [
    { BusStopCode: '14129', Description: 'HarbourFront Stn Exit A', Latitude: 1.26607869101924, Longitude: 103.81977877391114 },
    { BusStopCode: '14121', Description: 'Opp HarbourFront Int', Latitude: 1.26591350024271, Longitude: 103.81925660621779 },
    { BusStopCode: '14141', Description: 'HarbourFront Stn/Vivocity', Latitude: 1.26552421466644, Longitude: 103.82211326846237 },
    { BusStopCode: '14119', Description: 'Opp VivoCity', Latitude: 1.26592360897281, Longitude: 103.8222827803663 },
    harbourFront,
    { BusStopCode: '14131', Description: 'Caribbean at Keppel Bay', Latitude: 1.26740130257465, Longitude: 103.81675441150337 },
    { BusStopCode: '14139', Latitude: 1.268, Longitude: 103.819 },
    { BusStopCode: '14151', Latitude: 1.2685, Longitude: 103.82 },
    { BusStopCode: '14161', Latitude: 1.2677, Longitude: 103.82 },
    { BusStopCode: '14171', Latitude: 1.268, Longitude: 103.821 }
];

function storage() {
    const values = new Map();
    return {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: key => values.delete(key)
    };
}

function element() {
    const classes = new Set();
    const listeners = {};
    const selectors = new Map();
    return {
        children: [], style: {}, dataset: {}, hidden: false, textContent: '',
        classList: {
            add: name => classes.add(name), remove: name => classes.delete(name),
            contains: name => classes.has(name), toggle: (name, force) => force ? classes.add(name) : classes.delete(name)
        },
        addEventListener: (type, handler) => { (listeners[type] ||= []).push(handler); },
        click() { this.fire('click', { preventDefault() {}, stopPropagation() {} }); },
        fire(type, event = {}) { (listeners[type] || []).forEach(handler => handler(event)); },
        querySelector(selector) {
            if (!selectors.has(selector)) selectors.set(selector, element());
            return selectors.get(selector);
        },
        querySelectorAll: () => [],
        getAttribute(name) {
            return this.dataset[name.replace(/^data-/, '').replace(/-([a-z])/g, (match, letter) => letter.toUpperCase())] ?? null;
        },
        getBoundingClientRect() {}, appendChild(child) { this.children.push(child); },
        set innerHTML(value) { this.html = value; if (!value) this.children = []; },
        get innerHTML() { return this.html; }
    };
}

function browser({ cached, allStops, api, preloader, busHidden = false } = {}) {
    const localStorage = storage();
    const sessionStorage = storage();
    if (cached) sessionStorage.setItem('nearbyBusStops', JSON.stringify(cached));
    if (allStops) localStorage.setItem('allBusStops', JSON.stringify({ value: allStops }));
    const nearby = element();
    nearby.classList.add('active');
    const container = element();
    container.parentElement = nearby;
    const status = element();
    const bus = element();
    bus.hidden = busHidden;
    const button = element();
    button.dataset.category = 'nearby';
    button.classList.add('active');
    button.closest = selector => selector.includes('.category-tab') ? button : null;
    const document = {
        readyState: 'complete', visibilityState: 'visible', listeners: {},
        getElementById(id) { return ({ 'nearby-content': nearby, 'bus-stops': container, 'nearby-location-status': status, pinned: bus })[id] || null; },
        querySelector(selector) { return selector === '.category-tab[data-category="nearby"]' ? button : null; },
        querySelectorAll(selector) { return selector === '.bus-stop' ? container.children : []; },
        createElement: () => element(),
        addEventListener(type, handler, options) { (this.listeners[type] ||= []).push({ handler, capture: options === true || options?.capture === true }); },
        fire(type, event = {}, capture = false) { (this.listeners[type] || []).filter(listener => listener.capture === capture).forEach(listener => listener.handler(event)); }
    };
    const fireButton = button.fire;
    button.fire = (type, event = {}) => {
        document.fire(type, { target: button, ...event }, true);
        fireButton(type, event);
    };
    const requests = [];
    const watches = [];
    const clearedWatches = [];
    const navigator = {
        userAgent: 'test',
        geolocation: {
            getCurrentPosition(success, error, options) { requests.push({ success, error, options }); },
            watchPosition(success, error, options) { const id = watches.length; watches.push({ success, error, options }); return id; },
            clearWatch(id) { clearedWatches.push(id); }
        }
    };
    const urls = [];
    const window = {
        location: { href: 'https://example.test/railbuszy/' }, listeners: {},
        addEventListener(type, handler) { (this.listeners[type] ||= []).push(handler); },
        fire(type, event = {}) { (this.listeners[type] || []).forEach(handler => handler(event)); }
    };
    if (preloader) window.BusStopsPreloader = preloader;
    const context = {
        window, document, navigator, localStorage, sessionStorage, URL, URLSearchParams, console: { log() {}, warn() {}, error() {} },
        setTimeout() {}, clearTimeout() {}, setInterval() {}, clearInterval() {},
        fetch: async url => {
            urls.push(new URL(url));
            return api ? api(new URL(url)) : { ok: true, json: async () => [] };
        }
    };
    vm.runInNewContext(sharedSource, context);
    vm.runInNewContext(source, context);
    return { context, window, document, nearby, container, status, button, bus, requests, watches, clearedWatches, urls, sessionStorage };
}

function positionAt(coords = position, accuracy = 10) {
    return { coords: { ...coords, accuracy } };
}

function apiStops(data, radius = 1) {
    const result = data.filter(stop => {
        const d = Math.hypot((stop.Latitude - position.latitude) * 111, (stop.Longitude - position.longitude) * 111);
        return d <= radius;
    }).slice(0, 4);
    return { ok: true, json: async () => result };
}

test('home service timings use the same 20px size as art at mobile and wider widths', () => {
    const timings = [...mainStyles.matchAll(/\.bus-stop-arrivals-summary \.bus-time\s*\{([^}]+)\}/g)];
    const sizes = timings.map(([, declarations]) => declarations.match(/font-size:\s*(\d+)px/)?.[1]);
    assert.deepEqual(sizes, ['20', '20']);
    assert.match(artStyles, /\.card \.card-content-art span\s*\{\s*font-size:\s*20px;/);
});

test('nearby ranking includes HarbourFront Int from the station area and caps results', () => {
    const { context } = browser();
    const ranked = context.rankNearbyStops([...stops].reverse(), position.latitude, position.longitude, 1);
    assert.equal(ranked.length, 8);
    assert.equal(ranked[0].BusStopCode, '14129');
    assert.equal(ranked[4].BusStopCode, '14009');
    assert.ok(ranked[4].distance > 0.2 && ranked[4].distance < 0.3);
    assert.ok(ranked.every(stop => stop.distance <= 0.45));
    assert.equal(context.rankNearbyStops([harbourFront, harbourFront], position.latitude, position.longitude, 1).length, 1);
});

test('nearby stops include exactly 450 m and exclude farther stops even with a wider requested radius', () => {
    const { context } = browser();
    const stops = [
        { BusStopCode: '449', distance: 0.449 },
        { BusStopCode: '450', distance: 0.45 },
        { BusStopCode: '451', distance: 0.451 },
        { BusStopCode: '900', distance: 0.9 },
        { BusStopCode: 'invalid', distance: undefined }
    ];
    const ranked = context.rankNearbyStops(stops, position.latitude, position.longitude, 10);
    assert.deepEqual(Array.from(ranked, stop => stop.BusStopCode), ['449', '450']);
    assert.equal(context.rankNearbyStops(stops, position.latitude, position.longitude, 0.4495).length, 1);
    const coordinates = [
        { BusStopCode: 'near', Latitude: 0, Longitude: 449.999 / 6371000 * 180 / Math.PI },
        { BusStopCode: 'far', Latitude: 0, Longitude: 450.001 / 6371000 * 180 / Math.PI }
    ];
    assert.deepEqual(Array.from(context.rankNearbyStops(coordinates, 0, 0), stop => stop.BusStopCode), ['near']);
});

test('the nearby button has a refresh cue and a pulse that respects reduced motion', () => {
    const $ = cheerio.load(indexHtml);
    const button = $('[data-category="nearby"]');
    assert.match(button.attr('title'), /tap when selected to refresh/i);
    assert.match(button.attr('aria-label'), /tap when selected to refresh/i);
    assert.match(mainStyles, /\.category-tab\[data-category="nearby"\]\.active::after\s*\{[^}]*animation:\s*nearby-refresh-pulse/);
    assert.match(mainStyles, /@keyframes nearby-refresh-pulse/);
    assert.match(mainStyles, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.list-section-header \.category-tab\[data-category="nearby"\]\.active::after\s*\{\s*animation:\s*none/);
});

test('cached stops beyond 450 m are removed even if their stored distance is stale', () => {
    const far = { ...harbourFront, BusStopCode: 'far', Latitude: 1.27, Longitude: 103.82, distance: 0.1 };
    const fixture = browser({ cached: {
        stops: [far, { BusStopCode: 'far-without-coordinates', distance: 0.451 }, { BusStopCode: 'near', distance: 0.45 }],
        ...position, timestamp: Date.now()
    } });
    assert.equal(fixture.requests.length, 0);
    assert.deepEqual(fixture.container.children.map(card => card.dataset.busStopCode), ['near']);
    const empty = browser({ cached: { stops: [far], ...position, timestamp: Date.now() } });
    assert.equal(empty.container.children.length, 0);
    assert.match(empty.container.innerHTML, /No bus stops found within 450 m/);
});

test('nearby API requests eight stops and renders the interchange beyond the old four-stop cap', async () => {
    const { requests, container, urls } = browser({ api: () => ({ ok: true, json: async () => stops }) });
    requests[0].success(positionAt());
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(urls[0].searchParams.get('limit'), '8');
    assert.equal(urls[0].searchParams.get('radius'), '0.45');
    assert.equal(container.children.length, 8);
    assert.ok(container.children[4].innerHTML.includes('HarbourFront Int'));
    assert.ok(!container.children.some(card => card.dataset.busStopCode === '14131'));
});

test('legacy four-stop API results are completed from the cached bus stop dataset', async () => {
    const { requests, container } = browser({
        allStops: stops, preloader: {}, api: () => apiStops(stops)
    });
    requests[0].success(positionAt());
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(container.children.length, 8);
    assert.ok(container.children.some(card => card.dataset.busStopCode === '14009'));
});

test('a legacy API triggers and reuses the preloader when the local dataset is missing', async () => {
    let loads = 0;
    const fixture = browser({
        preloader: { async preload() { loads++; fixture.context.localStorage.setItem('allBusStops', JSON.stringify(stops)); return true; } },
        api: () => apiStops(stops)
    });
    fixture.requests[0].success(positionAt());
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(loads, 1);
    assert.ok(fixture.container.children.some(card => card.dataset.busStopCode === '14009'));
});

test('old and expired caches do not suppress fresh location; a current cache is restored', () => {
    for (const cached of [[harbourFront], { stops, ...position, timestamp: Date.now() - 180000 }]) {
        const fixture = browser({ cached });
        assert.equal(fixture.requests.length, 1);
        assert.equal(fixture.requests[0].options.maximumAge, 0);
    }
    const fixture = browser({ cached: { stops, ...position, timestamp: Date.now() } });
    assert.equal(fixture.requests.length, 0);
    assert.equal(fixture.watches.length, 1);
    assert.equal(fixture.container.children.length, 8);
});

test('clicking a cached nearby accordion only toggles it; the arrival link remains explicit', () => {
    const fixture = browser({ cached: { stops, ...position, timestamp: Date.now() } });
    const card = fixture.container.children[0];
    const button = card.querySelector('.bus-stop-collapsible-btn');
    const collapse = card.querySelector('.bus-stop-options-collapse');
    const summary = collapse.querySelector('.bus-stop-arrivals-summary');
    summary.closest = () => null;
    const initialUrl = fixture.window.location.href;

    vm.runInNewContext(mainSource, fixture.context);
    fixture.document.fire('DOMContentLoaded');
    card.click();
    assert.equal(collapse.classList.contains('show'), true);
    assert.equal(button.classList.contains('active'), true);
    assert.equal(fixture.window.location.href, initialUrl);

    button.click();
    assert.equal(collapse.classList.contains('show'), false);
    assert.equal(button.classList.contains('active'), false);
    assert.equal(fixture.window.location.href, initialUrl);

    const $ = cheerio.load(card.innerHTML);
    assert.equal($('.open-art-btn').attr('href'), './art.html?BusStopCode=14129');
});

test('tracking refreshes after moving and ignores small changes or stale callbacks', async () => {
    const fixture = browser({ cached: { stops, ...position, timestamp: Date.now() },
        api: () => ({ ok: true, json: async () => stops }) });
    const watch = fixture.watches[0];
    watch.success(positionAt({ latitude: position.latitude + 0.0001, longitude: position.longitude }));
    assert.equal(fixture.urls.length, 0);
    const moved = { latitude: position.latitude + 0.002, longitude: position.longitude };
    watch.success(positionAt(moved, 180));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(fixture.urls.length, 1);
    assert.equal(Number(fixture.urls[0].searchParams.get('latitude')), moved.latitude);
    assert.match(fixture.status.textContent, /180 m/);
    fixture.document.fire('visibilitychange');
    assert.equal(fixture.requests.length, 0);
    fixture.button.fire('click');
    assert.equal(fixture.requests.length, 1);
    fixture.requests[0].success(positionAt());
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(fixture.urls.length, 2);
});

test('switching tabs stops location tracking and does not refresh when returning to nearby', () => {
    const fixture = browser({ cached: { stops, ...position, timestamp: Date.now() } });
    assert.equal(fixture.watches.length, 1);
    const otherTab = element();
    otherTab.dataset.category = 'pinned';
    otherTab.closest = selector => selector.includes('.category-tab') ? otherTab : null;
    fixture.document.fire('click', { target: otherTab }, true);
    assert.deepEqual(fixture.clearedWatches, [0]);
    fixture.button.classList.remove('active');
    fixture.nearby.classList.remove('active');
    fixture.document.fire('click', { target: fixture.button }, true);
    assert.equal(fixture.requests.length, 0);
    assert.equal(fixture.watches.length, 1);
    fixture.button.classList.add('active');
    fixture.nearby.classList.add('active');
    fixture.button.fire('click');
    assert.equal(fixture.requests.length, 1);
    fixture.requests[0].success(positionAt());
    assert.equal(fixture.watches.length, 2);
});

test('switching transport or browser tabs stops tracking without automatically refreshing on return', () => {
    const fixture = browser({ cached: { stops, ...position, timestamp: Date.now() } });
    const railTab = element();
    railTab.dataset.transportMode = 'rail';
    railTab.closest = selector => selector.includes('[data-transport-mode]') ? railTab : null;
    fixture.document.fire('click', { target: railTab }, true);
    assert.deepEqual(fixture.clearedWatches, [0]);
    fixture.document.visibilityState = 'hidden';
    fixture.document.fire('visibilitychange');
    fixture.document.visibilityState = 'visible';
    fixture.document.fire('visibilitychange');
    fixture.window.fire('pageshow', { persisted: true });
    assert.equal(fixture.requests.length, 0);
    assert.equal(fixture.watches.length, 1);
    fixture.button.fire('click');
    assert.equal(fixture.requests.length, 1);
    fixture.requests[0].success(positionAt());
    assert.equal(fixture.watches.length, 2);
    fixture.window.fire('pagehide');
    assert.deepEqual(fixture.clearedWatches, [0, 1]);
});

test('restored Rail mode does not request bus location until Bus is selected', () => {
    const fixture = browser({ busHidden: true });
    assert.equal(fixture.requests.length, 0);
    fixture.window.fire('buszy:transport-mode-change', { detail: { mode: 'rail' } });
    assert.equal(fixture.requests.length, 0);
    fixture.bus.hidden = false;
    fixture.window.fire('buszy:transport-mode-change', { detail: { mode: 'bus' } });
    assert.equal(fixture.requests.length, 1);
    fixture.window.fire('buszy:transport-mode-change', { detail: { mode: 'bus' } });
    assert.equal(fixture.requests.length, 1);
    fixture.window.fire('buszy:transport-mode-change', { detail: { mode: 'rail' } });
    fixture.bus.hidden = true;
    fixture.requests[0].success(positionAt());
    assert.equal(fixture.watches.length, 0);
    fixture.bus.hidden = false;
    fixture.window.fire('buszy:transport-mode-change', { detail: { mode: 'bus' } });
    assert.equal(fixture.requests.length, 2);
    fixture.requests[1].success(positionAt());
    assert.equal(fixture.watches.length, 1);
});

test('manual refresh bypasses caches and retries transient location errors without stale GPS', () => {
    const fixture = browser({ cached: { stops, ...position, timestamp: Date.now() } });
    fixture.button.fire('click');
    assert.equal(fixture.requests.length, 1);
    fixture.requests[0].error({ code: 3, message: 'timeout' });
    assert.equal(fixture.requests.length, 2);
    assert.equal(fixture.requests[1].options.enableHighAccuracy, false);
    assert.equal(fixture.requests[1].options.maximumAge, 0);
    fixture.requests[1].error({ code: 2, message: 'unavailable' });
    assert.match(fixture.container.innerHTML, /Unable to retrieve/);
    fixture.button.fire('click');
    fixture.requests[2].error({ code: 1, message: 'denied' });
    assert.equal(fixture.requests.length, 3);
    assert.match(fixture.container.innerHTML, /enable it in your browser settings/);
});

test('service summaries retain the next available bus and its own load and type', async () => {
    const services = { Services: [
        { ServiceNo: '302', NextBus: { EstimatedArrival: '2026-12-20T13:00:00+08:00', Load: 'SEA', Type: 'SD' }, NextBus2: { EstimatedArrival: '2026-12-20T13:10:00+08:00', Load: 'LSD', Type: 'DD' }, NextBus3: { EstimatedArrival: '2026-12-20T13:20:00+08:00' } },
        { ServiceNo: '979', NextBus: { EstimatedArrival: '' }, NextBus2: { EstimatedArrival: '2026-12-20T13:05:00+08:00', Load: 'SDA', Type: 'BD' }, NextBus3: { EstimatedArrival: '2026-12-20T13:15:00+08:00', Load: 'SEA', Type: 'SD' } },
        { ServiceNo: '1', NextBus: { EstimatedArrival: '2026-12-20T13:03:00+08:00' }, NextBus2: {}, NextBus3: { EstimatedArrival: '2026-12-20T13:25:00+08:00' } },
        { ServiceNo: '2', NextBus: { EstimatedArrival: '2026-12-20T13:04:00+08:00' }, NextBus2: {}, NextBus3: {} },
        { ServiceNo: '3', NextBus: {}, NextBus2: {}, NextBus3: {} }
    ] };
    const fixture = browser({ api: url => url.pathname === '/bus-arrivals'
        ? { ok: true, json: async () => services } : { ok: true, json: async () => [] } });
    const arrivals = await fixture.context.getArrivalSummaryForStop('45389');
    assert.equal(arrivals.length, 4);
    assert.equal(arrivals[0].serviceNo, '302');
    assert.equal(arrivals[0].load, 'SEA');
    assert.equal(arrivals[0].next.load, 'LSD');
    assert.equal(arrivals[0].next.type, 'DD');
    const second = arrivals.find(arrival => arrival.serviceNo === '979');
    assert.equal(second.eta, services.Services[1].NextBus2.EstimatedArrival);
    assert.equal(second.next.type, 'SD');
    assert.equal(arrivals.find(arrival => arrival.serviceNo === '1').next.eta, services.Services[2].NextBus3.EstimatedArrival);
    assert.equal(arrivals.find(arrival => arrival.serviceNo === '2').next, null);
    const $ = cheerio.load(fixture.context.renderArrivalSummary(arrivals));
    assert.equal($('.busNo-card').length, 4);
    assert.equal($('.arrival-timing-next').length, 3);
    assert.equal($('.arrival-timing-next .arrival-next-label').length, 0);
    assert.equal($('.arrival-timing-next').first().attr('aria-label'), 'Next bus');
    assert.match($('.arrival-timing-next .load-indicator').first().attr('class'), /lsd/);
    assert.match($('.arrival-timing-next .load-indicator i').first().attr('class'), /fa-lta-dd/);
    assert.equal($('.arrival-svc-toggle').first().attr('data-svc'), '302');
    assert.equal($('.busNo-card').filter((i, el) => $(el).find('.arrival-svc-no').text() === '2').find('.arrival-timing-next').length, 0);
    assert.deepEqual(await fixture.context.getArrivalSummaryForStop('45389'), arrivals);
    assert.equal(fixture.urls.filter(url => url.pathname === '/bus-arrivals').length, 2);
});

test('arrival requests coalesce only while in flight and refresh on the next tick', async () => {
    const pending = [];
    const fixture = browser({ api: url => url.pathname === '/bus-arrivals'
        ? new Promise(resolve => pending.push(resolve)) : { ok: true, json: async () => [] } });
    const first = fixture.context.getArrivalSummaryForStop('45389');
    const second = fixture.context.getArrivalSummaryForStop('45389');
    assert.equal(fixture.urls.filter(url => url.pathname === '/bus-arrivals').length, 1);
    pending[0]({ ok: true, json: async () => ({ Services: [{ ServiceNo: '302', NextBus: { EstimatedArrival: '2026-12-20T13:00:00+08:00' } }] }) });
    const initial = await Promise.all([first, second]);
    assert.equal(initial[0][0].eta, initial[1][0].eta);
    const refreshed = fixture.context.getArrivalSummaryForStop('45389');
    assert.equal(fixture.urls.filter(url => url.pathname === '/bus-arrivals').length, 2);
    pending[1]({ ok: true, json: async () => ({ Services: [{ ServiceNo: '302', NextBus: { EstimatedArrival: '2026-12-20T13:01:00+08:00' } }] }) });
    assert.equal((await refreshed)[0].eta, '2026-12-20T13:01:00+08:00');
});

test('home and art use the same synchronized minute boundary', () => {
    const fixture = browser();
    const shared = fixture.window.SharedArrivals;
    const artSource = fs.readFileSync(path.join(__dirname, '../js/art.js'), 'utf8');
    const formatter = artSource.slice(artSource.indexOf('function formatArrivalTimeOrArr('), artSource.indexOf('// ****************************', artSource.indexOf('function formatArrivalTimeOrArr(')));
    const art = { window: fixture.window, localStorage: fixture.context.localStorage };
    vm.runInNewContext(formatter, art);
    fixture.context.localStorage.setItem('timeFormat', 'mins');
    const now = new Date('2026-12-20T13:00:00+08:00');
    for (const seconds of [0, 59, 60, 61, 119, 120, 301]) {
        const eta = new Date(now.getTime() + seconds * 1000).toISOString();
        assert.equal(shared.formatArrivalTimeOrArr(eta, now), art.formatArrivalTimeOrArr(eta, now));
    }
    assert.match(shared.formatArrivalTimeOrArr(new Date(now.getTime() + 59000).toISOString(), now), /arrival-now/);
    assert.match(shared.formatArrivalTimeOrArr(new Date(now.getTime() + 60000).toISOString(), now), /^1<span class="mins"> min/);
    const serverTime = new Date().toISOString();
    shared.synchronizeArrivalTime({ serverTime });
    const offset = fixture.window.__timeOffset;
    assert.ok(Math.abs(offset) < 1000);
    shared.synchronizeArrivalTime({ serverTime: new Date(Date.now() - 10000).toISOString() });
    assert.equal(fixture.window.__timeOffset, offset);
});

test('service summary cards show the destination and operator and preserve their options while refreshing', async () => {
    const service = { n: '302', op: 'SMRT', te: 'Choa Chu Kang Int', direction_routes: { 1: { te: 'Choa Chu Kang Int', st: ['45389', '44009'] } } };
    const data = { Services: [{
        ServiceNo: '302', NextBus: { DestinationCode: '44009', EstimatedArrival: '2026-12-20T13:00:00+08:00', Load: 'SEA', Type: 'SD' },
        NextBus2: { DestinationCode: '44009', EstimatedArrival: '2026-12-20T13:10:00+08:00', Load: 'SDA', Type: 'BD' }
    }] };
    const fixture = browser({ api: url => ({
        ok: true,
        json: async () => url.pathname.endsWith('bus-service-data.json') ? [service]
            : url.pathname.endsWith('destination-codes.json') ? {} : data
    }) });
    const arrivals = await fixture.context.getArrivalSummaryForStop('45389');
    assert.equal(arrivals[0].destination, 'Choa Chu Kang Int');
    assert.equal(arrivals[0].operator, 'SMRT');
    assert.equal(arrivals[0].next.type, 'BD');
    const html = fixture.context.renderArrivalSummary(arrivals);
    const $ = cheerio.load(html);
    assert.equal($('.arrival-destination').text(), 'Choa Chu Kang Int');
    assert.equal($('.arrival-operator-logo').attr('src'), './assets/smrt.png');
    assert.equal($('.arrival-svc-options-btn').attr('aria-expanded'), 'false');
    assert.equal($('.arrival-service-options').attr('hidden'), 'hidden');
    assert.equal($('.arrival-service-options a').attr('href'), './bus-service.html?service=302');
    assert.equal($('.arrival-svc-toggle').attr('title'), 'Hide service 302');
    assert.equal($('.arrival-timing-next').attr('aria-label'), 'Next bus');
    assert.equal(fixture.urls.filter(url => url.pathname.endsWith('.json')).length, 2);
    await fixture.context.getArrivalSummaryForStop('45389');
    assert.equal(fixture.urls.filter(url => url.pathname.endsWith('.json')).length, 2);

    const buttons = [];
    const summary = {
        querySelectorAll(selector) { return selector.includes('[aria-expanded') ? buttons.filter(button => button.getAttribute('aria-expanded') === 'true') : buttons; },
        closest() { return null; },
        set innerHTML(value) {
            if (!value) return;
            const button = element();
            button.dataset.serviceOptions = '302';
            const panel = { hidden: true };
            button.closest = () => ({ querySelector: () => panel });
            const attributes = { 'aria-expanded': 'false' };
            button.getAttribute = name => attributes[name];
            button.setAttribute = (name, value) => { attributes[name] = value; };
            button.panel = panel;
            buttons.splice(0, buttons.length, button);
        }
    };
    const setHTML = fixture.window.SharedArrivals.setServiceSummaryHTML;
    setHTML(summary, html);
    buttons[0].fire('click', { stopPropagation() {} });
    assert.equal(buttons[0].panel.hidden, false);
    assert.equal(buttons[0].getAttribute('aria-expanded'), 'true');
    setHTML(summary, html);
    assert.equal(buttons[0].getAttribute('aria-expanded'), 'true');
    assert.equal(buttons[0].panel.hidden, false);
});

test('empty nearby results do not expand beyond 450 m, and failures are surfaced', async () => {
    const empty = browser({ api: () => ({ ok: true, json: async () => [{ BusStopCode: 'far', distance: 0.6 }] }) });
    empty.requests[0].success(positionAt());
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(empty.urls.map(url => url.searchParams.get('radius')), ['0.45']);
    assert.match(empty.container.innerHTML, /No bus stops found within 450 m/);

    const fixture = browser({ api: () => ({ ok: false, status: 503 }) });
    fixture.requests[0].success(positionAt());
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(fixture.urls.map(url => url.searchParams.get('radius')), ['0.45']);
    assert.match(fixture.container.innerHTML, /Unable to fetch/);
});

test('backend supports requested limits while preserving the default for other callers', async () => {
    const route = server.slice(server.indexOf('function calculateDistance'), server.indexOf('// Define the /train-service-alerts route'));
    const app = { get: (name, handler) => { app.handler = handler; } };
    vm.runInNewContext(route, { app, getAllBusStops: async () => stops, console });
    async function request(query) {
        const res = { set() {}, status(code) { this.code = code; return this; }, send(message) { this.message = message; }, json(data) { this.data = data; } };
        await app.handler({ query }, res);
        return res;
    }
    const data = (await request({ latitude: String(position.latitude), longitude: String(position.longitude), limit: '8', radius: '1' })).data;
    assert.equal(data.length, 8);
    assert.equal(data[4].BusStopCode, '14009');
    assert.equal((await request({ latitude: String(position.latitude), longitude: String(position.longitude), radius: '1' })).data.length, 4);
    assert.equal((await request({ latitude: 'invalid', longitude: '103', radius: '1' })).code, 400);
    assert.equal((await request({ latitude: '1', longitude: '103', radius: '1', limit: '21' })).code, 400);
});

test('the bus stop preloader coalesces concurrent full dataset requests', async () => {
    let resolveFetch;
    let requests = 0;
    const localStorage = storage();
    const window = {};
    vm.runInNewContext(preloader, {
        window, localStorage, document: { readyState: 'loading', addEventListener() {} }, console: { log() {}, warn() {} },
        fetch: () => { requests++; return new Promise(resolve => { resolveFetch = resolve; }); }
    });
    const first = window.BusStopsPreloader.preload();
    const second = window.BusStopsPreloader.preload();
    assert.equal(first, second);
    assert.equal(requests, 1);
    resolveFetch({ ok: true, json: async () => ({ value: [] }) });
    assert.equal(await first, false);
    assert.equal(requests, 1);
});
