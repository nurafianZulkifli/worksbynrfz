const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'mob-navtabs.js'), 'utf8');

function createNavigation(useVisualViewport = false, railSection = false, dark = false, options = {}) {
    const classes = new Set();
    const listeners = {};
    const documentListeners = {};
    const mediaListeners = {};
    const viewportListeners = {};
    const frames = [];
    const appended = [];
    const toastText = {};
    const toastClasses = new Set();
    const meta = { setAttribute() {}, removeAttribute() {} };
    const timingsLinks = [
        { href: './first-last.html', querySelector: () => ({ textContent: 'Timings' }) },
        { href: './first-last.html', querySelector: () => ({ textContent: 'Timings' }) }
    ];
    const inserted = [];
    const backdropProperties = {};
    const backdrop = { style: { setProperty(name, value) { backdropProperties[name] = value; } } };
    const scrollerListeners = {};
    const scroller = options.homeScroller ? {
        scrollTop: 0, scrollHeight: 1600, clientHeight: 800,
        addEventListener(type, handler) { (scrollerListeners[type] ||= []).push(handler); }
    } : null;
    const media = {
        matches: dark,
        addEventListener(type, handler) { (mediaListeners[type] ||= []).push(handler); }
    };
    const nav = {
        parentNode: { insertBefore(element, reference) { inserted.push({ element, reference }); } },
        classList: {
            add: name => classes.add(name),
            remove: name => classes.delete(name),
            contains: name => classes.has(name)
        }
    };
    const document = {
        body: {
            dataset: { railbuszySection: railSection ? 'rail' : '' },
            style: {},
            classList: { toggle() {} },
            appendChild(element) { appended.push(element); }
        },
        createElement() {
            return {
                dataset: {},
                attributes: {},
                style: { setProperty(name, value) { backdropProperties[name] = value; } },
                classList: {
                    add(name) { toastClasses.add(name); },
                    remove(name) { toastClasses.delete(name); }
                },
                setAttribute(name, value) { this.attributes[name] = value; },
                querySelector() { return toastText; }
            };
        },
        readyState: options.readyState || 'loading',
        addEventListener(type, handler) { (documentListeners[type] ||= []).push(handler); },
        documentElement: { clientHeight: 800, scrollHeight: 2000, classList: { toggle() {} }, style: {} },
        querySelector: selector => selector === '.mobile-bottom-nav' ? nav : selector === 'meta[name="color-scheme"]' ? meta : selector === '.mobile-nav-backdrop' && options.backdrop ? backdrop : null,
        querySelectorAll: selector => selector === 'meta[name="theme-color"]' ? [meta]
            : selector === '.navbar-nav a, .mobile-bottom-nav a' ? timingsLinks : [],
        getElementById: id => id === 'home-scroll' ? scroller : null
    };
    const window = {
        location: { pathname: options.pathname || '/railbuszy/' },
        innerWidth: 390,
        innerHeight: 844,
        scrollY: 0,
        matchMedia: () => media,
        clearTimeout() {},
        setTimeout() {},
        addEventListener(type, handler) {
            (listeners[type] ||= []).push(handler);
        },
        requestAnimationFrame: callback => frames.push(callback)
    };
    const stored = {};
    if (options.savedMode !== undefined) stored['buszy-transport-mode'] = options.savedMode;
    if (useVisualViewport) {
        window.visualViewport = {
            pageTop: 0,
            height: 800,
            offsetTop: 0,
            scale: 1,
            addEventListener(type, handler) {
                (viewportListeners[type] ||= []).push(handler);
            }
        };
    }
    vm.runInNewContext(source, {
        document,
        window,
        MutationObserver: class { observe() {} },
        localStorage: { getItem: key => stored[key] || null, setItem(key, value) { stored[key] = value; } }
    });

    return {
        stored,
        isCompact: () => classes.has('labels-hidden'),
        setPreference(value) { stored['theme-preference'] = value; },
        emit(type, event) { (listeners[type] || []).forEach(handler => handler(event)); },
        emitDocument(type) { (documentListeners[type] || []).forEach(handler => handler()); },
        changeSystem(value) {
            media.matches = value;
            (mediaListeners.change || []).forEach(handler => handler());
        },
        setMeta(metaElement) { Object.assign(meta, metaElement); },
        root: document.documentElement,
        body: document.body,
        appended,
        inserted,
        backdropProperties,
        toastText,
        toastClasses,
        timingsLinks,
        scrollTo(y) {
            window.scrollY = y;
            if (window.visualViewport) window.visualViewport.pageTop = y;
            (listeners.scroll || []).forEach(handler => handler());
            while (frames.length) frames.shift()();
        },
        moveViewport(y, height = window.visualViewport.height, event = 'scroll', offset = 0) {
            window.visualViewport.pageTop = y;
            window.visualViewport.height = height;
            window.visualViewport.offsetTop = offset;
            window.scrollY = y;
            (viewportListeners[event] || []).forEach(handler => handler());
            while (frames.length) frames.shift()();
        },
        setLayoutHeight(height) { window.innerHeight = height; },
        scrollHome(y) {
            scroller.scrollTop = y;
            (scrollerListeners.scroll || []).forEach(handler => handler());
            while (frames.length) frames.shift()();
        },
        resize(width) {
            window.innerWidth = width;
            (listeners.resize || []).forEach(handler => handler());
        },
        setDocumentHeight(height) {
            document.documentElement.scrollHeight = height;
        }
    };
}

