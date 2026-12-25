self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => {
    const destination = new URL('../railbuszy/', self.registration.scope).href;
    event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: false })
        .then(clients => Promise.all(clients.map(client => client.navigate(destination))))
        .finally(() => self.registration.unregister()));
});
