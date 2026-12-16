from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import watch as w
import articles
import admin_proxy
import card_news
import planning
import re
from draft_worker import list_drafts
import threading,json

class Handler(BaseHTTPRequestHandler):
    def reply(self,body,kind='application/json',code=200):
        self.send_response(code)
        self.send_header('Content-Type',kind+'; charset=utf-8')
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if re.match(r"^/admin(?:$|[-/?])", self.path):
            return admin_proxy.forward(self)
        if self.path.startswith("/card-news/"):
            return card_news.get(self)
        install_assets = {
            '/install.html': 'text/html',
            '/images/install-qr.png': 'image/png',
            '/manifest.json': 'application/manifest+json',
            '/icons/dongne-180.png': 'image/png',
            '/icons/dongne-192.png': 'image/png',
            '/icons/dongne-512.png': 'image/png',
        }
        if self.path in install_assets:
            asset = w.ROOT.parent / 'newsroom-public' / self.path.lstrip('/')
            if asset.is_file():
                return self.reply(asset.read_bytes(), install_assets[self.path])
            return self.send_error(404)
        if self.path=='/':
            return self.reply((w.ROOT/'index.html').read_bytes(),'text/html')
        if self.path=='/status':
            with w.lock:
                data=w.state()
                rows=[dict(name=n,link=u,**{k:v for k,v in data.get(str(i),{}).items() if k!='seen'}) for i,(n,u) in enumerate(w.sources)]
                payload=dict(rows=rows,records=w.records()[::-1],busy=w.busy,next=w.upcoming(w.now()).isoformat(),now=w.now().isoformat())
            for entry in payload['records'] + [item for row in rows for item in row.get('items', [])]:
                entry['key'] = articles.key_for(entry['url'])
            payload['articles'] = articles.status()
            payload['drafts'] = list_drafts()
            payload['planning'] = planning.read_status()
            return self.reply(json.dumps(payload).encode())
        image = re.fullmatch(r'/planning/([a-f0-9]{64})/(chart[.]png|hero[.]jpg)', self.path)
        if image:
            file = planning.FOLDER / image[1] / image[2]
            if file.is_file():
                return self.reply(file.read_bytes(), 'image/png' if image[2]=='chart.png' else 'image/jpeg')
        if self.path=='/new-items.jsonl':
            with w.lock: return self.reply((w.ROOT/'new-items.jsonl').read_bytes(),'application/x-ndjson')
        self.send_error(404)

    def do_POST(self):
        if re.match(r"^/admin(?:$|[-/?])", self.path):
            return admin_proxy.forward(self)
        if self.headers.get('X-Newsroom')!='1': return self.send_error(403)
        if self.path.startswith('/card-news/'):
            return card_news.post(self)
        if self.path == '/check':
            return self.reply(json.dumps(w.start()).encode())
        if self.path.startswith('/plan/') and planning.start(self.path.rsplit('/', 1)[-1]):
            return self.reply(b'true', code=202)
        if self.path.startswith('/article/') and articles.start(self.path.rsplit('/', 1)[-1]):
            return self.reply(b'true', code=202)
        self.send_error(404)

    def do_PUT(self):
        if re.match(r"^/admin(?:$|[-/?])", self.path):
            return admin_proxy.forward(self)
        return self.send_error(404)

    def do_DELETE(self):
        if re.match(r"^/admin(?:$|[-/?])", self.path):
            return admin_proxy.forward(self)
        return self.send_error(404)

if __name__=='__main__':
    httpd=ThreadingHTTPServer(('0.0.0.0',8080),Handler)
    (w.ROOT/'new-items.jsonl').touch()
    if len(w.state())<len(w.sources): w.start()
    threading.Thread(target=w.schedule,daemon=True).start()
    httpd.serve_forever()
