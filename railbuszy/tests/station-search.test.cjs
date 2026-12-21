const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const cheerio = require('cheerio');

const app = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(app, 'js', 'index-search.js'), 'utf8');
const timetable = JSON.parse(fs.readFileSync(path.join(app, 'json', 'train-timetable.json'), 'utf8'));

function element(dataset = {}) {
    const handlers = {};
    const attributes = new Map();
    const classes = new Set();
    return {
        dataset, value: '', style: {}, innerHTML: '',
        classList: {
            add: name => classes.add(name), remove: name => classes.delete(name),
            toggle(name, force) { if (force) classes.add(name); else classes.delete(name); },
            contains: name => classes.has(name)
        },
        setAttribute(name, value) { attributes.set(name, String(value)); },
        getAttribute(name) { return attributes.get(name) ?? null; },
        addEventListener(name, handler) { handlers[name] = handler; },
        dispatchEvent(event) { this.fire(event.type, event); },
        fire(name, event = {}) { handlers[name]?.(event); },
        querySelectorAll() { return []; },
        insertAdjacentHTML(position, html) { this.innerHTML += html; },
        focus() {}
    };
}

function fixture({ mode = 'bus', failures = [] } = {}) {
    const ids = new Map();
    const get = id => { if (!ids.has(id)) ids.set(id, element()); return ids.get(id); };
    const filters = ['all', 'stops', 'services', 'stations'].map(filter => element({ filter }));
    const filterElement = get('inline-search-filters');
    filterElement.querySelectorAll = () => filters;
    const rail = element({ transportMode: 'rail' });
    rail.setAttribute('aria-selected', String(mode === 'rail'));
    const results = get('inline-search-results');
    const resultElements = new Map();
    const rendered = () => {
        const html = cheerio.load(results.innerHTML);
        const items = [];
        html('[data-result-type]').each((index, node) => {
            const type = node.attribs['data-result-type'];
            const code = node.attribs['data-result-code'];
            const key = `${type}:${code}`;
            if (!resultElements.has(key)) resultElements.set(key, element({ resultType: type, resultCode: code }));
            const item = resultElements.get(key);
            item.setAttribute('href', node.attribs.href);
            items.push(item);
        });
        return items;
    };
    results.querySelectorAll = rendered;
    const values = new Map([['allBusStops', JSON.stringify([
        { BusStopCode: '83139', Description: 'Opp Yew Tee Stn' },
        { BusStopCode: '12345', Description: 'Tampines Bus Stop' }
    ])]]);
    const localStorage = {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: key => values.delete(key)
    };
    const windowEvents = {};
    const window = {
        location: { href: 'https://example.test/railbuszy/index.html' },
        addEventListener(name, callback) { windowEvents[name] = callback; }
    };
    const requests = [];
    const fetch = async url => {
        requests.push(url);
        const key = url.includes('train-timetable') ? 'stations' : url.includes('bus-service-data') ? 'services' : 'stops';
        if (failures.includes(key)) throw new Error(`${key} failed`);
        if (key === 'stations') return { ok: true, json: async () => timetable };
        if (key === 'services') return { ok: true, json: async () => [{ n: '188', ts: 'HarbourFront', te: 'Choa Chu Kang' }, { n: '67', ts: 'Choa Chu Kang', te: 'Tampines' }] };
        return { ok: true, json: async () => ({ value: [] }) };
    };
    vm.runInNewContext(source, {
        window, document: { getElementById: get, querySelector: () => rail },
        localStorage, fetch, URL, Event: class { constructor(type) { this.type = type; } }, console: { warn() {} }
    });
    const search = value => {
        get('inline-search-input').value = value;
        get('inline-search-input').fire('input');
    };
    const flush = async () => {
        await new Promise(resolve => setImmediate(resolve));
    };
    return { get, filters, rail, requests, window, windowEvents, search, flush, rendered, localStorage };
}

test('home exposes MRT/LRT in the global search and a dedicated filter', () => {
    const $ = cheerio.load(fs.readFileSync(path.join(app, 'index.html'), 'utf8'));
    assert.match($('#cv-bat .search-label').text(), /MRT\/LRT/);
    assert.match($('#inline-search-view .search-label').text(), /MRT\/LRT/);
    assert.equal($('#inline-search-filters [data-filter="stations"]').text(), 'MRT/LRT');
    assert.equal($('#inline-search-input').attr('aria-label'), 'Search bus stops, services, or MRT/LRT stations');
});

