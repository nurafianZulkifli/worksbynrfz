const apiUrl = 'https://bat-lta-9eb7bbf231a2.herokuapp.com/nearby-bus-stops';
const arrivalsApiUrl = 'https://bat-lta-9eb7bbf231a2.herokuapp.com/bus-arrivals';
const nearbyStopLimit = 8;
const nearbyMaxDistanceMetres = 450;
const nearbySearchRadius = nearbyMaxDistanceMetres / 1000;
const nearbyCacheMaxAge = 2 * 60 * 1000;
const nearbyMovementThreshold = 75;
const nearbyFetchInterval = 15000;
let nearbyRequestId = 0;
let nearbyFetchId = 0;
let nearbyWatchId = null;
let nearbyLocationPending = false;
let lastNearbyPosition = null;
let lastNearbyFetch = 0;

function distanceBetweenCoordinates(first, second) {
    const radians = value => value * Math.PI / 180;
    const latitude = radians(second.latitude - first.latitude);
    const longitude = radians(second.longitude - first.longitude);
    const value = Math.sin(latitude / 2) ** 2
        + Math.cos(radians(first.latitude)) * Math.cos(radians(second.latitude)) * Math.sin(longitude / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(Math.max(0, 1 - value)));
}

function readNearbyCache() {
    try {
        const cached = JSON.parse(sessionStorage.getItem('nearbyBusStops') || 'null');
        if (!Array.isArray(cached?.stops) || !Number.isFinite(cached?.timestamp)
            || !Number.isFinite(cached?.latitude) || !Number.isFinite(cached?.longitude)) return null;
        return { ...cached, stops: rankNearbyStops(cached.stops, cached.latitude, cached.longitude) };
    } catch (error) {
        console.warn('[nbs.js] Could not read nearby stop cache:', error);
        return null;
    }
}

function cacheNearbyStops(stops, latitude, longitude) {
    const timestamp = Date.now();
    sessionStorage.setItem('nearbyBusStops', JSON.stringify({ stops, latitude, longitude, timestamp }));
    sessionStorage.setItem('userLocation', JSON.stringify({ latitude, longitude, timestamp }));
}

function rankNearbyStops(stops, latitude, longitude, radius = nearbySearchRadius) {
    const unique = new Map();
    const maxDistance = Math.min(radius, nearbySearchRadius);
    stops.forEach(stop => {
        if (!stop?.BusStopCode) return;
        const latitudeValue = Number(stop.Latitude);
        const longitudeValue = Number(stop.Longitude);
        const suppliedDistance = Number(stop.distance);
        const distance = Number.isFinite(latitudeValue) && Number.isFinite(longitudeValue)
            && stop.Latitude !== null && stop.Longitude !== null
            && stop.Latitude !== '' && stop.Longitude !== ''
            ? distanceBetweenCoordinates({ latitude, longitude }, { latitude: latitudeValue, longitude: longitudeValue })
            : (stop.distance !== undefined && stop.distance !== null && stop.distance !== '' && Number.isFinite(suppliedDistance) ? suppliedDistance : NaN);
        if (!Number.isFinite(distance) || distance < 0 || distance > maxDistance) return;
        const code = String(stop.BusStopCode);
        if (!unique.has(code) || distance < unique.get(code).distance) unique.set(code, { ...stop, distance });
    });
    return [...unique.values()].sort((first, second) => first.distance - second.distance
        || String(first.BusStopCode).localeCompare(String(second.BusStopCode))).slice(0, nearbyStopLimit);
}

function cachedAllBusStops() {
    try {
        const cached = JSON.parse(localStorage.getItem('allBusStops') || 'null');
        const stops = Array.isArray(cached) ? cached : cached?.value;
        return Array.isArray(stops) ? stops : [];
    } catch (error) {
        console.warn('[nbs.js] Could not read bus stop data:', error);
        return [];
    }
}

async function completeNearbyStops(stops, latitude, longitude, radius) {
    // Older API deployments cap results at four; use the preloaded LTA data to complete that list.
    if (stops.length === 4 && window.BusStopsPreloader) {
        let allStops = cachedAllBusStops();
        if (!allStops.length && typeof window.BusStopsPreloader.preload === 'function') {
            if (await window.BusStopsPreloader.preload()) allStops = cachedAllBusStops();
        }
        if (allStops.length) stops = [...stops, ...allStops];
    }
    return rankNearbyStops(stops, latitude, longitude, radius);
}

function nearbyTabIsActive() {
    const nearby = document.getElementById('nearby-content');
    const busContent = document.getElementById('pinned');
    return !!nearby && nearby.classList.contains('active') && !busContent?.hidden
        && document.visibilityState !== 'hidden';
}

