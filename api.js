/* Kirjautuminen, yhteys rajapintaan, offline-jono ja demotila. */
(function () {
  var CFG = window.KULTA_CONFIG || {};
  var DEMO = !CFG.apiUrl || /[?&]demo\b/.test(location.search);
  var P = 'ka:'; // localStorage-avainten etuliite (sama domain kuin Budjetti- ja Tunnit-äpeillä, eri avaimet)

  var Store = {
    get: function (k, d) { try { var v = localStorage.getItem(P + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch (e) { /* yksityinen tila */ } },
    del: function (k) { try { localStorage.removeItem(P + k); } catch (e) { /* ignore */ } }
  };

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16); crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  function err(kind, data) { var e = new Error(kind); e.kind = kind; e.data = data; return e; }

  // ------------------------------------------------------------------ Google-kirjautuminen (ID-tunniste, 1 h)
  var Auth = {
    token: null, exp: 0, ready: false, waiters: [], onToken: null,
    load: function () {
      var t = Store.get('token', null);
      if (t && t.exp - 60 > Date.now() / 1000) { this.token = t.t; this.exp = t.exp; }
    },
    valid: function () { return DEMO || (!!this.token && this.exp - 60 > Date.now() / 1000); },
    accept: function (credential) {
      try {
        var p = JSON.parse(atob(credential.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
        this.token = credential; this.exp = Number(p.exp) || 0;
        Store.set('token', { t: credential, exp: this.exp });
      } catch (e) { return; }
      var w = this.waiters; this.waiters = [];
      w.forEach(function (f) { f.ok(); });
      if (this.onToken) this.onToken();
    },
    clear: function () { this.token = null; this.exp = 0; Store.del('token'); },
    start: function (onToken) {
      this.onToken = onToken;
      this.load();
      if (DEMO) return Promise.resolve();
      var self = this;
      return new Promise(function (resolve) {
        var s = document.createElement('script');
        s.src = 'https://accounts.google.com/gsi/client';
        s.async = true;
        s.onload = function () {
          google.accounts.id.initialize({
            client_id: CFG.clientId,
            callback: function (r) { self.accept(r.credential); },
            auto_select: true, cancel_on_tap_outside: false, itp_support: true, use_fedcm_for_prompt: true
          });
          self.ready = true;
          resolve();
        };
        s.onerror = function () { resolve(); };
        document.head.appendChild(s);
      });
    },
    renderButton: function (el) {
      if (DEMO || !this.ready) return;
      el.innerHTML = '';
      google.accounts.id.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with', locale: 'fi', width: 280 });
    },
    /** Hiljainen uusinta: onnistuu kun Google antaa uuden tunnisteen, epäonnistuu jos käyttäjän pitää painaa nappia. */
    refresh: function () {
      if (DEMO) return Promise.resolve();
      var self = this;
      if (!self.ready) return Promise.reject(err('auth'));
      return new Promise(function (ok, fail) {
        self.waiters.push({ ok: ok, fail: fail });
        google.accounts.id.prompt(function (n) {
          if (n.isNotDisplayed && n.isNotDisplayed() || n.isSkippedMoment && n.isSkippedMoment()) {
            var w = self.waiters; self.waiters = [];
            w.forEach(function (f) { f.fail(err('auth')); });
          }
        });
        setTimeout(function () {
          var i = self.waiters.findIndex(function (f) { return f.ok === ok; });
          if (i >= 0) { self.waiters.splice(i, 1); fail(err('auth')); }
        }, 15000);
      });
    },
    signOut: function () {
      this.clear();
      if (!DEMO && this.ready) google.accounts.id.disableAutoSelect();
    }
  };

  // ------------------------------------------------------------------ yhteys
  function post(action, payload) {
    if (DEMO) return Demo.handle(action, payload);
    if (navigator.onLine === false) return Promise.reject(err('offline'));
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 20000);
    var body = JSON.stringify(Object.assign({ action: action, token: Auth.token }, payload || {}));
    // text/plain pitää pyynnön "yksinkertaisena": Apps Script ei osaa vastata CORS-esikyselyyn.
    return fetch(CFG.apiUrl, {
      method: 'POST', body: body, headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      redirect: 'follow', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: ctrl.signal
    }).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) throw err('offline');
      return res.json();
    }, function () { clearTimeout(timer); throw err('offline'); }).then(function (data) {
      if (!data || typeof data !== 'object') throw err('offline');
      if (!data.ok && (data.code === 'auth' || data.code === 'expired')) throw err('auth', data);
      if (!data.ok && data.code === 'forbidden') throw err('forbidden', data);
      if (!data.ok && (data.code === 'server' || data.code === 'rate')) throw err('offline', data);
      return data;
    });
  }

  function request(action, payload) {
    var go = function () { return post(action, payload); };
    var first = Auth.valid() ? go() : Auth.refresh().then(go);
    return first.catch(function (e) {
      if (e.kind !== 'auth' || DEMO) throw e;
      Auth.clear();
      return Auth.refresh().then(go);
    });
  }

  // ------------------------------------------------------------------ offline-jono (kaikki kirjoitukset kulkevat tätä kautta)
  var Queue = {
    items: Store.get('queue', []),
    busy: false,
    listeners: [],
    save: function () { Store.set('queue', this.items); this.emit(); },
    emit: function () { var s = this; this.listeners.forEach(function (f) { f(s.items); }); },
    on: function (f) { this.listeners.push(f); },
    push: function (item) { item.qid = uuid(); item.at = Date.now(); this.items.push(item); this.save(); return item; },
    drop: function (qid) { this.items = this.items.filter(function (i) { return i.qid !== qid; }); this.save(); },
    patch: function (qid, fields) { this.items.forEach(function (i) { if (i.qid === qid) Object.assign(i, fields); }); this.save(); },
    waiting: function () { return this.items.filter(function (i) { return !i.error; }); },
    failed: function () { return this.items.filter(function (i) { return i.error; }); },
    /** Lähettää jonon järjestyksessä. Pysähtyy ensimmäiseen verkko- tai kirjautumisongelmaan; loput odottavat. */
    flush: function (onData) {
      var self = this;
      if (self.busy) return Promise.resolve('busy');
      self.busy = true; self.emit();
      var list = self.waiting().slice();
      var stop = null;
      var chain = Promise.resolve();
      list.forEach(function (item) {
        chain = chain.then(function () {
          if (stop) return;
          var isDel = item.action === 'delete' || item.action === 'tripDelete';
          var payload = isDel ? { id: item.id } : item.trip ? { trip: item.trip } : { entry: item.entry };
          return request(item.action, payload).then(function (data) {
            if (data.ok || data.code === 'notfound' && isDel) { self.drop(item.qid); if (data.ok) onData(data, item); }
            else self.patch(item.qid, { error: data.message + (data.details && data.details.length ? ' ' + data.details.join(' ') : '') });
          }, function (e) { stop = e.kind || 'offline'; });
        });
      });
      return chain.then(function () { self.busy = false; self.emit(); return stop || 'ok'; });
    }
  };

  // ------------------------------------------------------------------ demo (ei verkkoa, paikallinen esimerkkidata)
  var Demo = {
    offline: false,
    lists: {
      projects: [
        { name: 'Työ', code: '', laji: 'Työ', active: true },
        { name: 'Loma', code: '', laji: 'Loma', active: true },
        { name: 'Sairas', code: '', laji: 'Sairas', active: true },
        { name: 'Sairas lapsi', code: '', laji: 'Sairas', active: true },
        { name: 'Vapaa', code: '', laji: 'Liukumavapaa', active: true }
      ],
      holidays: ['2026-12-06', '2026-12-24', '2026-12-25', '2026-12-26', '2027-01-01', '2027-01-06'],
      settings: { dayHours: 7.5, weekHours: 37.5, autoBreakOver: 6, autoBreak: 0.5, defaultBreak: 0.5, start: '2026-10-05', startBalance: 0, onlyPast: 'Kyllä', missingNegative: 'Ei', homeTown: 'Turku' }
    },
    sampleTrips: function (t) {
      var L = window.Laskenta;
      var mk = function (days, dep, ret, to, km, purpose, costs, meals) {
        var date = L.addDays(t, -days);
        return { id: uuid(), date: date, depTime: dep, retDate: date, retTime: ret, from: 'Turku', to: to, purpose: purpose, km: km, costs: costs, meals: meals, near: false, work: false, entryId: '', created: new Date().toISOString() };
      };
      return [
        mk(34, '07:30', '16:00', 'Tampere', 330, 'Inventaario', [], 0),
        mk(20, '07:00', '19:15', 'Helsinki', 330, 'Koulutus', [{ type: 'Pysäköinti', amount: 18.5 }], 0),
        mk(6, '08:00', '13:00', 'Salo', 112, 'Myymäläkäynti', [], 0),
        mk(3, '06:30', '18:00', 'Helsinki', 330, 'Messut', [{ type: 'Pysäköinti', amount: 24 }], 1)
      ];
    },
    data: function () {
      var L = window.Laskenta, t = L.iso(new Date()), entries = [];
      this.lists.settings.start = L.addDays(L.weekStart(L.addDays(t, -60)), 7); // demo: seuranta alkaa ensimmäisestä täydestä viikosta
      var d = Store.get('demo', null);
      if (d) {
        if (!d.trips) { d.trips = this.sampleTrips(t); Store.set('demo', d); }
        return d;
      }
      var add = function (date, s, e, b, p) { entries.push({ id: uuid(), date: date, start: s, end: e, 'break': b, project: p, note: '', created: new Date().toISOString(), source: 'Demo' }); };
      // vuorotyötä ma–la: aamu- ja iltavuoroja, sunnuntai ja yksi arkipäivä vapaana
      var shifts = [['07:00', '15:00'], ['12:00', '20:30'], ['09:00', '17:30'], ['13:00', '21:00'], ['08:00', '16:00']];
      for (var i = 60; i >= 1; i--) {
        var day = L.addDays(t, -i), wd = L.weekday(day);
        if (wd === 7 || wd === (L.isoWeek(day) % 5) + 1 || i === 9) continue; // päivä 9 = sairas lapsi
        var sh = shifts[(i + wd) % shifts.length];
        var len = (Number(sh[1].slice(0, 2)) * 60 + Number(sh[1].slice(3)) - Number(sh[0].slice(0, 2)) * 60 - Number(sh[0].slice(3))) / 60;
        add(day, sh[0], sh[1], len > 6 ? 0.5 : 0, 'Työ');
      }
      add(L.addDays(t, -9), '', '', null, 'Sairas lapsi');
      add(L.addDays(t, 21), '', '', null, 'Loma');
      d = { entries: entries, trips: this.sampleTrips(t) };
      Store.set('demo', d);
      return d;
    },
    handle: function (action, payload) {
      var self = this;
      return new Promise(function (ok, fail) {
        setTimeout(function () {
          if (self.offline) return fail(err('offline'));
          var d = self.data();
          var e = payload && payload.entry;
          var bad = function (msg) { return ok({ ok: false, code: 'invalid', message: 'Tarkista kirjaus.', details: [msg] }); };
          if (action === 'init') return ok({ ok: true, me: { name: 'Demo' }, lists: self.lists, entries: d.entries, trips: d.trips });
          if (action === 'tripAdd' || action === 'tripUpdate') {
            var tr = payload && payload.trip, L = window.Laskenta;
            if (!tr || !/^\d{4}-\d{2}-\d{2}$/.test(tr.date || '') || !String(tr.to || '').trim()) return bad('Lähtöpäivä ja määränpää tarvitaan.');
            if (!(L.tripHours(tr) > 0)) return bad('Paluun pitää olla lähdön jälkeen.');
            if (!(Number(tr.km) >= 0)) return bad('Tarkista kilometrit.');
            var trow = JSON.parse(JSON.stringify(tr));
            var told = d.trips.find(function (x) { return x.id === tr.id; });
            if (action === 'tripAdd') {
              if (told) return ok({ ok: true, duplicate: true, trip: told });
              trow.created = new Date().toISOString();
              d.trips.push(trow);
            } else {
              if (!told) return ok({ ok: false, code: 'notfound', message: 'Matkaa ei löytynyt.' });
              trow.created = told.created; Object.assign(told, trow); trow = told;
            }
            Store.set('demo', d);
            return ok({ ok: true, trip: trow });
          }
          if (action === 'tripDelete') {
            var n = d.trips.length;
            d.trips = d.trips.filter(function (x) { return x.id !== payload.id; });
            Store.set('demo', d);
            return ok(n === d.trips.length ? { ok: false, code: 'notfound', message: 'Matkaa ei löytynyt.' } : { ok: true, tripDeleted: true, id: payload.id });
          }
          if (action === 'add' || action === 'update') {
            var p = self.lists.projects.find(function (x) { return x.name === e.project; });
            if (!p) return bad('Valitse kirjauksen tyyppi.');
            var timed = p.laji === 'Työ' || p.laji === '';
            if (timed && (!e.start || !e.end)) return bad('Kellonajat puuttuvat.');
            if (e.start && e.end && e.end <= e.start) return bad('Lähtöajan pitää olla tuloajan jälkeen.');
            var clash = d.entries.find(function (o) { return o.id !== e.id && o.date === e.date && o.start && e.start && o.start < e.end && e.start < o.end; });
            if (clash) return ok({ ok: false, code: 'overlap', message: 'Työjakso menee päällekkäin toisen kirjauksen kanssa.', details: [clash.start + '–' + clash.end + ' ' + clash.project] });
            var row = { id: e.id, date: e.date, start: timed ? e.start : '', end: timed ? e.end : '', 'break': timed ? (Number(String(e['break'] || 0).replace(',', '.')) || 0) : null, project: e.project, note: e.note || '' };
            var old = d.entries.find(function (x) { return x.id === e.id; });
            if (action === 'add') {
              if (old) return ok({ ok: true, duplicate: true, entry: old });
              row.created = new Date().toISOString(); row.source = 'Äppi';
              d.entries.push(row);
            } else {
              if (!old) return ok({ ok: false, code: 'notfound', message: 'Kirjausta ei löytynyt.' });
              Object.assign(old, row); row = old;
            }
            Store.set('demo', d);
            return ok({ ok: true, saved: action === 'add', updated: action === 'update', entry: row });
          }
          if (action === 'delete') {
            var before = d.entries.length;
            d.entries = d.entries.filter(function (x) { return x.id !== payload.id; });
            Store.set('demo', d);
            return ok(before === d.entries.length ? { ok: false, code: 'notfound', message: 'Kirjausta ei löytynyt.' } : { ok: true, deleted: true, id: payload.id });
          }
          ok({ ok: false, code: 'bad', message: 'Virheellinen pyyntö.' });
        }, 300);
      });
    },
    reset: function () { Store.del('demo'); }
  };

  window.Tunnit = { DEMO: DEMO, CFG: CFG, Store: Store, Auth: Auth, Queue: Queue, Demo: Demo, request: request, uuid: uuid };
})();
