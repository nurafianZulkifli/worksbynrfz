// Keep the shared Buszy navigation aligned with the selected transport mode.
(function () {
    var modeKey = 'buszy-transport-mode';
    var isRailTimingsPage = window.location.pathname.endsWith('/train-timings.html');
    var mode = isRailTimingsPage || localStorage.getItem(modeKey) === 'rail' ? 'rail' : 'bus';
    var railTimingsHref = './train-timings.html';
    var busTimingsHref = './first-last.html';
    if (isRailTimingsPage) localStorage.setItem(modeKey, mode);

    var toast = document.createElement('div');
    toast.className = 'transport-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.setAttribute('aria-atomic', 'true');
    toast.innerHTML = '<span data-toast-icon="rail" aria-hidden="true"><i class="fa-kit fa-lta-map"></i></span>'
        + '<span data-toast-icon="bus" aria-hidden="true"><i class="fa-kit fa-lta-bus"></i></span>'
        + '<span data-toast-text></span>';
    var toastText = toast.querySelector('[data-toast-text]');
    var toastTimer;
    document.body.appendChild(toast);
    if (window.FontAwesome && window.FontAwesome.dom && typeof window.FontAwesome.dom.i2svg === 'function') {
        window.FontAwesome.dom.i2svg({ node: toast });
    }

    function showTransportToast(selectedMode) {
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

    var page = window.location.pathname.split('/').pop();
    if (page === 'index.html' || page === '' || page === 'menu.html') {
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