function setNearbyNavigation(disabled) {
    document.querySelector('.navbar-container')?.classList.toggle('nav-disabled', disabled);
    document.querySelector('.mobile-bottom-nav')?.classList.toggle('nav-disabled', disabled);
}

function showNearbyLocationStatus(message = '') {
    const status = document.getElementById('nearby-location-status');
    if (status) {
        status.textContent = message;
        status.hidden = !message;
    }
}

function stopNearbyTracking() {
    if (nearbyWatchId !== null && navigator.geolocation?.clearWatch) navigator.geolocation.clearWatch(nearbyWatchId);
    nearbyWatchId = null;
}

function startNearbyTracking() {
    if (nearbyWatchId !== null || !nearbyTabIsActive() || !navigator.geolocation?.watchPosition) return;
    nearbyWatchId = navigator.geolocation.watchPosition(position => {
        if (!nearbyTabIsActive() || nearbyLocationPending) return;
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;
        const next = { latitude, longitude };
        const moved = lastNearbyPosition && distanceBetweenCoordinates(lastNearbyPosition, next) * 1000 >= nearbyMovementThreshold;
        if (moved && Date.now() - lastNearbyFetch >= nearbyFetchInterval) {
            lastNearbyPosition = next;
            showNearbyLocationStatus(position.coords.accuracy > 100 ? `Location is approximate (within ${Math.round(position.coords.accuracy)} m).` : '');
            fetchNearbyBusStops(latitude, longitude, { quiet: true });
        }
    }, error => {
        console.warn('[nbs.js] Nearby location tracking unavailable:', error.message);
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
}

function getLoadIcon(load, type) {
    if (window.SharedArrivals && typeof window.SharedArrivals.getLoadIcon === 'function') {
        return window.SharedArrivals.getLoadIcon(load, type);
    }
    let fleetIcon = '';
    if (type) {
        switch (String(type).toUpperCase()) {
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
                fleetIcon = '<i class="fa-kit fa-lta-bus" title="Bus"></i>';
        }
    }

    const loadClass = load ? String(load).toLowerCase() : 'sea';
    return `<span class="load-indicator ${loadClass}">${fleetIcon || '<i class="fa-kit fa-lta-bus" title="Bus"></i>'}</span>`;
}

function formatArrivalTimeStyled(isoString) {
    if (window.SharedArrivals && typeof window.SharedArrivals.formatArrivalTimeOrArr === 'function') {
        try {
            // Use synchronized time if available
            const now = (window.SharedArrivals && typeof window.SharedArrivals.getSynchronizedNow === 'function')
                ? window.SharedArrivals.getSynchronizedNow()
                : new Date();
            return window.SharedArrivals.formatArrivalTimeOrArr(isoString, now, false);
        } catch(e) {}
    }
    if (!isoString) return '--';
    const arrivalTime = new Date(isoString);
    if (Number.isNaN(arrivalTime.getTime())) return '--';

    // Use synchronized time if available
    const now = (window.SharedArrivals && typeof window.SharedArrivals.getSynchronizedNow === 'function')
        ? window.SharedArrivals.getSynchronizedNow()
        : new Date();
    const timeDifference = arrivalTime - now;
    if (timeDifference <= 0) {
        return '<span class="arrival-now">Arr</span>';
    }

    const savedFormat = localStorage.getItem('timeFormat') || '12-hour';
    if (savedFormat === 'mins') {
        const minutes = Math.floor(timeDifference / (1000 * 60));
        if (minutes <= 0) {
            return '<span class="arrival-now">Arr</span>';
        }
        const minText = minutes === 1 ? 'min' : 'mins';
        return `${minutes}<span class="mins"> ${minText}</span>`;
    }

    const options = savedFormat === '24-hour'
        ? { hour: '2-digit', minute: '2-digit', hour12: false }
        : { hour: '2-digit', minute: '2-digit', hour12: true };

    const timeString = arrivalTime.toLocaleTimeString('en-US', options);
    if (savedFormat === '12-hour') {
        const parts = timeString.split(' ');
        if (parts.length === 2) {
            return `${parts[0]}<span style="font-size: 0.5em; margin-left: 1.5px; position: relative; display: inline-block;">${parts[1]}</span>`;
        }
    }
    return timeString;
}

function getHiddenServicesForStop(busStopCode) {
    try {
        const hiddenServices = JSON.parse(localStorage.getItem(`nearbyHiddenServices_${busStopCode}`) || '[]');
        return Array.isArray(hiddenServices) ? hiddenServices.map(String) : [];
    } catch (error) {
        return [];
    }
}

function renderArrivalSummary(arrivals, hiddenServices = []) {
    if (!arrivals?.length) {
        return `
            <div class="busNo-card arrival-placeholder">
                <span class="arrival-svc-no">--</span><span class="bus-time"></span>
            </div>
            <div class="busNo-card arrival-placeholder">
                <span class="arrival-svc-no">--</span><span class="bus-time"></span>
            </div>
        `;
    }
    const visibleArrivals = arrivals.filter(arrival => !hiddenServices.includes(String(arrival.serviceNo)));
    if (!visibleArrivals.length) return '<div class="busNo-card"><span class="arrival-all-hidden">All hidden</span></div>';
    return visibleArrivals.map(a => window.SharedArrivals.renderServiceSummaryRow(a, formatArrivalTimeStyled, getLoadIcon, true)).join('');
}

function applyNearbyArrivalFilter(summaryEl, arrivals, busStopCode, resetSlot) {
    const hiddenKey = `nearbyHiddenServices_${busStopCode}`;
    const hiddenServices = getHiddenServicesForStop(busStopCode);
    const hiddenCount = hiddenServices.filter(service => arrivals.some(arrival => String(arrival.serviceNo) === service)).length;
    window.SharedArrivals.setServiceSummaryHTML(summaryEl, renderArrivalSummary(arrivals, hiddenServices));
    resetSlot.innerHTML = hiddenCount
        ? `<button class="arrival-filter-reset" type="button" title="Show hidden services">${hiddenCount} hidden <span aria-hidden="true">&middot;</span> Show all</button>`
        : '';

    summaryEl.querySelectorAll('.arrival-svc-toggle').forEach(badge => {
        badge.addEventListener('click', event => {
            event.stopPropagation();
            const service = badge.dataset.svc;
            if (!confirm(`Hide service ${service} from this stop?`)) return;
            const updatedHidden = getHiddenServicesForStop(busStopCode);
            if (!updatedHidden.includes(String(service))) updatedHidden.push(String(service));
            localStorage.setItem(hiddenKey, JSON.stringify(updatedHidden));
            applyNearbyArrivalFilter(summaryEl, arrivals, busStopCode, resetSlot);
        });
    });

    const resetButton = resetSlot.querySelector('.arrival-filter-reset');
    if (resetButton) {
        resetButton.addEventListener('click', event => {
            event.stopPropagation();
            localStorage.removeItem(hiddenKey);
            applyNearbyArrivalFilter(summaryEl, arrivals, busStopCode, resetSlot);
        });
    }
}

async function getArrivalSummaryForStop(busStopCode) {
    try {
        let data;
        if (window.SharedArrivals && typeof window.SharedArrivals.fetchArrivals === 'function') {
            data = await window.SharedArrivals.fetchArrivals(busStopCode);
        } else {
            const url = new URL(arrivalsApiUrl);
            url.searchParams.append('BusStopCode', busStopCode);
            const response = await fetch(url);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            data = await response.json();
        }
        const metadata = await window.SharedArrivals.loadSummaryMetadata();
        const arrivals = window.SharedArrivals.getServiceSummaryArrivals(data, metadata, busStopCode);

        const sortByArrival = localStorage.getItem('sortByArrival') !== 'disabled';
        if (sortByArrival) {
            arrivals.sort((a, b) => new Date(a.eta) - new Date(b.eta));
        }
        return arrivals;
    } catch (error) {
        console.warn('[nbs.js] Failed to load arrival summary:', error);
        return [];
    }
}

// Helper function to detect Instagram in-app browser
function isInstagramInAppBrowser() {
    const userAgent = navigator.userAgent || navigator.vendor || window.opera;
    // Instagram in-app browsers include "Instagram" in their user agent
    return /Instagram/.test(userAgent);
}

// Initialize geolocation search
function initializeGeolocationSearch() {
    const busStopsContainer = document.getElementById('bus-stops');
    if (!busStopsContainer) return;

    // Helper to show Instagram limitation message
    function showInstagramLimitationMessage() {
        const currentUrl = window.location.href;
        
        busStopsContainer.innerHTML = `
            <p class="pin-msg"><i class="fa-regular fa-triangle-exclamation"></i>Location access is not available in Instagram's in-app browser.</p>
            <button id="open-default-browser-btn" class="btn btn-rfetch" style="display: block; margin: 15px auto;">
                <i class="fa-regular fa-globe"></i> Open in Default Browser
            </button>
        `;
        
        setNearbyNavigation(false);
        
        const openBtn = document.getElementById('open-default-browser-btn');
        if (openBtn) {
            openBtn.addEventListener('click', () => {
                // Try multiple methods to break out of Instagram's browser
                const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
                
                if (isIOS) {
                    // iOS: Try to use Safari schema and fallback to direct navigation
                    window.location.href = 'safari-' + currentUrl;
                    setTimeout(() => {
                        window.location.href = currentUrl;
                    }, 1000);
                } else {
                    // Android: Try Chrome Intent first, then direct navigation
                    const encodedUrl = encodeURIComponent(currentUrl);
                    window.location.href = 'intent://' + currentUrl.replace(/^https?:\/\//, '') + '#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=' + encodedUrl + ';end';
                    setTimeout(() => {
                        window.location.href = currentUrl;
                    }, 1000);
                }
            });
        }
    }


    function showLocationError(error) {
        const message = error?.code === 1
            ? 'Location permission is needed to find nearby bus stops. Please enable it in your browser settings.'
            : 'Unable to retrieve your location. Please try again when location access is available.';
        busStopsContainer.innerHTML = `<p class="pin-msg"><i class="fa-regular fa-triangle-exclamation"></i>${message}</p>`;
        setNearbyNavigation(false);
    }

    function requestLocation(force = false) {
        const requestId = ++nearbyRequestId;
        if (isInstagramInAppBrowser()) {
            showInstagramLimitationMessage();
            return;
        }

        if (!force) {
            const cached = readNearbyCache();
            if (cached && Date.now() - cached.timestamp < nearbyCacheMaxAge) {
                nearbyLocationPending = false;
                lastNearbyPosition = { latitude: cached.latitude, longitude: cached.longitude };
                displayBusStops(cached.stops, true);
                startNearbyTracking();
                return;
            }
        }

        nearbyFetchId++;
        if (!navigator.geolocation) {
            busStopsContainer.innerHTML = '<p class="pin-msg"><i class="fa-regular fa-circle-info"></i>Geolocation is not supported by your browser.</p>';
            setNearbyNavigation(false);
            return;
        }

        nearbyLocationPending = true;
        setNearbyNavigation(true);
        showNearbyLocationStatus();
        busStopsContainer.innerHTML = '<p class="pin-msg"><svg class="spinner" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="50" r="45"><animateTransform attributeName="transform" type="rotate" values="-90;810" keyTimes="0;1" dur="2s" repeatCount="indefinite" /><animate attributeName="stroke-dashoffset" values="0%;0%;-157.080%" calcMode="spline" keySplines="0.61, 1, 0.88, 1; 0.12, 0, 0.39, 0" keyTimes="0;0.5;1" dur="2s" repeatCount="indefinite" /><animate attributeName="stroke-dasharray" values="0% 314.159%;157.080% 157.080%;0% 314.159%" calcMode="spline" keySplines="0.61, 1, 0.88, 1; 0.12, 0, 0.39, 0" keyTimes="0;0.5;1" dur="2s" repeatCount="indefinite" /></circle></svg>Searching for nearby bus stops...</p>';

        function found(position) {
            if (requestId !== nearbyRequestId) return;
            nearbyLocationPending = false;
            const { latitude, longitude, accuracy } = position.coords;
            lastNearbyPosition = { latitude, longitude };
            showNearbyLocationStatus(accuracy > 100 ? `Location is approximate (within ${Math.round(accuracy)} m).` : '');
            fetchNearbyBusStops(latitude, longitude);
            startNearbyTracking();
        }

        function failed(error) {
            if (requestId !== nearbyRequestId) return;
            nearbyLocationPending = false;
            console.warn('[nbs.js] Unable to get location:', error.message);
            showLocationError(error);
        }

        navigator.geolocation.getCurrentPosition(found, error => {
            if (requestId !== nearbyRequestId) return;
            if (error.code === 1) {
                failed(error);
                return;
            }
            navigator.geolocation.getCurrentPosition(found, failed, {
                enableHighAccuracy: false, timeout: 15000, maximumAge: 0
            });
        }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    }

    window.requestNearbyBusStops = requestLocation;
    let hasRequestedLocation = false;
    function requestInitialLocation() {
        if (hasRequestedLocation || document.getElementById('pinned')?.hidden) return;
        hasRequestedLocation = true;
        requestLocation(false);
    }
    requestInitialLocation();

    window.addEventListener('buszy:transport-mode-change', event => {
        if (event.detail?.mode === 'rail') {
            stopNearbyTracking();
            if (nearbyLocationPending) {
                nearbyRequestId++;
                nearbyFetchId++;
                nearbyLocationPending = false;
                hasRequestedLocation = false;
            }
            setNearbyNavigation(false);
        } else if (event.detail?.mode === 'bus' && nearbyTabIsActive()) {
            requestInitialLocation();
            if (lastNearbyPosition) startNearbyTracking();
        }
    });

    window.addEventListener('pagehide', stopNearbyTracking);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') stopNearbyTracking();
    });
    document.addEventListener('click', event => {
        const tab = event.target.closest('#category-tabs .category-tab, #bus-service-tab, [data-transport-mode]');
        if (!tab) return;
        if (tab.getAttribute('data-category') === 'nearby') {
            if (tab.classList.contains('active') && !tab.disabled) refreshNearbyBusStops();
        } else {
            stopNearbyTracking();
        }
    }, true);
}

// Execute geolocation initialization immediately or on DOMContentLoaded
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeGeolocationSearch);
} else {
    // DOM is already loaded, execute immediately
    initializeGeolocationSearch();
}

