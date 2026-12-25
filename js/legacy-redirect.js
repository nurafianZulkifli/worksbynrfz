(function (global) {
    const aliases = /^(\/(?:nrfz-dev\/)?)(buszy|railbuddy|rail-buddy)(?=\/|\.html$|$)/i;
    const railPages = {
        'ann.html': 'rail-announcements.html',
        'announcements.html': 'rail-announcements.html',
        'first-last.html': 'rail-first-last.html'
    };

    function resolve(pathname, search = '', hash = '') {
        const match = aliases.exec(pathname);
        if (!match) return null;
        const base = match[1] + 'railbuszy/';
        const suffix = pathname.slice(match[0].length);
        if (!suffix || suffix === '/' || /^\.html$/i.test(suffix) || /^\/index\.html$/i.test(suffix)) {
            return base + search + hash;
        }
        if (suffix.startsWith('/')) {
            const page = suffix.slice(1);
            if (match[2].toLowerCase() !== 'buszy' && Object.prototype.hasOwnProperty.call(railPages, page.toLowerCase())) {
                return base + railPages[page.toLowerCase()] + search + hash;
            }
            return base + page + search + hash;
        }
        return null;
    }

    function middleware(req, res, next) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        const pathname = req.path;
        const target = resolve(pathname, req.url.slice(pathname.length).split('#')[0]);
        if (!target) return next();
        if (/\bservice-worker\.js$/i.test(pathname)) {
            res.set('Service-Worker-Allowed', pathname.slice(0, pathname.lastIndexOf('/') + 1));
            res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.type('application/javascript');
            return next();
        }
        return res.redirect(301, target);
    }

    const api = { resolve, middleware };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (global.window) global.window.RailbuszyLegacyRedirect = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
