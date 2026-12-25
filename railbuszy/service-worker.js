/**
 * Buszy Service Worker
 * Handles caching and offline functionality for Buszy app
 * Dynamically detects base path for GitHub Pages and Heroku compatibility
 * Dynamically loads version from version.json
 */

const APP_PATH = new URL(self.registration.scope).pathname;
const BASE_PATH = new URL('../', self.registration.scope).pathname;

// Default cache version (fallback if version.json is unavailable)
let CACHE_VERSION = 'v6.0.6';
let CACHE_NAME = `railbuszy-cache-${CACHE_VERSION}-20`;

// Fetch version from version.json
async function loadCacheVersion() {
  try {
    const versionPath = BASE_PATH + 'js/version.json';
    const response = await fetch(versionPath, { cache: 'no-store' });
    if (response.ok) {
      const data = await response.json();
      const version = data.buszy || '4.5.2';
      CACHE_VERSION = `v${version}`;
      CACHE_NAME = `railbuszy-cache-${CACHE_VERSION}-20`;
      console.log('[Buszy SW] Cache version loaded:', CACHE_VERSION);
    }
  } catch (error) {
    console.warn('[Buszy SW] Could not load version.json, using default:', error);
  }
}

// Helper function to build paths with correct base
function buildPath(path) {
  return BASE_PATH + path.replace(/^\//, '');
}

// Buszy-specific assets to cache
const STATIC_ASSETS = [
  // Buszy entry
  APP_PATH,
  APP_PATH + 'index.html',
  APP_PATH + 'bus-service.html',
  APP_PATH + 'search-buszy.html',
  APP_PATH + 'where-am-i.html',
  APP_PATH + 'menu.html',
  APP_PATH + 'ann.html',
  APP_PATH + 'train-timings.html',
  ...['history.html', 'statistics.html', 'our-networks.html', 'system-map.html', 'rail-announcements.html', 'rail-first-last.html',
    'networks/bp.html', 'networks/ccl.html', 'networks/dtl.html', 'networks/ewl.html', 'networks/nel.html',
    'networks/nsl.html', 'networks/pg.html', 'networks/sk.html', 'networks/tel.html'].map(path => APP_PATH + path),
  ...['delays.json', 'overall.json', 'smrt-ft-lt.json', 'train-timetable.json'].map(path => APP_PATH + 'json/' + path),
  ...['bp.json', 'ccl.json', 'dtl.json', 'ewl.json', 'nel.json', 'nsl.json', 'pg.json', 'sk.json', 'tel.json',
    'sbs-transit-ft-lt.json', 'smrt-station-codes.json'].map(path => APP_PATH + 'json/' + path),
  
  // Buszy styles
  APP_PATH + 'css/style-buszy.css',
  APP_PATH + 'css/style-buszy.css?v=20261225-1',
  APP_PATH + 'css/style-buszy.css?v=20261223-1',
  APP_PATH + 'css/style-buszy.css?v=20261222-2',
  APP_PATH + 'css/style-buszy.css?v=20261222-1',
  APP_PATH + 'css/style-buszy.css?v=20261221-3',
  APP_PATH + 'css/style-buszy.css?v=20261221-1',
  APP_PATH + 'css/style-buszy.css?v=20261220-8',
  APP_PATH + 'css/main-page.css',
  APP_PATH + 'css/main-page.css?v=20261220-8',
  APP_PATH + 'css/main-page.css?v=20261221-2',
  APP_PATH + 'css/main-page.css?v=20261221-3',
  APP_PATH + 'css/main-page.css?v=20261222-3',
  APP_PATH + 'css/where-am-i.css',
  APP_PATH + 'css/updates.css?v=20261223-4',
  APP_PATH + 'css/updates.css?v=20261223-3',
  APP_PATH + 'css/ios-safari.css?v=20261220-2',
  APP_PATH + 'css/ios-safari.css?v=20261220-4',
  APP_PATH + 'css/ios-safari.css?v=20261225-1',
  ...['history.css', 'stats.css', 'our-networks.css', 'sys-map.css', 'rail-palette.css']
    .map(path => APP_PATH + 'css/' + path),
  ...['bp.css', 'ccl.css', 'dtl.css', 'ewl.css', 'nel.css', 'nsl.css', 'pg.css', 'sk.css', 'tel.css',
    'palette.css'].map(path => APP_PATH + 'css/networks/' + path),
  
  // Buszy scripts
  APP_PATH + 'js/browser-theme.js',
  APP_PATH + 'js/buszy-main.js',
  APP_PATH + 'js/menu.js',
  APP_PATH + 'js/settings.js',
  APP_PATH + 'js/abs.js',
  APP_PATH + 'js/ann.js',
  APP_PATH + 'js/ann.js?v=20261223-4',
  APP_PATH + 'js/ann.js?v=20261223-2',
  APP_PATH + 'js/bs-alerts.js?v=20261223-2',
  APP_PATH + 'js/train-alerts.js?v=20261225-1',
  APP_PATH + 'js/alerts-indicator.js?v=20261223-3',
  APP_PATH + 'js/art.js',
  APP_PATH + 'js/shared-arrivals.js',
  APP_PATH + 'js/fl-bus.js',
  APP_PATH + 'js/mob-navtabs.js',
  APP_PATH + 'js/mob-navtabs.js?v=20261220-6',
  APP_PATH + 'js/mob-navtabs.js?v=20261221-2',
  APP_PATH + 'js/abs.js?v=20261221-2',
  APP_PATH + 'js/pinned.js?v=20261221-2',
  APP_PATH + 'js/mob-navtabs-tooltip.js',
  APP_PATH + 'js/mob-nav-scroll.js',
  APP_PATH + 'js/haptic.js',
  APP_PATH + 'js/nbs.js',
  APP_PATH + 'js/where-am-i.js',
  APP_PATH + 'js/pinned.js',
  APP_PATH + 'js/scrape-bus-timings.js',
  APP_PATH + 'js/tsa.js',
  APP_PATH + 'js/pwa-init.js',
  APP_PATH + 'js/bus-stops-preloader.js',
  APP_PATH + 'js/index-search.js',
  APP_PATH + 'js/search-placeholder.js',
  APP_PATH + 'js/transport-mode.js',
  APP_PATH + 'js/ann-indicator.js',
  APP_PATH + 'js/alerts-indicator.js',
  APP_PATH + 'buszy-subp.js',
  APP_PATH + 'buszy-subp.js?v=20261220-4',

  // Rail content shared by the ported pages
  ...['style-tdt.css', 'ann.css', 'fl-train.css']
    .map(path => APP_PATH + 'css/' + path),
  ...['hist.js', 'delays-bar-chart.js', 'mrt-mkbf-line-chart.js', 'lrt-mkbf-line-chart.js', 'sysMap.js',
    'rail-ann.js', 'rail-ann-indicator.js', 'ft-lt.js', 'rail-haptic.js', 'rail-menu.js', 'rail-pull-to-refresh.js'].map(path => APP_PATH + 'js/' + path),
  APP_PATH + 'tdt-subp.js',
  APP_PATH + 'assets/chimes/chimes.js',
  ...['BP_Chime.wav', 'CCL_Chime A_V2.wav', 'CCL_Chime B_V2.wav', 'EWL_Chime A_V2.wav', 'EWL_Chime B_V2.wav',
    'NSL_Chime A_V2.wav', 'NSL_Chime B_V2.wav'].map(path => APP_PATH + 'assets/chimes/' + path),
  ...['bp.png', 'ccl.png', 'dtl.png', 'ewl.png', 'nel.png', 'nsl.png', 'pg.png', 'sk.png', 'tel.png'].map(path => APP_PATH + 'assets/networks/' + path),
  ...['system-map-lta.png', 'system-map-lta-dark.png', 'system-map-lta.pdf', 'system-map-lta-dark.pdf',
    'stl.png', 'sbstl.png', 'hero-buszy.png', 'hero-buszy-dark.png', 'hero-railbuddy.png',
    'hero-railbuddy-dark.png'].map(path => APP_PATH + 'assets/' + path),
  
  // Shared utilities
  buildPath('js/utils.js'),
  buildPath('js/pwa-helper.js'),
  buildPath('js/pwa-config.js'),
  buildPath('js/cookies-banner.js'),
  buildPath('js/cookies-theme-sync.js'),
  buildPath('js/pw.bundle.js'),
  buildPath('js/default-assets/active.js'),
  buildPath('js/isotope.pkgd.min.js'),
  buildPath('js/dstabs.js'),
  buildPath('js/announcements.js'),
  buildPath('announcements.json'),
  
  // Shared CSS
  buildPath('css/style.css'),
  buildPath('css/dark-mode.css'),
  buildPath('css/style-breakpoints.css'),
  buildPath('css/pwa-styles.css'),
  buildPath('css/bootstrap.min.css'),
  buildPath('css/animate.css'),
  buildPath('css/carousel.css'),
  buildPath('css/swiper-bundle.min.css'),
  
  // Shared JS libraries
  buildPath('js/bootstrap.min.js'),
  buildPath('js/jquery.min.js'),
  buildPath('js/popper.min.js'),
  
  // Icons
  buildPath('img/core-img/logo.png'),
  APP_PATH + 'assets/logo.png',
  APP_PATH + 'assets/bus-icon.png',
  APP_PATH + 'assets/icon-192.png',
  APP_PATH + 'assets/icon-512.png',
  ...['BPCap.png', 'CCLCap.png', 'DTLCap.png', 'EWLCap.png', 'NELCap.png', 'NSLCap.png', 'PGCap.png',
    'SKCap.png', 'TELCap.png'].map(path => APP_PATH + 'assets/caplets/' + path)
];

// Install: cache Buszy assets
self.addEventListener('install', event => {
  event.waitUntil(
    loadCacheVersion().then(() => {
      return caches.open(CACHE_NAME).then(cache => {
        return cache.addAll(STATIC_ASSETS).catch(err => {
          console.warn('[Buszy SW] Some assets could not be cached:', err);
        });
      });
    })
  );
  self.skipWaiting();
});

// Activate: cleanup old caches
self.addEventListener('activate', event => {
  event.waitUntil(
    loadCacheVersion().then(() => {
      return caches.keys().then(cacheNames => {
        return Promise.all(
          cacheNames
            .filter(name => name.startsWith('railbuszy-cache-') && name !== CACHE_NAME)
            .map(cacheName => {
              console.log('[Buszy SW] Deleting old cache:', cacheName);
              return caches.delete(cacheName);
            })
        );
      });
    })
  );
  self.clients.claim();
});

// Fetch: serve from cache, fallback to network
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  // Only handle GET requests within Buszy scope
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      (!url.pathname.startsWith(APP_PATH) && !STATIC_ASSETS.includes(url.pathname))) {
    return;
  }

  if (url.pathname === APP_PATH + 'manifest.json') {
    event.respondWith(fetch(request));
    return;
  }

  const announcementsPath = buildPath('announcements.json');
  if (url.pathname === announcementsPath) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' }).then(response => {
        if (response && response.status === 200) {
          const copy = response.clone();
          return caches.open(CACHE_NAME).then(cache => cache.put(announcementsPath, copy))
            .then(() => response, error => {
              console.warn('[Buszy SW] Could not cache announcements:', error);
              return response;
            });
        }
        return response;
      }).catch(() => caches.open(CACHE_NAME).then(cache => cache.match(announcementsPath)).then(cached => cached || new Response('Offline - content not available', {
        status: 503,
        statusText: 'Service Unavailable',
        headers: new Headers({ 'Content-Type': 'text/plain' })
      })))
    );
    return;
  }
  
  // Network first for HTML/JS/CSS so updates aren't masked by stale cache
  if (/\.(js|css|html)$/.test(url.pathname) || url.pathname.endsWith('/')) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' }).then(response => {
        if (response && response.status === 200) {
          const respCopy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, respCopy));
        }
        return response;
      }).catch(() => caches.open(CACHE_NAME).then(cache => cache.match(request)).then(cached => cached || new Response('Offline - content not available', {
        status: 503,
        statusText: 'Service Unavailable',
        headers: new Headers({ 'Content-Type': 'text/plain' })
      })))
    );
    return;
  }

  // Cache first strategy
  event.respondWith(
    caches.match(request).then(response => {
      if (response) {
        return response;
      }
      
      return fetch(request).then(response => {
        if (!response || response.status !== 200 || response.type === 'error') {
          return response;
        }
        
        // Cache successful responses
        if (shouldCache(request.url)) {
          const respCopy = response.clone();
          caches.open(CACHE_NAME).then(cache => {
            cache.put(request, respCopy);
          });
        }
        
        return response;
      }).catch(() => {
        // Offline fallback
        return new Response('Offline - content not available', {
          status: 503,
          statusText: 'Service Unavailable',
          headers: new Headers({
            'Content-Type': 'text/plain'
          })
        });
      });
    })
  );
});