async function fetchNearbyBusStops(latitude, longitude, { quiet = false } = {}) {
    const requestId = ++nearbyFetchId;
    const busStopsContainer = document.getElementById('bus-stops');
    if (!busStopsContainer) return;
    lastNearbyFetch = Date.now();
    function current() { return requestId === nearbyFetchId; }
    function showError() {
        if (!current()) return;
        if (quiet) {
            showNearbyLocationStatus('Unable to refresh nearby stops. Please check your connection and try again.');
            return;
        }
        busStopsContainer.innerHTML = '<p class="pin-msg"><i class="fa-regular fa-triangle-exclamation"></i>Unable to fetch bus stops. Please check your connection and try again.</p>';
        setNearbyNavigation(false);
    }

    try {
        const url = new URL(apiUrl);
        url.searchParams.set('latitude', latitude);
        url.searchParams.set('longitude', longitude);
        url.searchParams.set('radius', nearbySearchRadius);
        url.searchParams.set('limit', nearbyStopLimit);
        const response = await fetch(url);
        if (!current()) return;
        if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        const payload = await response.json();
        if (!Array.isArray(payload)) throw new Error('Invalid nearby bus stop response');
        const stops = await completeNearbyStops(payload, latitude, longitude, nearbySearchRadius);
        if (!current()) return;
        if (stops.length) cacheNearbyStops(stops, latitude, longitude);
        else sessionStorage.removeItem('nearbyBusStops');
        displayBusStops(stops, false);
    } catch (error) {
        console.error('Error fetching nearby bus stops:', error);
        showError();
    }
}


