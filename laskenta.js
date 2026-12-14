/*
 * Työajan laskenta täsmälleen kuten työaika-Excelin _PÄIVÄT-välilehti.
 * Käytetään äpissä (window.Laskenta) ja testeissä (require). Ei riippuvuuksia.
 *
 * entry   = { date:'YYYY-MM-DD', start:'HH:MM', end:'HH:MM', break:Number|null, project:String, deleted? }
 * lists   = { projects:[{name, laji}], holidays:['YYYY-MM-DD'], settings:{ dayHours, start, startBalance, travel, onlyPast, missingNegative } }
 */
(function (root) {
  var ABSENCE_ZERO = { Loma: 1, Sairas: 1, Liukumavapaa: 1, Matka: 1 };

  function minutes(t) {
    if (!t || !/^\d{1,2}:\d{2}$/.test(t)) return null;
    var p = t.split(':');
    return Number(p[0]) * 60 + Number(p[1]);
  }

  /** Jakson tunnit kuten KIRJAUKSET!H: (lähtö − tulo) − tauko, vähintään 0. */
  function hours(e) {
    var a = minutes(e.start), b = minutes(e.end);
    if (a === null || b === null) return 0;
    return Math.max(0, (b - a) / 60 - (Number(e['break']) || 0));
  }

  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function parse(s) { var p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2], 12); }
  function addDays(s, n) { var d = parse(s); d.setDate(d.getDate() + n); return iso(d); }
  /** 1 = maanantai … 7 = sunnuntai (Excelin WEEKDAY(;2)) */
  function weekday(s) { var w = parse(s).getDay(); return w === 0 ? 7 : w; }
  function weekStart(s) { return addDays(s, 1 - weekday(s)); }
  function isoWeek(s) {
    var d = parse(s); d.setDate(d.getDate() + 4 - (d.getDay() || 7));
    var y = new Date(d.getFullYear(), 0, 1, 12);
    return Math.ceil(((d - y) / 86400000 + 1) / 7);
  }

  function lajiMap(lists) {
    var m = {};
    (lists.projects || []).forEach(function (p) { m[p.name] = p.laji || ''; });
    return m;
  }

  /** Kirjausten laji: Excel antaa tuntemattomalle projektille "?", tyhjälle lajille 0 – molemmat lasketaan työksi. */
  function lajiOf(map, project) { return Object.prototype.hasOwnProperty.call(map, project) ? map[project] : '?'; }

  function byDate(entries) {
    var out = {};
    (entries || []).forEach(function (e) {
      if (e.deleted || !e.date) return;
      (out[e.date] = out[e.date] || []).push(e);
    });
    return out;
  }

  /** Yhden päivän luvut (Excelin _PÄIVÄT-rivi). */
  function day(date, rows, lists, today, map) {
    var s = lists.settings || {};
    var paiva = Number(s.dayHours) || 7.5;
    var travel = s.travel || 'Aina';
    var holidays = lists._hol || (lists._hol = (lists.holidays || []).reduce(function (o, h) { o[typeof h === 'string' ? h : h.date] = true; return o; }, {}));
    map = map || lajiMap(lists);
    var wd = weekday(date);
    var pyha = !!holidays[date];
    var tyopaiva = wd <= 5 && !pyha;
    var G = 0, AC = 0, V = 0, U = 0, S = 0, T = 0, Q = 0, I = 0;
    (rows || []).forEach(function (e) {
      if (!(e.start || e.end || e.project)) return;
      G++;
      var h = hours(e), laji = lajiOf(map, e.project);
      if (!ABSENCE_ZERO[laji]) AC += h;
      if (laji === 'Matka') { V += h; U++; }
      if (laji === 'Loma') S++;
      if (laji === 'Sairas') T++;
      if (laji === 'Arkipyhä') Q++;
      if (laji === 'Liukumavapaa') I++;
    });
    var H = AC + ((travel === 'Aina' || (travel !== 'Ei koskaan' && !tyopaiva)) ? V : 0);
    var J = S + T + Q;
    var K = (!tyopaiva || J > 0) ? 0 : (travel === 'Aina' ? paiva : Math.max(0, paiva - V));
    var start = s.start || '2000-01-01';
    var M = date >= start &&
      (s.onlyPast === 'Ei' || date <= today || G > 0) &&
      (s.missingNegative === 'Kyllä' || G > 0 || !tyopaiva);
    var type = I > 0 ? 'Liukumavapaa' : S > 0 ? 'Loma' : T > 0 ? 'Sairas' : (U > 0 && AC === 0) ? 'Matkapäivä' :
      pyha ? 'Arkipyhä' : wd > 5 ? 'Viikonloppu' : G > 0 ? 'Työpäivä' : M ? 'Ei kirjausta' : '–';
    return {
      date: date, weekday: wd, holiday: pyha, workday: tyopaiva, count: G, hours: H, normal: K,
      counted: M, flex: M ? H - K : 0, type: type,
      missing: tyopaiva && G === 0 && date >= start && date <= today
    };
  }

  /**
   * Saldo päivän `until` lopussa (sisältää sen päivän), kuten KIRJAUKSET!J6.
   * Palauttaa myös päivät välillä from..to, jos ne annetaan.
   */
  function summary(entries, lists, today, opts) {
    opts = opts || {};
    var s = lists.settings || {};
    var map = lajiMap(lists);
    var rows = byDate(entries);
    var start = s.start || '2026-01-01';
    var until = opts.until || today;
    var saldo = Number(s.startBalance) || 0;
    var planned = saldo;
    var lastPlanned = opts.plannedUntil || until;
    var days = {};
    var keys = Object.keys(rows).sort();
    var end = keys.length && keys[keys.length - 1] > lastPlanned ? keys[keys.length - 1] : lastPlanned;
    if (opts.to && opts.to > end) end = opts.to;
    for (var d = start; d <= end; d = addDays(d, 1)) {
      var x = day(d, rows[d], lists, today, map);
      if (d <= until) saldo += x.flex;
      planned += x.flex;
      if (opts.from && d >= opts.from && d <= (opts.to || opts.from)) days[d] = x;
    }
    // ennen seurannan alkua olevat pyydetyt päivät (näytetään, ei lasketa)
    if (opts.from) for (var e = opts.from; e <= (opts.to || opts.from); e = addDays(e, 1)) if (!days[e]) days[e] = day(e, rows[e], lists, today, map);
    return { saldo: round(saldo), planned: round(planned), days: days };
  }

  function round(n) { return Math.round(n * 10000) / 10000; }

  /**
   * Kulta-aika: viikkosaldo vuorotyöhön. Viikon tavoite = päivän tunnit × arkipäivät (ma–pe),
   * paitsi arkipyhät sekä loma- ja sairauspäivät. Vapaa (Liukumavapaa) ei lyhennä tavoitetta, vaan käyttää saldoa.
   * Viikonlopun ja arkipäivän tunnit lasketaan samoin: vuorot voivat osua mille päivälle tahansa.
   */
  function week(ws, rows, lists, today, map) {
    var s = lists.settings || {};
    var paiva = Number(s.dayHours) || 7.5;
    var start = s.start || '2000-01-01';
    map = map || lajiMap(lists);
    var out = { from: ws, to: addDays(ws, 6), hours: 0, target: 0, days: {} };
    for (var i = 0; i < 7; i++) {
      var d = addDays(ws, i);
      var x = day(d, rows[d], lists, today, map);
      out.days[d] = x;
      if (d < start) continue;
      out.hours += x.hours;
      if (isTarget(x)) out.target += paiva;
    }
    out.hours = round(out.hours); out.target = round(out.target);
    out.saldo = round(out.hours - out.target);
    return out;
  }

  /** Kerryttääkö päivä tavoitetta: arkipäivä, ei arkipyhä, ei loma- tai sairauspäivä. */
  function isTarget(x) { return x.weekday <= 5 && !x.holiday && x.type !== 'Loma' && x.type !== 'Sairas'; }

  /**
   * Juokseva saldo päivän `until` loppuun: tehdyt tunnit − tavoite päivä kerrallaan.
   * Tämän päivän tavoite vähennetään vasta, kun päivälle on kirjaus, joten saldo ei notkahda aamulla.
   * Päättyneillä viikoilla tulos on sama kuin viikkosaldojen summa.
   */
  function saldoAt(rows, lists, until, today, map) {
    var s = lists.settings || {};
    var paiva = Number(s.dayHours) || 7.5;
    map = map || lajiMap(lists);
    var saldo = Number(s.startBalance) || 0;
    for (var d = s.start || until; d <= until; d = addDays(d, 1)) {
      var x = day(d, rows[d], lists, today, map);
      saldo += x.hours;
      if (isTarget(x) && (d < today || x.count > 0)) saldo -= paiva;
    }
    return round(saldo);
  }

  /** Saldo: valmiit viikot (saldo), juokseva tähän päivään (live) ja kuluvan viikon tilanne. */
  function weekly(entries, lists, today) {
    var s = lists.settings || {};
    var map = lajiMap(lists);
    var rows = byDate(entries);
    var saldo = Number(s.startBalance) || 0;
    var ws = weekStart(s.start || today);
    var cur = weekStart(today);
    for (; ws < cur; ws = addDays(ws, 7)) saldo += week(ws, rows, lists, today, map).saldo;
    return { saldo: round(saldo), live: saldoAt(rows, lists, today, today, map), current: week(cur, rows, lists, today, map) };
  }

  // ------------------------------------------------------------------ työmatkat (Verohallinnon verovapaat korvaukset)
  /** Vuosikohtaiset määrät; asetuksissa voi antaa omat (settings.rates[vuosi]). */
  var RATES = {
    2026: { km: 0.55, full: 54, part: 25, meal: 13.50 },
    2027: { km: 0.58, full: 55, part: 25, meal: 13.75 }
  };
  /** Vuoden verovapaat määrät; asetusten omat määrät (esim. työehtosopimuksen pienemmät) korvaavat ne. */
  function rates(lists, date) {
    var y = String(date || '').slice(0, 4);
    var years = Object.keys(RATES).sort();
    var r = RATES[y] || RATES[y < years[0] ? years[0] : years[years.length - 1]];
    var s = (lists && lists.settings) || {};
    var own = function (v, d) { var n = Number(String(v === undefined || v === null ? '' : v).replace(',', '.')); return v !== '' && v !== undefined && v !== null && isFinite(n) && n > 0 ? n : d; };
    return { km: own(s.kmRate, r.km), full: own(s.fullRate, r.full), part: own(s.partRate, r.part), meal: r.meal, own: !!(own(s.kmRate, 0) || own(s.fullRate, 0) || own(s.partRate, 0)) };
  }
  function cents(n) { return Math.round(n * 100) / 100; }
  function daysBetween(a, b) { return Math.round((parse(b) - parse(a)) / 86400000); }

  /** Matkan kesto tunteina lähdöstä paluuseen. */
  function tripHours(t) {
    var a = minutes(t.depTime), b = minutes(t.retTime);
    if (a === null || b === null || !t.date) return 0;
    return (daysBetween(t.date, t.retDate || t.date) * 1440 + b - a) / 60;
  }

  /**
   * Kotimaan päiväraha: yli 6 h osapäiväraha, yli 10 h kokopäiväraha. Yli vuorokauden matkalla jokaisesta
   * täydestä vuorokaudesta kokopäiväraha ja viimeisestä osasta vähintään 2 h osapäiväraha, yli 6 h kokopäiväraha.
   * Lähde: Verohallinnon päätös VH/5639/00.01.00/2026 (2027), 9 §, 11 §, 12 §.
   * Ilmaiset ateriat (yhden päivän osalta): kokopäiväraha puolittuu kahdesta, osapäiväraha yhdestä.
   * Ei päivärahaa, jos kohde on alle 15 km kodista tai varsinaisesta työpaikasta (t.near).
   */
  function perDiem(t, lists) {
    var r = rates(lists, t.date), h = tripHours(t);
    var out = { hours: h, full: 0, part: 0, amount: 0, label: 'Ei päivärahaa', reduced: false };
    if (t.near || h <= 6) { if (t.near) out.label = 'Ei päivärahaa (alle 15 km)'; return out; }
    if (h > 24) {
      out.full = Math.floor(h / 24);
      var rem = h - out.full * 24;
      if (rem > 6) out.full++; else if (rem >= 2) out.part++; // päätös 12 §: vähintään 2 h / yli 6 h
    } else if (h > 10) out.full = 1; else out.part = 1;
    var amount = out.full * r.full + out.part * r.part;
    var meals = Number(t.meals) || 0;
    if (out.full && meals >= 2) { amount -= r.full / 2; out.reduced = true; }
    else if (!out.full && out.part && meals >= 1) { amount -= r.part / 2; out.reduced = true; }
    out.amount = cents(amount);
    var parts = [];
    if (out.full) parts.push((out.full > 1 ? out.full + ' × ' : '') + 'kokopäiväraha');
    if (out.part) parts.push('osapäiväraha');
    out.label = parts.join(' + ').replace(/^./, function (c) { return c.toUpperCase(); }) + (out.reduced ? ' (ateria, −50 %)' : '');
    return out;
  }

  /** Matkan korvaukset yhteensä. */
  function trip(t, lists) {
    var r = rates(lists, t.date);
    var km = Math.max(0, Number(t.km) || 0);
    var kmEur = cents(km * r.km);
    var costs = cents((t.costs || []).reduce(function (s, c) { return s + (Number(c.amount) || 0); }, 0));
    var pd = perDiem(t, lists);
    return { rates: r, km: km, kmEur: kmEur, costs: costs, perDiem: pd, total: cents(kmEur + costs + pd.amount) };
  }

  var api = {
    week: week, weekly: weekly, saldoAt: saldoAt, rates: rates, tripHours: tripHours, perDiem: perDiem, trip: trip,
    hours: hours, minutes: minutes, day: day, summary: summary, byDate: byDate,
    iso: iso, parse: parse, addDays: addDays, weekday: weekday, weekStart: weekStart, isoWeek: isoWeek, lajiOf: lajiOf, lajiMap: lajiMap
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Laskenta = api;
})(this);
