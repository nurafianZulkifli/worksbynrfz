const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'mob-navtabs.js'), 'utf8');

function createNavigation() {
    const classes = new Set();
    const listeners = {};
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
    vm.runInNewContext(source, {
        document,
        window,
        localStorage: { getItem: () => null, setItem() {} }
    });

    return {
        isCompact: () => classes.has('labels-hidden'),
        scrollTo(y) {
            window.scrollY = y;
            (listeners.scroll || []).forEach(handler => handler());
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
