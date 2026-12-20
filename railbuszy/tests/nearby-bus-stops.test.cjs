const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const cheerio = require('cheerio');

const repo = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(__dirname, '../js/nbs.js'), 'utf8');
const sharedSource = fs.readFileSync(path.join(__dirname, '../js/shared-arrivals.js'), 'utf8');
const server = fs.readFileSync(path.join(repo, 'server.js'), 'utf8');
const preloader = fs.readFileSync(path.join(__dirname, '../js/bus-stops-preloader.js'), 'utf8');
const position = { latitude: 1.265311398584666, longitude: 103.8205573166953 };
const harbourFront = { BusStopCode: '14009', Description: 'HarbourFront Int', RoadName: 'Seah Im Rd', Latitude: 1.26703502614245, Longitude: 103.81901469907409 };
const stops = [
    { BusStopCode: '14129', Description: 'HarbourFront Stn Exit A', Latitude: 1.26607869101924, Longitude: 103.81977877391114 },
    { BusStopCode: '14121', Description: 'Opp HarbourFront Int', Latitude: 1.26591350024271, Longitude: 103.81925660621779 },
    { BusStopCode: '14141', Description: 'HarbourFront Stn/Vivocity', Latitude: 1.26552421466644, Longitude: 103.82211326846237 },
    { BusStopCode: '14119', Description: 'Opp VivoCity', Latitude: 1.26592360897281, Longitude: 103.8222827803663 },
    harbourFront,
    { BusStopCode: '14131', Description: 'Caribbean at Keppel Bay', Latitude: 1.26740130257465, Longitude: 103.81675441150337 },
    { BusStopCode: '14139', Latitude: 1.268, Longitude: 103.817 },
    { BusStopCode: '14151', Latitude: 1.2685, Longitude: 103.818 }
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
        fire(type, event = {}) { (listeners[type] || []).forEach(handler => handler(event)); },
        querySelector(selector) {
            if (!selectors.has(selector)) selectors.set(selector, element());
            return selectors.get(selector);
        },
        querySelectorAll: () => [],
        getBoundingClientRect() {}, appendChild(child) { this.children.push(child); },
        set innerHTML(value) { this.html = value; if (!value) this.children = []; },
        get innerHTML() { return this.html; }
    };
}

function browser({ cached, allStops, api, preloader } = {}) {
    const localStorage = storage();
    const sessionStorage = storage();
    if (cached) sessionStorage.setItem('nearbyBusStops', JSON.stringify(cached));
    if (allStops) localStorage.setItem('allBusStops', JSON.stringify({ value: allStops }));
    const nearby = element();
    nearby.classList.add('active');
    const container = element();
    container.parentElement = nearby;
    const status = element();
    const button = element();
    const document = {
        readyState: 'complete', visibilityState: 'visible', listeners: {},
        getElementById(id) { return ({ 'nearby-content': nearby, 'bus-stops': container, 'nearby-location-status': status })[id] || null; },
        querySelector(selector) { return selector === '.category-tab[data-category="nearby"]' ? button : null; },
        querySelectorAll() { return []; },
        createElement: () => element(),
        addEventListener(type, handler) { (this.listeners[type] ||= []).push(handler); },
        fire(type, event = {}) { (this.listeners[type] || []).forEach(handler => handler(event)); }
    };
    const requests = [];
    const watches = [];
    const navigator = {
        userAgent: 'test',
        geolocation: {
            getCurrentPosition(success, error, options) { requests.push({ success, error, options }); },
            watchPosition(success, error, options) { const id = watches.length; watches.push({ success, error, options }); return id; },
            clearWatch() {}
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
        window, document, navigator, localStorage, sessionStorage, URL, console: { log() {}, warn() {}, error() {} },
        setTimeout() {}, clearTimeout() {}, setInterval() {}, clearInterval() {},
        fetch: async url => {
            urls.push(new URL(url));
            return api ? api(new URL(url)) : { ok: true, json: async () => [] };
        }
    };
    vm.runInNewContext(sharedSource, context);
    vm.runInNewContext(source, context);
    return { context, window, document, nearby, container, status, button, requests, watches, urls, sessionStorage };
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

test('nearby ranking includes HarbourFront Int from the station area and caps results', () => {
    const { context } = browser();
    const ranked = context.rankNearbyStops([...stops].reverse(), position.latitude, position.longitude, 1);
    assert.equal(ranked.length, 8);
    assert.equal(ranked[0].BusStopCode, '14129');
    assert.equal(ranked[4].BusStopCode, '14009');
    assert.ok(ranked[4].distance > 0.2 && ranked[4].distance < 0.3);
    assert.equal(context.rankNearbyStops([harbourFront, harbourFront], position.latitude, position.longitude, 1).length, 1);
});

test('nearby API requests eight stops and renders the interchange beyond the old four-stop cap', async () => {
    const { requests, container, urls } = browser({ api: () => ({ ok: true, json: async () => stops }) });
    requests[0].success(positionAt());
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(urls[0].searchParams.get('limit'), '8');
    assert.equal(urls[0].searchParams.get('radius'), '1');
    assert.equal(container.children.length, 8);
    assert.ok(container.children[4].innerHTML.includes('HarbourFront Int'));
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
    assert.equal(fixture.requests.length, 1);
    fixture.requests[0].success(positionAt());
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(fixture.urls.length, 2);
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
    assert.equal(await fixture.context.getArrivalSummaryForStop('45389'), arrivals);
    assert.equal(fixture.urls.filter(url => url.pathname === '/bus-arrivals').length, 1);
});

test('empty results expand search, and failed expanded requests are surfaced', async () => {
    const fixture = browser({ api: url => url.searchParams.get('radius') === '10'
        ? { ok: false, status: 503 } : { ok: true, json: async () => [] } });
    fixture.requests[0].success(positionAt());
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(fixture.urls.map(url => url.searchParams.get('radius')), ['1', '5', '10']);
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
