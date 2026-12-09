/* Viivaikonit (24 × 24). */
(function () {
  function circle(x, y, r) { return 'M' + (x - r) + ' ' + y + 'a' + r + ' ' + r + ' 0 1 0 ' + 2 * r + ' 0a' + r + ' ' + r + ' 0 1 0 ' + -2 * r + ' 0'; }
  var P = {
    ship: 'M3 16l2 4h14l2-4H3zM6 16V10h12v6M9 10V6h6v4M12 6V3',
    briefcase: 'M3 8h18v12H3zM8 8V5h8v3M3 13h18M11 13v2h2v-2',
    home: 'M3 11l9-8 9 8v10H3V11zM9 21v-6h6v6',
    book: 'M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z',
    tool: 'M14.5 6.5a4 4 0 0 1 5 5L10 21H6v-4l9.5-9.5zM13 8l3 3',
    plane: 'M10.5 13.5L3 16v-2l7.5-5V4.5a1.5 1.5 0 0 1 3 0V9l7.5 5v2l-7.5-2.5V18l2.5 2v1.5L12 20.5l-4 1V20l2.5-2z',
    sun: circle(12, 12, 4) + 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
    heart: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z',
    baby: circle(12, 7, 4) + 'M5 21c0-4 3-7 7-7s7 3 7 7M11 6.5h.01M13 6.5h.01',
    hourglass: 'M6 3h12M6 21h12M7 3c0 5 10 6 10 9s-10 4-10 9M17 3c0 5-10 6-10 9s10 4 10 9',
    star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9L12 3z',
    users: circle(9, 8, 3.5) + 'M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 0 1 0 7M18 14c2.2.5 3.5 2.6 3.5 6',
    dots: 'M6 12h.01M12 12h.01M18 12h.01',
    plus: 'M12 5v14M5 12h14',
    clock: circle(12, 12, 9) + 'M12 7v5l3 2',
    chevL: 'M15 6l-6 6 6 6',
    chevR: 'M9 6l6 6-6 6',
    chart: 'M4 20V10M10 20V4M16 20v-7M2 20h20',
    cloudOff: 'M3 3l18 18M8 8a5 5 0 0 0-1 9.9h10M17.5 17.5A4 4 0 0 0 16 10a6 6 0 0 0-6.6-3.8',
    alert: 'M12 3l10 18H2L12 3zM12 10v4M12 17h.01',
    logout: 'M15 4h4v16h-4M10 17l5-5-5-5M15 12H3',
    refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
    trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
    check: 'M5 12l5 5L19 7',
    car: 'M5 17h14v-5l-2-5H7l-2 5zM5 12h14M7.5 17v2M16.5 17v2M7.5 14.5h.01M16.5 14.5h.01',
    x: 'M6 6l12 12M18 6L6 18'
  };
  window.Icon = function (name, extraClass) {
    var d = P[name] || P.dots;
    var heavy = name === 'dots' ? ' style="stroke-width:3.2"' : '';
    return '<svg viewBox="0 0 24 24" aria-hidden="true"' + heavy + (extraClass ? ' class="' + extraClass + '"' : '') + '><path d="' + d + '"/></svg>';
  };
  window.Icon.names = Object.keys(P);
})();
