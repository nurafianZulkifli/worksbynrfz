// Keep the personal mobile navigation visible and compact it based on scroll direction.
(function () {
    var nav = document.querySelector('.mobile-bottom-nav');
    if (!nav) return;

    var scroller = document.getElementById('personal-scroll');
    var viewport = window.visualViewport;
    var threshold = 20;
    var anchor = 0;
    var ticking = false;
    var isMobile = window.innerWidth <= 994;

    function scrollPosition() {
        var root = document.scrollingElement || document.documentElement;
        var position = window.scrollY;
        var height = document.documentElement.clientHeight;
        if (isMobile && scroller) {
            position = scroller.scrollTop;
            height = scroller.clientHeight;
            root = scroller;
        } else if (viewport && viewport.scale === 1) {
            position = viewport.pageTop;
            height = viewport.height;
        }
        return Math.max(0, Math.min(position, Math.max(0, root.scrollHeight - height)));
    }

    anchor = scrollPosition();

    function onScroll() {
        if (!isMobile) return;
        var current = scrollPosition();
        if (current <= threshold) {
            nav.classList.remove('labels-hidden');
            anchor = current;
        } else if (nav.classList.contains('labels-hidden')) {
            anchor = Math.max(anchor, current);
            if (anchor - current >= threshold) {
                nav.classList.remove('labels-hidden');
                anchor = current;
            }
        } else {
            anchor = Math.min(anchor, current);
            if (current - anchor >= threshold) {
                nav.classList.add('labels-hidden');
                anchor = current;
            }
        }
    }

    function scheduleUpdate() {
        if (ticking) return;
        ticking = true;
        window.requestAnimationFrame(function () {
            ticking = false;
            onScroll();
        });
    }

    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    if (scroller) scroller.addEventListener('scroll', scheduleUpdate, { passive: true });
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

function updateBreadcrumbAtTop() {
    var bc = document.getElementById('floating-breadcrumb');
    if (!bc) return;
    if (window.scrollY <= 0) bc.classList.add('at-top');
    else bc.classList.remove('at-top');
}
window.addEventListener('scroll', updateBreadcrumbAtTop);
window.addEventListener('DOMContentLoaded', updateBreadcrumbAtTop);
