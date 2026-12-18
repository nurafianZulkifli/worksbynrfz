const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'mob-navtabs.js'), 'utf8');

function createNavigation(useVisualViewport = false) {
    const classes = new Set();
    const listeners = {};
    const viewportListeners = {};
    const frames = [];
    const nav = {
        classList: {
            add: name => classes.add(name),
            remove: name => classes.delete(name),
            contains: name => classes.has(name)
        }
    };
    const document = {
        documentElement: { clientHeight: 800, scrollHeight: 2000 },
        querySelector: selector => selector === '.mobile-bottom-nav' ? nav : null,
        querySelectorAll: () => [],
        getElementById: () => null
    };
    const window = {
        location: { pathname: '/railbuszy/' },
        innerWidth: 390,
        scrollY: 0,
        addEventListener(type, handler) {
            (listeners[type] ||= []).push(handler);
        },
        requestAnimationFrame: callback => frames.push(callback)
    };
    if (useVisualViewport) {
        window.visualViewport = {
            pageTop: 0,
            height: 800,
            scale: 1,
            addEventListener(type, handler) {
                (viewportListeners[type] ||= []).push(handler);
            }
        };
    }
    vm.runInNewContext(source, {
        document,
        window,
        localStorage: { getItem: () => null, setItem() {} }
    });

    return {
        isCompact: () => classes.has('labels-hidden'),
        scrollTo(y) {
            window.scrollY = y;
            if (window.visualViewport) window.visualViewport.pageTop = y;
            (listeners.scroll || []).forEach(handler => handler());
            while (frames.length) frames.shift()();
        },
        moveViewport(y, height = window.visualViewport.height, event = 'scroll') {
            window.visualViewport.pageTop = y;
            window.visualViewport.height = height;
            (viewportListeners[event] || []).forEach(handler => handler());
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
