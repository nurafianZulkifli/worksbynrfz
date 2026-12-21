const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const cheerio = require('cheerio');
const express = require('express');
const puppeteer = require('puppeteer');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'js', 'mob-navtabs.js'), 'utf8');

function navigation() {
    const classes = new Set();
    const listeners = {};
    const scrollerListeners = {};
    const frames = [];
    const scroller = {
        scrollTop: 0, scrollHeight: 1600, clientHeight: 800,
        addEventListener(name, handler) { (scrollerListeners[name] ||= []).push(handler); }
    };
    const document = {
        querySelector: () => ({ classList: {
            add: name => classes.add(name),
            remove: name => classes.delete(name),
            contains: name => classes.has(name)
        } }),
        getElementById: id => id === 'personal-scroll' ? scroller : null,
        documentElement: { scrollHeight: 1600, clientHeight: 800 },
        addEventListener() {}
    };
    const window = {
        innerWidth: 390, scrollY: 0,
        addEventListener(name, handler) { (listeners[name] ||= []).push(handler); },
        requestAnimationFrame(callback) { frames.push(callback); }
    };
    vm.runInNewContext(source, { document, window });
    return {
        compact: () => classes.has('labels-hidden'),
        scroll(y) {
            scroller.scrollTop = y;
            (scrollerListeners.scroll || []).forEach(handler => handler());
            while (frames.length) frames.shift()();
        },
        resize(width) {
            window.innerWidth = width;
            (listeners.resize || []).forEach(handler => handler());
        }
    };
}

test('personal mobile navigation stays visible and compacts from its own scroll area', () => {
    const nav = navigation();
    nav.scroll(10);
    assert.equal(nav.compact(), false);
    nav.scroll(40);
    assert.equal(nav.compact(), true);
    nav.scroll(25);
    assert.equal(nav.compact(), true);
    nav.scroll(0);
    assert.equal(nav.compact(), false);
    nav.scroll(100);
    nav.resize(1200);
    assert.equal(nav.compact(), false);
    assert.doesNotMatch(source, /translateY\(100%\)/);
});

test('personal home clips content above the navigation and keeps the shared theme colors', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const css = fs.readFileSync(path.join(root, 'css', 'style-mobNav.css'), 'utf8');
    assert.match(html, /<body class="personal-page">/);
    assert.match(html, /<main class="main-content" id="personal-scroll">/);
    assert.match(html, /<meta name="theme-color" content="#ececea"/);
    assert.match(html, /<meta name="theme-color" content="#121521"/);
    assert.match(css, /#personal-scroll\s*\{[^}]*position: fixed;[^}]*inset: 0 0 calc\(20px \+ env\(safe-area-inset-bottom, 0px\)\);[^}]*overflow-y: auto/);
    assert.match(css, /body\.personal-page\.dark-mode \.mobile-bottom-nav::before\s*\{[^}]*#121521 200px/);
    assert.match(css, /body\.personal-page nav\.mobile-bottom-nav\.labels-hidden ul/);
});

test('hidden navbar labels collapse their layout space instead of leaving a gap', () => {
    for (const file of [path.join(root, 'css', 'style-mobNav.css'), path.join(root, 'railbuszy', 'css', 'style-buszy.css')]) {
        const css = fs.readFileSync(file, 'utf8');
        assert.match(css, /\.mobile-bottom-nav\.labels-hidden \.label\s*\{[^}]*opacity: 0;[^}]*max-height: 0;[^}]*margin: 0;[^}]*overflow: hidden;/);
        assert.match(css, /\.mobile-bottom-nav\.labels-hidden \.icon\s*\{\s*margin-bottom: 0;/);
    }
});

