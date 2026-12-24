#!/usr/bin/env python3
"""שרת מקומי לדשבורד, למקרה שלא משתמשים בתוסף Chrome.
מגיש את הקבצים בכתובת http://127.0.0.1:8765 ומעביר בקשות מחיר ל־Yahoo Finance.
מאזין רק למחשב הזה (127.0.0.1)."""
import http.server, urllib.request, urllib.parse, http.cookiejar, os, sys, threading, webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))
PORT = 8765
UA = 'Mozilla/5.0'  # UA מלא של Chrome נחסם (429) כשהבקשה לא באה מדפדפן אמיתי
jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
opener.addheaders = [('User-Agent', UA)]
_crumb = {'v': None}
_lock = threading.Lock()

def crumb(force=False):
    with _lock:
        if _crumb['v'] and not force:
            return _crumb['v']
        try: opener.open('https://fc.yahoo.com', timeout=10)
        except Exception: pass
        _crumb['v'] = opener.open('https://query1.finance.yahoo.com/v1/test/getcrumb', timeout=10).read().decode().strip()
        return _crumb['v']

class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.mjs': 'text/javascript'}
    def __init__(s, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def send(s, code, body, ctype='application/json'):
        s.send_response(code); s.send_header('Content-Type', ctype); s.send_header('Cache-Control', 'no-store'); s.end_headers(); s.wfile.write(body)
    def do_GET(s):
        if s.path == '/':
            s.send_response(302); s.send_header('Location', '/dashboard.html'); s.end_headers(); return
        if s.path.startswith('/yf/') or s.path.startswith('/yfq/'):
            q = s.path.startswith('/yfq/')
            path = s.path[4 if q else 3:]
            for attempt in (0, 1):
                try:
                    url = 'https://query1.finance.yahoo.com' + path
                    if q: url += ('&' if '?' in url else '?') + 'crumb=' + urllib.parse.quote(crumb(force=attempt == 1))
                    return s.send(200, opener.open(url, timeout=15).read())
                except urllib.error.HTTPError as e:
                    if q and e.code == 401 and attempt == 0: continue
                    return s.send(e.code, e.read() or b'{}')
                except Exception as e:
                    return s.send(502, str(e).encode(), 'text/plain')
        return super().do_GET()
    def end_headers(s):
        if not (s.path.startswith('/yf')):
            s.send_header('Cache-Control', 'no-store')
        super().end_headers()
    def log_message(s, *a): pass

if __name__ == '__main__':
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), H)
    url = f'http://127.0.0.1:{PORT}/dashboard.html'
    print(f'הדשבורד פועל: {url}\nסגירת החלון הזה עוצרת אותו.')
    if '--no-open' not in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.get('open -a "Google Chrome" %s').open(url) if sys.platform == 'darwin' else webbrowser.open(url)).start()
    try: srv.serve_forever()
    except KeyboardInterrupt: pass
