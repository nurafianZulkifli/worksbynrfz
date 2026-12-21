const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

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
