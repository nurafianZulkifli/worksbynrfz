(function(window){
    // Shared helper functions for bus arrival API processing (extracted from art.js)
    const arrivalRequests = new Map();
    let latestArrivalServerTime = null;
    let summaryMetadataPromise = null;

    function escapeSummaryText(value) {
        return String(value ?? '').replace(/[&<>"']/g, character => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[character]);
    }

    function loadSummaryMetadata() {
        if (summaryMetadataPromise) return summaryMetadataPromise;
        summaryMetadataPromise = Promise.all([
            fetch(new URL('./json/bus-service-data.json', window.location.href)).then(response => {
                if (!response.ok) throw new Error(`Service data: HTTP ${response.status}`);
                return response.json();
            }),
            fetch(new URL('./json/destination-codes.json', window.location.href)).then(response => {
                if (!response.ok) throw new Error(`Destination data: HTTP ${response.status}`);
                return response.json();
            })
        ]).then(([services, destinations]) => {
            let stops = [];
            try {
                const cached = JSON.parse(localStorage.getItem('allBusStops') || 'null');
                stops = Array.isArray(cached) ? cached : (Array.isArray(cached?.value) ? cached.value : []);
            } catch (error) {
                console.warn('[SharedArrivals] Could not read cached bus stop names:', error);
            }
            return {
                services: new Map(Array.isArray(services) ? services.map(service => [String(service.n), service]) : []),
                destinations: destinations || {},
                stops: new Map(stops.map(stop => [String(stop.BusStopCode), stop.Description]))
            };
        }).catch(error => {
            console.warn('[SharedArrivals] Could not load service summary details:', error);
            summaryMetadataPromise = null;
            return { services: new Map(), destinations: {}, stops: new Map() };
        });
        return summaryMetadataPromise;
    }

    function getSummaryDestination(service, destinationCode, busStopCode, metadata) {
        if (!destinationCode) return '';
        const code = String(destinationCode);
        const routes = service?.direction_routes || {};
        const directions = Object.values(routes);
        const terminalRoute = directions.find(route => Array.isArray(route.st) && String(route.st[route.st.length - 1]) === code);
        const stopRoute = directions.find(route => Array.isArray(route.st) && route.st.some(stop => String(stop) === String(busStopCode)));
        const route = terminalRoute || (directions.filter(item => Array.isArray(item.st) && item.st.some(stop => String(stop) === code)).length === 1
            ? directions.find(item => item.st.some(stop => String(stop) === code)) : null);
        if (route?.te) return route.te;
        if (service?.te && (!directions.length || directions.every(item => item.te === service.te))) return service.te;
        if (stopRoute?.te && directions.length === 1) return stopRoute.te;
        if (metadata.stops?.get(code)) return metadata.stops.get(code);
        const destination = metadata.destinations[code];
        return (typeof destination === 'string' ? destination : destination?.description) || code;
    }

    function getBasePath() {
        if (window.PWAConfig && window.PWAConfig.basePath) return window.PWAConfig.basePath;
        const pathname = window.location.pathname;
        const parts = pathname.split('/').filter(p => p);
        if (parts.length >= 2 && parts[1] === 'buszy') return '/' + parts[0] + '/';
        return '/';
    }

    function synchronizeArrivalTime(data) {
        if (!data?.serverTime) return;
        const serverTime = new Date(data.serverTime).getTime();
        if (!Number.isFinite(serverTime) || (latestArrivalServerTime !== null && serverTime < latestArrivalServerTime)) return;
        latestArrivalServerTime = serverTime;
        window.__timeOffset = serverTime - Date.now();
    }

    function fetchArrivals(busStopCode) {
        const key = String(busStopCode);
        if (arrivalRequests.has(key)) return arrivalRequests.get(key);
        const url = new URL('https://bat-lta-9eb7bbf231a2.herokuapp.com/bus-arrivals');
        url.searchParams.append('BusStopCode', busStopCode);
        const request = (async () => {
            const resp = await fetch(url.toString());
            if (!resp.ok) throw new Error('Failed to fetch arrivals: ' + resp.status);
            const data = await resp.json();
            synchronizeArrivalTime(data);
            return data;
        })().finally(() => arrivalRequests.delete(key));
        arrivalRequests.set(key, request);
        return request;
    }

    function getSynchronizedNow() {
        // Returns the current time synchronized with server
        // If server time offset is available, use it; otherwise use local time
        if (window.__timeOffset !== undefined) {
            return new Date(new Date().getTime() + window.__timeOffset);
        }
        return new Date();
    }

    function getDestinationMapFromArrivals(data) {
        const destinationCodeMap = {};
        if (!data || !Array.isArray(data.Services)) return destinationCodeMap;
        data.Services.forEach(service => {
            if (service.NextBus?.DestinationCode) {
                destinationCodeMap[service.ServiceNo] = service.NextBus.DestinationCode;
            }
        });
        return destinationCodeMap;
    }

    function getServiceSummaryArrivals(data, metadata = { services: new Map(), destinations: {}, stops: new Map() }, busStopCode = '') {
        const arrivals = [];
        (data?.Services || []).forEach(service => {
            const timings = [service.NextBus, service.NextBus2, service.NextBus3]
                .filter(bus => bus?.EstimatedArrival)
                .map(bus => ({ eta: bus.EstimatedArrival, load: bus.Load, type: bus.Type }));
            if (timings.length) {
                const details = metadata.services.get(String(service.ServiceNo));
                const destinationCode = service.NextBus?.DestinationCode || service.NextBus2?.DestinationCode || service.NextBus3?.DestinationCode;
                arrivals.push({
                    serviceNo: service.ServiceNo, ...timings[0], next: timings[1] || null,
                    destination: getSummaryDestination(details, destinationCode, busStopCode, metadata),
                    operator: service.Operator || details?.op || ''
                });
            }
        });
        return arrivals;
    }

    function renderServiceSummaryRow(arrival, formatTime, getLoadIcon, hideable = false) {
        function timing(bus, next = false) {
            return `<span class="arrival-timing${next ? ' arrival-timing-next' : ''}"${next ? ' role="group" aria-label="Next bus"' : ''}>
                <span class="bus-time">${formatTime(bus.eta)}</span>
                <span class="arrival-fleet">${getLoadIcon(bus.load, bus.type)}</span>
            </span>`;
        }
        const serviceNo = escapeSummaryText(arrival.serviceNo);
        const operator = String(arrival.operator || '').toLowerCase();
        const operatorImage = ['gas', 'sbst', 'smrt', 'tts'].includes(operator)
            ? `<img class="arrival-operator-logo" src="./assets/${operator}.png" alt="${escapeSummaryText(arrival.operator)}">` : '';
        return `<div class="busNo-card">
            <div class="arrival-service-header">
                <div class="arrival-service-info">
                    <button class="arrival-svc-options-btn" type="button" data-service-options="${serviceNo}" aria-expanded="false" title="Service options for ${serviceNo}">
                        <span class="arrival-svc-no">${serviceNo}</span>
                        <i class="fa-regular fa-chevron-down" aria-hidden="true"></i>
                    </button>
                    ${arrival.destination ? `<div class="arrival-destination"><i class="fa-kit fa-lta-to-right" aria-hidden="true"></i><span>${escapeSummaryText(arrival.destination)}</span></div>` : ''}
                </div>
                ${operatorImage}
            </div>
            <div class="arrival-timings">${timing(arrival)}${arrival.next ? timing(arrival.next, true) : ''}</div>
            <div class="arrival-service-options" data-service-options-panel="${serviceNo}" hidden>
                <a href="./bus-service.html?service=${encodeURIComponent(arrival.serviceNo)}" class="btn btn-busloc btn-sm" title="View bus route details"><i class="fa-kit fa-lta-bus-stop" aria-hidden="true"></i></a>
                ${hideable ? `<button class="arrival-svc-toggle btn btn-busloc btn-sm" type="button" data-svc="${serviceNo}" title="Hide service ${serviceNo}" aria-label="Hide service ${serviceNo}"><i class="fa-regular fa-eye-slash" aria-hidden="true"></i></button>` : ''}
            </div>
        </div>`;
    }

    function setServiceSummaryHTML(summaryEl, html) {
        const openServices = new Set(Array.from(summaryEl.querySelectorAll('.arrival-svc-options-btn[aria-expanded="true"]'), button => button.dataset.serviceOptions));
        summaryEl.innerHTML = html;
        summaryEl.querySelectorAll('.arrival-svc-options-btn').forEach(button => {
            const panel = button.closest('.busNo-card').querySelector('.arrival-service-options');
            function setOpen(open) {
                button.setAttribute('aria-expanded', String(open));
                panel.hidden = !open;
            }
            if (openServices.has(button.dataset.serviceOptions)) setOpen(true);
            button.addEventListener('click', event => {
                event.stopPropagation();
                setOpen(button.getAttribute('aria-expanded') !== 'true');
                const collapse = summaryEl.closest('.bus-stop-options-collapse');
                if (collapse?.classList.contains('show')) collapse.style.maxHeight = collapse.scrollHeight + 'px';
            });
        });
    }

    function getLoadIcon(load, type) {
        let fleetIcon = '';
        if (type) {
            switch ((type || '').toUpperCase()) {
                case 'SD':
                case 'SINGLE DECK':
                    fleetIcon = '<i class="fa-kit fa-lta-bus" title="Single Deck"></i>';
                    break;
                case 'DD':
                case 'DOUBLE DECK':
                    fleetIcon = '<i class="fa-kit fa-lta-dd" title="Double Deck"></i>';
                    break;
                case 'BD':
                case 'BENDY':
                case 'BENDY BUS':
                    fleetIcon = '<i class="fa-kit fa-lta-bb" title="Bendy Bus"></i>';
                    break;
                default:
                    fleetIcon = '';
            }
        }
        let loadClass = '';
        if (load) loadClass = ('' + load).toLowerCase();
        return fleetIcon ? `<span class="load-indicator ${loadClass}">${fleetIcon}</span>` : '';
    }

    function formatArrivalTimeOrArr(isoString, now, isIncomingBus = false) {
        const arrivalTime = new Date(isoString);
        const timeDifference = arrivalTime - now;
        if (timeDifference === 0) return `<span class="arrival-now">Arr</span>`;
        else if (timeDifference < 0) return `<span class="arrival-now">Arr</span>`;

        const savedFormat = localStorage.getItem('timeFormat') || '12-hour';
        if (savedFormat === 'mins') {
            const minutes = Math.floor(timeDifference / (1000 * 60));
            if (minutes <= 0) return `<span class="arrival-now">Arr</span>`;
            const minText = minutes === 1 ? 'min' : 'mins';
            return `${minutes}<span class="mins"> ${minText}</span>`;
        }

        const options = savedFormat === '24-hour' ? { hour: '2-digit', minute: '2-digit', hour12: false } : { hour: '2-digit', minute: '2-digit', hour12: true };
        const timeString = arrivalTime.toLocaleTimeString('en-US', options);
        if (savedFormat === '12-hour') {
            const parts = timeString.split(' ');
            if (parts.length === 2) {
                if (isIncomingBus) return `${parts[0]}<span style="font-size: 0.5em; margin-left: 2px;">${parts[1]}</span>`;
                else return `${parts[0]}<span style="font-size: 0.5em; margin-left: 1.5px; position: relative; display: inline-block;">${parts[1]}</span>`;
            }
        }
        return timeString;
    }

    async function getBusStops() {
        if (window.getBusStops && typeof window.getBusStops === 'function') {
            try { return await window.getBusStops(); } catch(e){}
        }
        // Fallback: read localStorage or fetch
        try {
            const cached = localStorage.getItem('allBusStops');
            if (cached) return JSON.parse(cached);
        } catch (e) {}
        // Fetch paginated
        let busStops = [];
        let skip = 0;
        let hasMore = true;
        while (hasMore) {
            const resp = await fetch(`https://bat-lta-9eb7bbf231a2.herokuapp.com/bus-stops?$skip=${skip}`);
            if (!resp.ok) break;
            const data = await resp.json();
            if (!data.value || data.value.length === 0) { hasMore = false; break; }
            busStops = busStops.concat(data.value);
            skip += 500;
        }
        try { localStorage.setItem('allBusStops', JSON.stringify(busStops)); } catch (e) {}
        return busStops;
    }

    async function loadBusServiceTerminals() {
        if (window.loadBusServiceTerminals && typeof window.loadBusServiceTerminals === 'function') {
            try { return await window.loadBusServiceTerminals(); } catch(e){}
        }
        if (sessionStorage.__serviceTerminals) return JSON.parse(sessionStorage.__serviceTerminals);
        try {
            const basePath = getBasePath();
            const jsonPath = basePath + 'buszy/json/bus-service-data.json';
            const resp = await fetch(jsonPath);
            if (!resp.ok) return {};
            const services = await resp.json();
            const terminalMap = {};
            if (Array.isArray(services)) {
                services.forEach(s => {
                    const serviceNo = s.n || s.ServiceNo;
                    const terminalName = s.te || s.direction_routes?.[1]?.te || s.direction_routes?.['1']?.te;
                    if (serviceNo && terminalName) terminalMap[String(serviceNo)] = terminalName;
                });
            }
            try { sessionStorage.__serviceTerminals = JSON.stringify(terminalMap); } catch(e){}
            return terminalMap;
        } catch (e) { return {}; }
    }

    window.SharedArrivals = {
        getBasePath,
        fetchArrivals,
        synchronizeArrivalTime,
        getDestinationMapFromArrivals,
        getServiceSummaryArrivals,
        loadSummaryMetadata,
        renderServiceSummaryRow,
        setServiceSummaryHTML,
        getLoadIcon,
        formatArrivalTimeOrArr,
        getBusStops,
        loadBusServiceTerminals,
        getSynchronizedNow
    };
})(window);
