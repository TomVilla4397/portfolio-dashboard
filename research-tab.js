// לשונית "מחקר Net-Net": מעבר בין התיק לעמוד המחקר. לא נוגעת בנתוני התיק.
// עמוד המחקר נטען ב-iframe רק בפתיחה הראשונה ומכיל נתוני שוק ציבוריים בלבד.
(function () {
  var SRC = 'research/net-net/dashboard/index.html?embed=1';
  document.addEventListener('DOMContentLoaded', function () {
    var tabs = [document.getElementById('tab-portfolio'), document.getElementById('tab-research')];
    var panel = document.getElementById('research-panel'), frame = document.getElementById('research-frame');
    if (!tabs[0] || !tabs[1] || !panel || !frame) return;
    function show(research, focus) {
      document.body.dataset.tab = research ? 'research' : 'portfolio';
      tabs.forEach(function (t, i) {
        var on = (i === 1) === research;
        t.setAttribute('aria-selected', on ? 'true' : 'false'); t.tabIndex = on ? 0 : -1;
        if (on && focus) t.focus();
      });
      panel.hidden = !research;
      if (research && !frame.getAttribute('src')) frame.setAttribute('src', SRC);
      var h = research ? '#research' : '';
      if (location.hash !== h) history.replaceState(null, '', h || location.pathname + location.search);
    }
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { show(i === 1); });
      t.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') { e.preventDefault(); show(i === 0, true); }
      });
    });
    window.addEventListener('message', function (e) {
      if (e.source !== frame.contentWindow || !e.data || e.data.type !== 'netnet-height') return;
      var h = Math.max(400, Math.min(Number(e.data.h) || 0, 20000));
      frame.style.height = h + 'px';
    });
    window.addEventListener('hashchange', function () { show(location.hash === '#research'); });
    show(location.hash === '#research');
  });
})();
