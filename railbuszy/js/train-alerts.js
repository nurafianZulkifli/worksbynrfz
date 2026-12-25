(() => {
    const content = document.getElementById('train-alerts-content');
    if (!content) return;

    const fallbackServer = 'https://bat-lta-9eb7bbf231a2.herokuapp.com';
    const apiServer = window.location.hostname === 'localhost' && window.location.port && window.location.port !== '3000'
        ? 'http://localhost:3000' : window.location.hostname === 'localhost' ? window.location.origin : fallbackServer;
    const refreshInterval = 5 * 60 * 1000;
    const requestTimeout = 15000;
    const updated = document.getElementById('train-alerts-last-updated');
    let request = null;
    let lastSuccessfulAlerts = null;
    let interval = null;
    let selected = false;

    function renderStatus(message, isError = false) {
        content.replaceChildren();
        const status = document.createElement('p');
        status.className = isError ? 'train-alert-status error-message' : 'train-alert-status';
        status.textContent = message;
        content.appendChild(status);
        if (isError) {
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.className = 'alerts-retry';
            retry.textContent = 'Retry';
            retry.addEventListener('click', () => loadTrainAlerts(true));
            content.appendChild(retry);
        }
    }

    function getAlerts(data) {
        if (Array.isArray(data)) return data;
        if (Array.isArray(data?.value)) return data.value;
        if (data && typeof data === 'object' && ('value' in data || 'data' in data) && (data.value == null && data.data == null)) return [];
        if (data?.value && typeof data.value === 'object') return [data.value];
        if (Array.isArray(data?.data)) return data.data;
        if (data?.data && typeof data.data === 'object') return [data.data];
        if (data && typeof data === 'object' && 'Status' in data) return [data];
        throw new Error('Invalid train service alerts response');
    }

    function getMessages(alert) {
        const messages = Array.isArray(alert.Message) ? alert.Message : alert.Message ? [alert.Message] : [];
        return messages.map(message => ({
            content: String(typeof message === 'string' ? message : message?.Content || '').trim(),
            createdDate: typeof message === 'object' && message ? message.CreatedDate : ''
        })).filter(message => message.content);
    }

    function getLineAlerts(data) {
        const lines = new Map();
        getAlerts(data).forEach(alert => {
            if (!alert || (Number(alert.Status) !== 1 && Number(alert.Status) !== 2)) return;
            getMessages(alert).forEach(message => {
                getTrainAlertLines(message.content, alert).forEach(line => {
                    const severity = getTrainAlertSeverity(message.content);
                    const entry = lines.get(line.code) || { line, severity, messages: [] };
                    if (severity === 'major' || (severity === 'minor' && entry.severity === 'info')) entry.severity = severity;
                    if (!entry.messages.some(item => item.content === message.content)) entry.messages.push(message);
                    lines.set(line.code, entry);
                });
            });
        });
        return [...lines.values()];
    }

    function appendMessage(paragraph, text) {
        const urls = /https?:\/\/[\w\-._~:/?#[\]@!$&'()*+,;=%]+|www\.[\w\-._~:/?#[\]@!$&'()*+,;=%]+|go\.gov\.sg\/[\w\-._~:/?#[\]@!$&'()*+,;=%]+/gi;
        let offset = 0;
        for (const match of text.matchAll(urls)) {
            if (match.index > offset) paragraph.appendChild(document.createTextNode(text.slice(offset, match.index)));
            const link = document.createElement('a');
            link.href = /^go\.gov\.sg\//i.test(match[0]) ? `https://${match[0]}` : /^www\./i.test(match[0]) ? `http://${match[0]}` : match[0];
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = match[0];
            paragraph.appendChild(link);
            offset = match.index + match[0].length;
        }
        if (offset < text.length) paragraph.appendChild(document.createTextNode(text.slice(offset)));
    }

    function renderAlerts(alerts) {
        content.replaceChildren();
        if (!alerts.length) {
            const status = document.createElement('div');
            status.className = 'no-alerts';
            const icon = document.createElement('i');
            icon.className = 'fa-regular fa-check-circle';
            icon.setAttribute('aria-hidden', 'true');
            status.appendChild(icon);
            status.appendChild(document.createTextNode('\u00a0No alerts at the moment.'));
            content.appendChild(status);
            return;
        }

        alerts.forEach(({ line, severity, messages }) => {
            const card = document.createElement('article');
            card.className = `list-group-item train-service-alert train-service-alert-${severity}`;

            const heading = document.createElement('div');
            heading.className = 'train-service-alert-heading';
            const icon = document.createElement('img');
            icon.src = `./assets/caplets/${line.caplet}Cap.png`;
            icon.alt = '';
            icon.className = 'train-service-alert-caplet';
            const title = document.createElement('span');
            title.textContent = line.name;
            heading.append(icon, title);
            card.appendChild(heading);

            const badge = document.createElement('span');
            badge.className = 'train-service-alert-severity';
            badge.textContent = severity === 'major' ? 'Major service disruption' : severity === 'minor' ? 'Minor service disruption' : 'Service advisory';
            card.appendChild(badge);

            messages.forEach(message => {
                const paragraph = document.createElement('p');
                paragraph.className = 'train-service-alert-message';
                appendMessage(paragraph, message.content);
                card.appendChild(paragraph);

                if (message.createdDate) {
                    const time = document.createElement('time');
                    const date = new Date(message.createdDate);
                    if (!Number.isNaN(date.getTime())) {
                        time.dateTime = date.toISOString();
                        time.textContent = date.toLocaleString();
                        card.appendChild(time);
                    }
                }
            });
            content.appendChild(card);
        });
    }

    async function fetchFrom(server, signal) {
        const options = { cache: 'no-store' };
        if (signal) options.signal = signal;
        const response = await fetch(`${server}/train-service-alerts`, options);
        if (!response.ok) throw new Error(`Train service alerts request failed: ${response.status}`);
        return response.json();
    }

    async function fetchAlerts(controller) {
        let timer;
        const signal = controller?.signal;
        const timeout = new Promise((resolve, reject) => {
            timer = setTimeout(() => {
                reject(new Error('Train service alerts request timed out'));
                if (controller) controller.abort();
            }, requestTimeout);
        });
        const fetchWithFallback = () => fetchFrom(apiServer, signal).catch(error => {
            if (apiServer === fallbackServer || signal?.aborted) throw error;
            return fetchFrom(fallbackServer, signal);
        });
        try {
            const data = await Promise.race([fetchWithFallback(), timeout]);
            return getLineAlerts(data);
        } finally {
            clearTimeout(timer);
        }
    }

    function loadTrainAlerts(force = false) {
        if (request) {
            if (!force) return request.promise;
            if (request.controller) request.controller.abort();
            request = null;
        }
        const current = { controller: typeof AbortController === 'function' ? new AbortController() : null };
        request = current;
        content.setAttribute('aria-busy', 'true');
        if (!lastSuccessfulAlerts) renderStatus('Loading train service alerts...');
        current.promise = (async () => {
            try {
                const alerts = await fetchAlerts(current.controller);
                if (request !== current) return;
                lastSuccessfulAlerts = alerts;
                renderAlerts(alerts);
                if (updated) updated.textContent = `Last updated: ${new Date().toLocaleString()}`;
            } catch (error) {
                if (request !== current) return;
                console.warn('[Buszy] Unable to load train service alerts:', error);
                if (!lastSuccessfulAlerts) renderStatus('Train service alerts are unavailable right now. Please try again later.', true);
            } finally {
                if (request === current) {
                    request = null;
                    content.setAttribute('aria-busy', 'false');
                }
            }
        })();
        return current.promise;
    }

    function startRefresh() {
        if (interval !== null) clearInterval(interval);
        interval = setInterval(() => {
            if (!document.hidden && selected) loadTrainAlerts();
        }, refreshInterval);
    }

    document.addEventListener('buszy:train-alerts-selected', () => {
        selected = true;
        startRefresh();
        loadTrainAlerts(true);
    });
    document.addEventListener('buszy:train-alerts-deselected', () => {
        selected = false;
        if (interval !== null) clearInterval(interval);
        interval = null;
    });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && selected) loadTrainAlerts(true);
    });
    window.addEventListener('pageshow', event => {
        if (event.persisted && selected) loadTrainAlerts(true);
    });
})();
