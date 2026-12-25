const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const cheerio = require('cheerio');

const root = path.join(__dirname, '..');
const networkPages = ['bp', 'ccl', 'dtl', 'ewl', 'nel', 'nsl', 'pg', 'sk', 'tel'];
const pages = ['history.html', 'statistics.html', 'our-networks.html', 'system-map.html', 'rail-announcements.html', 'rail-first-last.html',
    ...networkPages.map(line => `networks/${line}.html`)];

function load(file) {
    return cheerio.load(fs.readFileSync(path.join(root, file), 'utf8'));
}

test('RailBuddy menu links point to ported pages', () => {
    const $ = load('menu.html');
    const links = $('#railbuddy-menu-heading').parent().find('a').map((i, el) => $(el).attr('href')).get();
    for (const page of ['history.html', 'statistics.html', 'our-networks.html', 'system-map.html']) {
        assert.ok(links.includes(page), page);
        assert.ok(fs.existsSync(path.join(root, page)), page);
    }
});

test('menu puts the site link, announcements and settings above the app groups', () => {
    const $ = load('menu.html');
    const container = $('.about-me-summ > .container');
    const first = container.children().first();
    const actions = first.next();
    assert.ok(first.hasClass('menu-site-link'));
    assert.deepEqual(first.find('a').map((i, el) => $(el).attr('href')).get(),
        ['https://worksbynrfz.com/', 'https://worksbynrfz.com/']);
    assert.equal(first.find('.other-apps-name').text(), 'All Apps');
    const icon = first.find('.other-apps-icon');
    assert.equal(icon.attr('aria-hidden'), 'true');
    assert.equal(icon.find('img').attr('src'), '../img/core-img/logo.png');
    assert.equal(icon.find('img').attr('alt'), '');
    assert.equal(icon.find('.fa-globe').length, 0);
    assert.ok(fs.existsSync(path.resolve(root, icon.find('img').attr('src'))));
    assert.ok(actions.hasClass('list-group'));
    assert.deepEqual(actions.find('a').toArray().map(el => [$(el).attr('href'), $(el).find('h5').text().trim()]),
        [['rail-announcements.html', 'Announcements'], ['settings.html', 'Settings']]);
    assert.equal(actions.find('a[href="rail-announcements.html"] .rail-ann-indicator-dot').length, 1);
    assert.equal(actions.next().next().attr('aria-labelledby'), 'railbuddy-menu-heading');
    assert.equal(container.find('a[href="rail-announcements.html"]').length, 1);
    assert.equal(container.find('a[href="settings.html"]').length, 1);
    assert.equal(container.find('.menu-group a[href="rail-announcements.html"], .menu-group a[href="settings.html"]').length, 0);
});