// Determine if URL should be cached
function shouldCache(url) {
  const cacheableExtensions = ['.js', '.css', '.png', '.jpg', '.jpeg', '.svg', '.gif', '.json', '.pdf', '.wav'];
  return cacheableExtensions.some(ext => url.endsWith(ext)) || url.endsWith('/');
}

// ── Push Notification Handlers ───────────────────────────────────────

const PUSH_SERVER = 'https://bat-lta-9eb7bbf231a2.herokuapp.com';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

// Receive a push from the server and show a notification.
// event.waitUntil keeps the SW alive until showNotification resolves,
// which ensures delivery even when the web app is closed on mobile.
self.addEventListener('push', event => {
  let data = { title: 'Bus arriving soon', body: '', data: {} };
  try {
    data = event.data ? event.data.json() : data;
  } catch {
    data.body = event.data ? event.data.text() : '';
  }

  const isArrived = data.data?.type === 'arrived';
  const isAlert   = data.data?.type === 'service-alert';
  const scope = self.registration.scope;
  const options = {
    body: data.body,
    icon: scope + 'assets/icon-192.png',
    badge: scope + 'assets/icon-192.png',
    tag: isAlert
      ? 'buszy-service-alert'
      : `buszy-${isArrived ? 'arrived' : 'arriving'}-${data.data?.serviceNo}-${data.data?.busStopCode}`,
    renotify: true,
    requireInteraction: true,
    silent: false,
    vibrate: isArrived ? [300, 100, 300, 100, 300, 100, 300]
           : isAlert   ? [400, 150, 400]
           :             [300, 100, 300],
    actions: isAlert
      ? [{ action: 'view', title: 'View alerts' }]
      : [{ action: 'view', title: 'View arrivals' }, { action: 'dismiss', title: 'Dismiss' }],
    data: data.data || {}
  };

  const isOnce = data.data?.notifyMode === 'once' && data.data?.busStopCode && data.data?.serviceNo;

  // Broadcast to open pages (best-effort — app may be closed)
  try {
    const bc = new BroadcastChannel('buszy-push');
    bc.postMessage({ type: 'PUSH_RECEIVED', title: data.title, body: data.body, data: data.data || {} });
    bc.close();
  } catch {}

  // Store notification so the page can show an in-app banner when it next opens
  const storePending = caches.open('railbuszy-pending-notif').then(cache =>
    cache.put('pending', new Response(JSON.stringify({
      title: data.title, body: data.body, data: data.data || {}, ts: Date.now()
    }), { headers: { 'Content-Type': 'application/json' } }))
  ).catch(() => {});

  // 'once' mode: tell open clients to clean up the tracked subscription
  const notifyOnce = isOnce
    ? self.clients.matchAll({ type: 'window', includeUncontrolled: true })
        .then(clients => clients.forEach(c =>
          c.postMessage({ type: 'NOTIF_ONCE_FIRED', busStopCode: data.data.busStopCode, serviceNo: data.data.serviceNo })
        )).catch(() => {})
    : Promise.resolve();

  // showNotification MUST be inside event.waitUntil for reliable background delivery
  event.waitUntil(Promise.all([
    self.registration.showNotification(data.title, options),
    storePending,
    notifyOnce
  ]));
});