test('accumulates slow scrolling and ignores small direction changes', () => {
    const nav = createNavigation();
    [5, 10, 15, 20, 25, 30, 35].forEach(y => nav.scrollTo(y));
    assert.equal(nav.isCompact(), false);
    nav.scrollTo(40);
    assert.equal(nav.isCompact(), true);
    nav.scrollTo(100);
    nav.scrollTo(85);
    assert.equal(nav.isCompact(), true);
    nav.scrollTo(79);
    assert.equal(nav.isCompact(), false);
});

test('ported RailBuddy pages select rail mode without adding a History tab', () => {
    const nav = createNavigation(false, true);
    assert.equal(nav.stored['buszy-transport-mode'], 'rail');
});

test('an explicit Bus choice is preserved on rail pages and shared timings navigation', () => {
    for (const pathname of ['/railbuszy/train-timings.html', '/railbuszy/history.html', '/railbuszy/networks/nsl.html']) {
        const nav = createNavigation(false, true, false, { pathname, savedMode: 'bus' });
        const prefix = pathname.includes('/networks/') ? '../' : './';
        assert.equal(nav.stored['buszy-transport-mode'], 'bus', pathname);
        assert.deepEqual(nav.timingsLinks.map(link => link.href), [prefix + 'first-last.html', prefix + 'first-last.html']);
        nav.emit('storage', { key: 'buszy-transport-mode' });
        assert.deepEqual(nav.timingsLinks.map(link => link.href), [prefix + 'first-last.html', prefix + 'first-last.html']);
    }
    const train = createNavigation(false, false, false, { pathname: '/railbuszy/train-timings.html', savedMode: 'bus' });
    assert.equal(train.stored['buszy-transport-mode'], 'bus');
    assert.equal(train.timingsLinks[0].href, './first-last.html');
});

test('navigation follows mode changes from another tab without overwriting them', () => {
    const nav = createNavigation(false, false, false, { pathname: '/railbuszy/menu.html', savedMode: 'bus' });
    assert.equal(nav.timingsLinks[0].href, './first-last.html');
    nav.stored['buszy-transport-mode'] = 'rail';
    nav.emit('storage', { key: 'unrelated' });
    assert.equal(nav.timingsLinks[0].href, './first-last.html');
    nav.emit('storage', { key: 'buszy-transport-mode' });
    assert.equal(nav.timingsLinks[0].href, './train-timings.html');
    nav.stored['buszy-transport-mode'] = 'bus';
    nav.emit('storage', { key: 'buszy-transport-mode' });
    assert.equal(nav.timingsLinks[0].href, './first-last.html');
});

