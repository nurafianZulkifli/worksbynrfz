const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const express = require('express');
const puppeteer = require('puppeteer');

test('the search close button is tappable and restores the mobile scroll position', { timeout: 30000 }, async t => {
    const app = express();
    app.use(express.static(path.resolve(__dirname, '../..')));
    const server = await new Promise(resolve => {
        const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    t.after(() => browser.close());
    const origin = `http://127.0.0.1:${server.address().port}`;

    for (const viewport of [{ width: 390, height: 844, isMobile: true, hasTouch: true },
        { width: 768, height: 1024, isMobile: true, hasTouch: true },
        { width: 1200, height: 900 }]) {
        const page = await browser.newPage();
        await page.setViewport(viewport);
        await page.setBypassServiceWorker(true);
        await page.evaluateOnNewDocument(() => {
            sessionStorage.setItem('splashShown', '1');
            localStorage.setItem('buszy-guide-done', '1');
            document.cookie = 'cookiebanner-accepted=1; path=/';
        });
        await page.setRequestInterception(true);
        page.on('request', request => {
            if (request.url().startsWith(origin)) request.continue();
            else request.abort();
        });
        await page.goto(`${origin}/railbuszy/index.html`, { waitUntil: 'load' });

        if (viewport.isMobile) {
            await page.evaluate(() => {
                document.getElementById('pinned').style.minHeight = '1800px';
                document.getElementById('home-scroll').scrollTop = 180;
            });
            assert.equal(await page.$eval('#home-scroll', scroller => scroller.scrollTop), 180);
        }
        await page.evaluate(() => navigateToSearch());
        await page.waitForFunction(() => {
            const view = document.getElementById('inline-search-view');
            return view.classList.contains('open') && getComputedStyle(view).visibility === 'visible'
                && view.querySelector('.container').getAnimations().every(animation => animation.playState === 'finished');
        });
        assert.equal(await page.$eval('#inline-search-input', input => input === document.activeElement), true);
        assert.equal(await page.$eval('#inline-search-results', results => getComputedStyle(results).scrollbarWidth), 'none');

        const close = await page.$('.inline-search-exit');
        const bounds = await close.boundingBox();
        const x = bounds.x + bounds.width / 2;
        const y = bounds.y + bounds.height / 2;
        assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= viewport.height);
        if (viewport.isMobile) {
            assert.ok(bounds.width >= 44 && bounds.height >= 44);
            assert.equal(await page.$eval('#home-scroll', scroller => scroller.scrollTop), 0);
            assert.equal(await page.$eval('#inline-search-view', view => getComputedStyle(view).overflowY), 'hidden');
            assert.equal(await page.$eval('#inline-search-view > .container', panel => getComputedStyle(panel).scrollbarWidth), 'none');
            const expectedRight = 12;
            assert.ok(Math.abs(bounds.x + bounds.width - (viewport.width - expectedRight)) <= 2,
                `close button right edge at ${viewport.width}px: ${bounds.x + bounds.width}`);
        }
        assert.equal(await page.evaluate((x, y) => {
            const button = document.querySelector('.inline-search-exit');
            return button.contains(document.elementFromPoint(x, y));
        }, x, y), true, `close button is covered at ${viewport.width}px`);

        if (viewport.isMobile) await page.touchscreen.tap(x, y);
        else await page.click('.inline-search-exit');

        assert.deepEqual(await page.evaluate(() => ({
            open: document.getElementById('inline-search-view').classList.contains('open'),
            hidden: document.getElementById('inline-search-view').getAttribute('aria-hidden'),
            locked: document.body.classList.contains('search-overlay-open'),
            focused: document.getElementById('inline-search-input') === document.activeElement
        })), { open: false, hidden: 'true', locked: false, focused: false });
        if (viewport.isMobile) {
            assert.equal(await page.$eval('#home-scroll', scroller => scroller.scrollTop), 180);
        }

        await page.evaluate(() => navigateToSearch());
        assert.equal(await page.$eval('#inline-search-view', view => view.classList.contains('closing')), false);
        await close.click();
        assert.equal(await page.$eval('#inline-search-view', view => view.classList.contains('open')), false);
        await page.close();
    }
});
