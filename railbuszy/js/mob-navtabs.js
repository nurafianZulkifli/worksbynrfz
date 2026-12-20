// Keep browser chrome in sync, including pages with their own theme script.
(function () {
    var darkPreference = window.matchMedia('(prefers-color-scheme: dark)');
    var preferenceKey = 'theme-preference';

    function syncBrowserTheme() {
        var preference = localStorage.getItem(preferenceKey) || 'system';
        var dark = preference === 'dark' || (preference === 'system' && darkPreference.matches);
        document.documentElement.classList.toggle('dark-mode', dark);
        document.documentElement.classList.toggle('light-mode', !dark);
        document.body.classList.toggle('dark-mode', dark);
        document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
        document.body.style.colorScheme = dark ? 'dark' : 'light';

        var colorScheme = document.querySelector('meta[name="color-scheme"]');
        if (colorScheme) colorScheme.setAttribute('content', dark ? 'dark' : 'light');

        document.querySelectorAll('meta[name="theme-color"]').forEach(function (meta) {
            meta.removeAttribute('media');
            meta.setAttribute('content', dark ? '#0f222c' : '#f5faff');
        });
    }

    syncBrowserTheme();
    document.addEventListener('DOMContentLoaded', syncBrowserTheme);
    darkPreference.addEventListener('change', syncBrowserTheme);
    window.addEventListener('storage', function (event) {
        if (event.key === preferenceKey) syncBrowserTheme();
    });
    window.addEventListener('buszythemechange', syncBrowserTheme);
    new MutationObserver(syncBrowserTheme).observe(document.body, { attributes: true, attributeFilter: ['class'] });
})();

// Safari can leave the browser toolbar outside the visual viewport; track it in document coordinates.
(function () {
    var nav = document.querySelector('.mobile-bottom-nav');
    if (!nav) return;
    var backdrop = document.querySelector('.mobile-nav-backdrop');
    if (!backdrop) {
        backdrop = document.createElement('div');
        backdrop.className = 'mobile-nav-backdrop';
        backdrop.setAttribute('aria-hidden', 'true');
        nav.parentNode.insertBefore(backdrop, nav);
    }

    var viewport = window.visualViewport;

    function positionBackdrop() {
        if (window.innerWidth > 994) return;
        var offset = viewport ? viewport.offsetTop || 0 : 0;
        var visibleHeight = viewport && viewport.height ? viewport.height : window.innerHeight;
        var scrollTop = viewport && typeof viewport.pageTop === 'number' ? viewport.pageTop : window.scrollY + offset;
        var bodyOffset = 0;
        if (window.getComputedStyle && window.getComputedStyle(document.body).position !== 'static') {
            bodyOffset = document.body.getBoundingClientRect().top + window.scrollY;
        }
        var gap = Math.max(0, window.innerHeight - offset - visibleHeight);
        backdrop.style.setProperty('--mobile-nav-backdrop-top', (scrollTop + visibleHeight - 160 - bodyOffset) + 'px');
        backdrop.style.setProperty('--mobile-nav-chrome-gap', gap + 'px');
    }

    positionBackdrop();
    window.addEventListener('scroll', positionBackdrop, { passive: true });
    window.addEventListener('resize', positionBackdrop);
    window.addEventListener('orientationchange', positionBackdrop);
    window.addEventListener('pageshow', positionBackdrop);
    if (viewport) {
        viewport.addEventListener('scroll', positionBackdrop, { passive: true });
        viewport.addEventListener('resize', positionBackdrop, { passive: true });
    }
})();

