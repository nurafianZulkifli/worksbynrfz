// Keep the shared Buszy navigation aligned with the selected transport mode.
(function () {
    var modeKey = 'buszy-transport-mode';
    var isRailTimingsPage = window.location.pathname.endsWith('/train-timings.html');
    var mode = isRailTimingsPage || localStorage.getItem(modeKey) === 'rail' ? 'rail' : 'bus';
    var historyHref = '../rail-buddy/history.html';
    var railTimingsHref = './train-timings.html';
    var busTimingsHref = './first-last.html';
    if (isRailTimingsPage) localStorage.setItem(modeKey, mode);

    function addHistoryItem(list, mobile) {
        if (!list || list.querySelector('[data-unified-history]')) return;
        var firstItem = list.querySelector('li');
        if (!firstItem) return;

        var item = document.createElement('li');
        item.className = mobile ? '' : 'nav-item';
        item.dataset.unifiedHistory = 'true';
        var link = document.createElement('a');
        link.href = historyHref;
        link.className = mobile ? '' : 'nav-link';

        var icon = document.createElement('i');
        icon.className = 'fa-regular fa-clock-rotate-left';
        if (mobile) {
            var iconWrap = document.createElement('span');
            iconWrap.className = 'icon';
            iconWrap.appendChild(icon);
            link.appendChild(iconWrap);
            var label = document.createElement('span');
            label.className = 'label';
            label.textContent = 'History';
            link.appendChild(label);
        } else {
            link.appendChild(icon);
            var desktopLabel = document.createElement('span');
            desktopLabel.textContent = 'History';
            link.appendChild(desktopLabel);
        }

        item.appendChild(link);
        firstItem.parentNode.insertBefore(item, firstItem.nextSibling);
    }

    function updateTimingsLinks(selectedMode) {
        document.querySelectorAll('.navbar-nav a, .mobile-bottom-nav a').forEach(function (link) {
            var label = link.querySelector('.label') || link.querySelector('span');
            if (label && label.textContent.trim() === 'Timings') {
                link.href = selectedMode === 'rail' ? railTimingsHref : busTimingsHref;
            }
        });
    }

    function updateHistoryVisibility(selectedMode) {
        document.querySelectorAll('[data-unified-history]').forEach(function (item) {
            item.hidden = selectedMode !== 'rail';
        });
    }

    addHistoryItem(document.querySelector('.navbar-nav'), false);
    addHistoryItem(document.querySelector('.mobile-bottom-nav ul'), true);
    updateTimingsLinks(mode);
    updateHistoryVisibility(mode);

    window.addEventListener('buszy:transport-mode-change', function (event) {
        mode = event.detail && event.detail.mode === 'rail' ? 'rail' : 'bus';
        localStorage.setItem(modeKey, mode);
        updateTimingsLinks(mode);
        updateHistoryVisibility(mode);
    });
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