// Handle push subscription rotation (browser auto-renews subscriptions periodically).
// Without this, the server's stored endpoint becomes stale and pushes stop working
// even when the app is closed — the most common cause of "background push stopped".
self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil((async () => {
    try {
      const vapidRes = await fetch(PUSH_SERVER + '/push/vapid-public-key');
      if (!vapidRes.ok) return;
      const vapidKey = await vapidRes.text();

      const newSub = await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey)
      });

      // Tell open pages to re-register their bus timing subscriptions with the new endpoint
      const windowClients = await clients.matchAll({ type: 'window', includeUncontrolled: true });
      windowClients.forEach(c =>
        c.postMessage({ type: 'PUSH_SUBSCRIPTION_CHANGED', subscription: newSub.toJSON() })
      );

      // Also try to notify any controlled clients (including service worker itself can't access,
      // but leaving this for clarity). The key is that pages will pick up the change on next load
      // and call reRegisterAll() via art.js DOMContentLoaded event.
      // This ensures bus timing subscriptions stay in sync even during long app inactivity.
      console.log('[Buszy SW] Push subscription rotated and re-registered for alerts. ' +
        'Bus subscriptions will re-sync on next app open.');
    } catch (e) {
      console.error('[Buszy SW] pushsubscriptionchange error:', e);
    }
  })());
});