// Keep the shared Buszy navigation aligned with the selected transport mode.
(function () {
    var modeKey = 'buszy-transport-mode';
    var isRailTimingsPage = window.location.pathname.endsWith('/train-timings.html')
        || (document.body && document.body.dataset && document.body.dataset.railbuszySection === 'rail');
    function getMode() {
        var saved = localStorage.getItem(modeKey);
        return saved === 'rail' || saved === 'bus' ? saved : (isRailTimingsPage ? 'rail' : 'bus');
    }
    var mode = getMode();
    var navPrefix = window.location.pathname.includes('/networks/') ? '../' : './';
    var railTimingsHref = navPrefix + 'train-timings.html';
    var busTimingsHref = navPrefix + 'first-last.html';
    var isMainPage = /(?:^|\/)railbuszy(?:\/(?:index\.html)?)?$/.test(window.location.pathname);
    if (isRailTimingsPage && !localStorage.getItem(modeKey)) localStorage.setItem(modeKey, mode);

    var toast = null;
    var toastText;
    var toastTimer;
    if (isMainPage) {
        toast = document.createElement('div');
        toast.className = 'transport-toast';
        toast.setAttribute('role', 'status');
        toast.setAttribute('aria-live', 'polite');
        toast.setAttribute('aria-atomic', 'true');
        toast.innerHTML = '<span data-toast-icon="rail" aria-hidden="true"><i class="fa-kit fa-lta-map"></i></span>'
            + '<span data-toast-icon="bus" aria-hidden="true"><i class="fa-kit fa-lta-bus"></i></span>'
            + '<span data-toast-text></span>';
        toastText = toast.querySelector('[data-toast-text]');
        document.body.appendChild(toast);
        if (window.FontAwesome && window.FontAwesome.dom && typeof window.FontAwesome.dom.i2svg === 'function') {
            window.FontAwesome.dom.i2svg({ node: toast });
        }
    }

    function showTransportToast(selectedMode) {
        if (!toast) return;
        var isRail = selectedMode === 'rail';
        toast.dataset.mode = isRail ? 'rail' : 'bus';
        toastText.textContent = isRail ? 'MRT/LRT mode' : 'Bus mode';
        toast.classList.add('show');
        window.clearTimeout(toastTimer);
        toastTimer = window.setTimeout(function () {
            toast.classList.remove('show');
        }, 3000);
    }

    function updateTimingsLinks(selectedMode) {
        document.querySelectorAll('.navbar-nav a, .mobile-bottom-nav a').forEach(function (link) {
            var label = link.querySelector('.label') || link.querySelector('span');
            if (label && label.textContent.trim() === 'Timings') {
                link.href = selectedMode === 'rail' ? railTimingsHref : busTimingsHref;
            }
        });
    }

    updateTimingsLinks(mode);

    window.addEventListener('buszy:transport-mode-change', function (event) {
        mode = event.detail && event.detail.mode === 'rail' ? 'rail' : 'bus';
        localStorage.setItem(modeKey, mode);
        updateTimingsLinks(mode);
        showTransportToast(mode);
    });
    window.addEventListener('storage', function (event) {
        if (event.key === modeKey || event.key === null) {
            mode = getMode();
            updateTimingsLinks(mode);
        }
    });

    if (isMainPage) {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', function () {
                showTransportToast(mode);
            });
        } else {
            showTransportToast(mode);
        }
    }
})();

// Collapse desktop navbar labels on scroll down, restore on scroll up
(function () {
    var navbar = document.querySelector('.navbar-container');
    if (!navbar) return;
    var lastScrollY = window.scrollY;

    function updateNavbar() {
        var currentScrollY = window.scrollY;
        if (currentScrollY <= 50 || currentScrollY < lastScrollY - 4) {
            navbar.classList.remove('scrolled');
        } else if (currentScrollY > lastScrollY + 4) {
            navbar.classList.add('scrolled');
        }
        lastScrollY = currentScrollY;
    }

    updateNavbar();
    window.addEventListener('scroll', updateNavbar, { passive: true });
})();

// Collapse mobile bottom nav (labels and pill width) based on scroll direction
(function () {
    var nav = document.querySelector('.mobile-bottom-nav');
    if (!nav) return;

    var threshold = 20;
    var anchor = 0;
    var ticking = false;
    var isMobile = window.innerWidth <= 994;
    var viewport = window.visualViewport;

    function scrollPosition() {
        var root = document.scrollingElement || document.documentElement;
        var useVisualViewport = viewport && viewport.scale === 1;
        var position = useVisualViewport ? viewport.pageTop : window.scrollY;
        var height = useVisualViewport ? viewport.height : document.documentElement.clientHeight;
        var maxScroll = Math.max(0, root.scrollHeight - height);
        return Math.max(0, Math.min(position, maxScroll));
    }

    anchor = scrollPosition();

    function onScroll() {
        if (window.innerWidth > 994) return;
        var currentScrollY = scrollPosition();

        if (currentScrollY <= threshold) {
            nav.classList.remove('labels-hidden');
            anchor = currentScrollY;
        } else if (nav.classList.contains('labels-hidden')) {
            anchor = Math.max(anchor, currentScrollY);
            if (anchor - currentScrollY >= threshold) {
                nav.classList.remove('labels-hidden');
                anchor = currentScrollY;
            }
        } else {
            anchor = Math.min(anchor, currentScrollY);
            if (currentScrollY - anchor >= threshold) {
                nav.classList.add('labels-hidden');
                anchor = currentScrollY;
            }
        }
    }

    function scheduleUpdate() {
        if (!ticking) {
            window.requestAnimationFrame(function () {
                onScroll();
                ticking = false;
            });
            ticking = true;
        }
    }

    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    if (viewport) {
        viewport.addEventListener('scroll', scheduleUpdate, { passive: true });
        viewport.addEventListener('resize', scheduleUpdate, { passive: true });
    }

    window.addEventListener('resize', function () {
        var mobile = window.innerWidth <= 994;
        if (mobile !== isMobile) {
            isMobile = mobile;
            if (!mobile) nav.classList.remove('labels-hidden');
            anchor = scrollPosition();
        }
    });
})();

// Toggle .at-top class on the floating breadcrumb based on scroll position
function updateBreadcrumbAtTop() {
    var bc = document.getElementById('floating-breadcrumb');
    if (!bc) return;
    if (window.scrollY <= 0) {
        bc.classList.add('at-top');
    } else {
        bc.classList.remove('at-top');
    }
}
window.addEventListener('scroll', updateBreadcrumbAtTop);
window.addEventListener('DOMContentLoaded', updateBreadcrumbAtTop);