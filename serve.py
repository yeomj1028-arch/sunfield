# 로컬 게임 서버 (캐시 끔: 파일을 고치면 새로고침만으로 반영)
import http.server, socketserver, os, sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8124
os.chdir(os.path.dirname(os.path.abspath(__file__)))

class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      '.js': 'text/javascript', '.glb': 'model/gltf-binary',
                      '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream'}
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
    def log_message(self, *a):
        pass

socketserver.TCPServer.allow_reuse_address = True
with socketserver.ThreadingTCPServer(('127.0.0.1', PORT), Handler) as httpd:
    print(f'Sunfield (햇살 들판): http://localhost:{PORT}/  (닫으려면 이 창을 닫으세요)')
    httpd.serve_forever()
