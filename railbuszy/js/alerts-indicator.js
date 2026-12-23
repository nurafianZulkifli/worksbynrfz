// ****************************
// :: Alerts Indicator Dot ::
// ****************************

const ALERTS_HAS_ACTIVE_KEY = 'buszy_alerts_has_active';
const ALERTS_CACHE_KEY = 'buszy_alerts_cache';
const ALERTS_CACHE_TTL = 60 * 1000;
const ALERTS_API_URL = 'https://bat-lta-9eb7bbf231a2.herokuapp.com/train-service-alerts';
let _alertsFetchInProgress = false; // Debounce flag to prevent simultaneous requests

const TRAIN_ALERT_LINES = [
    { code: 'NSL', name: 'North-South Line', caplet: 'NSL', pattern: /\b(?:North[- ]South Line|NSL)\b/i },
    { code: 'EWL', name: 'East-West Line', caplet: 'EWL', pattern: /\b(?:East[- ]West Line|EWL)\b/i },
    { code: 'NEL', name: 'North East Line', caplet: 'NEL', pattern: /\b(?:North[- ]East Line|NEL)\b/i },
    { code: 'CCL', name: 'Circle Line', caplet: 'CCL', pattern: /\b(?:Circle Line|CCL)\b/i },
    { code: 'DTL', name: 'Downtown Line', caplet: 'DTL', pattern: /\b(?:Downtown Line|DTL)\b/i },
    { code: 'TEL', name: 'Thomson-East Coast Line', caplet: 'TEL', pattern: /\b(?:Thomson[- ]East Coast Line|TEL)\b/i },
    { code: 'BPLRT', name: 'Bukit Panjang LRT', caplet: 'BP', pattern: /\b(?:Bukit Panjang LRT|BPLRT|BP)\b/i },
    { code: 'SKLRT', name: 'Sengkang LRT', caplet: 'SK', pattern: /\b(?:Sengkang LRT|SKLRT|SK)\b/i },
    { code: 'PGLRT', name: 'Punggol LRT', caplet: 'PG', pattern: /\b(?:Punggol LRT|PGLRT|PG)\b/i }
];

function getTrainAlertLines(message, alert) {
    const text = String(message || '');
    const segments = Array.isArray(alert?.AffectedSegments) ? alert.AffectedSegments : [];
    return TRAIN_ALERT_LINES.filter(line => line.pattern.test(text) || segments.some(segment => {
        const value = String(segment?.Line || '');
        return value.toUpperCase() === line.code || value.toUpperCase() === line.caplet || value.toLowerCase() === line.name.toLowerCase();
    }));
}

function getTrainAlertSeverity(message) {
    return /major/i.test(message) ? 'major' : /minor/i.test(message) ? 'minor' : 'info';
}

function applyAlertsDots(hasActive) {
    const dots = document.querySelectorAll('.alerts-indicator-dot');
    dots.forEach(dot => {
        if (hasActive) {
            dot.classList.add('show');
        } else {
            dot.classList.remove('show');
        }
    });
}

function hasBusAlerts(data) {
    if (!data || !data.value) return false;

    let alerts = Array.isArray(data.value) ? data.value : [data.value];

    return alerts.some(alert => {
        if (!alert.Message) return false;
        const messages = Array.isArray(alert.Message) ? alert.Message : [alert.Message];
        return messages.some(message => {
            const content = String(message?.Content || '').toLowerCase();
            return content.includes('bus service') && (content.includes('affected') || content.includes('diverted') || content.includes('delayed'));
        });
    });
}

function hasTrainServiceAlerts(data) {
    const alerts = Array.isArray(data) ? data
        : Array.isArray(data?.value) ? data.value
            : data?.value ? [data.value]
                : data && typeof data === 'object' && 'Status' in data ? [data] : [];
    return alerts.some(alert => {
        if (Number(alert.Status) !== 1 && Number(alert.Status) !== 2) return false;
        const messages = Array.isArray(alert.Message) ? alert.Message : alert.Message ? [alert.Message] : [];
        return messages.some(message => {
            const text = String(typeof message === 'string' ? message : message?.Content || '').trim();
            return text && getTrainAlertLines(text, alert).length > 0;
        });
    });
}

async function fetchAndCacheAlerts() {
    // Debounce: prevent multiple simultaneous requests
    if (_alertsFetchInProgress) return;
    
    _alertsFetchInProgress = true;
    try {
        const response = await fetch(ALERTS_API_URL);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        const hasActive = hasBusAlerts(data) || hasTrainServiceAlerts(data);

        // Cache result with timestamp
        localStorage.setItem(ALERTS_CACHE_KEY, JSON.stringify({ ts: Date.now(), hasActive }));
        localStorage.setItem(ALERTS_HAS_ACTIVE_KEY, hasActive);
        applyAlertsDots(hasActive);
    } catch (e) {
        // Network error — keep showing whatever was cached
        console.debug('Alerts fetch error:', e);
    } finally {
        _alertsFetchInProgress = false;
    }
}

function updateAlertsIndicatorDots() {
    // Apply cached value immediately so there's no visible delay
    const cached = JSON.parse(localStorage.getItem(ALERTS_CACHE_KEY) || 'null');
    if (cached !== null) {
        applyAlertsDots(cached.hasActive);
    } else {
        // No cache yet — default to hidden until we know
        applyAlertsDots(false);
    }

    // Only fetch if cache is stale (not within TTL)
    // This prevents excessive API calls while allowing periodic refreshes
    const isCacheStale = cached === null || (Date.now() - cached.ts >= ALERTS_CACHE_TTL);
    if (isCacheStale) {
        fetchAndCacheAlerts();
    }
}

// Initialize on page load
document.addEventListener('DOMContentLoaded', function () {
    updateAlertsIndicatorDots();
    startPeriodicAlertsRefresh();
});

// Also initialize if page is already loaded (for inline scripts)
if (document.readyState !== 'loading') {
    updateAlertsIndicatorDots();
    startPeriodicAlertsRefresh();
}

// ── Periodic Refresh with Page Visibility Optimization ──
let alertsRefreshIntervalId = null;
const ALERTS_REFRESH_INTERVAL = 5 * 60 * 1000; // Refresh every 5 minutes

function startPeriodicAlertsRefresh() {
    // Clear any existing interval
    if (alertsRefreshIntervalId !== null) clearInterval(alertsRefreshIntervalId);
    
    // Set up periodic refresh every 5 minutes
    alertsRefreshIntervalId = setInterval(() => {
        // Skip refresh if page is hidden (battery optimization)
        if (document.hidden) return;
        updateAlertsIndicatorDots();
    }, ALERTS_REFRESH_INTERVAL);
}

// Pause/resume refresh based on page visibility
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        // Page is hidden — can stop checking
        if (alertsRefreshIntervalId !== null) {
            clearInterval(alertsRefreshIntervalId);
            alertsRefreshIntervalId = null;
        }
    } else {
        // Page is visible — restart refresh interval
        startPeriodicAlertsRefresh();
    }
});
