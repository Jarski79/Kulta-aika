/* Offline-tuki: äpin omat tiedostot ja fontit välimuistiin. Rajapinnan pyyntöjä ei koskaan tallenneta.
 * Äpin tiedostot haetaan ensin verkosta (uusin versio heti), välimuistista vain jos verkko ei vastaa.
 * Nosta VERSION aina, kun äppiä päivitetään. */
var VERSION = 'kulta-aika-v3';
var SHELL = ['./', 'index.html', 'app.css', 'app.js', 'api.js', 'icons.js', 'laskenta.js', 'config.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
var NETWORK_TIMEOUT = 3500;

self.addEventListener('install', function (e) {
  // cache: 'reload' ohittaa selaimen HTTP-välimuistin, joten päivitys ei tallenna vanhoja tiedostoja
  e.waitUntil(caches.open(VERSION).then(function (c) {
    return Promise.all(SHELL.map(function (u) {
      return fetch(new Request(u, { cache: 'reload' })).then(function (r) {
        if (!r.ok) throw new Error(u + ' ' + r.status);
        return c.put(u, r);
      });
    }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  // vain tämän äpin omat välimuistit (sama domain kuin Budjetti- ja Tunnit-äpeillä)
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('kulta-aika-') === 0 && k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function fromNetwork(req, cache) {
  return new Promise(function (resolve, reject) {
    var timer = setTimeout(function () { reject(new Error('timeout')); }, NETWORK_TIMEOUT);
    fetch(req, { cache: 'no-cache' }).then(function (res) {
      clearTimeout(timer);
      if (res && res.ok) cache.put(req, res.clone());
      resolve(res);
    }, function (err) { clearTimeout(timer); reject(err); });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  var font = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  var scope = new URL(self.registration.scope);
  if (!font && (url.origin !== scope.origin || url.pathname.indexOf(scope.pathname) !== 0)) return;
  e.respondWith(caches.open(VERSION).then(function (cache) {
    if (font) {
      return cache.match(req).then(function (hit) {
        return hit || fetch(req).then(function (res) { if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()); return res; });
      });
    }
    return fromNetwork(req, cache).catch(function () {
      return cache.match(req, { ignoreSearch: true }).then(function (hit) {
        return hit || cache.match('index.html');
      });
    });
  }));
});
