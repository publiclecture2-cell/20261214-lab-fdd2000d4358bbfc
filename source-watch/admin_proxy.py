"""Forward the newsroom's local admin paths to the shared Worker application."""
from http.client import HTTPConnection


def forward(handler):
    connection = HTTPConnection('127.0.0.1', 8787, timeout=30)
    keys = ('Cookie', 'Content-Type', 'X-Dongne-Admin')
    headers = {name: handler.headers[name] for name in keys if name in handler.headers}
    try:
        size = int(handler.headers.get('Content-Length', '0'))
        if not 0 <= size <= 8 * 1024 * 1024:
            return handler.send_error(413)
        body = handler.rfile.read(size) if size else None
        connection.request(handler.command, handler.path, body=body, headers=headers)
        remote = connection.getresponse()
        content = remote.read()
    except (ValueError, OSError):
        return handler.send_error(503, 'Admin editor unavailable')
    finally:
        connection.close()
    handler.send_response(remote.status)
    for name, value in remote.getheaders():
        if name.lower() not in ('content-length', 'transfer-encoding', 'connection', 'keep-alive', 'date'):
            handler.send_header(name, value)
    handler.send_header('Content-Length', str(len(content)))
    handler.end_headers()
    handler.wfile.write(content)