// Function to toggle pin/unpin for a bus stop
function togglePinBusStop(busStop, button) {
    // Retrieve existing pinned bus stops from localStorage
    let pinnedBusStops = JSON.parse(localStorage.getItem('bookmarkedBusStops')) || [];

    // Check if the bus stop is already pinned
    const isAlreadyPinned = pinnedBusStops.some((stop) => stop.BusStopCode === busStop.BusStopCode);

    if (isAlreadyPinned) {
        // Unpin the bus stop
        const confirmUnpin = confirm(`Are you sure you want to unpin this bus stop?`);
        if (confirmUnpin) {
            pinnedBusStops = pinnedBusStops.filter((stop) => stop.BusStopCode !== busStop.BusStopCode);
            localStorage.setItem('bookmarkedBusStops', JSON.stringify(pinnedBusStops));
            alert(`Bus Stop Unpinned.`);

            // Update the button class and icon to "unpin"
            button.className = 'btn btn-toPin btn-2';
            button.innerHTML = '<i class="fa-sharp fa-regular fa-thumbtack-angle"></i>';
        }
    } else {
        // Pin the bus stop
        pinnedBusStops.push(busStop);
        localStorage.setItem('bookmarkedBusStops', JSON.stringify(pinnedBusStops));
        alert(`Bus Stop Pinned.`);

        // Update the button class and icon to "pin"
        button.className = 'btn btn-unpin btn-2';
        button.innerHTML = '<i class="fa-regular fa-thumbtack-angle-slash"></i>';
    }
}