test('ported pages keep the unified navigation and resolve their local resources', () => {
    for (const page of pages) {
        const $ = load(page);
        assert.equal($('body').attr('data-railbuszy-section'), 'rail', page);
        assert.equal($('.navbar-nav li').length, 4, page);
        assert.equal($('.mobile-bottom-nav li').length, 4, page);
        assert.equal($('.navbar-nav .active').text().trim(), page === 'rail-first-last.html' ? 'Timings' : 'Menu', page);
        assert.equal($('.mobile-bottom-nav li.active .label').text(), page === 'rail-first-last.html' ? 'Timings' : 'Menu', page);
        for (const el of $('a[href], img[src], img[data-light], img[data-dark], script[src], link[href], source[src]').toArray()) {
            const value = $(el).attr('href') || $(el).attr('src') || $(el).attr('data-light') || $(el).attr('data-dark');
            if (!value || /^(?:[a-z]+:|#|\/\/)/i.test(value)) continue;
            const target = value.split(/[?#]/)[0];
            assert.ok(fs.existsSync(path.resolve(root, path.dirname(page), target)), `${page}: ${value}`);
        }
    }
});

test('network links and first/last train links stay inside Railbuszy', () => {
    const index = load('index.html');
    assert.equal(index('[data-train-line]').length, 9);
    index('[data-train-line]').each((i, el) => assert.match(index(el).attr('href'), /^\.\/networks\/[a-z]+\.html$/));
    const networks = load('our-networks.html');
    assert.equal(networks('.network-container a').length, 18);
    networks('.network-container a').each((i, el) => assert.match(networks(el).attr('href'), /^(?:\.\/)?networks\/[a-z]+\.html$/));
    assert.match(fs.readFileSync(path.join(root, 'js', 'train-timings.js'), 'utf8'), /rail-first-last\.html\?station=/);
});

test('home places the icon tabs beside the list heading and removes the large refresh button', () => {
    const $ = load('index.html');
    const header = $('.list-section-header');
    assert.equal(header.parent().attr('class'), 'container');
    assert.equal(header.children().first().attr('id'), 'list-section-heading');
    assert.equal(header.children().last().hasClass('category-tabs-container'), true);
    assert.equal($('#cv-bat .category-tabs').length, 0);
    assert.equal($('#refresh-nearby-btn').length, 0);
    assert.deepEqual(header.find('[data-category]').toArray().map(el => [$(el).attr('data-category'), $(el).attr('aria-label'), $(el).attr('aria-pressed')]),
        [['nearby', 'Nearby bus stops; tap when selected to refresh', 'true'], ['pinned', 'Pinned bus stops', 'false'], ['all', 'All bus stops', 'false']]);
    assert.equal($('#nearby-location-status').attr('role'), 'status');
});

test('home aligns station details and places the locate button beside them on wider screens', () => {
    const css = fs.readFileSync(path.join(root, 'css', 'main-page.css'), 'utf8');
    assert.match(css, /\.list-section-header\s*\{[^}]*margin:\s*2rem 1rem 0\.75rem;/);
    assert.match(css, /\.train-nearby-card\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) auto;[^}]*grid-template-areas:\s*"heading button"\s*"status button";/);
    assert.match(css, /\.train-nearby-card \.train-locate-button\s*\{[^}]*justify-self:\s*end;[^}]*align-self:\s*center;/);
    assert.match(css, /\.train-nearby-card > p\s*\{[^}]*justify-self:\s*start;[^}]*padding-left:\s*36px;/);
    assert.match(css, /@media \(max-width: 545px\)\s*\{[\s\S]*?\.train-nearby-card\s*\{\s*grid-template-columns:[^}]*grid-template-areas:\s*"heading"\s*"status"\s*"button";/);
});

test('home removes the marked rail labels without removing line status updates', async () => {
    const $ = load('index.html');
    assert.equal($('.train-onemap-attribution').length, 0);
    assert.equal($('#train-status-updated').length, 0);
    assert.equal($('#nearest-train-status').length, 1);
    assert.equal($('#train-status-heading').text(), 'Line Status');

    for (const available of [true, false]) {
        const icon = { style: {}, innerHTML: '<i class="fa-regular fa-check"></i>' };
        const tab = { dataset: { transportMode: 'rail' }, classList: { toggle() {} }, setAttribute() {}, addEventListener() {} };
        const requests = [];
        const warnings = [];
        const document = {
            getElementById: id => id === 'pinned' || id === 'train-content' ? {} : null,
            querySelectorAll: selector => selector === '[data-transport-mode]' ? [tab]
                : selector === '[data-train-line] .status-icon' ? [icon] : [],
            querySelector: selector => selector === '[data-train-line="NSL"] .status-icon' ? icon : null
        };
        const window = { location: { hostname: 'localhost', port: '3000', origin: 'http://localhost:3000', search: '' } };
        const localStorage = { getItem: () => 'rail' };
        const fetch = async url => {
            requests.push(url);
            return { ok: available, status: 503, json: async () => [{ Line: 'NSL', Status: 1 }] };
        };
        vm.runInNewContext(fs.readFileSync(path.join(root, 'js', 'transport-mode.js'), 'utf8'), {
            document, window, localStorage, fetch, URLSearchParams, console: { warn: (...args) => warnings.push(args) }
        });
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(requests, ['http://localhost:3000/train-service-alerts']);
        if (available) {
            assert.equal(icon.style.background, '#e53935');
            assert.match(icon.innerHTML, /triangle-exclamation/);
            assert.equal(warnings.length, 0);
        } else {
            assert.equal(icon.innerHTML, '<i class="fa-regular fa-check"></i>');
            assert.equal(warnings.length, 1);
        }
    }
});

test('statistics loads Chart.js and keeps MRT and LRT renderers separate', () => {
    assert.equal(load('statistics.html')('script[src="https://cdn.jsdelivr.net/npm/chart.js"]').length, 1);
    for (const [file, renderer] of [['mrt-mkbf-line-chart.js', 'renderMrtMkbfLineChart'],
        ['lrt-mkbf-line-chart.js', 'renderLrtMkbfLineChart']]) {
        assert.equal(load('statistics.html')(`script[src="js/${file}"]`).length, 1);
        assert.ok(fs.readFileSync(path.join(root, 'js', file), 'utf8').includes(`function ${renderer}`));
    }
    assert.equal(fs.existsSync(path.join(root, 'js', 'rail-buddy')), false);
});

test('ported rail scripts live directly under Railbuszy and preserve distinct bus scripts', () => {
    const scripts = ['rail-ann-indicator.js', 'rail-ann.js', 'delays-bar-chart.js', 'ft-lt.js', 'rail-haptic.js',
        'hist.js', 'lrt-mkbf-line-chart.js', 'rail-menu.js', 'rail-mob-navtabs-tooltip.js', 'rail-mob-navtabs.js',
        'mrt-mkbf-line-chart.js', 'network-tabs.js', 'rail-pull-to-refresh.js', 'rail-pwa-init.js',
        'scrape-sbs-transit.js', 'scrape-smrt.js', 'rail-settings.js', 'sysMap.js', 'train-schedules.js',
        'rail-train-timings.js', 'rail-tsa.js'];
    for (const script of scripts) assert.ok(fs.existsSync(path.join(root, 'js', script)), script);
    for (const script of ['ann-indicator.js', 'ann.js', 'haptic.js', 'menu.js', 'mob-navtabs-tooltip.js',
        'mob-navtabs.js', 'pull-to-refresh.js', 'pwa-init.js', 'settings.js', 'train-timings.js', 'tsa.js']) {
        assert.ok(fs.existsSync(path.join(root, 'js', script)), script);
        assert.notEqual(fs.readFileSync(path.join(root, 'js', script), 'utf8'),
            fs.readFileSync(path.join(root, 'js', 'rail-' + script), 'utf8'), script);
    }
    for (const page of ['history.html', 'statistics.html', 'our-networks.html', 'system-map.html',
        'rail-announcements.html', 'rail-first-last.html']) {
        const $ = load(page);
        assert.equal($('script[src*="rail-buddy/"]').length, 0, page);
        assert.equal($('script[src*="rail-haptic.js"]').length, 1, page);
    }
    const worker = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
    assert.doesNotMatch(worker, /js\/rail-buddy\//);
    for (const script of ['hist.js', 'delays-bar-chart.js', 'mrt-mkbf-line-chart.js', 'lrt-mkbf-line-chart.js',
        'sysMap.js', 'rail-ann.js', 'rail-ann-indicator.js', 'ft-lt.js', 'rail-haptic.js', 'rail-menu.js',
        'rail-pull-to-refresh.js']) assert.ok(worker.includes(`'${script}'`), script);
    assert.ok(fs.existsSync(path.resolve(root, 'js', '../../js/liquid-glass.js')));
});