test('only the Railbuszy main page shows a mode toast', () => {
    for (const pathname of ['/railbuszy/', '/railbuszy/index.html', '/nrfz-dev/railbuszy/']) {
        const nav = createNavigation(false, false, false, { pathname });
        assert.equal(nav.appended.length, 1);
        assert.equal(nav.toastClasses.has('show'), false);
        nav.emitDocument('DOMContentLoaded');
        assert.equal(nav.toastClasses.has('show'), true);
        assert.equal(nav.toastText.textContent, 'Bus mode');
        nav.emit('buszy:transport-mode-change', { detail: { mode: 'rail' } });
        assert.equal(nav.toastText.textContent, 'MRT/LRT mode');
        assert.equal(nav.appended[0].dataset.mode, 'rail');
    }

    const ready = createNavigation(false, false, false, { pathname: '/railbuszy/index.html', readyState: 'complete' });
    assert.equal(ready.toastClasses.has('show'), true);
});

test('other pages never show a mode toast but still update navigation mode', () => {
    for (const pathname of ['/railbuszy/menu.html', '/railbuszy/first-last.html', '/railbuszy/train-timings.html',
        '/railbuszy/networks/', '/railbuszy/networks/nsl.html', '/other/index.html']) {
        const nav = createNavigation(false, false, false, { pathname });
        nav.emitDocument('DOMContentLoaded');
        nav.emit('buszy:transport-mode-change', { detail: { mode: 'rail' } });
        assert.equal(nav.appended.length, 0, pathname);
        assert.equal(nav.toastClasses.has('show'), false, pathname);
        assert.equal(nav.stored['buszy-transport-mode'], 'rail', pathname);
    }
});

test('ignores iOS overscroll and restores the bar at the top', () => {
    const nav = createNavigation();
    nav.scrollTo(1200);
    nav.scrollTo(1270);
    nav.scrollTo(1200);
    assert.equal(nav.isCompact(), true);
    nav.scrollTo(1180);
    assert.equal(nav.isCompact(), false);
    nav.scrollTo(100);
    nav.scrollTo(-40);
    nav.scrollTo(0);
    assert.equal(nav.isCompact(), false);
});

test('mobile viewport resizes do not reset scrolling; desktop resets the bar', () => {
    const nav = createNavigation();
    nav.scrollTo(10);
    nav.resize(390);
    nav.scrollTo(30);
    assert.equal(nav.isCompact(), true);
    nav.resize(1200);
    assert.equal(nav.isCompact(), false);
    nav.scrollTo(500);
    nav.resize(390);
    nav.scrollTo(525);
    assert.equal(nav.isCompact(), true);
});

test('does not compact on a non-scrollable page during elastic overscroll', () => {
    const nav = createNavigation();
    nav.setDocumentHeight(800);
    nav.scrollTo(100);
    nav.scrollTo(-100);
    assert.equal(nav.isCompact(), false);
});

test('tracks visual viewport movement and ignores bottom rubber-banding', () => {
    const nav = createNavigation(true);
    nav.moveViewport(25, 700);
    nav.moveViewport(45, 700);
    assert.equal(nav.isCompact(), true);
    nav.moveViewport(1300, 700);
    nav.moveViewport(1370, 700);
    nav.moveViewport(1300, 700);
    assert.equal(nav.isCompact(), true);
    nav.moveViewport(1280, 700);
    assert.equal(nav.isCompact(), false);
});

test('responds to visual viewport movement during browser chrome resize', () => {
    const nav = createNavigation(true);
    nav.moveViewport(25, 800);
    nav.moveViewport(45, 760, 'resize');
    assert.equal(nav.isCompact(), true);
    nav.moveViewport(25, 800, 'resize');
    assert.equal(nav.isCompact(), false);
});