// Display the nearest bus stops in distance order.
function displayBusStops(busStops, isCached = true) {
    const busStopsContainer = document.getElementById('bus-stops');
    busStopsContainer.innerHTML = ''; // Clear previous results
    const visibleStops = (Array.isArray(busStops) ? busStops : []).filter(stop => {
        const distance = Number(stop?.distance);
        return stop?.distance !== undefined && stop?.distance !== null && stop?.distance !== ''
            && Number.isFinite(distance) && distance >= 0 && distance <= nearbySearchRadius;
    });

    if (visibleStops.length === 0) {
        busStopsContainer.innerHTML = `<p class="pin-msg"><i class="fa-regular fa-circle-info"></i>No bus stops found within ${nearbyMaxDistanceMetres} m.</p>`;
        
        // Enable navigation and show done
        const navbarContainer = document.querySelector('.navbar-container');
        const mobileBottomNav = document.querySelector('.mobile-bottom-nav');
        if (navbarContainer) navbarContainer.classList.remove('nav-disabled');
        if (mobileBottomNav) mobileBottomNav.classList.remove('nav-disabled');
        return;
    }

    // Retrieve existing pinned bus stops from localStorage
    const pinnedBusStops = JSON.parse(localStorage.getItem('bookmarkedBusStops')) || [];

    visibleStops.forEach((busStop, idx) => {
        const distance = busStop.distance < 1
            ? `${(busStop.distance * 1000).toFixed(0)}m`
            : `${Number(busStop.distance).toFixed(2)} km`;

        const isPinned = pinnedBusStops.some((stop) => stop.BusStopCode === busStop.BusStopCode);

        const busStopElement = document.createElement('div');
        busStopElement.className = 'bus-stop' + (idx === 0 ? ' nearest-stop' : '');
        busStopElement.dataset.busStopCode = busStop.BusStopCode;
        
        // If this is the nearest stop, remove the highlight after 4 seconds
        if (idx === 0) {
            setTimeout(() => {
                busStopElement.classList.remove('nearest-stop');
            }, 4000);
        }
        
        // Build correct image path for GitHub Pages and Heroku
        const basePath = (window.PWAConfig ? window.PWAConfig.basePath : '/');
        const busIconPath = basePath + 'buszy/assets/bus-icon.png';
        
        const distanceBadgeHtml = idx === 0
            ? `<span class="nearest-stop-badge"><i class="fa-kit fa-lta-location"></i> Nearest · ${distance}</span>`
            : `<span class="distance-badge"><i class="fa-kit fa-lta-location"></i> ${distance}</span>`;

        busStopElement.innerHTML = `
            <div class="bus-stop-main-row">
                <div class="bus-stop-info">
                    <div class="bus-stop-code-row">
                        <div class="bus-stop-code">
                            <img src="${busIconPath}" alt="Bus Icon">
                            <span class="bus-stop-code-text">${busStop.BusStopCode}</span>
                        </div>
                        <span class="distance-mobile">${distanceBadgeHtml}</span>
                    </div>
                    <div class="bus-stop-details">
                    <span class="bus-stop-description">${busStop.Description}</span>&nbsp;&nbsp;|&nbsp;
                    <span class="road-name">${busStop.RoadName}</span>
                    <span class="distance-desktop">&nbsp;&nbsp;&nbsp;${distanceBadgeHtml}</span>
                    </div>
                </div>
                <div class="bus-stop-actions-controls">
                    <button class="bus-stop-collapsible-btn" title="Show options">
                        <i class="fa-regular fa-chevron-down"></i>
                    </button>
                </div>
            </div>
            <div class="bus-stop-options-collapse">
                <div class="bus-stop-options-inner">
                    <div class="bus-stop-arrivals-summary card-content-art">
                        ${renderArrivalSummary([])}
                    </div>
                    <div class="arrival-filter-reset-slot"></div>
                    <a href="./art.html?BusStopCode=${encodeURIComponent(busStop.BusStopCode)}" class="btn btn-busloc btn-sm open-art-btn" title="Open arrival timings page">
                        <i class="fa-solid fa-arrow-right"></i>
                    </a>
                </div>
            </div>
        `;

        // Long press variables
        let longPressTimer = null;
        let pinButton = null;
        let longPressTriggered = false;
        let touchStartX = 0;
        let touchStartY = 0;
        let buttonJustCreated = false;

        // Function to remove the pin button
        function removePinButton() {
            if (pinButton && pinButton.parentNode) {
                pinButton.classList.remove('pin-btn-fade-in');
                pinButton.classList.add('pin-btn-fade-out');
                setTimeout(() => {
                    if (pinButton && pinButton.parentNode) {
                        pinButton.remove();
                    }
                    pinButton = null;
                    document.removeEventListener('click', dismissPinButton);
                }, 300);
            }
        }

        // Function to dismiss the button when clicking outside
        function dismissPinButton(event) {
            if (!buttonJustCreated && pinButton && event.target !== pinButton && !pinButton.contains(event.target) && !busStopElement.contains(event.target)) {
                removePinButton();
            }
        }

        // Add long press listener for pin/unpin button
        function startPinLongPress(x, y) {
            longPressTriggered = false;
            touchStartX = x;
            touchStartY = y;
            longPressTimer = setTimeout(() => {
                if (!pinButton) {
                    longPressTriggered = true;
                    const controlsDiv = busStopElement.querySelector('.bus-stop-actions-controls');
                    pinButton = document.createElement('button');
                    pinButton.className = (isPinned ? 'btn btn-unpin btn-2' : 'btn btn-toPin btn-2') + ' pin-btn-fade-in';
                    pinButton.innerHTML = isPinned ? '<i class="fa-regular fa-thumbtack-angle-slash"></i>' : '<i class="fa-regular fa-thumbtack-angle"></i>';
                    pinButton.style.order = '-1';
                    pinButton.addEventListener('click', (event) => {
                        event.stopPropagation();
                        event.preventDefault();
                        togglePinBusStop(busStop, pinButton);
                        removePinButton();
                    });
                    controlsDiv.insertBefore(pinButton, controlsDiv.firstChild);
                    // Add global click listener to dismiss when clicking outside
                    buttonJustCreated = true;
                    setTimeout(() => { buttonJustCreated = false; }, 300);
                    document.addEventListener('click', dismissPinButton);
                }
            }, 500);
        }
        function endPinLongPress() {
            clearTimeout(longPressTimer);
            if (longPressTriggered) { longPressTriggered = false; return; }
        }
        busStopElement.addEventListener('touchstart', (event) => { startPinLongPress(event.touches[0].clientX, event.touches[0].clientY); }, { passive: true });
        busStopElement.addEventListener('touchend', () => { endPinLongPress(); });
        busStopElement.addEventListener('touchmove', (event) => {
            const dx = event.touches[0].clientX - touchStartX;
            const dy = event.touches[0].clientY - touchStartY;
            if (Math.abs(dx) > 10 || Math.abs(dy) > 10) clearTimeout(longPressTimer);
        });
        busStopElement.addEventListener('touchcancel', () => { clearTimeout(longPressTimer); });
        busStopElement.addEventListener('mousedown', (event) => { if (event.button === 0) startPinLongPress(event.clientX, event.clientY); });
        busStopElement.addEventListener('mouseup', () => { endPinLongPress(); });
        busStopElement.addEventListener('mouseleave', () => { clearTimeout(longPressTimer); });

        // Tap anywhere on the card to expand/collapse
        busStopElement.addEventListener('click', () => {
            if (longPressTriggered) { longPressTriggered = false; return; }
            collapseButton.click();
        });

        const collapseButton = busStopElement.querySelector('.bus-stop-collapsible-btn');
        const collapseSection = busStopElement.querySelector('.bus-stop-options-collapse');
        const summaryEl = busStopElement.querySelector('.bus-stop-arrivals-summary');
        const resetSlot = busStopElement.querySelector('.arrival-filter-reset-slot');
        collapseButton.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();

            const isOpen = collapseSection.classList.contains('show');
            if (isOpen) {
                collapseSection.style.maxHeight = '0';
                collapseSection.style.opacity = '0';
                collapseSection.classList.remove('show');
                collapseButton.classList.remove('active');
            } else {
                collapseSection.getBoundingClientRect();
                collapseSection.style.maxHeight = collapseSection.scrollHeight + 'px';
                collapseSection.style.opacity = '1';
                collapseSection.classList.add('show');
                collapseButton.classList.add('active');
                busStopElement.classList.add('arrivals-pending');

                window.SharedArrivals.setServiceSummaryHTML(summaryEl, renderArrivalSummary([]));
                getArrivalSummaryForStop(busStop.BusStopCode).then((summary) => {
                    applyNearbyArrivalFilter(summaryEl, summary, busStop.BusStopCode, resetSlot);
                    busStopElement.classList.remove('arrivals-pending');
                    if (collapseSection.classList.contains('show')) {
                        collapseSection.style.maxHeight = collapseSection.scrollHeight + 'px';
                    }
                });
            }
        });

        collapseSection.querySelectorAll('a').forEach((anchor) => {
            anchor.addEventListener('click', (event) => {
                event.stopPropagation();
            });
        });

        // Stop any click inside the expanded content (including a confirm()-dialog "ghost click" on mobile)
        // from bubbling up to the card's tap-anywhere-to-toggle listener.
        collapseSection.addEventListener('click', (event) => {
            event.stopPropagation();
        });

        busStopsContainer.appendChild(busStopElement);
    });

    // Apply current search filter if one exists
    const searchInput = document.getElementById('bus-stop-search');
    if (searchInput && searchInput.value) {
        const query = searchInput.value.toLowerCase();
        busStopsContainer.querySelectorAll('.bus-stop').forEach(item => {
            const code = item.querySelector('.bus-stop-code-text')?.textContent.toLowerCase() || '';
            const desc = item.querySelector('.bus-stop-description')?.textContent.toLowerCase() || '';
            item.style.display = (code.includes(query) || desc.includes(query)) ? '' : 'none';
        });
    }

    // Enable navigation
    const navbarContainer = document.querySelector('.navbar-container');
    const mobileBottomNav = document.querySelector('.mobile-bottom-nav');
    if (navbarContainer) navbarContainer.classList.remove('nav-disabled');
    if (mobileBottomNav) mobileBottomNav.classList.remove('nav-disabled');
}

