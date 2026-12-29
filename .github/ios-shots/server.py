# Capture server for ios-shots.yml: the app's shots.js calls /shot?name=..., we
# save the booted simulator's screen. /done ends the run. Logs go to stdout.
import os, subprocess, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlparse, parse_qs
OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
GIF = bytes.fromhex('47494638396101000100800000000000ffffff21f90401000000002c00000000010001000002024401003b')
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        u = urlparse(self.path); q = parse_qs(u.query)
        if u.path == '/shot':
            name = ''.join(c for c in q.get('name', ['x'])[0] if c.isalnum() or c in '-_')
            p = os.path.join(OUT, name + '.png')
            r = subprocess.run(['xcrun', 'simctl', 'io', 'booted', 'screenshot', '--type=png', p], capture_output=True, text=True)
            print('SHOT', name, 'ok' if r.returncode == 0 else r.stderr.strip(), flush=True)
        elif u.path == '/log':
            print('APP', q.get('m', [''])[0], flush=True)
        elif u.path == '/mem':
            r = subprocess.run("ps axo rss,comm | grep -E 'WebKit.(WebContent|GPU)' | grep -i simruntime | sort -rn | head -2", shell=True, capture_output=True, text=True)
            print('MEM', q.get('m', [''])[0], ' | '.join('%d MB %s' % (int(l.split()[0]) // 1024, l.split('/')[-1]) for l in r.stdout.splitlines()), flush=True)
        elif u.path == '/done':
            print('DONE', flush=True); open(os.path.join(OUT, '.done'), 'w').close()
        self.send_response(200); self.send_header('Content-Type', 'image/gif')
        self.send_header('Access-Control-Allow-Origin', '*'); self.end_headers(); self.wfile.write(GIF)
    def log_message(self, *a): pass
HTTPServer(('127.0.0.1', 8765), H).serve_forever()
