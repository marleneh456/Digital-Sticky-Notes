"""Private LAN server for Digital Sticky Notes. Python 3.9+, standard library only."""
import argparse, hmac, json, os, secrets, socket, sqlite3, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import mimetypes

ROOT = Path(__file__).resolve().parent
DATA = ROOT / 'private-sync-data'
DATA.mkdir(exist_ok=True)
DB = DATA / 'boards.sqlite3'
KEY = DATA / 'access-code.txt'
if not KEY.exists():
    KEY.write_text(secrets.token_hex(16), encoding='ascii')
TOKEN = KEY.read_text(encoding='ascii').strip()
MAX = 128 * 1024 * 1024
LOCK = threading.Lock()
STATIC = {'index.html', 'style.css', 'script.js', 'board-export.js', 'sync.js', 'sync.css', 'icon/post-it.png'}

def db():
    con = sqlite3.connect(DB, timeout=30)
    con.execute('CREATE TABLE IF NOT EXISTS snapshots (rev INTEGER PRIMARY KEY, data TEXT NOT NULL, saved REAL NOT NULL)')
    return con

def current(con, full=False):
    row = con.execute('SELECT rev, saved' + (', data' if full else '') + ' FROM snapshots ORDER BY rev DESC LIMIT 1').fetchone()
    out = {'revision': row[0], 'savedAt': row[1]} if row else {'revision': 0, 'savedAt': None}
    if full: out['snapshot'] = json.loads(row[2]) if row else None
    return out

def valid(s):
    if not isinstance(s, dict) or s.get('version') != 1: return False
    p, w, a = s.get('pages'), s.get('wallpapers'), s.get('assets')
    if not isinstance(p, list) or not p or not all(isinstance(b,list) and all(isinstance(n,dict) for n in b) for b in p): return False
    if not isinstance(w,list) or len(w)!=len(p) or not all(isinstance(x,str) for x in w) or not isinstance(a,dict): return False
    refs = w + [n.get('source') for b in p for n in b if n.get('type')=='image']
    return all(isinstance(x,str) and (not x.startswith(('gif:', 'image:')) or (isinstance(a.get(x),str) and a[x].startswith('data:image/'))) for x in refs)

class Handler(BaseHTTPRequestHandler):
    server_version = 'StickyNotesLAN/1.0'
    def send_content_headers(self, code, mime, size):
        self.send_response(code); self.send_header('Content-Type', mime); self.send_header('Content-Length', str(size))
        self.send_header('Cache-Control','no-store'); self.send_header('X-Content-Type-Options','nosniff'); self.send_header('Referrer-Policy','no-referrer'); self.send_header('X-Frame-Options','DENY'); self.end_headers()
    def reply(self, code, obj):
        data=json.dumps(obj, ensure_ascii=True, separators=(',',':')).encode('utf-8'); self.send_content_headers(code,'application/json',len(data)); self.wfile.write(data)
    def authorized(self):
        if not hmac.compare_digest(self.headers.get('Authorization',''), 'Bearer '+TOKEN):
            self.reply(401, {'error':'Enter the access code shown on your laptop.'}); return False
        return True
    def do_GET(self):
        path=urlsplit(self.path).path
        if path=='/api/sticky-sync/info':
            return self.reply(200, {'service':'sticky-notes-lan','version':1})
        if path in ('/api/sticky-sync/status','/api/sticky-sync/snapshot'):
            if not self.authorized(): return
            with LOCK, db() as con: out=current(con, path.endswith('/snapshot'))
            return self.reply(200,out)
        name=path.lstrip('/') or 'index.html'
        if name not in STATIC: return self.reply(404, {'error':'Not found'})
        data=(ROOT/name).read_bytes(); mime=mimetypes.guess_type(name)[0] or 'application/octet-stream'
        self.send_content_headers(200,mime,len(data)); self.wfile.write(data)
    def do_POST(self):
        if urlsplit(self.path).path != '/api/sticky-sync/snapshot': return self.reply(404, {'error':'Not found'})
        if not self.authorized(): return
        if self.headers.get('Content-Type','').split(';')[0] != 'application/json': return self.reply(415, {'error':'JSON required'})
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=MAX: return self.reply(413, {'error':'Board backup exceeds the 128 MiB sync limit.'})
            self.connection.settimeout(60)
            body=json.loads(self.rfile.read(size)); base=body['baseRevision']; snap=body['snapshot']
            if type(base) is not int or not valid(snap): raise ValueError()
            serialized=json.dumps(snap, ensure_ascii=True,separators=(',',':'),allow_nan=False)
        except (ValueError, KeyError, TypeError, OSError): return self.reply(400, {'error':'Invalid or incomplete board backup.'})
        with LOCK, db() as con:
            status=current(con)
            if base != status['revision']: return self.reply(409, status)
            rev=base+1; saved=time.time()
            con.execute('INSERT INTO snapshots VALUES(?,?,?)',(rev,serialized,saved))
            con.execute('DELETE FROM snapshots WHERE rev < ?', (rev-3,))
        return self.reply(200, {'revision':rev,'savedAt':saved})
    def log_message(self, fmt, *args):
        # Polling is frequent; keep the console readable and never log access codes.
        if '/api/sticky-sync/' not in str(args[0]): super().log_message(fmt,*args)

def addresses():
    ips=set()
    try:
        with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as s:
            s.connect(('192.0.2.1',80)); ips.add(s.getsockname()[0])
    except OSError: pass
    try: ips.update(socket.gethostbyname_ex(socket.gethostname())[2])
    except OSError: pass
    return sorted(ip for ip in ips if not ip.startswith(('127.','169.254.')))

if __name__=='__main__':
    ap=argparse.ArgumentParser(); ap.add_argument('--port',type=int,default=8765); ap.add_argument('--host',default='0.0.0.0'); args=ap.parse_args()
    with db(): pass
    try: server=ThreadingHTTPServer((args.host,args.port), Handler)
    except OSError as e: sys.exit(f'Cannot start server: {e}. Close another copy or use --port 8766.')
    print('\nDigital Sticky Notes — private local sync\n',flush=True)
    print(f'Laptop: http://localhost:{args.port}/',flush=True)
    for ip in addresses(): print(f'iPhone / other devices: http://{ip}:{args.port}/',flush=True)
    print(f'Access code: {TOKEN}\nKeep this window open. Use only a trusted private Wi-Fi network.\nDo not forward this port to the internet.\nPress Ctrl+C to stop.\n',flush=True)
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally: server.server_close()
