/* Kulta-aika – kirjausnäkymä. Ei projekteja: kirjaus on työvuoro tai poissaolo. */
(function () {
  var T = window.Tunnit, Store = T.Store, Queue = T.Queue, Auth = T.Auth, L = window.Laskenta;
  var $ = function (id) { return document.getElementById(id); };
  var WD = ['Su', 'Ma', 'Ti', 'Ke', 'To', 'Pe', 'La'];
  var WD_LONG = ['Sunnuntai', 'Maanantai', 'Tiistai', 'Keskiviikko', 'Torstai', 'Perjantai', 'Lauantai'];
  var ACCENTS = ['#FF3EA5', '#C77DFF', '#FF6FB5', '#F5C26B'];
  var BREAKS = [0, 0.5, 0.75, 1];
  var WORK = 'Työ';
  var ABSENCE = { Loma: 1, Sairas: 1, Liukumavapaa: 1, 'Arkipyhä': 1 };
  var MARK = { Loma: 'L', Sairas: 'S', Liukumavapaa: 'V', 'Arkipyhä': 'P' };
  var FUTURE_DAYS = 400;
  var MONTHS = ['Tammikuu', 'Helmikuu', 'Maaliskuu', 'Huhtikuu', 'Toukokuu', 'Kesäkuu', 'Heinäkuu', 'Elokuu', 'Syyskuu', 'Lokakuu', 'Marraskuu', 'Joulukuu'];

  var COST_TYPES = ['Pysäköinti', 'Julkinen liikenne', 'Majoitus', 'Muu'];

  var S = {
    me: null, lists: null, entries: [], trips: [], loadedAt: 0, week: null, needAuth: false, view: 'shift', tripMonth: null,
    form: { date: today(), project: WORK, start: '', end: '', brk: 0.5, custom: false, autoBrk: true, note: '' }
  };

  // ------------------------------------------------------------------ apufunktiot
  function today() { return L.iso(new Date()); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var nf1 = new Intl.NumberFormat('fi-FI', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var nf2 = new Intl.NumberFormat('fi-FI', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var nfx = new Intl.NumberFormat('fi-FI', { maximumFractionDigits: 2 });
  var nf0 = new Intl.NumberFormat('fi-FI', { maximumFractionDigits: 1 });
  function eur(n) { return nf2.format(Math.round(Number(n) * 100) / 100) + ' €'; }
  /** Desimaaliluku pilkulla tai pisteellä; tyhjä = 0, kelvoton = NaN. */
  function parseNum(v) {
    if (v === null || v === undefined || String(v).trim() === '') return 0;
    var n = Number(String(v).replace(',', '.').replace(/\s|€|km/g, ''));
    return isFinite(n) ? n : NaN;
  }
  function hm(h) { var m = Math.round(h * 60); return Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : ''); }
  function h2(n) { return nf2.format(Math.round(Number(n) * 100) / 100); }
  function h1(n) { return nf1.format(Math.round(Number(n) * 10) / 10); }
  function signed(n, one) { var r = one ? h1(n) : h2(n); return (n > 0.004 ? '+' : n < -0.004 ? '−' : '±') + r.replace('-', '').replace('−', ''); }
  function dayLabel(s) {
    if (s === today()) return 'Tänään';
    if (s === L.addDays(today(), -1)) return 'Eilen';
    if (s === L.addDays(today(), 1)) return 'Huomenna';
    var d = L.parse(s);
    return WD[d.getDay()] + ' ' + d.getDate() + '.' + (d.getMonth() + 1) + '.' + (d.getFullYear() !== new Date().getFullYear() ? d.getFullYear() : '');
  }
  function shortDate(s) { var d = L.parse(s); return d.getDate() + '.' + (d.getMonth() + 1) + '.'; }
  function minDate() { return (S.lists && S.lists.settings && S.lists.settings.start) || '2027-01-01'; }
  function maxDate() { return L.addDays(today(), FUTURE_DAYS); }
  function settings() { return (S.lists && S.lists.settings) || {}; }
  function dayHours() { return Number(settings().dayHours) || 7.5; }
  function autoBreakOver() { var v = Number(settings().autoBreakOver); return isFinite(v) && v > 0 ? v : 6; }
  function autoBreak() { var v = Number(settings().autoBreak); return isFinite(v) && v >= 0 ? v : 0.5; }
  function vibrate(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* ei tukea */ } }
  function parseBreak(v) {
    if (v === null || v === undefined || v === '') return 0;
    var n = Number(String(v).replace(',', '.').replace(/\s|h/g, ''));
    return isFinite(n) ? n : NaN;
  }
  function validTime(t) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(t || ''); }
  function mins(t) { var p = t.split(':'); return Number(p[0]) * 60 + Number(p[1]); }
  /** Vuoron pituus tunteina ilman taukoa (yövuoro yli puolenyön). */
  function span(start, end) {
    if (!validTime(start) || !validTime(end)) return 0;
    var d = mins(end) - mins(start);
    if (d <= 0) d += 1440;
    return d / 60;
  }

  function project(name) { return (S.lists ? S.lists.projects : []).find(function (p) { return p.name === name; }) || null; }
  function lajiOf(name) { var p = project(name); return p ? (p.laji || '') : '?'; }
  function isTimed(name) { return !ABSENCE[lajiOf(name)]; }
  function typeLabel(name) { return name === WORK ? 'Työvuoro' : name; }
  function typeIcon(name) {
    var laji = lajiOf(name), n = String(name || '').toLowerCase();
    if (laji === 'Loma') return 'sun';
    if (laji === 'Sairas') return /lapsi/.test(n) ? 'baby' : 'heart';
    if (laji === 'Liukumavapaa') return 'hourglass';
    if (laji === 'Arkipyhä') return 'star';
    return 'clock';
  }
  function absences() { return (S.lists ? S.lists.projects : []).filter(function (p) { return p.active !== false && ABSENCE[p.laji || ''] && p.laji !== 'Arkipyhä'; }); }

  var toastTimer = null;
  function toast(text, bad) {
    var t = $('toast');
    t.textContent = text; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, bad ? 5000 : 2600);
  }

  // ------------------------------------------------------------------ kirjaukset: palvelimen tila + jonossa odottavat
  function norm(e) {
    return { id: e.id, date: e.date, start: e.start || '', end: e.end || '', 'break': e['break'] === null || e['break'] === undefined || e['break'] === '' ? null : Number(e['break']),
      project: e.project, note: e.note || '', created: e.created || '' };
  }
  function effective() {
    var list = S.entries.map(norm);
    Queue.items.forEach(function (q) {
      if (q.action === 'add') list.push(Object.assign(norm(q.entry), { pending: true, qid: q.qid, error: q.error }));
      else if (q.action === 'update') {
        var i = list.findIndex(function (x) { return x.id === q.entry.id; });
        if (i >= 0) list[i] = Object.assign(norm(q.entry), { created: list[i].created, pending: true, error: q.error, uqid: q.qid });
      } else if (q.action === 'delete') list = list.filter(function (x) { return x.id !== q.id; });
    });
    return list;
  }
  function entriesOn(date, list) {
    return (list || effective()).filter(function (e) { return e.date === date; })
      .sort(function (a, b) { return (a.start || '99').localeCompare(b.start || '99') || a.project.localeCompare(b.project); });
  }
  function calcLists() {
    return { projects: S.lists.projects, holidays: S.lists.holidays, settings: S.lists.settings };
  }

  // ------------------------------------------------------------------ tiedot palvelimelta
  function apply(data) {
    if (!data || !data.ok) return;
    if (data.me) S.me = data.me;
    if (data.lists) S.lists = data.lists;
    if (data.entries) S.entries = data.entries.slice();
    if (data.entry) {
      var i = S.entries.findIndex(function (x) { return x.id === data.entry.id; });
      if (i >= 0) S.entries[i] = data.entry; else S.entries.push(data.entry);
    }
    if (data.deleted && data.id) S.entries = S.entries.filter(function (x) { return x.id !== data.id; });
    if (data.trips) S.trips = data.trips.slice();
    if (data.trip) {
      var j = S.trips.findIndex(function (x) { return x.id === data.trip.id; });
      if (j >= 0) S.trips[j] = data.trip; else S.trips.push(data.trip);
    }
    if (data.tripDeleted && data.id) S.trips = S.trips.filter(function (x) { return x.id !== data.id; });
    if (data.entries) S.loadedAt = Date.now();
    Store.set('cache', { me: S.me, lists: S.lists, entries: S.entries, trips: S.trips, at: S.loadedAt });
    if (!S.form.start) defaults();
    renderAll();
  }

  function load() {
    return T.request('init').then(function (data) {
      if (data.ok) apply(data);
      return flush();
    }, handleTransportError);
  }

  function flush() {
    return Queue.flush(apply).then(function (r) {
      if (r === 'auth') needSignIn('Kirjaudu uudelleen, niin odottavat kirjaukset lähtevät.');
      if (r === 'forbidden') forbidden();
      renderAll();
    });
  }

  function handleTransportError(e) {
    if (e && e.kind === 'forbidden') return forbidden();
    if (e && e.kind === 'auth') return needSignIn();
    renderBanner();
  }

  // ------------------------------------------------------------------ näkymät
  function showApp() { $('signin').hidden = true; $('app').hidden = false; }
  function showSignIn(msg) {
    $('app').hidden = true; $('signin').hidden = false;
    $('signinMsg').textContent = msg || '';
    if (T.DEMO) { $('demoBtn').hidden = false; $('gsiButton').hidden = true; }
    else Auth.renderButton($('gsiButton'));
  }
  function needSignIn(msg) {
    if (!S.lists) return showSignIn(msg);
    S.needAuth = true;
    renderBanner();
  }
  function forbidden() {
    Auth.signOut();
    Store.del('cache');
    S.lists = null; S.entries = []; S.trips = [];
    showSignIn('Tällä Google-tilillä ei ole oikeutta. Kirjaudu omalla tililläsi.');
  }

  // ------------------------------------------------------------------ oletusarvot lomakkeelle
  /** Uusin vuoro toimii pohjana: kellonajat valmiina, tauko automaattisesti vuoron pituuden mukaan. */
  function lastWork(list) {
    var timed = list.filter(function (e) { return e.start && e.end && isTimed(e.project); });
    timed.sort(function (a, b) { return b.date.localeCompare(a.date) || b.end.localeCompare(a.end); });
    return timed[0] || null;
  }
  function defaults() {
    if (!S.lists) return;
    var list = effective();
    var last = lastWork(list);
    S.form.project = WORK;
    S.form.start = last ? last.start : '09:00';
    S.form.end = last ? (last.end === '24:00' ? '00:00' : last.end) : '17:00';
    S.form.autoBrk = true; S.form.custom = false;
    applyAutoBreak();
    followDay(list);
  }
  /** Ruokatauko: yli 6 h vuoroon 0,5 h, muuten 0 – kunnes käyttäjä valitsee tauon itse. */
  function applyAutoBreak() {
    if (!S.form.autoBrk) return;
    S.form.custom = false;
    S.form.brk = span(S.form.start, S.form.end) > autoBreakOver() ? autoBreak() : 0;
  }
  /** Jos päivälle on jo jakso, uusi alkaa siitä mihin edellinen päättyi (ilman uutta taukoa). */
  function followDay(list) {
    var day = entriesOn(S.form.date, list).filter(function (e) { return e.end; });
    if (!day.length) return;
    var lastEnd = day.reduce(function (m, e) { return e.end > m ? e.end : m; }, '00:00');
    if (lastEnd === '24:00') return;
    S.form.start = lastEnd;
    if (S.form.end && S.form.end !== '00:00' && S.form.end <= lastEnd) S.form.end = '';
    S.form.brk = 0; S.form.custom = false; S.form.autoBrk = false;
  }

  // ------------------------------------------------------------------ laskettu esikatselu
  /** Lomakkeesta syntyvät kirjaukset (yövuoro jaetaan kahdelle päivälle) ja mahdollinen virhe. */
  function draft(list, editId) {
    var f = S.form, out = { parts: [], msg: '', hours: 0, overnight: false };
    if (!S.lists) { out.msg = 'Ladataan…'; return out; }
    if (f.date < minDate()) { var sd = L.parse(minDate()); out.msg = 'Seuranta alkaa ' + sd.getDate() + '.' + (sd.getMonth() + 1) + '.' + sd.getFullYear(); return out; }
    if (f.date > maxDate()) { out.msg = 'Päivä on sallitun välin ulkopuolella'; return out; }
    var proj = f.project || WORK;
    var note = $('note').value.trim();
    if (!isTimed(proj)) {
      if (entriesOn(f.date, list).some(function (e) { return e.project === proj && e.id !== editId; })) { out.msg = proj + ' on jo kirjattu tälle päivälle'; return out; }
      out.parts = [{ date: f.date, start: '', end: '', 'break': null, project: proj, note: note }];
      return out;
    }
    if (!validTime(f.start)) { out.msg = 'Kirjoita tuloaika'; return out; }
    if (!validTime(f.end)) { out.msg = 'Kirjoita lähtöaika'; return out; }
    var brk = f.custom ? parseBreak($('breakCustom').value) : f.brk;
    if (!(brk >= 0) || brk > 12) { out.msg = 'Tauko tunteina, esim. 0,5'; return out; }
    brk = Math.round(brk * 100) / 100;
    var end = f.end === '00:00' ? '24:00' : f.end;
    if (end === f.start) { out.msg = 'Tulo ja lähtö ovat samat'; return out; }
    if (mins(end) > mins(f.start)) {
      out.parts = [{ date: f.date, start: f.start, end: end, 'break': brk, project: proj, note: note }];
    } else {
      // yli puolenyön: tauko pidemmälle osalle
      var a = 1440 - mins(f.start), b = mins(f.end);
      var next = L.addDays(f.date, 1);
      if (next > maxDate()) { out.msg = 'Päivä on sallitun välin ulkopuolella'; return out; }
      out.overnight = true;
      out.parts = [
        { date: f.date, start: f.start, end: '24:00', 'break': a >= b ? brk : 0, project: proj, note: note },
        { date: next, start: '00:00', end: f.end, 'break': a >= b ? 0 : brk, project: proj, note: note }
      ];
    }
    for (var i = 0; i < out.parts.length; i++) {
      var p = out.parts[i];
      if (p['break'] > (mins(p.end) - mins(p.start)) / 60) { out.msg = 'Tauko on pidempi kuin vuoro'; return out; }
      var clash = entriesOn(p.date, list).find(function (o) {
        return o.id !== editId && o.start && o.end && mins(o.start) < mins(p.end) && mins(p.start) < mins(o.end);
      });
      if (clash) { out.msg = 'Päällekkäin: ' + clash.start + '–' + clash.end + (out.overnight ? ' (' + shortDate(p.date) + ')' : ''); return out; }
      out.hours += L.hours(p);
    }
    return out;
  }

  // ------------------------------------------------------------------ piirto
  function renderAll() {
    renderHeader(); renderBanner();
    if (S.view === 'trips') renderTrips();
    else { renderSaldo(); renderDate(); renderTypes(); renderTimes(); renderResult(); renderDayList(); }
  }

  function setView(v) {
    S.view = v === 'trips' ? 'trips' : 'shift';
    $('viewShift').hidden = S.view !== 'shift'; $('viewTrips').hidden = S.view !== 'trips';
    $('tabShift').setAttribute('aria-selected', String(S.view === 'shift'));
    $('tabTrips').setAttribute('aria-selected', String(S.view === 'trips'));
    Store.set('view', S.view);
    window.scrollTo(0, 0);
    renderAll();
  }

  function renderHeader() {
    var d = new Date();
    $('today').textContent = WD_LONG[d.getDay()].toUpperCase() + ' ' + d.getDate() + '.' + (d.getMonth() + 1) + '. · VK ' + L.isoWeek(today());
    var name = S.me ? S.me.name : '';
    $('userName').textContent = name;
    $('userInitial').textContent = name ? name.charAt(0).toUpperCase() : '·';
    $('foot').textContent = T.DEMO ? 'Demotila · esimerkkidata, ei yhteyttä taulukkoon' :
      (S.loadedAt ? 'Päivitetty ' + new Date(S.loadedAt).toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' }) : '');
  }

  function monthHours(list, anyDate) {
    var m = anyDate.slice(0, 7), lists = calcLists(), by = L.byDate(list), t = today(), sum = 0;
    Object.keys(by).forEach(function (d) { if (d.slice(0, 7) === m && d >= minDate()) sum += L.day(d, by[d], lists, t).hours; });
    return sum;
  }

  function renderSaldo() {
    var el = $('saldoCard');
    if (!S.lists) { el.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>'; return; }
    var list = effective(), t = today(), lists = calcLists();
    if (!S.week) S.week = L.weekStart(S.form.date || t);
    var w = L.weekly(list, lists, t);
    var shown = L.week(S.week, L.byDate(list), lists, t);
    var weekEnd = L.addDays(S.week, 6);
    var todayDay = L.day(t, entriesOn(t, list), lists, t);
    var pct = shown.target > 0 ? Math.min(100, shown.hours / shown.target * 100) : (shown.hours > 0 ? 100 : 0);
    var html = '<div class="saldo-head"><span class="label">Saldo · tähän päivään</span><span class="muted small num">' + h1(Number(settings().weekHours) || dayHours() * 5) + ' h/vko</span></div>' +
      '<div class="saldo-value' + (w.live < -0.04 ? ' minus' : '') + '">' + signed(w.live, true) + '<small>h</small></div>' +
      '<div class="flow"><span>Tänään <b class="num">' + h2(todayDay.hours) + ' h</b></span>' +
      '<span>' + MONTHS[Number(S.form.date.slice(5, 7)) - 1] + ' <b class="num">' + h1(monthHours(list, S.form.date)) + ' h</b></span></div>';
    var prevOk = L.addDays(S.week, 6) >= minDate();
    var nextOk = S.week <= maxDate();
    html += '<div class="week-nav"><button type="button" data-week="-7" aria-label="Edellinen viikko"' + (prevOk ? '' : ' disabled') + '>' + Icon('chevL') + '</button>' +
      '<div class="week-title">Viikko ' + L.isoWeek(S.week) + ' <span>· ' + shortDate(S.week) + '–' + shortDate(weekEnd) + '</span></div>' +
      '<button type="button" data-week="7" aria-label="Seuraava viikko"' + (nextOk ? '' : ' disabled') + '>' + Icon('chevR') + '</button></div>' +
      '<div class="flow"><span>Tehty <b class="num">' + h1(shown.hours) + ' / ' + h1(shown.target) + ' h</b></span>' +
      (shown.to >= t ? '<span>Jäljellä <b class="num">' + h1(Math.max(0, shown.target - shown.hours)) + ' h</b></span>' : '<span>Viikon saldo <b class="num">' + signed(shown.saldo, true) + ' h</b></span>') + '</div>' +
      '<div class="progress"><i style="width:' + pct.toFixed(0) + '%"></i></div><div class="week">';
    for (var i = 0; i < 7; i++) {
      var d = L.addDays(S.week, i), x = shown.days[d];
      var bar = Math.min(100, x.hours / 12 * 100);
      var mark = MARK[x.type] || (x.holiday ? 'P' : '');
      var c = 'wd' + (x.weekday > 5 ? ' weekend' : '') + (d === t ? ' today' : '');
      html += '<button type="button" class="' + c + '" data-day="' + d + '" aria-pressed="' + (d === S.form.date) + '" aria-label="' + esc(WD_LONG[L.parse(d).getDay()] + ' ' + shortDate(d) + ', ' + h2(x.hours) + ' tuntia' + (MARK[x.type] ? ', ' + x.type : '')) + '">' +
        '<span class="d">' + WD[L.parse(d).getDay()] + ' ' + L.parse(d).getDate() + '</span>' +
        '<span class="bar-v"><i style="height:' + bar.toFixed(0) + '%"></i></span>' +
        '<span class="h">' + (x.hours > 0 ? h1(x.hours) : '') + '</span><span class="mark">' + mark + '</span></button>';
    }
    el.innerHTML = html + '</div>';
  }

  function renderDate() {
    var input = $('date');
    input.min = minDate(); input.max = maxDate();
    input.value = S.form.date;
    $('dateLabel').textContent = dayLabel(S.form.date);
    if (!S.lists) { $('dayInfo').textContent = ''; return; }
    var x = L.day(S.form.date, entriesOn(S.form.date), calcLists(), today());
    var info = x.holiday ? 'Arkipyhä – lyhentää viikon tavoitetta' : x.weekday > 5 ? WD_LONG[L.parse(S.form.date).getDay()] : 'Arkipäivä';
    if (x.count) info = 'Kirjattu ' + h2(x.hours) + ' h' + (MARK[x.type] ? ' · ' + x.type : '');
    $('dayInfo').textContent = info;
  }

  function renderTypes() {
    var el = $('types');
    if (!S.lists) { el.innerHTML = ''; return; }
    var sel = S.form.project || WORK;
    el.innerHTML = '<button type="button" class="chip work" role="radio" aria-checked="' + (sel === WORK) + '" data-type="' + WORK + '">' + Icon('clock') + 'Työvuoro</button>' +
      absences().map(function (p) {
        return '<button type="button" class="chip" role="radio" aria-checked="' + (p.name === sel) + '" data-type="' + esc(p.name) + '">' + Icon(typeIcon(p.name)) + esc(p.name) + '</button>';
      }).join('');
  }

  function renderTimes() {
    var timed = isTimed(S.form.project || WORK);
    $('timeBlock').hidden = !timed;
    if ($('start').value !== S.form.start) $('start').value = S.form.start;
    if ($('end').value !== S.form.end) $('end').value = S.form.end;
    $('breaks').innerHTML = BREAKS.map(function (b) {
      return '<button type="button" class="chip" role="radio" aria-checked="' + (!S.form.custom && S.form.brk === b) + '" data-break="' + b + '">' + (b === 0 ? 'Ei' : nfx.format(b) + ' h') + '</button>';
    }).join('') + '<button type="button" class="chip" role="radio" aria-checked="' + S.form.custom + '" data-break-custom="1">Muu</button>';
    var bc = $('breakCustom');
    bc.hidden = !S.form.custom;
    if (S.form.custom && document.activeElement !== bc && bc.value === '') bc.value = isFinite(S.form.brk) ? String(S.form.brk).replace('.', ',') : '';
  }

  function ring(value, max, label) {
    var r = 40, c = 2 * Math.PI * r, p = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
    return '<div class="ring"><svg viewBox="0 0 96 96" aria-hidden="true"><defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" style="stop-color:var(--accent)"/><stop offset="1" style="stop-color:#F5C26B"/></linearGradient></defs>' +
      '<circle class="track" cx="48" cy="48" r="' + r + '"/><circle class="fill" cx="48" cy="48" r="' + r + '" stroke-dasharray="' + (c * p).toFixed(1) + ' ' + c.toFixed(1) + '"/></svg>' +
      '<div class="val"><span>' + label + '</span></div></div>';
  }

  function renderResult() {
    var el = $('result');
    var list = effective();
    var d = draft(list);
    var btn = $('save');
    if (!S.lists) { el.innerHTML = ''; btn.disabled = true; $('saveLabel').textContent = 'Ladataan…'; return; }
    var f = S.form, proj = f.project || WORK;
    var html;
    if (!isTimed(proj)) {
      var laji = lajiOf(proj), x0 = L.day(f.date, [], calcLists(), today());
      var effect = !x0.workday ? 'Viikonloppu tai arkipyhä – ei vaikutusta viikon tavoitteeseen.' :
        laji === 'Liukumavapaa' ? 'Käyttää saldoa <b class="minus">' + h1(dayHours()) + ' h</b>.' :
        'Lyhentää viikon tavoitetta <b>' + h1(dayHours()) + ' h</b>. Saldo ei muutu.';
      html = '<div class="result-big">' + Icon(typeIcon(proj)) + ' ' + esc(proj) + '</div><div class="result-side">' + (d.msg ? '<span class="hint">' + esc(d.msg) + '</span>' : effect) + '</div>';
    } else {
      var rows = entriesOn(f.date, list).concat(d.parts.filter(function (p) { return p.date === f.date; }));
      var x = L.day(f.date, rows, calcLists(), today());
      var autoTxt = f.autoBrk && !f.custom && f.brk > 0 ? '<br><span class="auto">Ruokatauko ' + nfx.format(f.brk) + ' h lisätty (yli ' + nfx.format(autoBreakOver()) + ' h vuoro)</span>' : '';
      var done = entriesOn(f.date, list).filter(function (e) { return e.start; });
      if (d.msg === 'Kirjoita lähtöaika' && done.length) {
        // päivä on jo kirjattu: näytetään päivän tunnit, ei tyhjää lomaketta
        html = ring(x.hours, dayHours(), h2(x.hours) + '<small>kirjattu</small>') +
          '<div class="result-side"><b>Päivä kirjattu ✓</b><br>Toinen vuoro samalle päivälle: kirjoita lähtöaika.</div>';
        el.innerHTML = html;
        if (!btn.classList.contains('done')) { btn.disabled = true; $('saveLabel').textContent = 'Kirjattu'; }
        return;
      }
      html = ring(d.hours, dayHours(), h2(d.hours) + '<small>tuntia</small>') + '<div class="result-side">' +
        (d.msg ? '<span class="hint">' + esc(d.msg) + '</span>' :
          'Päivä yhteensä <b class="num">' + h2(x.hours) + ' h</b>' + autoTxt +
          (d.overnight ? '<br><span class="hint">Yli puolenyön → 2 kirjausta</span>' : '')) + '</div>';
    }
    el.innerHTML = html;
    if (btn.classList.contains('done')) return;
    btn.disabled = !!d.msg;
    $('saveLabel').textContent = d.msg ? d.msg : (isTimed(proj) ? 'Tallenna ' + h2(d.hours) + ' h' : 'Tallenna ' + proj.toLowerCase());
  }

  function renderDayList() {
    var el = $('dayList');
    $('dayListTitle').textContent = 'Kirjaukset · ' + dayLabel(S.form.date);
    if (!S.lists) { el.innerHTML = '<div class="skeleton"></div>'; return; }
    var rows = entriesOn(S.form.date);
    if (!rows.length) { el.innerHTML = '<div class="empty">Ei kirjauksia tälle päivälle.</div>'; return; }
    el.innerHTML = rows.map(function (r) {
      var sub = r.start ? r.start + '–' + r.end + (r['break'] ? ' · tauko ' + h2(r['break']) + ' h' : '') : 'Koko päivä';
      if (r.note) sub += ' · ' + r.note;
      var tag = r.error ? '<span class="tag">Vaatii korjausta</span>' : r.pending ? '<span class="tag">Odottaa lähetystä</span>' : '';
      var key = r.qid ? ' data-qid="' + esc(r.qid) + '"' : ' data-id="' + esc(r.id) + '"';
      return '<button type="button" class="row' + (r.pending ? ' pending' : '') + '"' + key + '>' +
        '<span class="row-icon">' + Icon(typeIcon(r.project)) + '</span>' +
        '<span class="row-main"><span class="row-title">' + esc(typeLabel(r.project)) + '</span><span class="row-sub">' + esc(sub) + '</span>' + tag + '</span>' +
        '<span class="row-amount">' + (r.start ? h2(L.hours(r)) : '') + '</span></button>';
    }).join('');
  }

  function renderBanner() {
    var el = $('banner');
    var failed = Queue.failed().length, waiting = Queue.waiting().length;
    var html = '', bad = false;
    if (failed) { bad = true; html = Icon('alert') + '<span>' + failed + (failed === 1 ? ' kirjaus vaatii' : ' kirjausta vaativat') + ' korjausta</span><button type="button" data-fix="1">Näytä</button>'; }
    else if (S.needAuth && waiting) html = Icon('alert') + '<span>' + waiting + ' odottaa – kirjaudu uudelleen</span><button type="button" data-relogin="1">Kirjaudu</button>';
    else if (S.needAuth) html = Icon('alert') + '<span>Kirjautuminen vanhentui</span><button type="button" data-relogin="1">Kirjaudu</button>';
    else if (waiting && Queue.busy) html = Icon('refresh') + '<span>Lähetetään ' + waiting + '…</span>';
    else if (waiting) html = Icon('cloudOff') + '<span>Ei yhteyttä · ' + waiting + (waiting === 1 ? ' kirjaus odottaa' : ' kirjausta odottaa') + ' lähetystä</span><button type="button" data-retry="1">Yritä</button>';
    el.hidden = !html;
    el.className = 'banner' + (bad ? ' bad' : '');
    el.innerHTML = html;
  }

  // ------------------------------------------------------------------ lomake
  function setDate(d) {
    if (!d || d < minDate() || d > maxDate()) { toast('Päivän pitää olla seurannan alun (' + dayLabel(minDate()) + ') ja ' + FUTURE_DAYS + ' päivän päähän väliltä.', true); return; }
    S.form.date = d;
    var ws = L.weekStart(d);
    if (ws !== S.week) S.week = ws;
    var list = effective();
    var last = lastWork(list);
    if (isTimed(S.form.project || WORK) && last) {
      S.form.start = last.start; S.form.end = last.end === '24:00' ? '00:00' : last.end;
      S.form.autoBrk = true; $('breakCustom').value = '';
      applyAutoBreak();
    }
    followDay(list);
    renderAll();
  }

  function pickType(name) {
    var cur = S.form.project || WORK;
    S.form.project = (cur === name || !name) ? WORK : name;
    if (S.form.project === WORK && !S.form.start) defaults();
    renderTypes(); renderTimes(); renderResult();
  }

  function save() {
    var d = draft(effective());
    if (d.msg || !d.parts.length) return;
    var btn = $('save');
    d.parts.forEach(function (p) { Queue.push({ action: 'add', entry: Object.assign({ id: T.uuid() }, p) }); });
    celebrate(btn, d);
    btn.classList.add('done'); btn.disabled = true;
    $('saveLabel').textContent = navigator.onLine === false && !T.DEMO ? 'Tallennettu puhelimeen' : 'Tallennettu!';
    vibrate(25);
    $('note').value = ''; S.form.note = '';
    var lastPart = d.parts[d.parts.length - 1];
    setTimeout(function () {
      btn.classList.remove('done');
      if (d.overnight) S.form.date = lastPart.date;
      S.form.project = WORK;
      followDay(effective());
      renderAll();
    }, 1000);
    renderAll();
    flush();
  }

  function celebrate(btn, d) {
    var r = btn.getBoundingClientRect();
    var x = r.left + r.width / 2, y = r.top + r.height / 2;
    var accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    var html = '<span class="pulse" style="left:' + x + 'px;top:' + y + 'px"></span><span class="pulse p2" style="left:' + x + 'px;top:' + y + 'px"></span>';
    for (var i = 0; i < 16; i++) {
      var a = Math.PI * 2 * i / 16 + Math.random() * .3, dist = 70 + Math.random() * 60;
      html += '<span class="dot" style="left:' + x + 'px;top:' + y + 'px;background:' + (i % 2 ? '#F5C26B' : accent) + ';box-shadow:0 0 8px ' + (i % 2 ? '#F5C26B' : accent) + ';--dx:' + (Math.cos(a) * dist).toFixed(0) + 'px;--dy:' + (Math.sin(a) * dist - 20).toFixed(0) + 'px"></span>';
    }
    html += '<span class="float" style="left:' + x + 'px;top:' + (r.top - 34) + 'px">' + (d.text || (d.hours > 0 ? '+' + h2(d.hours) + ' h' : '✓')) + '</span>';
    $('burst').innerHTML = html;
    setTimeout(function () { $('burst').innerHTML = ''; }, 1300);
  }

  // ------------------------------------------------------------------ alapaneeli
  function openSheet(html, onReady) {
    $('sheetBody').innerHTML = html;
    $('sheet').hidden = false; $('sheetBack').hidden = false;
    document.body.style.overflow = 'hidden';
    if (onReady) onReady($('sheetBody'));
  }
  function closeSheet() {
    $('sheet').hidden = true; $('sheetBack').hidden = true; $('sheetBody').innerHTML = '';
    document.body.style.overflow = '';
  }

  function editForm(r) {
    var queued = !!r.qid;
    var types = [{ name: WORK }].concat(absences());
    if (!types.some(function (p) { return p.name === r.project; })) types.unshift({ name: r.project });
    var opt = types.map(function (p) { return '<option value="' + esc(p.name) + '"' + (p.name === r.project ? ' selected' : '') + '>' + esc(typeLabel(p.name)) + '</option>'; }).join('');
    var html = '<h2>Muokkaa kirjausta</h2><div class="stack">' +
      (r.error ? '<div class="banner bad">' + Icon('alert') + '<span>' + esc(r.error) + '</span></div>' : '') +
      '<label class="lbl">Päivä<input class="field" id="eDate" type="date" value="' + esc(r.date) + '" min="' + esc(minDate()) + '" max="' + esc(maxDate()) + '"></label>' +
      '<label class="lbl">Tyyppi<select class="field" id="eProj">' + opt + '</select></label>' +
      '<div class="pair" id="eTimes"><label class="lbl">Tulo<input class="field" id="eStart" type="time" value="' + esc(r.start) + '"></label>' +
      '<label class="lbl">Lähtö<input class="field" id="eEnd" type="time" value="' + esc(r.end === '24:00' ? '00:00' : r.end) + '"></label></div>' +
      '<label class="lbl" id="eBreakWrap">Tauko (h)<input class="field" id="eBreak" inputmode="decimal" maxlength="5" value="' + esc(r['break'] === null || r['break'] === undefined ? '' : String(r['break']).replace('.', ',')) + '"></label>' +
      '<label class="lbl">Huomio<input class="field" id="eNote" maxlength="200" value="' + esc(r.note || '') + '"></label>' +
      '<div class="actions"><button type="button" class="btn-danger" id="eDel">' + (queued ? 'Hylkää' : 'Poista') + '</button><button type="button" class="btn-primary" id="eSave">Tallenna</button></div>' +
      '<button type="button" class="btn-ghost" id="eCancel">Peruuta</button></div>';
    openSheet(html, function () {
      var sync = function () { var t = isTimed($('eProj').value); $('eTimes').hidden = !t; $('eBreakWrap').hidden = !t; };
      sync();
      $('eProj').addEventListener('change', sync);
      $('eCancel').onclick = closeSheet;
      $('eSave').onclick = function () {
        var proj = $('eProj').value, timed = isTimed(proj);
        var e = { id: r.id, date: $('eDate').value, project: proj, note: $('eNote').value.trim(), start: '', end: '', 'break': null };
        if (!e.date || e.date < minDate() || e.date > maxDate()) { toast('Tarkista päivä.', true); return; }
        if (timed) {
          e.start = $('eStart').value; e.end = $('eEnd').value === '00:00' ? '24:00' : $('eEnd').value;
          if (!validTime(e.start) || !(validTime(e.end) || e.end === '24:00')) { toast('Tarkista kellonajat.', true); return; }
          if (mins(e.end) <= mins(e.start)) { toast('Lähtö ennen tuloa. Yövuoro kirjataan kahdelle päivälle.', true); return; }
          var b = parseBreak($('eBreak').value);
          if (!(b >= 0) || b > (mins(e.end) - mins(e.start)) / 60) { toast('Tarkista tauko.', true); return; }
          e['break'] = Math.round(b * 100) / 100;
          var clash = entriesOn(e.date).find(function (o) { return o.id !== r.id && o.start && o.end && mins(o.start) < mins(e.end) && mins(e.start) < mins(o.end); });
          if (clash) { toast('Päällekkäin vuoron ' + clash.start + '–' + clash.end + ' kanssa.', true); return; }
        }
        if (queued) Queue.patch(r.qid, { entry: e, error: null });
        else {
          var up = Queue.items.find(function (i) { return i.action === 'update' && i.entry.id === r.id; });
          if (up) Queue.patch(up.qid, { entry: e, error: null }); else Queue.push({ action: 'update', entry: e });
        }
        closeSheet(); renderAll(); toast('Muutos tallennettu.'); flush();
      };
      $('eDel').onclick = function () {
        if (queued) { Queue.drop(r.qid); closeSheet(); renderAll(); toast('Kirjaus hylätty.'); return; }
        $('sheetBody').innerHTML = '<h2>Poistetaanko kirjaus?</h2><p class="muted">' + esc(typeLabel(r.project) + ' · ' + dayLabel(r.date) + (r.start ? ' · ' + r.start + '–' + r.end : '')) +
          '</p><p class="muted small">Kirjaus merkitään poistetuksi. Se säilyy taulukon muutoslokissa, ja seuraava päivitys poistaa sen Excelistä ja PDF:stä.</p>' +
          '<div class="actions"><button type="button" class="btn-ghost" id="dNo">Peruuta</button><button type="button" class="btn-danger" id="dYes">Poista</button></div>';
        $('dNo').onclick = closeSheet;
        $('dYes').onclick = function () {
          Queue.items.filter(function (i) { return i.action === 'update' && i.entry.id === r.id; }).forEach(function (i) { Queue.drop(i.qid); });
          Queue.push({ action: 'delete', id: r.id }); closeSheet(); renderAll(); toast('Kirjaus poistettu.'); flush();
        };
      };
    });
  }

  function openEdit(id, qid) {
    var list = effective();
    var r = list.find(function (x) { return qid ? x.qid === qid : x.id === id && !x.qid; });
    if (r) editForm(r);
  }

  function showFailed() {
    var f = Queue.failed()[0];
    if (!f) return;
    if (f.action === 'delete' || f.action === 'tripDelete') { Queue.drop(f.qid); renderAll(); return; }
    if (f.action === 'tripAdd' || f.action === 'tripUpdate') {
      setView('trips');
      tripForm(Object.assign(normTrip(f.trip), { qid: f.action === 'tripAdd' ? f.qid : null, error: f.error }));
      if (f.action === 'tripUpdate') Queue.drop(f.qid);
      return;
    }
    setView('shift');
    editForm(Object.assign(norm(f.entry), { qid: f.action === 'add' ? f.qid : null, error: f.error }));
    if (f.action === 'update') Queue.drop(f.qid);
  }

  // ------------------------------------------------------------------ työmatkat
  function homeTown() { return settings().homeTown || ''; }
  function normTrip(t) {
    return { id: t.id, date: t.date, depTime: t.depTime || '', retDate: t.retDate || t.date, retTime: t.retTime || '',
      from: t.from || '', to: t.to || '', purpose: t.purpose || '', km: Number(t.km) || 0,
      costs: (t.costs || []).map(function (c) { return { type: c.type || 'Muu', amount: Number(c.amount) || 0 }; }),
      meals: Number(t.meals) || 0, near: !!t.near, work: !!t.work, entryId: t.entryId || '', created: t.created || '' };
  }
  /** Palvelimen matkat + jonossa odottavat muutokset, uusin ensin. */
  function trips() {
    var list = S.trips.map(normTrip);
    Queue.items.forEach(function (q) {
      if (q.action === 'tripAdd') list.push(Object.assign(normTrip(q.trip), { pending: true, qid: q.qid, error: q.error }));
      else if (q.action === 'tripUpdate') {
        var i = list.findIndex(function (x) { return x.id === q.trip.id; });
        if (i >= 0) list[i] = Object.assign(normTrip(q.trip), { created: list[i].created, pending: true, error: q.error });
      } else if (q.action === 'tripDelete') list = list.filter(function (x) { return x.id !== q.id; });
    });
    return list.sort(function (a, b) { return b.date.localeCompare(a.date) || b.depTime.localeCompare(a.depTime); });
  }
  function tripSub(t, x) {
    return shortDate(t.date) + (t.retDate !== t.date ? '–' + shortDate(t.retDate) : '') + ' · ' + nf0.format(x.perDiem.hours) + ' h · ' + nf0.format(x.km) + ' km';
  }

  function renderTrips() {
    var card = $('tripCard'), listEl = $('tripList');
    if (!S.lists) { card.innerHTML = '<div class="skeleton"></div>'; listEl.innerHTML = '<div class="skeleton"></div>'; return; }
    if (!S.tripMonth) S.tripMonth = today().slice(0, 7);
    var m = S.tripMonth, lists = calcLists(), mi = Number(m.slice(5, 7)) - 1, y = m.slice(0, 4);
    var rows = trips().filter(function (t) { return t.date.slice(0, 7) === m; });
    var sum = { km: 0, kmEur: 0, pd: 0, costs: 0, total: 0 };
    rows.forEach(function (t) { var x = L.trip(t, lists); sum.km += x.km; sum.kmEur += x.kmEur; sum.pd += x.perDiem.amount; sum.costs += x.costs; sum.total += x.total; });
    var r = L.rates(lists, m + '-01');
    card.innerHTML = '<div class="saldo-head"><span class="label">Matkakorvaukset · ' + MONTHS[mi] + '</span><span class="muted small num">' + rows.length + (rows.length === 1 ? ' matka' : ' matkaa') + '</span></div>' +
      '<div class="saldo-value">' + nf2.format(sum.total) + '<small>€</small></div>' +
      '<div class="flow"><span><b class="num">' + nf0.format(sum.km) + ' km</b> · <b class="num">' + eur(sum.kmEur) + '</b></span><span>Päivärahat <b class="num">' + eur(sum.pd) + '</b></span>' +
      (sum.costs ? '<span>Kulut <b class="num">' + eur(sum.costs) + '</b></span>' : '') + '</div>' +
      '<div class="week-nav"><button type="button" data-month="-1" aria-label="Edellinen kuukausi">' + Icon('chevL') + '</button>' +
      '<div class="week-title">' + MONTHS[mi] + ' <span>' + y + '</span></div>' +
      '<button type="button" data-month="1" aria-label="Seuraava kuukausi"' + (m >= maxDate().slice(0, 7) ? ' disabled' : '') + '>' + Icon('chevR') + '</button></div>' +
      '<div class="rates">' + y + ': ' + nf2.format(r.km) + ' €/km · kokopv ' + nfx.format(r.full) + ' € · osapv ' + nfx.format(r.part) + ' €</div>';
    $('tripListTitle').textContent = 'Matkat · ' + MONTHS[mi].toLowerCase();
    if (!rows.length) { listEl.innerHTML = '<div class="empty">Ei työmatkoja tässä kuussa.</div>'; return; }
    listEl.innerHTML = rows.map(function (t) {
      var x = L.trip(t, lists);
      var tag = t.error ? '<span class="tag">Vaatii korjausta</span>' : t.pending ? '<span class="tag">Odottaa lähetystä</span>' : '';
      var key = t.qid ? ' data-tqid="' + esc(t.qid) + '"' : ' data-tid="' + esc(t.id) + '"';
      return '<button type="button" class="row' + (t.pending ? ' pending' : '') + '"' + key + '>' +
        '<span class="row-icon">' + Icon('car') + '</span>' +
        '<span class="row-main"><span class="row-title">' + esc((t.from ? t.from + ' – ' : '') + t.to) + '</span><span class="row-sub">' + esc(tripSub(t, x)) + '</span>' + tag + '</span>' +
        '<span class="row-amount eur">' + esc(eur(x.total)) + '</span></button>';
    }).join('');
  }

  /** Matkan työvuoro: lähtö–paluu samana päivänä, ruokatauko kuten vuoroissa. */
  function tripShift(x) {
    if (!x.work) return { entry: null, msg: '' };
    if (x.retDate !== x.date) return { entry: null, msg: 'Matka kestää yli päivän: kirjaa vuorot Vuorot-välilehdellä.' };
    if (!validTime(x.depTime) || !validTime(x.retTime) || mins(x.retTime) <= mins(x.depTime)) return { entry: null, msg: '' };
    var s = span(x.depTime, x.retTime), brk = s > autoBreakOver() ? autoBreak() : 0;
    var e = { date: x.date, start: x.depTime, end: x.retTime, 'break': brk, project: WORK, note: 'Työmatka: ' + x.to };
    var clash = entriesOn(x.date).find(function (o) { return o.id !== x.entryId && o.start && o.end && mins(o.start) < mins(e.end) && mins(e.start) < mins(o.end); });
    if (clash) return { entry: null, msg: 'Päivälle on jo vuoro ' + clash.start + '–' + clash.end + ', joten matka-aikaa ei kirjata.' };
    return { entry: e, msg: '', hours: s - brk };
  }
  function linkedEntry(x) { return x.entryId ? effective().find(function (e) { return e.id === x.entryId; }) || null : null; }
  function removeEntry(e) {
    if (e.qid) { Queue.drop(e.qid); return; }
    Queue.items.filter(function (i) { return i.action === 'update' && i.entry.id === e.id; }).forEach(function (i) { Queue.drop(i.qid); });
    Queue.push({ action: 'delete', id: e.id });
  }
  /** Pitää matkan työvuoron ajan tasalla: lisää, päivittää tai poistaa sen. */
  function syncShift(x, sh) {
    var linked = linkedEntry(x);
    if (sh.entry) {
      if (linked) {
        var e = Object.assign({ id: linked.id }, sh.entry);
        if (linked.qid) Queue.patch(linked.qid, { entry: e, error: null });
        else {
          var up = Queue.items.find(function (i) { return i.action === 'update' && i.entry.id === linked.id; });
          if (up) Queue.patch(up.qid, { entry: e, error: null }); else Queue.push({ action: 'update', entry: e });
        }
      } else {
        x.entryId = T.uuid();
        Queue.push({ action: 'add', entry: Object.assign({ id: x.entryId }, sh.entry) });
      }
    } else if (linked && !x.work) { removeEntry(linked); x.entryId = ''; }
    else if (!linked) x.entryId = '';
  }

  function tripForm(src) {
    var isNew = !src || !src.id, queued = !!(src && src.qid);
    var all = trips();
    var t = src ? normTrip(src) : { id: '', date: today(), depTime: '07:00', retDate: today(), retTime: '17:00', from: homeTown(), to: '', purpose: '', km: 0, costs: [], meals: 0, near: false, work: Store.get('tripWork', true), entryId: '' };
    var dests = {};
    all.forEach(function (x) { if (x.to) dests[x.to] = 1; });
    var opts = Object.keys(dests).map(function (d) { return '<option value="' + esc(d) + '"></option>'; }).join('');
    var field = function (id, label, type, val, extra) { return '<label class="lbl">' + label + '<input class="field" id="' + id + '" type="' + type + '" value="' + esc(val) + '"' + (extra || '') + '></label>'; };
    var html = '<h2>' + (isNew ? 'Uusi työmatka' : 'Muokkaa matkaa') + '</h2><div class="stack">' +
      (src && src.error ? '<div class="banner bad">' + Icon('alert') + '<span>' + esc(src.error) + '</span></div>' : '') +
      '<div class="pair">' + field('tDate', 'Lähtö', 'date', t.date, ' min="' + esc(minDate()) + '" max="' + esc(maxDate()) + '"') + field('tDep', 'klo', 'time', t.depTime) + '</div>' +
      '<div class="pair">' + field('tRetDate', 'Paluu', 'date', t.retDate, ' min="' + esc(minDate()) + '" max="' + esc(maxDate()) + '"') + field('tRet', 'klo', 'time', t.retTime) + '</div>' +
      '<div class="pair">' + field('tFrom', 'Mistä', 'text', t.from, ' maxlength="60" autocomplete="off"') + field('tTo', 'Minne', 'text', t.to, ' maxlength="60" autocomplete="off" list="tDests" placeholder="esim. Helsinki"') + '</div>' +
      '<datalist id="tDests">' + opts + '</datalist>' +
      field('tPurpose', 'Matkan tarkoitus', 'text', t.purpose, ' maxlength="120" autocomplete="off" placeholder="esim. koulutus, myymäläkäynti"') +
      field('tKm', 'Kilometrit yhteensä (meno + paluu)', 'text', t.km ? String(t.km).replace('.', ',') : '', ' inputmode="decimal" maxlength="7" placeholder="0"') +
      '<div class="km-hint" id="tKmHint"></div>' +
      '<div class="sub-label">Kulut</div><div class="costs" id="tCosts"></div>' +
      '<button type="button" class="add-line" id="tAddCost">' + Icon('plus') + 'Lisää kulu (pysäköinti ym.)</button>' +
      '<div class="sub-label">Ilmaiset ateriat matkalla</div><div class="chips" id="tMeals" role="radiogroup" aria-label="Ilmaiset ateriat"></div>' +
      '<label class="check"><input type="checkbox" id="tWork"' + (t.work ? ' checked' : '') + '><span>Matka-aika on työaikaa<small>Lähtö–paluu kirjataan myös työvuoroksi</small></span></label>' +
      '<label class="check"><input type="checkbox" id="tNear"' + (t.near ? ' checked' : '') + '><span>Kohde alle 15 km kodista tai työpaikalta<small>Silloin päivärahaa ei makseta</small></span></label>' +
      '<div class="calc" id="tCalc" aria-live="polite"></div>' +
      '<div class="actions">' + (isNew ? '' : '<button type="button" class="btn-danger" id="tDel">' + (queued ? 'Hylkää' : 'Poista') + '</button>') +
      '<button type="button" class="btn-primary" id="tSave">Tallenna</button></div>' +
      '<button type="button" class="btn-ghost" id="tCancel">Peruuta</button></div>';
    var meals = t.meals;
    openSheet(html, function (body) {
      var costRow = function (c) {
        return '<div class="cost"><select class="field" aria-label="Kulun laji">' + COST_TYPES.map(function (k) { return '<option' + (k === c.type ? ' selected' : '') + '>' + esc(k) + '</option>'; }).join('') + '</select>' +
          '<input class="field" inputmode="decimal" maxlength="8" placeholder="€" aria-label="Summa euroina" value="' + esc(c.amount ? String(c.amount).replace('.', ',') : '') + '">' +
          '<button type="button" class="icon-btn" data-rm="1" aria-label="Poista kulu">' + Icon('x') + '</button></div>';
      };
      $('tCosts').innerHTML = t.costs.map(costRow).join('');
      var renderMeals = function () {
        $('tMeals').innerHTML = [0, 1, 2].map(function (n) { return '<button type="button" class="chip" role="radio" aria-checked="' + (meals === n) + '" data-meals="' + n + '">' + (n ? n : 'Ei') + '</button>'; }).join('');
      };
      renderMeals();
      var read = function () {
        return { id: t.id, date: $('tDate').value, depTime: $('tDep').value, retDate: $('tRetDate').value, retTime: $('tRet').value,
          from: $('tFrom').value.trim(), to: $('tTo').value.trim(), purpose: $('tPurpose').value.trim(), km: parseNum($('tKm').value),
          costs: [].map.call(body.querySelectorAll('.cost'), function (row) { return { type: row.querySelector('select').value, amount: parseNum(row.querySelector('input').value) }; }),
          meals: meals, near: $('tNear').checked, work: $('tWork').checked, entryId: t.entryId };
      };
      var check = function (x) {
        if (!x.date || x.date < minDate() || x.date > maxDate()) return 'Tarkista lähtöpäivä';
        if (!validTime(x.depTime)) return 'Kirjoita lähtöaika';
        if (!x.retDate || !validTime(x.retTime)) return 'Kirjoita paluuaika';
        var h = L.tripHours(x);
        if (!(h > 0)) return 'Paluu on ennen lähtöä';
        if (h > 24 * 31) return 'Matka on liian pitkä';
        if (!x.to) return 'Kirjoita määränpää';
        if (!(x.km >= 0) || x.km > 10000) return 'Tarkista kilometrit';
        if (x.costs.some(function (c) { return !(c.amount >= 0) || c.amount > 10000; })) return 'Tarkista kulujen summat';
        return '';
      };
      var calc = function () {
        var x = read(), msg = check(x), h = L.tripHours(x), el = $('tCalc');
        $('tSave').disabled = !!msg;
        $('tSave').textContent = msg || 'Tallenna';
        if (!(h > 0)) { el.innerHTML = '<div class="warn">' + esc(msg) + '</div>'; return; }
        var safe = Object.assign({}, x, { km: x.km >= 0 ? x.km : 0, costs: x.costs.filter(function (c) { return c.amount >= 0; }) });
        var r = L.trip(safe, calcLists()), pd = r.perDiem;
        var lines = '<div class="ln"><span>Matkan kesto</span><b>' + hm(h) + '</b></div>' +
          '<div class="ln"><span>' + esc(pd.label) + '</span><b>' + eur(pd.amount) + '</b></div>' +
          '<div class="ln"><span>Kilometrit ' + nf0.format(r.km) + ' × ' + nf2.format(r.rates.km) + ' €</span><b>' + eur(r.kmEur) + '</b></div>' +
          (r.costs ? '<div class="ln"><span>Kulut</span><b>' + eur(r.costs) + '</b></div>' : '') +
          '<div class="ln tot"><span>Yhteensä</span><b>' + eur(r.total) + '</b></div>';
        if (!x.near && h <= 6) lines += '<div class="note">Päivärahaan tarvitaan yli 6 tunnin matka.</div>';
        else if (!x.near && h <= 10) lines += '<div class="note">Yli 10 tunnin matkasta saisi kokopäivärahan (' + eur(r.rates.full) + ').</div>';
        var sh = tripShift(x);
        if (sh.msg) lines += '<div class="warn">' + esc(sh.msg) + '</div>';
        else if (sh.entry) lines += '<div class="note">Työvuoro ' + sh.entry.start + '–' + sh.entry.end + (sh.entry['break'] ? ', tauko ' + nfx.format(sh.entry['break']) + ' h' : '') + ' = ' + h2(sh.hours) + ' h</div>';
        if (msg) lines += '<div class="warn">' + esc(msg) + '</div>';
        el.innerHTML = lines;
      };
      var kmFor = function () {
        var to = $('tTo').value.trim().toLowerCase(), prev = to && all.find(function (x) { return x.id !== t.id && x.to.toLowerCase() === to && x.km > 0; });
        $('tKmHint').textContent = prev ? 'Edellinen matka (' + prev.to + '): ' + nf0.format(prev.km) + ' km' : '';
        if (prev && !$('tKm').value) $('tKm').value = String(prev.km).replace('.', ',');
      };
      kmFor();
      calc();
      var lastDep = t.date;
      body.addEventListener('input', function (e) {
        if (e.target.id === 'tTo') kmFor();
        if (e.target.id === 'tDate' && $('tRetDate').value === lastDep) $('tRetDate').value = $('tDate').value; // paluu seuraa lähtöpäivää
        lastDep = $('tDate').value;
        calc();
      });
      body.addEventListener('change', calc);
      body.addEventListener('click', function (e) {
        var rm = e.target.closest('[data-rm]');
        if (rm) { rm.parentNode.remove(); calc(); return; }
        var ml = e.target.closest('[data-meals]');
        if (ml) { meals = Number(ml.dataset.meals); renderMeals(); calc(); }
      });
      $('tAddCost').onclick = function () {
        $('tCosts').insertAdjacentHTML('beforeend', costRow({ type: COST_TYPES[0], amount: 0 }));
        var inputs = $('tCosts').querySelectorAll('input'); inputs[inputs.length - 1].focus();
        calc();
      };
      $('tCancel').onclick = closeSheet;
      $('tSave').onclick = function () {
        var x = read();
        if (check(x)) return;
        x.costs = x.costs.filter(function (c) { return c.amount > 0; }).map(function (c) { return { type: c.type, amount: Math.round(c.amount * 100) / 100 }; });
        x.km = Math.round(x.km * 10) / 10;
        if (isNew) x.id = T.uuid();
        syncShift(x, tripShift(x));
        if (isNew) Queue.push({ action: 'tripAdd', trip: x });
        else if (queued) Queue.patch(src.qid, { trip: x, error: null });
        else {
          var up = Queue.items.find(function (i) { return i.action === 'tripUpdate' && i.trip.id === x.id; });
          if (up) Queue.patch(up.qid, { trip: x, error: null }); else Queue.push({ action: 'tripUpdate', trip: x });
        }
        Store.set('tripWork', x.work);
        var total = L.trip(x, calcLists()).total;
        closeSheet();
        S.tripMonth = x.date.slice(0, 7);
        renderAll();
        celebrate($('newTrip'), { hours: 0, text: '+' + eur(total) });
        vibrate(25);
        toast(isNew ? 'Matka tallennettu.' : 'Muutos tallennettu.');
        flush();
      };
      if (!isNew) $('tDel').onclick = function () {
        var linked = linkedEntry(t);
        if (queued) {
          Queue.drop(src.qid); if (linked) removeEntry(linked);
          closeSheet(); renderAll(); toast('Matka hylätty.'); return;
        }
        $('sheetBody').innerHTML = '<h2>Poistetaanko matka?</h2><p class="muted">' + esc((t.from ? t.from + ' – ' : '') + t.to + ' · ' + dayLabel(t.date)) + '</p>' +
          (linked ? '<p class="muted small">Myös matkan työvuoro ' + esc(linked.start + '–' + linked.end) + ' poistetaan.</p>' : '') +
          '<div class="actions"><button type="button" class="btn-ghost" id="dNo">Peruuta</button><button type="button" class="btn-danger" id="dYes">Poista</button></div>';
        $('dNo').onclick = closeSheet;
        $('dYes').onclick = function () {
          Queue.items.filter(function (i) { return i.action === 'tripUpdate' && i.trip.id === t.id; }).forEach(function (i) { Queue.drop(i.qid); });
          Queue.push({ action: 'tripDelete', id: t.id });
          if (linked) removeEntry(linked);
          closeSheet(); renderAll(); toast('Matka poistettu.'); flush();
        };
      };
    });
  }

  function yearStats() {
    var y = today().slice(0, 4), list = effective().filter(function (e) { return e.date.slice(0, 4) === y; });
    var lists = calcLists(), by = L.byDate(list), t = today();
    var s = { hours: 0, loma: 0, sairas: 0, vapaa: 0 };
    Object.keys(by).forEach(function (d) {
      var x = L.day(d, by[d], lists, t);
      if (d <= t) s.hours += x.hours;
      if (x.type === 'Loma' && x.workday) s.loma++;
      if (x.type === 'Sairas' && x.workday && d <= t) s.sairas++;
      if (x.type === 'Liukumavapaa' && x.workday) s.vapaa++;
    });
    return s;
  }

  function userMenu() {
    var accent = Store.get('accent', ACCENTS[0]);
    var st = S.lists ? yearStats() : null;
    var y = today().slice(0, 4);
    var html = '<h2>' + esc(S.me ? S.me.name : 'Asetukset') + '</h2>' +
      (st ? '<div class="stats">' +
        '<div class="stat"><b>' + h1(st.hours) + ' h</b><span>tehty ' + y + '</span></div>' +
        '<div class="stat"><b>' + st.loma + '</b><span>lomapäivää (suunnitellut mukana)</span></div>' +
        '<div class="stat"><b>' + st.vapaa + '</b><span>vapaapäivää</span></div>' +
        '<div class="stat"><b>' + st.sairas + '</b><span>sairauspäivää</span></div></div>' : '') +
      '<button type="button" class="menu-item" id="mRefresh">' + Icon('refresh') + 'Päivitä tiedot</button>' +
      '<div class="label" style="padding:14px 6px 0">Korostusväri</div><div class="swatches" role="radiogroup">' +
      ACCENTS.map(function (c) { return '<button type="button" class="swatch" role="radio" aria-label="' + c + '" aria-checked="' + (c === accent) + '" data-accent="' + c + '" style="background:' + c + ';box-shadow:0 0 14px -2px ' + c + '"></button>'; }).join('') + '</div>' +
      (T.DEMO ? '<button type="button" class="menu-item" id="mOffline">' + Icon('cloudOff') + 'Simuloi yhteyskatko: ' + (T.Demo.offline ? 'päällä' : 'pois') + '</button>' +
        '<button type="button" class="menu-item" id="mReset">' + Icon('trash') + 'Tyhjennä demon kirjaukset</button>' : '') +
      '<button type="button" class="menu-item" id="mOut">' + Icon('logout') + 'Kirjaudu ulos</button>';
    openSheet(html, function (body) {
      $('mRefresh').onclick = function () { closeSheet(); load().then(function () { toast('Tiedot päivitetty.'); }); };
      body.querySelectorAll('[data-accent]').forEach(function (b) { b.onclick = function () { setAccent(b.dataset.accent); userMenu(); }; });
      if (T.DEMO) {
        $('mOffline').onclick = function () { T.Demo.offline = !T.Demo.offline; closeSheet(); if (!T.Demo.offline) flush(); renderBanner(); toast(T.Demo.offline ? 'Yhteys katkaistu (demo).' : 'Yhteys palautettu (demo).'); };
        $('mReset').onclick = function () { T.Demo.reset(); Queue.items = []; Queue.save(); closeSheet(); S.form.start = ''; load(); };
      }
      $('mOut').onclick = function () {
        if (Queue.items.length && !confirm('Puhelimessa on lähettämättömiä kirjauksia. Ne lähtevät, kun kirjaudut uudelleen. Kirjaudutaanko ulos?')) return;
        Auth.signOut(); Store.del('cache'); S.lists = null; S.me = null; S.entries = []; S.trips = []; closeSheet(); showSignIn();
      };
    });
  }

  function setAccent(c) {
    if (ACCENTS.indexOf(c) < 0) c = ACCENTS[0];
    document.documentElement.style.setProperty('--accent', c);
    Store.set('accent', c);
  }

  // ------------------------------------------------------------------ tapahtumat
  function bind() {
    $('saldoCard').addEventListener('click', function (e) {
      var w = e.target.closest('[data-week]');
      if (w) { S.week = L.addDays(S.week, Number(w.dataset.week)); renderSaldo(); return; }
      var d = e.target.closest('[data-day]');
      if (d) setDate(d.dataset.day);
    });
    $('date').addEventListener('change', function () { setDate($('date').value); });
    $('types').addEventListener('click', function (e) { var t = e.target.closest('[data-type]'); if (t) pickType(t.dataset.type); });
    ['start', 'end'].forEach(function (k) {
      var on = function () { S.form[k] = $(k).value; applyAutoBreak(); renderTimes(); renderResult(); };
      $(k).addEventListener('input', on);
      $(k).addEventListener('change', on);
    });
    $('breaks').addEventListener('click', function (e) {
      var t = e.target.closest('button'); if (!t) return;
      S.form.autoBrk = false;
      if (t.dataset.breakCustom) { S.form.custom = true; renderTimes(); $('breakCustom').focus(); }
      else { S.form.custom = false; S.form.brk = Number(t.dataset['break']); $('breakCustom').value = ''; renderTimes(); }
      renderResult();
    });
    $('breakCustom').addEventListener('input', function () {
      var v = $('breakCustom').value.replace(/\./g, ',').replace(/[^\d,]/g, '');
      if (v !== $('breakCustom').value) $('breakCustom').value = v;
      S.form.brk = parseBreak(v); renderResult();
    });
    $('note').addEventListener('input', function () { S.form.note = $('note').value; });
    $('save').addEventListener('click', save);
    $('dayList').addEventListener('click', function (e) {
      var t = e.target.closest('.row'); if (!t) return;
      openEdit(t.dataset.id, t.dataset.qid);
    });
    $('banner').addEventListener('click', function (e) {
      if (e.target.closest('[data-fix]')) showFailed();
      if (e.target.closest('[data-retry]')) flush();
      if (e.target.closest('[data-relogin]')) Auth.refresh().then(function () { S.needAuth = false; flush(); }, function () { showSignIn('Kirjaudu, niin odottavat kirjaukset lähtevät.'); });
    });
    $('tabShift').addEventListener('click', function () { setView('shift'); });
    $('tabTrips').addEventListener('click', function () { setView('trips'); });
    $('newTrip').addEventListener('click', function () { if (S.lists) tripForm(null); });
    $('tripCard').addEventListener('click', function (e) {
      var b = e.target.closest('[data-month]'); if (!b || b.disabled) return;
      var d = L.parse(S.tripMonth + '-01'); d.setMonth(d.getMonth() + Number(b.dataset.month));
      S.tripMonth = L.iso(d).slice(0, 7); renderTrips();
    });
    $('tripList').addEventListener('click', function (e) {
      var r = e.target.closest('.row'); if (!r) return;
      var t = trips().find(function (x) { return r.dataset.tqid ? x.qid === r.dataset.tqid : x.id === r.dataset.tid && !x.qid; });
      if (t) tripForm(t);
    });
    $('userBtn').addEventListener('click', userMenu);
    $('sheetBack').addEventListener('click', closeSheet);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('sheet').hidden) closeSheet(); });
    $('demoBtn').addEventListener('click', function () { Store.set('demoSigned', true); showApp(); load(); });
    Queue.on(function () { renderBanner(); });
    window.addEventListener('online', function () { flush(); });
    window.addEventListener('offline', renderBanner);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible' || $('app').hidden) return;
      renderHeader();
      if (Date.now() - S.loadedAt > 60000) load(); else flush();
    });
  }

  // ------------------------------------------------------------------ käynnistys
  function start() {
    setAccent(Store.get('accent', ACCENTS[0]));
    bind();
    var cache = Store.get('cache', null);
    if (cache && cache.lists) {
      S.me = cache.me; S.lists = cache.lists; S.entries = cache.entries || []; S.trips = cache.trips || []; S.loadedAt = cache.at || 0;
      defaults();
    }
    S.week = L.weekStart(S.form.date);
    setView(Store.get('view', 'shift'));
    Auth.start(function () {
      // uusi Google-tunniste (nappi tai hiljainen uusinta)
      S.needAuth = false;
      showApp(); load();
    }).then(function () {
      if (T.DEMO) {
        if (Store.get('demoSigned', false)) { showApp(); load(); } else showSignIn();
        return;
      }
      if (Auth.valid()) { showApp(); load(); return; }
      if (cache && cache.lists) {
        showApp();
        Auth.refresh().then(function () { /* onToken lataa */ }, function () { S.needAuth = true; renderBanner(); });
        return;
      }
      showSignIn();
      Auth.refresh().catch(function () { /* nappi jää näkyviin */ });
    });
    // paikallisessa esikatselussa välimuisti vain ?sw-parametrilla, jotta muutokset näkyvät heti
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || /[?&]sw\b/.test(location.search))) {
      var hadController = !!navigator.serviceWorker.controller, reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!hadController || reloading || Queue.busy) return;
        reloading = true;
        location.reload();
      });
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
        document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') reg.update().catch(function () { }); });
      }).catch(function () { /* toimii verkossa ilmankin */ });
    }
  }

  start();
})();