// Refresh nearby bus stops when the already-selected tab is clicked.
function refreshNearbyBusStops() {
    if (window.requestNearbyBusStops) window.requestNearbyBusStops(true);
}

// Make refreshNearbyBusStops available globally
window.refreshNearbyBusStops = refreshNearbyBusStops;

document.addEventListener('DOMContentLoaded', () => {
    // Initialize default refresh interval if not already set (in seconds)
    if (!localStorage.getItem('refreshInterval')) {
        localStorage.setItem('refreshInterval', '2');
    }

    // Setup dynamic refresh interval for arrival times in nearby bus stops
    let refreshIntervalId = null;

    function startRefreshInterval() {
        // Clear existing interval if any
        if (refreshIntervalId !== null) {
            clearInterval(refreshIntervalId);
        }

        // Get refresh interval from localStorage (in seconds), default to 2 seconds
        const refreshSeconds = parseFloat(localStorage.getItem('refreshInterval') || '2');
        const refreshMs = refreshSeconds * 1000;

        // Start new interval - refresh only the arrival summaries in open sections
        refreshIntervalId = setInterval(() => {
            // Only refresh visible arrival summary cards
            document.querySelectorAll('#bus-stops .bus-stop-arrivals-summary.card-content-art').forEach((summaryEl) => {
                const busStopElement = summaryEl.closest('.bus-stop');
                if (busStopElement) {
                    const collapseSection = busStopElement.querySelector('.bus-stop-options-collapse');
                    const busStopCode = busStopElement.querySelector('.bus-stop-code-text')?.textContent;
                    if (busStopCode && collapseSection && collapseSection.classList.contains('show')) {
                        getArrivalSummaryForStop(busStopCode).then((arrivals) => {
                            const resetSlot = busStopElement.querySelector('.arrival-filter-reset-slot');
                            applyNearbyArrivalFilter(summaryEl, arrivals, busStopCode, resetSlot);
                            if (collapseSection.classList.contains('show')) {
                                collapseSection.style.maxHeight = collapseSection.scrollHeight + 'px';
                            }
                        });
                    }
                }
            });
        }, refreshMs);
    }

    // Re-fetch when the tab becomes visible again after being backgrounded
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
            startRefreshInterval();
        }
    });

    // Listen for refresh interval changes from settings
    window.addEventListener('refreshIntervalChanged', (event) => {
        startRefreshInterval();
    });

    // Listen for storage changes from other tabs
    window.addEventListener('storage', (event) => {
        if (event.key === 'refreshInterval') {
            startRefreshInterval();
        }
    });

    // Start the refresh interval
    startRefreshInterval();

    // Select the "Search Bus Stop" button - look for links to index or ./
    const searchBusStopButton = document.querySelector('a[href="./"], a[href="index.html"]'); // Select the "Search Bus Stop" button
    const searchInput = document.getElementById('bus-stop-search'); // Select the search input field

    if (searchBusStopButton && searchInput) {
        searchBusStopButton.addEventListener('click', () => {
            searchInput.value = ''; // Clear the search bar
        });
    }

    // Search filtering for nearby tab
    if (searchInput) {
        searchInput.addEventListener('input', () => {
            const query = searchInput.value.toLowerCase();
            const busStopsContainer = document.getElementById('bus-stops');
            if (busStopsContainer) {
                busStopsContainer.querySelectorAll('.bus-stop').forEach(item => {
                    const code = item.querySelector('.bus-stop-code-text')?.textContent.toLowerCase() || '';
                    const desc = item.querySelector('.bus-stop-description')?.textContent.toLowerCase() || '';
                    item.style.display = (code.includes(query) || desc.includes(query)) ? '' : 'none';
                });
            }
        });
    }

});

// Populate the search bar with the BusStopCode from query parameters
document.addEventListener('DOMContentLoaded', () => {
    const urlParams = new URLSearchParams(window.location.search);
    const busStopCode = urlParams.get('BusStopCode'); // Get the BusStopCode from the query parameters

    if (busStopCode) {
        const searchInput = document.getElementById('bus-stop-search'); // Select the search bar
        if (searchInput) {
            searchInput.value = busStopCode; // Populate the search bar with the BusStopCode
        }
    }
});

// Suppress context menu on the bus-stops container
// (prevents native long-press menu from interfering with touch interactions)
document.addEventListener('contextmenu', (e) => {
    if (e.target.closest('#bus-stops')) e.preventDefault();
});