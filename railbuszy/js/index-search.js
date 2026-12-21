(() => {
    const searchInput = document.getElementById('inline-search-input');
    const clearButton = document.getElementById('inline-search-clear');
    const filters = document.getElementById('inline-search-filters');
    const recents = document.getElementById('inline-search-recents');
    const results = document.getElementById('inline-search-results');
    if (!searchInput || !results) return;

    const data = {
        stops: { items: [], state: 'idle' },
        services: { items: [], state: 'idle' },
        stations: { items: [], state: 'idle' }
    };
    let filter = 'all';
    const recentKey = 'buszy-recent-searches';
    const lineColors = {
        NS: '#e2211c', EW: '#009645', CG: '#009645', CC: '#fa9e0d', CE: '#fa9e0d',
        DT: '#005ec8', TE: '#926437', NE: '#9d27b5', BP: '#708472', SE: '#708472',
        SW: '#708472', PE: '#708472', PW: '#708472'
    };

    const normalize = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const compact = value => normalize(value).replace(/\s/g, '');

    function getTransportMode() {
        return document.querySelector('[data-transport-mode="rail"]')?.getAttribute('aria-selected') === 'true'
            ? 'rail' : 'bus';
    }

    function setFilter(value) {
        filter = value;
        filters?.querySelectorAll('[data-filter]').forEach(button => {
            const active = button.dataset.filter === value;
            button.classList.toggle('active', active);
            button.setAttribute('aria-pressed', String(active));
        });
    }

    function stationData(timetable) {
        const stations = new Map();
        if (!timetable || !timetable.stops || typeof timetable.stops !== 'object') {
            throw new Error('Invalid train timetable station data');
        }
        for (const [id, name] of Object.entries(timetable.stops)) {
            if (!name || !String(name).trim() || /_E[^_]*$/i.test(id)) continue;
            const match = id.match(/^([A-Z]{2}\d+|STC|PTC)(?:_|$)/i);
            if (!match) continue;
            const code = match[1].toUpperCase();
            if (!stations.has(name)) stations.set(name, { name, codes: [] });
            const codes = stations.get(name).codes;
            if (!codes.includes(code)) codes.push(code);
        }
        if (!stations.size) throw new Error('No train timetable stations found');
        return [...stations.values()].sort((first, second) => first.name.localeCompare(second.name));
    }

    async function fetchJson(url) {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Search data request failed (${response.status}): ${url}`);
        return response.json();
    }

    async function loadStops() {
        const cached = JSON.parse(localStorage.getItem('allBusStops') || 'null');
        const stops = Array.isArray(cached) ? cached : (cached?.value || []);
        if (stops.length) return stops;
        if (window.BusStopsPreloader?.preload) {
            await window.BusStopsPreloader.preload();
            const preloaded = JSON.parse(localStorage.getItem('allBusStops') || 'null');
            const items = Array.isArray(preloaded) ? preloaded : (preloaded?.value || []);
            if (items.length) return items;
        }
        const items = [];
        let skip = 0;
        while (true) {
            const response = await fetchJson(`https://bat-lta-9eb7bbf231a2.herokuapp.com/bus-stops?$skip=${skip}`);
            const page = response.value || [];
            items.push(...page);
            if (!page.length) break;
            skip += page.length;
        }
        if (!items.length) throw new Error('No bus stops found');
        return items;
    }

    function loadSource(key, loader) {
        const source = data[key];
        if (source.state === 'loading' || source.state === 'loaded') return;
        source.state = 'loading';
        Promise.resolve().then(loader).then(items => {
            if (!Array.isArray(items)) throw new Error(`Invalid search data: ${key}`);
            source.items = items;
            source.state = 'loaded';
            performSearch();
        }).catch(error => {
            source.state = 'error';
            console.warn(`[RailBuszy] Unable to load ${key} for search:`, error);
            performSearch();
        });
    }

    const escapeHtml = value => String(value || '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/\"/g, '&quot;').replace(/'/g, '&#039;');

    function getRecentSearches() {
        try {
            const saved = JSON.parse(localStorage.getItem(recentKey) || '[]');
            return Array.isArray(saved) ? saved : [];
        } catch (error) {
            return [];
        }
    }

    function getRecentSearchValue(search) {
        if (typeof search === 'string') return search;
        return search?.query || search?.code || '';
    }

    function saveRecentSearch(query) {
        const value = String(query || '').trim();
        if (value.length < 2) return;
        const next = [value, ...getRecentSearches().filter(item => getRecentSearchValue(item).toLowerCase() !== value.toLowerCase())].slice(0, 8);
        localStorage.setItem(recentKey, JSON.stringify(next));
        renderRecentSearches();
    }

    function renderRecentSearches() {
        if (!recents) return;
        const searches = getRecentSearches();
        recents.innerHTML = searches.length
            ? `<div class="inline-search-recent-header"><span class="inline-search-section-label">Recent searches</span><button type="button" class="clear-inline-recent-searches" id="clear-inline-recent-searches">Clear</button></div><div class="inline-search-recent-list">${searches.map(search => {
                const value = getRecentSearchValue(search);
                return `<button type="button" class="inline-search-recent" data-query="${escapeHtml(value)}">${escapeHtml(value)}</button>`;
            }).join('')}</div>`
            : '';
        const clearRecentButton = document.getElementById('clear-inline-recent-searches');
        clearRecentButton?.addEventListener('click', () => {
            localStorage.removeItem(recentKey);
            renderRecentSearches();
        });
        recents.querySelectorAll('[data-query]').forEach(button => {
            button.addEventListener('click', () => {
                searchInput.value = button.dataset.query;
                searchInput.dispatchEvent(new Event('input', { bubbles: true }));
            });
        });
    }

    function loadData() {
        if (filter === 'all' || filter === 'stops') loadSource('stops', loadStops);
        if (filter === 'all' || filter === 'services') {
            loadSource('services', () => fetchJson(new URL('./json/bus-service-data.json', window.location.href).href));
        }
        if (filter === 'all' || filter === 'stations') {
            loadSource('stations', async () => stationData(await fetchJson(new URL('./json/train-timetable.json', window.location.href).href)));
        }
        performSearch();
    }

    function stationScore(station, query) {
        const name = normalize(station.name);
        const nameQuery = normalize(query).replace(/\s+(?:mrt|lrt)(?:\s+station)?$/, '').trim() || normalize(query);
        const codeQuery = compact(query);
        if (!nameQuery) return -1;
        const codeParts = query.split('/').map(compact).filter(Boolean);
        if (station.codes.some(code => compact(code) === codeQuery)
            || (codeParts.length > 1 && codeParts.every(part => station.codes.some(code => compact(code) === part)))) return 0;
        if (name === nameQuery) return 1;
        if (name.startsWith(nameQuery) || station.codes.some(code => compact(code).startsWith(codeQuery))) return 2;
        if (name.includes(nameQuery)) return 3;
        return -1;
    }

    function performSearch() {
        const query = searchInput.value.trim().toLowerCase();
        clearButton?.classList.toggle('show', Boolean(query));
        if (!query) {
            results.innerHTML = '';
            return;
        }
        const matches = [];
        if (filter === 'all' || filter === 'stations') {
            data.stations.items.map(station => ({ station, score: stationScore(station, query) }))
                .filter(item => item.score >= 0)
                .sort((first, second) => first.score - second.score || first.station.name.localeCompare(second.station.name))
                .slice(0, 30).forEach(({ station }) => matches.push({
                    type: 'station', code: station.codes[0], codes: station.codes, description: station.name
                }));
        }
        if (filter === 'all' || filter === 'stops') {
            data.stops.items.filter(stop => `${stop.BusStopCode} ${stop.Description}`.toLowerCase().includes(query))
                .slice(0, 30).forEach(stop => matches.push({
                    type: 'stop', code: stop.BusStopCode, description: stop.Description
                }));
        }
        if (filter === 'all' || filter === 'services') {
            data.services.items.filter(service => Object.values(service).join(' ').toLowerCase().includes(query))
                .slice(0, 30).forEach(service => matches.push({
                    type: 'service', code: service.n, description: `${service.ts || 'N/A'} -> ${service.te || 'N/A'}`
                }));
        }
        const sources = filter === 'all' ? Object.values(data) : [data[filter]];
        const loading = sources.some(source => source.state === 'idle' || source.state === 'loading');
        const failed = sources.some(source => source.state === 'error');
        const status = loading ? 'Loading search results...'
            : failed ? 'Some search data is unavailable right now.'
            : 'No results found.';
        results.innerHTML = matches.map(renderResult).join('');
        if (!matches.length || failed) {
            results.insertAdjacentHTML('beforeend', `<p class="inline-search-status">${status}</p>`);
        }
        results.querySelectorAll('[data-result-type]').forEach(result => {
            result.addEventListener('click', event => {
                if (result.dataset.resultType === 'station') event.preventDefault();
                const path = result.dataset.resultType === 'service'
                    ? `bus-service.html?service=${encodeURIComponent(result.dataset.resultCode)}`
                    : result.dataset.resultType === 'station' ? result.getAttribute('href')
                    : `art.html?BusStopCode=${encodeURIComponent(result.dataset.resultCode)}`;
                saveRecentSearch(result.dataset.resultType === 'station' ? query : result.dataset.resultCode);
                window.location.href = path;
            });
        });
    }

    function renderResult(result) {
        if (result.type === 'station') {
            const codes = result.codes.map(code => {
                const prefix = (code.match(/^[A-Z]+/) || [''])[0];
                const color = lineColors[prefix] || '#607d96';
                const text = prefix === 'CC' || prefix === 'CE' ? '#111' : '#fff';
                const label = code.replace(/^([A-Z]+)(\d+)$/, '$1 $2');
                return `<span class="train-station-code" style="--station-line-color:${color};--station-code-color:${text}">${escapeHtml(label)}</span>`;
            }).join('');
            return `<a class="bus-stop inline-search-result station-search-result" data-result-type="station" data-result-code="${escapeHtml(result.code)}" href="train-timings.html?station=${encodeURIComponent(result.description)}">
                <div class="bus-stop-main-row">
                    <div class="bus-stop-info">
                        <div class="station-search-codes">${codes}</div>
                        <div class="bus-stop-details">
                            <span class="bus-stop-description">${escapeHtml(result.description)}</span>
                        </div>
                    </div>
                </div>
            </a>`;
        }

        if (result.type === 'service') {
            return `<div class="bus-stop inline-search-result service-search-result" data-result-type="service" data-result-code="${escapeHtml(result.code)}">
                <div class="bus-stop-main-row">
                    <div class="bus-stop-info">
                        <div class="service-search-code">${escapeHtml(result.code)}</div>
                        <div class="bus-stop-details">
                            <span class="bus-stop-description">${escapeHtml(result.description)}</span>
                        </div>
                    </div>
                </div>
            </div>`;
        }

        const description = escapeHtml(result.description);
        return `<div class="bus-stop inline-search-result" data-result-type="${result.type}" data-result-code="${escapeHtml(result.code)}">
            <div class="bus-stop-main-row">
                <div class="bus-stop-info">
                    <div class="bus-stop-code-row">
                        <div class="bus-stop-code">
                            <img src="./assets/bus-icon.png" alt="Bus Icon">
                            <span class="bus-stop-code-text">${escapeHtml(result.code)}</span>
                        </div>
                    </div>
                    <div class="bus-stop-details">
                        <span class="bus-stop-description">${description}</span>
                    </div>
                </div>
            </div>
        </div>`;
    }

    searchInput.addEventListener('focus', loadData);
    searchInput.addEventListener('input', loadData);
    searchInput.addEventListener('keydown', event => {
        if (event.key === 'Enter') performSearch();
    });
    clearButton?.addEventListener('click', () => {
        searchInput.value = '';
        searchInput.dispatchEvent(new Event('input', { bubbles: true }));
        searchInput.focus();
    });
    filters?.querySelectorAll('[data-filter]').forEach(button => {
        button.addEventListener('click', () => {
            setFilter(button.dataset.filter);
            loadData();
        });
    });

    const syncTransportMode = () => {
        const mode = getTransportMode();
        if (mode === 'rail' && filter === 'all') setFilter('stations');
        else if (mode === 'bus' && filter === 'stations') setFilter('all');
    };
    syncTransportMode();
    setFilter(filter);
    window.addEventListener('buszy:transport-mode-change', () => {
        syncTransportMode();
        if (searchInput.value.trim()) loadData();
    });
    renderRecentSearches();
})();
