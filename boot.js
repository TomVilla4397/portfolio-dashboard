// סקריפט רגיל (לא module): רץ גם כשהדף נפתח כקובץ, ומסביר למה אין נתונים.
(function () {
  // ערכת צבעים לפני הציור הראשון, כדי שלא יהבהב: dark כברירת מחדל
  try { var t = localStorage.getItem('theme'); document.documentElement.dataset.theme = t === 'light' ? 'light' : 'dark'; } catch (e) {}
  function show(html) {
    var el = document.getElementById('boot-error');
    var main = document.getElementById('main');
    if (!el) return;
    el.innerHTML = html; el.hidden = false;
    if (main) main.hidden = true;
    var nav = document.querySelector('.sheets'); if (nav) nav.hidden = true;
    var u = document.getElementById('updated'); if (u) u.textContent = 'אין חיבור לנתונים';
  }
  var HOW = '<h2>הדף נפתח ישירות כקובץ, ולכן אין נתונים חיים</h2>' +
    '<p>דפדפן Chrome חוסם בקשות מחיר מקובץ מקומי. יש שתי דרכים לפתוח את הדשבורד:</p>' +
    '<ol><li><b>תוסף Chrome (מומלץ, כולל התראות ברקע):</b> פתח את <code>chrome://extensions</code>, הפעל Developer mode, לחץ Load unpacked ובחר את התיקייה <code>portfolio-dashboard</code>. אחר כך לחץ על אייקון התוסף בסרגל.</li>' +
    '<li><b>בלי תוסף:</b> לחיצה כפולה על <code>הפעלת דשבורד.command</code> בתיקייה. הדף ייפתח בכתובת <code>http://127.0.0.1:8765</code>.</li></ol>';
  document.addEventListener('DOMContentLoaded', function () {
    if (location.protocol === 'file:') { show(HOW); return; }
    setTimeout(function () {
      if (!window.__dashReady) show('<h2>הדשבורד לא נטען</h2><p>הסקריפט הראשי לא רץ. נסה לרענן. אם זה חוזר, פתח את הדף דרך אייקון התוסף או דרך <code>הפעלת דשבורד.command</code>.</p>');
    }, 8000);
  });
})();
