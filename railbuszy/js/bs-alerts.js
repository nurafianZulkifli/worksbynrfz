// Helper: convert URLs in text to clickable links
function linkify(text) {
    const urlRegex = /(https?:\/\/[\w\-._~:/?#[\]@!$&'()*+,;=%]+)|(www\.[\w\-._~:/?#[\]@!$&'()*+,;=%]+)|(go\.gov\.sg\/[\w\-._~:/?#[\]@!$&'()*+,;=%]+)/gi;
    let linked = text.replace(urlRegex, function (url) {
        let href = url;
        if (url.match(/^go\.gov\.sg\//i)) {
            href = 'https://' + url;
        } else if (!href.match(/^https?:\/\//i)) {
            href = 'http://' + href;
        }
        return `<a href="${href}" target="_blank" rel="noopener noreferrer">${url}</a>`;
    });
    return linked.replace(/\n/g, '<br>');
}

const ALERTS_API_DATA_KEY = 'buszy_alerts_api_data';
const ALERTS_API_UPDATED_KEY = 'buszy_alerts_api_updated';
const BUS_ALERTS_TIMEOUT = 15000;
const BUS_ALERTS_REFRESH_INTERVAL = 5 * 60 * 1000;
let busAlertsRequest = null;
let busAlertsRefreshIntervalId = null;
let busAlertsSnapshot = null;

function getAlertRecords(data) {
    if (Array.isArray(data)) return data;
    const records = data?.value ?? data?.data;
    if (records === null || records === undefined) {
        if (data && typeof data === 'object' && ('value' in data || 'data' in data)) return [];
    }
    if (Array.isArray(records)) return records;
    if (records && typeof records === 'object' && ('Status' in records || 'Message' in records)) return [records];
    if (data && typeof data === 'object' && ('Status' in data || 'Message' in data)) return [data];
    throw new Error('Invalid service alerts response');
}

function getAlertMessages(alert) {
    const messages = Array.isArray(alert?.Message) ? alert.Message : alert?.Message ? [alert.Message] : [];
    return messages.map(message => ({
        content: typeof message === 'string' ? message : String(message?.Content || ''),
        createdDate: typeof message === 'object' && message ? message.CreatedDate : ''
    })).filter(message => message.content.trim());
}

function getBusAlerts(data) {
    const busAlerts = [];
    getAlertRecords(data).forEach(alert => {
        getAlertMessages(alert).forEach(message => {
            const text = message.content.toLowerCase();
            if (text.includes('bus service') && (text.includes('affected') || text.includes('diverted') || text.includes('delayed'))) {
                busAlerts.push({ content: message.content, status: alert.Status, createdDate: message.createdDate });
            }
        });
    });
    return busAlerts;
}

function readCachedAlerts() {
    try {
        const raw = localStorage.getItem(ALERTS_API_DATA_KEY) || localStorage.getItem('buszy_ann_alerts_data');
        if (!raw) return null;
        const data = JSON.parse(raw);
        getAlertRecords(data);
        const timestamp = Number(localStorage.getItem(ALERTS_API_UPDATED_KEY));
        return { data, timestamp: timestamp > 0 ? timestamp : null };
    } catch (error) {
        console.warn('Unable to read cached bus service alerts:', error);
        return null;
    }
}

function updateAlertsLastUpdated(timestamp, cached = false) {
    const updated = document.getElementById('alerts-last-updated-top') || document.getElementById('alerts-last-updated');
    if (!updated) return;
    updated.textContent = timestamp ? `${cached ? 'Saved alerts from' : 'Last updated'}: ${new Date(timestamp).toLocaleString()}`
        : cached ? 'Showing saved alerts' : '';
}

async function fetchAlertsData(controller) {
    let timer;
    const timeout = new Promise((resolve, reject) => {
        timer = setTimeout(() => {
            reject(new Error('Bus service alerts request timed out'));
            if (controller) controller.abort();
        }, BUS_ALERTS_TIMEOUT);
    });
    try {
        const options = { cache: 'no-store' };
        if (controller) options.signal = controller.signal;
        const response = await Promise.race([
            fetch('https://bat-lta-9eb7bbf231a2.herokuapp.com/train-service-alerts', options),
            timeout
        ]);
        if (!response.ok) throw new Error(`Bus service alerts request failed: ${response.status}`);
        const data = await Promise.race([response.json(), timeout]);
        getAlertRecords(data);
        return data;
    } finally {
        clearTimeout(timer);
    }
}

function fetchAndUpdateAlerts(forceRefresh = false) {
    if (busAlertsRequest) {
        if (!forceRefresh) return busAlertsRequest.promise;
        if (busAlertsRequest.controller) busAlertsRequest.controller.abort();
        busAlertsRequest = null;
    }

    const request = {
        controller: typeof AbortController === 'function' ? new AbortController() : null
    };
    busAlertsRequest = request;
    const content = document.getElementById('alerts-content');
    if (content) content.setAttribute('aria-busy', 'true');

    request.promise = (async () => {
        try {
            const data = await fetchAlertsData(request.controller);
            if (busAlertsRequest !== request) return;
            const timestamp = Date.now();
            const hasActive = getBusAlerts(data).length > 0 || hasTrainServiceAlerts(getAlertRecords(data));
            processAlertsData(data);
            busAlertsSnapshot = { data, timestamp };
            try {
                localStorage.setItem(ALERTS_API_DATA_KEY, JSON.stringify(data));
                localStorage.setItem(ALERTS_API_UPDATED_KEY, String(timestamp));
                localStorage.setItem(ALERTS_CACHE_KEY, JSON.stringify({ ts: timestamp, hasActive }));
                localStorage.setItem(ALERTS_HAS_ACTIVE_KEY, String(hasActive));
            } catch (error) {
                console.warn('Unable to cache bus service alerts:', error);
            }
            applyAlertsDots(hasActive);
            updateAlertsLastUpdated(timestamp);
        } catch (error) {
            if (busAlertsRequest !== request) return;
            console.error('Error fetching bus service alerts:', error);
            const cached = busAlertsSnapshot || readCachedAlerts();
            if (cached) {
                processAlertsData(cached.data);
                updateAlertsLastUpdated(cached.timestamp, true);
            } else {
                showErrorMessage('Failed to load alerts. Please try again later.');
            }
        } finally {
            if (busAlertsRequest === request) {
                busAlertsRequest = null;
                if (content) content.setAttribute('aria-busy', 'false');
            }
        }
    })();
    return request.promise;
}

function startBusAlertsRefresh() {
    if (busAlertsRefreshIntervalId !== null) clearInterval(busAlertsRefreshIntervalId);
    busAlertsRefreshIntervalId = setInterval(() => {
        if (document.hidden) return;
        fetchAndUpdateAlerts();
    }, BUS_ALERTS_REFRESH_INTERVAL);
}

function resumeBusAlerts() {
    startBusAlertsRefresh();
    fetchAndUpdateAlerts(true);
}

document.addEventListener('DOMContentLoaded', function () {
    // Set up event delegation for service code clicks
    document.addEventListener('click', function(e) {
        const badge = e.target.closest('.bus-service-code');
        if (badge && badge.hasAttribute('data-service-code')) {
            e.preventDefault();
            e.stopPropagation();
            const serviceCode = badge.getAttribute('data-service-code');
            console.log('Clicked service code:', serviceCode);
            window.location.href = `./bus-service.html?service=${serviceCode}`;
            return false;
        }
    }, true);
    
    const cached = readCachedAlerts();
    if (cached) {
        busAlertsSnapshot = cached;
        processAlertsData(cached.data);
        updateAlertsLastUpdated(cached.timestamp, true);
    }

    fetchAndUpdateAlerts();
    startBusAlertsRefresh();
});

document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        if (busAlertsRefreshIntervalId !== null) clearInterval(busAlertsRefreshIntervalId);
        busAlertsRefreshIntervalId = null;
    } else {
        resumeBusAlerts();
    }
});

window.addEventListener('pageshow', event => {
    if (event.persisted) resumeBusAlerts();
});

function extractBusServiceCodes(text) {
    // Capture the service list between "bus service(s)" and the disruption status.
    const busServicesRegex = /bus services?\s*[:\-]?\s*([\s\S]*?)(?=\s+(?:have|has|are|is)\s+(?:(?:been|expected\s+to\s+be)\s+)?(?:affected|diverted|disrupted|delayed)\b|\s+(?:were|was)\s+(?:affected|diverted|disrupted|delayed)\b|[.;]|$)/i;
    const match = text.match(busServicesRegex);

    if (!match) {
        return [];
    }

    const servicesText = match[1];

    // Allow one-digit services and letter suffixes such as 2B.
    const codeRegex = /\b(\d{1,4}[a-z]?)\b/gi;
    const matches = (servicesText.match(codeRegex) || []).map(code => code.toUpperCase());
    const codes = [...new Set(matches)].filter(code => {
        const num = parseInt(code);
        return num >= 1 && num <= 9999;
    });
    return codes;
}

function displayAlerts(alerts) {
    const content = document.getElementById('alerts-content');
    content.innerHTML = '';

    alerts.forEach(alert => {
        const linkedContent = linkify(alert.content);
        const codes = extractBusServiceCodes(alert.content);
        let codesHTML = '';
        if (codes.length > 0) {
            codesHTML = '<div class="bus-codes-container" style="margin: 0.5em 0;">';
            codes.forEach(code => {
                        codesHTML += `<div class="bus-service-code" data-service-code="${code}" style="cursor: pointer; pointer-events: auto; user-select: none;">${code}</div>`;
            });
            codesHTML += '</div>';
        }

        const alertDiv = document.createElement('div');
        alertDiv.className = 'list-group-item list-group-item-action flex-column align-items-start';
        alertDiv.innerHTML = `
                    <div style="width: 100%; display: block; margin-bottom: 0.3em;">
                        <span class="lg-date" style="display: block; font-weight: 500;">Bus Services Affected:</span>
                    </div>
                    ${codesHTML}
                    <p class="mb-1 alert-item-content">${linkedContent}</p>
                `;
        content.appendChild(alertDiv);
    });
}

function showNoAlerts() {
    const content = document.getElementById('alerts-content');
    content.innerHTML = '<div class="no-alerts" ><i class="fa-regular fa-check-circle"></i>&nbsp;No alerts at the moment.</div>';
}

function showErrorMessage(message) {
    const content = document.getElementById('alerts-content');
    content.innerHTML = '<div class="error-message"><i class="fa-regular fa-exclamation-circle"></i><span></span><button type="button" class="alerts-retry">Retry</button></div>';
    content.querySelector('span').textContent = message;
    content.querySelector('button').addEventListener('click', event => {
        event.currentTarget.disabled = true;
        event.currentTarget.textContent = 'Retrying...';
        fetchAndUpdateAlerts();
    });
}

function processAlertsData(data) {
    const busAlerts = getBusAlerts(data);

    if (busAlerts.length === 0) {
        showNoAlerts();
    } else {
        busAlerts.sort((a, b) => new Date(b.createdDate) - new Date(a.createdDate));
        displayAlerts(busAlerts);
    }
}