(() => {
    const root = document.documentElement;
    const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
    const colors = { light: '#f5faff', dark: '#0f222c' };
    let lastTheme;
    let lastPreference;

    window._themePreference = localStorage.getItem('theme-preference') || 'system';
    window._prefersDark = systemTheme.matches;

    function toggleClass(element, name, enabled) {
        if (element && element.classList.contains(name) !== enabled) {
            element.classList.toggle(name, enabled);
        }
    }

    function setContent(meta, value) {
        if (meta && meta.getAttribute('content') !== value) meta.setAttribute('content', value);
    }

    function sync(preference = window._themePreference || 'system') {
        window._themePreference = preference;
        window._prefersDark = systemTheme.matches;
        const dark = preference === 'dark' || (preference !== 'light' && systemTheme.matches);
        const theme = dark ? 'dark' : 'light';

        if (root.style.colorScheme !== theme) root.style.colorScheme = theme;
        toggleClass(root, 'dark-mode', dark);
        toggleClass(root, 'light-mode', !dark);
        if (document.body) {
            if (document.body.style.colorScheme !== theme) document.body.style.colorScheme = theme;
            toggleClass(document.body, 'dark-mode', dark);
        }

        setContent(document.querySelector('meta[name="color-scheme"]'), theme);
        const themeMetas = document.querySelectorAll('meta[name="theme-color"]');
        if (themeMetas.length) {
            // Safari should see only the selected color, not two unconditional matches.
            themeMetas[0].removeAttribute('media');
            setContent(themeMetas[0], colors[theme]);
            for (const meta of Array.from(themeMetas).slice(1)) meta.remove();
        }

        setContent(document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]'),
            dark ? 'black-translucent' : 'default');

        if (lastTheme && (lastTheme !== theme || lastPreference !== preference)) {
            window.dispatchEvent(new CustomEvent('buszythemechange'));
        }
        lastTheme = theme;
        lastPreference = preference;
    }

    function apply(preference) {
        localStorage.setItem('theme-preference', preference);
        sync(preference);
    }

    window.RailbuszyTheme = { sync, apply };
    sync();

    const bodyObserver = new MutationObserver(() => {
        if (document.body) {
            sync();
            bodyObserver.disconnect();
        }
    });
    bodyObserver.observe(root, { childList: true });
    document.addEventListener('DOMContentLoaded', () => sync(), { once: true });
    window.addEventListener('pageshow', () => sync(localStorage.getItem('theme-preference') || 'system'));
    window.addEventListener('storage', event => {
        if (event.key === 'theme-preference' || event.key === null) {
            sync(event.newValue || 'system');
        }
    });
    if (systemTheme.addEventListener) {
        systemTheme.addEventListener('change', () => sync());
    } else if (systemTheme.addListener) {
        systemTheme.addListener(() => sync());
    }
})();
