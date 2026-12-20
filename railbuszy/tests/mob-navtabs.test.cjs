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
        getElementById: () => null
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

test('the mobile nav itself covers the area below the layout viewport', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style-buszy.css'), 'utf8');
    const safari = fs.readFileSync(path.join(__dirname, '..', 'css', 'ios-safari.css'), 'utf8');
    const home = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const backdrop = css.match(/\.mobile-nav-backdrop\s*\{([^}]+)\}/)[1];
    const paint = css.match(/\.mobile-nav-backdrop::before\s*\{([^}]+)\}/)[1];
    assert.match(backdrop, /position: fixed/);
    assert.match(backdrop, /top: 0/);
    assert.match(backdrop, /height: 100vh;\s*height: 100lvh/);
    assert.match(backdrop, /overflow: visible/);
    assert.match(backdrop, /pointer-events: none/);
    assert.match(backdrop, /z-index: 1019/);
    assert.match(paint, /position: absolute/);
    assert.match(paint, /top: var\(--mobile-nav-backdrop-top, calc\(100vh - 160px\)\);\s*top: var\(--mobile-nav-backdrop-top, calc\(100dvh - 160px\)\)/);
    assert.match(paint, /height: calc\(260px \+ var\(--mobile-nav-chrome-gap, 0px\) \+ env\(safe-area-inset-bottom, 0px\)\)/);
    assert.match(paint, /#f5faff calc\(205px \+ var\(--mobile-nav-chrome-gap, 0px\)\)/);
    assert.match(css, /body\.dark-mode \.mobile-nav-backdrop::before\s*\{[^}]*#0f222c calc\(205px \+ var\(--mobile-nav-chrome-gap, 0px\)\)/);
    assert.match(css, /body\.dark-mode \.mobile-bottom-nav ul\s*\{\s*background: #1f2f38;/);
    assert.match(css, /\.mobile-nav-backdrop ~ \.mobile-bottom-nav::before,\s*\.mobile-nav-backdrop ~ \.mobile-bottom-nav::after\s*\{\s*display: none/);
    assert.doesNotMatch(home, /<div class="mobile-nav-backdrop"/);
    assert.doesNotMatch(safari, /body::after/);
    assert.match(safari, /:root\.dark-mode,\s*:root:has\(body\.dark-mode\)\s*\{\s*background-color: #0f222c/);
});

test('the shared script adds the backdrop once, outside the transformed navigation', () => {
    const nav = createNavigation();
    assert.equal(nav.inserted.length, 1);
    assert.equal(nav.inserted[0].element.className, 'mobile-nav-backdrop');
    assert.equal(nav.inserted[0].element.attributes['aria-hidden'], 'true');
    assert.equal(nav.inserted[0].reference.parentNode.insertBefore instanceof Function, true);

    const home = createNavigation(false, false, false, { backdrop: true });
    assert.equal(home.inserted.length, 0);
    assert.equal(home.backdropProperties['--mobile-nav-backdrop-top'], '684px');
});

test('home uses the same navigation assets and fallback markup as Bus Services', () => {
    const home = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const services = fs.readFileSync(path.join(__dirname, '..', 'abs.html'), 'utf8');
    for (const asset of ['css/style-buszy.css', 'css/ios-safari.css?v=20261220-2', 'js/mob-navtabs.js', 'buszy-subp.js']) {
        assert.ok(home.includes(`"./${asset}"`), asset);
        assert.ok(services.includes(`"./${asset}"`) || services.includes(`"${asset}"`), asset);
    }
    assert.doesNotMatch(home, /<div class="mobile-nav-backdrop"/);
    assert.doesNotMatch(services, /<div class="mobile-nav-backdrop"/);
});

test('backdrop tracks document scrolling and the Safari toolbar gap', () => {
    const nav = createNavigation(true);
    nav.setLayoutHeight(844);
    nav.moveViewport(200, 744, 'scroll');
    assert.equal(nav.backdropProperties['--mobile-nav-backdrop-top'], '584px');
    assert.equal(nav.backdropProperties['--mobile-nav-chrome-gap'], '100px');
    nav.moveViewport(250, 700, 'resize', 20);
    assert.equal(nav.backdropProperties['--mobile-nav-chrome-gap'], '124px');
    assert.equal(nav.backdropProperties['--mobile-nav-backdrop-top'], '540px');
    nav.moveViewport(400, 844, 'resize');
    assert.equal(nav.backdropProperties['--mobile-nav-backdrop-top'], '684px');
    assert.equal(nav.backdropProperties['--mobile-nav-chrome-gap'], '0px');
});

test('the backdrop stays at the viewport bottom rather than extending the document while scrolling', () => {
    for (const visualViewport of [false, true]) {
        const nav = createNavigation(visualViewport);
        nav.setLayoutHeight(844);
        nav.setDocumentHeight(1600);
        const scroll = y => visualViewport ? nav.moveViewport(y, 844) : nav.scrollTo(y);
        for (const y of [0, 500, 756, 1000, 756, 0]) {
            scroll(y);
            assert.equal(nav.backdropProperties['--mobile-nav-backdrop-top'], '684px');
            assert.equal(nav.root.scrollHeight, 1600);
        }
    }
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