test('browser chrome follows system theme and explicit preferences', () => {
    const nav = createNavigation(false, false, true);
    const attributes = {};
    nav.setMeta({
        setAttribute(name, value) { attributes[name] = value; },
        removeAttribute(name) { delete attributes[name]; }
    });
    nav.emitDocument('DOMContentLoaded');
    assert.equal(attributes.content, '#0f222c');
    assert.equal(nav.root.style.colorScheme, 'dark');
    assert.equal(nav.body.style.colorScheme, 'dark');

    nav.setPreference('light');
    nav.emit('buszythemechange');
    assert.equal(attributes.content, '#f5faff');
    assert.equal(nav.root.style.colorScheme, 'light');

    nav.changeSystem(false);
    assert.equal(attributes.content, '#f5faff');
    nav.setPreference('system');
    nav.changeSystem(true);
    assert.equal(attributes.content, '#0f222c');
    nav.emit('storage', { key: 'unrelated' });
    assert.equal(attributes.content, '#0f222c');
    nav.setPreference('light');
    nav.emit('storage', { key: 'theme-preference' });
    assert.equal(attributes.content, '#f5faff');
});

test('home and menu declare matching light and dark browser chrome colors', () => {
    for (const page of ['index.html', 'menu.html']) {
        const html = fs.readFileSync(path.join(__dirname, '..', page), 'utf8');
        assert.match(html, /<meta name="theme-color" content="#f5faff" media="\(prefers-color-scheme: light\)">/);
        assert.match(html, /<meta name="theme-color" content="#0f222c" media="\(prefers-color-scheme: dark\)">/);
        assert.match(html, /viewport-fit=cover/);
    }
});

