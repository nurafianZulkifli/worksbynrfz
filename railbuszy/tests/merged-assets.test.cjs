const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const cheerio = require('cheerio');

const root = path.resolve(__dirname, '..');
const lines = ['BP', 'CCL', 'DTL', 'EWL', 'NEL', 'NSL', 'PG', 'SK', 'TEL'];

function appFile(file) {
    return path.join(root, file);
}

test('all Railbuszy pages resolve their local assets and never reference legacy app directories', () => {
    for (const file of fs.readdirSync(root, { recursive: true })) {
        if (!file.endsWith('.html')) continue;
        const $ = cheerio.load(fs.readFileSync(appFile(file), 'utf8'));
        for (const element of $('[src], [href], [data-light], [data-dark], [data-light-href], [data-dark-href]').toArray()) {
            for (const attr of ['src', 'href', 'data-light', 'data-dark', 'data-light-href', 'data-dark-href']) {
                const value = $(element).attr(attr);
                if (!value || /^(?:[a-z]+:|#|\/\/)/i.test(value)) continue;
                const target = value.split(/[?#]/)[0];
                assert.doesNotMatch(target, /(?:^|\/)(?:\.\.\/)+(?:buszy|rail-buddy)\//, `${file}: ${value}`);
                assert.doesNotMatch(target, /^\/(?:buszy|rail-buddy)\//, `${file}: ${value}`);
                assert.ok(fs.existsSync(path.resolve(path.dirname(appFile(file)), target)), `${file}: ${value}`);
            }
        }
    }
    for (const line of lines) {
        assert.ok(fs.existsSync(appFile(`assets/caplets/${line}Cap.png`)), line);
        assert.ok(fs.existsSync(appFile(`assets/caplets/${line}Cap.svg`)), line);
        assert.ok(fs.existsSync(appFile(`assets/networks/${line.toLowerCase()}.png`)), line);
    }
    assert.ok(fs.existsSync(appFile('assets/chimes/chimes.js')));
    for (const hero of ['hero-buszy.png', 'hero-buszy-dark.png', 'hero-railbuddy.png', 'hero-railbuddy-dark.png']) {
        assert.ok(fs.existsSync(appFile(`assets/${hero}`)), hero);
    }
    for (const audio of ['BP_Chime.wav', 'CCL_Chime A_V2.wav', 'CCL_Chime B_V2.wav', 'EWL_Chime A_V2.wav',
        'EWL_Chime B_V2.wav', 'NSL_Chime A_V2.wav', 'NSL_Chime B_V2.wav']) {
        assert.ok(fs.existsSync(appFile(`assets/chimes/${audio}`)), audio);
    }
});

test('bus data and icons resolve under Railbuszy and the loader replaces old spinner markup', () => {
    for (const file of ['js/abs.js', 'js/art.js', 'js/fl-bus.js', 'js/nbs.js', 'js/pinned.js',
        'js/shared-arrivals.js', 'search-buszy.html', 'first-last.html']) {
        const source = fs.readFileSync(appFile(file), 'utf8');
        assert.doesNotMatch(source, /(?:['"]|\b)(?:buszy|rail-buddy)\/(?:assets|json)\//, file);
    }
    for (const file of ['js/abs.js', 'js/art.js', 'js/asvc.js', 'js/nbs.js', 'js/where-am-i.js',
        'js/bus-service.js', 'js/fl-bus.js', 'abs.html', 'art.html', 'ann.html', 'index.html', 'bus-service.html']) {
        const source = fs.readFileSync(appFile(file), 'utf8');
        if (file === 'js/asvc.js') assert.match(source, /getElementById\('services-loading-text'\)/, file);
        else assert.match(source, /class="loader"/, file);
        assert.doesNotMatch(source, /class="(?:spinner|spinner-dots|loading-spinner)"/, file);
    }
    const busService = cheerio.load(fs.readFileSync(appFile('bus-service.html'), 'utf8'));
    assert.equal(busService('.loading-stops[role="status"] .loader[aria-hidden="true"]').length, 1);
    assert.equal(busService('.loading-stops p').text(), 'Fetching Data...');
    for (const file of ['js/bus-service.js', 'js/fl-bus.js']) {
        assert.match(fs.readFileSync(appFile(file), 'utf8'), /class="loading-stops" role="status"[\s\S]*?class="loader" aria-hidden="true"[\s\S]*?<p>Loading bus stops\.\.\.<\/p>/, file);
    }
    const css = fs.readFileSync(appFile('css/style-buszy.css'), 'utf8');
    assert.match(css, /\.loader,\s*\.loader:before,\s*\.loader:after\s*\{[^}]*animation: bblFadInOut 1\.8s infinite ease-in-out;/);
    assert.match(css, /@keyframes bblFadInOut\s*\{[\s\S]*?40%\s*\{\s*box-shadow: 0 2\.5em 0 0;/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.loader,/);
});

test('the loader renders the supplied animation and remains visible in light and dark modes', async () => {
    const puppeteer = require('puppeteer');
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    try {
        const page = await browser.newPage();
        await page.setContent('<p style="display:flex;align-items:center;height:40px;font-size:16px"><span class="loader" role="status"></span><span>Loading</span></p>');
        await page.addStyleTag({ content: fs.readFileSync(appFile('css/style-buszy.css'), 'utf8') });
        const style = await page.$eval('.loader', element => ({
            display: getComputedStyle(element).display,
            width: getComputedStyle(element).width,
            animation: getComputedStyle(element).animationName,
            color: getComputedStyle(element).color,
            top: getComputedStyle(element).top,
            before: getComputedStyle(element, '::before').content,
            textSize: getComputedStyle(element.nextElementSibling).fontSize,
            centerDifference: (() => {
                const dots = element.getBoundingClientRect().top + 3.75 * parseFloat(getComputedStyle(element).fontSize);
                const text = element.nextElementSibling.getBoundingClientRect();
                return Math.abs(dots - (text.top + text.height / 2));
            })()
        }));
        assert.deepEqual(style, { display: 'block', width: '10px', animation: 'bblFadInOut',
            color: 'rgb(31, 132, 162)', top: '-10px', before: '""', textSize: '16px', centerDifference: 0 });
        await page.evaluate(() => document.body.classList.add('dark-mode'));
        assert.equal(await page.$eval('.loader', element => getComputedStyle(element).color), 'rgb(255, 255, 255)');
        await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
        assert.equal(await page.$eval('.loader', element => getComputedStyle(element).animationName), 'none');
    } finally {
        await browser.close();
    }
});

test('arrival loading keeps dots clear of the text and stops rotating after arrivals replace it', async () => {
    const vm = require('node:vm');
    const puppeteer = require('puppeteer');
    const $ = cheerio.load(fs.readFileSync(appFile('art.html'), 'utf8'));
    const markup = $('#loading-message').prop('outerHTML');
    assert.equal($('#loading-message').attr('role'), 'status');
    assert.equal($('#loading-message .loader').attr('aria-hidden'), 'true');
    assert.equal($('#arrival-loading-text').text(), 'Loading Bus Arrival Data...');

    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    try {
        const page = await browser.newPage();
        await page.setContent(`<div style="width:360px">${markup}</div>`);
        await page.addStyleTag({ content: fs.readFileSync(appFile('css/style-buszy.css'), 'utf8') });
        await page.addStyleTag({ content: fs.readFileSync(appFile('css/art.css'), 'utf8') });
        const spacing = await page.$eval('#loading-message', element => {
            const loader = element.querySelector('.loader');
            const text = element.querySelector('#arrival-loading-text');
            const size = parseFloat(getComputedStyle(loader).fontSize);
            const rightDot = loader.getBoundingClientRect().left + 6 * size;
            return {
                gap: getComputedStyle(element).gap,
                margin: getComputedStyle(loader).marginRight,
                dotToText: text.getBoundingClientRect().left - rightDot
            };
        });
        assert.deepEqual(spacing, { gap: '10px', margin: '12px', dotToText: 8 });
    } finally {
        await browser.close();
    }

    const source = fs.readFileSync(appFile('js/art.js'), 'utf8');
    const rotation = source.slice(source.indexOf('// :: Loading Messages Rotation'));
    const text = { textContent: 'Loading Bus Arrival Data...' };
    const message = { isConnected: true };
    let ready;
    let tick;
    let cleared;
    const document = {
        addEventListener(name, callback) { if (name === 'DOMContentLoaded') ready = callback; },
        getElementById(id) { return id === 'loading-message' ? message : id === 'arrival-loading-text' ? text : null; }
    };
    vm.runInNewContext(rotation, {
        document,
        setInterval(callback, delay) { assert.equal(delay, 4000); tick = callback; return 1; },
        clearInterval(id) { cleared = id; }
    });
    ready();
    assert.equal(text.textContent, 'Loading Bus Arrival Data...');
    tick();
    assert.equal(text.textContent, 'Fetching All Bus Stop Data...');
    message.isConnected = false;
    tick();
    assert.equal(cleared, 1);
    assert.equal(text.textContent, 'Fetching All Bus Stop Data...');
});

test('bus services and service detail loading keep the dots clear of their text', async () => {
    const puppeteer = require('puppeteer');
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    try {
        for (const [pageName, selector, style] of [
            ['abs.html', '#loading-message', 'css/abs.css'],
            ['bus-service.html', '.loading-stops', 'css/style-bus-service.css']
        ]) {
            const $ = cheerio.load(fs.readFileSync(appFile(pageName), 'utf8'));
            const markup = $(selector).prop('outerHTML');
            assert.equal($(selector).attr('role'), 'status');
            assert.equal($(selector).find('.loader').attr('aria-hidden'), 'true');
            const page = await browser.newPage();
            await page.setViewport({ width: 360, height: 700 });
            await page.setContent(`<div style="width:360px">${markup}</div>`);
            await page.addStyleTag({ content: fs.readFileSync(appFile('css/style-buszy.css'), 'utf8') });
            await page.addStyleTag({ content: fs.readFileSync(appFile(style), 'utf8') });
            const spacing = await page.$eval(selector, element => {
                const loader = element.querySelector('.loader');
                const text = element.querySelector('p, #services-loading-text');
                const size = parseFloat(getComputedStyle(loader).fontSize);
                const rightDot = loader.getBoundingClientRect().left + 6 * size;
                return {
                    margin: getComputedStyle(loader).marginRight,
                    dotToText: text.getBoundingClientRect().left - rightDot
                };
            });
            assert.equal(spacing.margin, '24px', pageName);
            assert.ok(spacing.dotToText >= 20, `${pageName}: ${spacing.dotToText}px`);
            await page.close();
        }
    } finally {
        await browser.close();
    }
});

test('bus services rotates only its text and stops when loading is hidden or replaced', () => {
    const vm = require('node:vm');
    const source = fs.readFileSync(appFile('js/asvc.js'), 'utf8');
    const rotation = source.slice(source.indexOf('// :: Loading Messages Rotation'), source.indexOf('// :: Mobile Swipe Navigation for Tabs'));
    const text = { textContent: 'Loading Bus Services...', isConnected: true };
    const message = { isConnected: true, style: { display: 'flex' } };
    let ready;
    let tick;
    let cleared;
    const document = {
        addEventListener(name, callback) { if (name === 'DOMContentLoaded') ready = callback; },
        getElementById(id) { return id === 'loading-message' ? message : id === 'services-loading-text' ? text : null; }
    };
    vm.runInNewContext(rotation, {
        document,
        setInterval(callback, delay) { assert.equal(delay, 4000); tick = callback; return 1; },
        clearInterval(id) { cleared = id; }
    });
    ready();
    assert.equal(text.textContent, 'Loading Bus Services...');
    tick();
    assert.equal(text.textContent, 'Fetching service data...');
    tick();
    assert.equal(text.textContent, 'Preparing routes...');
    message.style.display = 'none';
    tick();
    assert.equal(cleared, 1);
    assert.equal(text.textContent, 'Preparing routes...');
    message.style.display = 'flex';
    text.isConnected = false;
    tick();
    assert.equal(text.textContent, 'Preparing routes...');
});