test('searches station names and compact or spaced interchange codes and links to timings', async () => {
    const home = fixture();
    for (const query of ['Dhoby Ghaut', 'Dhoby Ghaut MRT Station', 'dhoby', 'NE6', 'ne 6', 'CC1', 'NS24', 'NS24/NE6']) {
        home.search(query);
        await home.flush();
        const result = cheerio.load(home.get('inline-search-results').innerHTML)('[data-result-type="station"]').first();
        assert.equal(result.attr('data-result-code'), 'NS24', query);
        assert.equal(result.attr('href'), 'train-timings.html?station=Dhoby%20Ghaut', query);
        assert.equal(result.find('.station-search-label').length, 0);
        assert.equal(result.find('.bus-stop-description').text(), 'Dhoby Ghaut');
        assert.match(result.text(), /NE 6/);
        assert.match(result.text(), /CC 1/);
    }
    home.search('ne 6');
    await home.flush();
    let prevented = false;
    home.rendered()[0].fire('click', { preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(home.window.location.href, 'train-timings.html?station=Dhoby%20Ghaut');
    assert.deepEqual(JSON.parse(home.localStorage.getItem('buszy-recent-searches')), ['ne 6']);
});

test('station names include LRT and punctuation and do not expose exit/platform names', async () => {
    const home = fixture();
    for (const [query, name] of [['one north', 'one-north'], ['DT29', 'Bedok North'], ['STC', 'Sengkang'], ['PTC', 'Punggol'], ['BP5', 'Phoenix'], ['PE1', 'Cove']]) {
        home.search(query);
        await home.flush();
        const result = cheerio.load(home.get('inline-search-results').innerHTML)('[data-result-type="station"]').first();
        assert.equal(result.attr('href'), `train-timings.html?station=${encodeURIComponent(name)}`, query);
    }
    home.search('NS1');
    await home.flush();
    const results = cheerio.load(home.get('inline-search-results').innerHTML)('[data-result-type="station"]');
    assert.equal(results.first().attr('href'), 'train-timings.html?station=Jurong%20East');
    assert.ok(results.length < 15);
    assert.doesNotMatch(results.text(), /MRT\/LRT station/);
});

test('All retains bus stops and services while filters and rail mode scope results', async () => {
    const home = fixture();
    home.search('188');
    await home.flush();
    let results = cheerio.load(home.get('inline-search-results').innerHTML);
    assert.equal(results('[data-result-type="service"]').attr('data-result-code'), '188');
    home.rendered()[0].fire('click', {});
    assert.equal(home.window.location.href, 'bus-service.html?service=188');
    home.search('83139');
    await home.flush();
    results = cheerio.load(home.get('inline-search-results').innerHTML);
    assert.equal(results('[data-result-type="stop"]').attr('data-result-code'), '83139');
    home.rendered()[0].fire('click', {});
    assert.equal(home.window.location.href, 'art.html?BusStopCode=83139');
    home.filters[1].fire('click');
    home.search('Yew Tee');
    await home.flush();
    results = cheerio.load(home.get('inline-search-results').innerHTML);
    assert.equal(results('[data-result-type="station"]').length, 0);
    assert.equal(results('[data-result-type="stop"]').length, 1);
    home.filters[3].fire('click');
    await home.flush();
    results = cheerio.load(home.get('inline-search-results').innerHTML);
    assert.equal(results('[data-result-type="station"]').length, 1);
    assert.equal(results('[data-result-type="stop"]').length, 0);
    home.filters[0].fire('click');
    home.rail.setAttribute('aria-selected', 'true');
    home.windowEvents['buszy:transport-mode-change']();
    await home.flush();
    assert.equal(home.filters[3].classList.contains('active'), true);
    assert.equal(home.filters[3].getAttribute('aria-pressed'), 'true');
    assert.equal(home.filters[0].getAttribute('aria-pressed'), 'false');
    home.rail.setAttribute('aria-selected', 'false');
    home.windowEvents['buszy:transport-mode-change']();
    await home.flush();
    assert.equal(home.filters[0].classList.contains('active'), true);
});

test('rail data is independent from bus data and failed filters show an explicit status', async () => {
    const home = fixture({ mode: 'rail', failures: ['stops', 'services'] });
    home.search('Yew Tee');
    await home.flush();
    assert.equal(home.filters[3].classList.contains('active'), true);
    assert.equal(home.requests.some(url => url.includes('train-timetable')), true);
    assert.equal(home.requests.some(url => url.includes('bus-stops') || url.includes('bus-service-data')), false);
    assert.match(home.get('inline-search-results').innerHTML, /Yew Tee/);
    home.filters[0].fire('click');
    await home.flush();
    assert.match(home.get('inline-search-results').innerHTML, /Yew Tee/);
    assert.match(home.get('inline-search-results').innerHTML, /Some search data is unavailable/);
    home.filters[2].fire('click');
    await home.flush();
    assert.match(home.get('inline-search-results').innerHTML, /Some search data is unavailable/);
    const failedRail = fixture({ mode: 'rail', failures: ['stations'] });
    failedRail.search('Yew Tee');
    await failedRail.flush();
    assert.match(failedRail.get('inline-search-results').innerHTML, /Some search data is unavailable/);
    const clear = fixture({ mode: 'rail' });
    clear.search('unknown station');
    await clear.flush();
    assert.match(clear.get('inline-search-results').innerHTML, /No results found/);
    clear.get('inline-search-clear').fire('click');
    assert.equal(clear.get('inline-search-results').innerHTML, '');
});