// Handle notification tap / action button — open or focus the arrivals page
self.addEventListener('notificationclick', event => {
  event.notification.close();

  // 'dismiss' action — just close, no navigation
  if (event.action === 'dismiss') return;

  const { busStopCode, serviceNo, type } = event.notification.data || {};
  const scope = self.registration.scope;
  let targetUrl = scope;
  if (busStopCode) {
    targetUrl = scope + 'art.html?BusStopCode=' + encodeURIComponent(busStopCode);
    if (serviceNo) targetUrl += '&ServiceNo=' + encodeURIComponent(serviceNo);
  }

  event.waitUntil((async () => {
    // Store the pending destination so any buszy page that loads can redirect correctly.
    // This is the fallback for iOS where clients.openWindow() ignores the URL and
    // always opens the manifest start_url (index.html) instead of art.html.
    try {
      const cache = await caches.open('railbuszy-notif-pending');
      await cache.put('pending-nav', new Response(JSON.stringify({
        busStopCode, serviceNo, url: targetUrl, ts: Date.now()
      })));
    } catch {}

    const windowClients = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const buszyClient = windowClients.find(c => c.url.startsWith(scope));
    if (buszyClient) {
      // postMessage is more reliable than client.navigate() across platforms
      buszyClient.postMessage({ type: 'NOTIF_NAVIGATE', url: targetUrl });
      return buszyClient.focus();
    }

    // No window open — open the target URL directly
    return clients.openWindow(targetUrl);
  })());
});

// ────────────────────────────────────────────────────────────────────

// Message handler (original)
self.addEventListener('message', event => {
  if (!event.data) return;
  
  console.log('[Buszy SW] Message received:', event.data.type);
  
  switch (event.data.type) {
    case 'SKIP_WAITING':
      self.skipWaiting();
      break;
    
    case 'CLEAR_CACHE':
      caches.delete(CACHE_NAME).then(() => {
        console.log('[Buszy SW] Cache cleared');
      });
      break;
    
    default:
      console.log('[Buszy SW] Unknown message type:', event.data.type);
  }
});