test('compact navbars retain FinTrack icon padding and bottom spacing', () => {
    const fintrack = fs.readFileSync(path.join(root, 'fin-track', 'css', 'finTrack.css'), 'utf8');
    assert.match(fintrack, /\.mobile-bottom-nav\.labels-hidden li a\s*\{\s*padding: 12px 0;/);
    assert.match(fintrack, /\.mobile-bottom-nav\.labels-hidden ul\s*\{[^}]*margin: 12px 20px;/);
    for (const file of [path.join(root, 'css', 'style-mobNav.css'), path.join(root, 'railbuszy', 'css', 'style-buszy.css')]) {
        const css = fs.readFileSync(file, 'utf8');
        assert.match(css, /\.mobile-bottom-nav\.labels-hidden li a\s*\{[^}]*padding: 12px 0;/);
        assert.match(css, /\.mobile-bottom-nav\.labels-hidden ul\s*\{[^}]*margin: 12px 0;/);
    }
});

test('the app hub lists the merged RailBuszy and FinTrack without separate legacy cards', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const $ = cheerio.load(html);
    const cards = $('.apps-grid .app-card').toArray().map(el => ({
        href: $(el).attr('href'), name: $(el).find('.app-name').text(), image: $(el).find('img').attr('src')
    }));
    assert.deepEqual(cards, [
        { href: 'railbuszy/index.html', name: 'RailBuszy', image: 'img/bg-img/railbuszy-thumb.png' },
        { href: 'fin-track/index.html', name: 'FinTrack', image: 'img/bg-img/fintrack-thumb.png' }
    ]);
    for (const card of cards) {
        assert.ok(fs.existsSync(path.join(root, card.href)), card.href);
        assert.ok(fs.existsSync(path.join(root, card.image)), card.image);
    }
    assert.match(html, /grid-template-columns: repeat\(2, 1fr\)/);
    assert.equal($('.app-card--railbuszy').length, 1);
    assert.equal($('.app-card--railbuddy').length, 0);
    assert.match(JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')).description, /RailBuszy and FinTrack/);
    assert.match(fs.readFileSync(path.join(root, 'js', 'pwa-migration.js'), 'utf8'), /Buszy and RailBuddy have merged into Railbuszy/);
});

test('the RailBuszy card matches its thumbnail hue and darkens the text area in light and dark modes', { timeout: 30000 }, async t => {
    const app = express();
    app.use(express.static(root));
    const server = await new Promise(resolve => {
        const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    t.after(() => browser.close());
    const origin = `http://127.0.0.1:${server.address().port}`;
    const page = await browser.newPage();
    await page.setBypassServiceWorker(true);
    await page.setRequestInterception(true);
    page.on('request', request => request.url().startsWith(origin) ? request.continue() : request.abort());
    await page.goto(`${origin}/index.html`, { waitUntil: 'load' });
    const styles = () => page.$eval('.app-card--railbuszy', card => ({
        gradient: getComputedStyle(card).backgroundImage,
        overlay: getComputedStyle(card.querySelector('.app-card-text')).backgroundColor,
        tagline: getComputedStyle(card.querySelector('.app-tagline')).color
    }));
    const light = await styles();
    assert.match(light.gradient, /rgb\(48, 123, 120\).*rgb\(63, 154, 184\)/);
    assert.equal(light.overlay, 'rgba(0, 0, 0, 0.35)');
    assert.equal(light.tagline, 'rgb(255, 255, 255)');
    await page.evaluate(() => document.body.classList.add('dark-mode'));
    assert.deepEqual(await styles(), light);
});

test('legacy installed app IDs open the merged Railbuszy without changing unrelated apps', async () => {
    const source = fs.readFileSync(path.join(root, 'js', 'app-detector.js'), 'utf8');
    for (const userAgent of ['Android', 'iPhone']) {
        for (const id of ['buszy', 'railbuddy', 'buszy-v20260912', 'railbuddy-v20260912', 'railbuszy', 'fintrack']) {
            let ready;
            const window = { location: { href: 'https://example.test/' }, navigator: {}, matchMedia: () => ({ matches: false }) };
            const navigator = { userAgent, getInstalledRelatedApps: async () => [{ id }] };
            const document = { addEventListener: (name, handler) => { if (name === 'DOMContentLoaded') ready = handler; } };
            const sessionStorage = { getItem: () => 'true', removeItem() {} };
            vm.runInNewContext(source, { window, navigator, document, sessionStorage, console });
            ready();
            await new Promise(resolve => setImmediate(resolve));
            assert.equal(window.location.href, id === 'fintrack' ? 'https://example.test/' : 'railbuszy/', `${userAgent}: ${id}`);
        }
    }
});

test('the shared PWA config resolves the merged app under both deployment paths', () => {
    const source = fs.readFileSync(path.join(root, 'js', 'pwa-config.js'), 'utf8');
    for (const base of ['/', '/nrfz-dev/']) {
        const window = { location: { pathname: base } };
        vm.runInNewContext(source, { window });
        const config = window.PWAConfig.getConfig('railbuszy');
        assert.equal(config.scope, base + 'railbuszy/');
        assert.equal(config.swPath, base + 'railbuszy/service-worker.js');
        assert.equal(config.manifestPath, base + 'railbuszy/manifest.json');
    }
});