test('the mobile nav paints below its own edge without a transform containing block', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style-buszy.css'), 'utf8');
    const safari = fs.readFileSync(path.join(__dirname, '..', 'css', 'ios-safari.css'), 'utf8');
    const home = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const nav = css.match(/\.mobile-bottom-nav\s*\{([^}]+)\}/g).find(rule => rule.includes('position: fixed'));
    const before = css.match(/\.mobile-bottom-nav::before\s*\{([^}]+)\}/)[1];
    const after = css.match(/\.mobile-bottom-nav::after\s*\{([^}]+)\}/)[1];
    assert.match(nav, /position: fixed/);
    assert.doesNotMatch(nav, /transform:|will-change:/);
    assert.match(before, /position: absolute/);
    assert.match(after, /content: none/);
    assert.match(before, /bottom: calc\(-140px - env\(safe-area-inset-bottom, 0px\)\)/);
    assert.match(before, /height: calc\(320px \+ env\(safe-area-inset-bottom, 0px\)\)/);
    assert.match(before, /#f5faff 260px/);
    assert.match(css, /body\.dark-mode \.mobile-bottom-nav::before\s*\{[^}]*#0f222c 260px/);
    assert.doesNotMatch(css, /mask-image: linear-gradient\(to top, black 0, black 260px, transparent 100%\)/);
    assert.match(css, /body\.dark-mode \.mobile-bottom-nav ul\s*\{\s*background: #1f2f38;/);
    assert.doesNotMatch(css, /\.mobile-nav-backdrop/);
    assert.doesNotMatch(home, /<div class="mobile-nav-backdrop"/);
    assert.doesNotMatch(safari, /body::after/);
    assert.match(safari, /:root\.dark-mode,\s*:root:has\(body\.dark-mode\)\s*\{\s*background-color: #0f222c/);
});

test('the shared script leaves navigation painting to the shared CSS', () => {
    const nav = createNavigation();
    assert.equal(nav.inserted.length, 0);
    const home = createNavigation(false, false, false, { backdrop: true });
    assert.equal(home.inserted.length, 0);
});

test('home uses the same navigation assets and fallback markup as Bus Services', () => {
    const home = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const services = fs.readFileSync(path.join(__dirname, '..', 'abs.html'), 'utf8');
    const service = fs.readFileSync(path.join(__dirname, '..', 'bus-service.html'), 'utf8');
    function mobileNav(html) {
        return html.match(/<nav class="mobile-bottom-nav">([\s\S]*?)<\/nav>/)[1]
            .replace(/<li class="active">/g, '<li>')
            .replace(/\s+/g, ' ')
            .trim();
    }
    assert.equal(mobileNav(home), mobileNav(services));
    assert.equal(mobileNav(home), mobileNav(service));
    assert.match(home, /<li class="active">\s*<a href="index\.html">/);
    assert.match(services, /<li class="active">\s*<a href="\.\/menu\.html">/);
    assert.doesNotMatch(home, /mob-nav-scroll\.js/);
    assert.match(service, /style-buszy\.css\?v=20261221-1/);
    for (const asset of ['css/style-buszy.css', 'css/ios-safari.css?v=20261220-2', 'js/mob-navtabs.js', 'buszy-subp.js']) {
        const path = asset === 'css/style-buszy.css' ? `${asset}?v=20261221-1` : asset;
        const homePath = asset === 'js/mob-navtabs.js' ? `${asset}?v=20261221-2` : path;
        assert.ok(home.includes(`"./${homePath}"`), asset);
        assert.ok(services.includes(`"./${path}"`) || services.includes(`"${path}"`), asset);
    }
    assert.doesNotMatch(home, /<div class="mobile-nav-backdrop"/);
    assert.doesNotMatch(services, /<div class="mobile-nav-backdrop"/);
});

test('navigation does not change document geometry while scrolling', () => {
    for (const visualViewport of [false, true]) {
        const nav = createNavigation(visualViewport);
        nav.setLayoutHeight(844);
        nav.setDocumentHeight(1600);
        const scroll = y => visualViewport ? nav.moveViewport(y, 844) : nav.scrollTo(y);
        for (const y of [0, 500, 756, 1000, 756, 0]) {
            scroll(y);
            assert.equal(nav.root.scrollHeight, 1600);
        }
    }
});

test('Home compacts navigation from its own mobile scroll container', () => {
    const nav = createNavigation(true, false, false, { homeScroller: true });
    nav.scrollHome(40);
    assert.equal(nav.isCompact(), true);
    nav.scrollHome(0);
    assert.equal(nav.isCompact(), false);
    nav.resize(1200);
    nav.scrollHome(100);
    assert.equal(nav.isCompact(), false);
});

test('Home clips mobile content above the navigation instead of relying on a gradient', () => {
    const home = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'main-page.css'), 'utf8');
    assert.match(home, /<main id="home-scroll">[\s\S]*<section[^>]*id="cv-bat"[\s\S]*<section[^>]*id="pinned"[\s\S]*<\/main>/);
    assert.match(css, /#home-scroll\s*\{[^}]*position: fixed;[^}]*inset: 0 0 calc\(20px \+ env\(safe-area-inset-bottom, 0px\)\);[^}]*overflow-y: auto;[^}]*background: #f5faff/);
    assert.match(css, /body\.dark-mode #home-scroll\s*\{\s*background: #0f222c/);
    assert.match(css, /#home-scroll \.inline-search-view\.open\s*\{[^}]*position: fixed/);
});

test('home mobile cards match Bus Services instead of layering backdrop filters over the fixed chrome', () => {
    const home = fs.readFileSync(path.join(__dirname, '..', 'css', 'main-page.css'), 'utf8');
    const services = fs.readFileSync(path.join(__dirname, '..', 'css', 'abs.css'), 'utf8');
    const shared = fs.readFileSync(path.join(__dirname, '..', 'css', 'style-buszy.css'), 'utf8');
    assert.doesNotMatch(home, /#pinned\s*\{\s*isolation: isolate/);
    assert.doesNotMatch(home, /\.pinned\s*\{[^}]*pointer-events: none/);
    assert.match(home, /@media \(max-width: 994px\)\s*\{\s*\/\*[^*]+\*\/\s*\.bus-stop\s*\{[^}]*background-color: #fbfdff;[^}]*-webkit-backdrop-filter: none;[^}]*backdrop-filter: none;/);
    assert.match(home, /body\.dark-mode \.bus-stop\s*\{\s*background-color: #2b3e49;\s*\}/);
    assert.match(services, /body\.dark-mode \.bus-service-card\s*\{\s*background-color: #2b3e49/);
    assert.doesNotMatch(services, /backdrop-filter/);
    assert.doesNotMatch(shared, /\.mobile-nav-backdrop::after/);
});
