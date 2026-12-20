    // Update display mode text and icon based on dark mode
    function updateDisplayModeMenu() {
        var a = document.getElementById('dark-mode-toggle-desktop');
        if (!a) return;
        var h5 = a.querySelector('h5.lg-menu');
        var icon = h5 ? h5.querySelector('i') : null;
        var isDark = document.body.classList.contains('dark-mode');
        if (h5 && icon) {
            if (isDark) {
                h5.innerHTML = '<i class="fa-regular fa-moon"></i> Theme: Dark';
            } else {
                h5.innerHTML = '<i class="fa-regular fa-sun-bright"></i> Theme: Light';
            }
        }
    }
    document.addEventListener('DOMContentLoaded', updateDisplayModeMenu);
    new MutationObserver(updateDisplayModeMenu).observe(document.body, { attributes: true, attributeFilter: ['class'] });

    // Handle Other Apps link click - set flag to open installed app on index.html
    document.addEventListener('DOMContentLoaded', function() {
        var otherAppsLink = document.getElementById('other-apps-link');
        if (!otherAppsLink) return;

        otherAppsLink.addEventListener('click', function(e) {
            var isAndroid = /Android/.test(navigator.userAgent);
            var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
            
            if (!isAndroid && !isIOS) {
                // Desktop - allow normal navigation
                return;
            }
            
            // Set flag to try opening apps on index.html
            sessionStorage.setItem('detectAppsOnLoad', 'true');
        });
    });

    function updateRailAnnouncementIndicator() {
        var dot = document.querySelector('.rail-ann-indicator-dot');
        if (!dot) return;
        var flag = localStorage.getItem('railbuddy_has_unread');
        var state = JSON.parse(localStorage.getItem('railbuddy_ann_state') || '{}');
        dot.classList.toggle('show', flag === null ? Object.keys(state).length === 0 : flag === 'true');
    }

    document.addEventListener('DOMContentLoaded', updateRailAnnouncementIndicator);
    window.addEventListener('storage', function (event) {
        if (event.key === 'railbuddy_has_unread' || event.key === 'railbuddy_ann_state' || event.key === null) {
            updateRailAnnouncementIndicator();
        }
    });