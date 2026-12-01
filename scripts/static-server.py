#!/usr/bin/env python3
"""本地静态服务（冒烟测试用，不进交付仓库）。前台阻塞运行，由外部脚本后台启动并 kill。"""
import os
import sys
import mimetypes
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

mimetypes.add_type('application/manifest+json', '.webmanifest')
mimetypes.add_type('image/png', '.png')
mimetypes.add_type('text/javascript', '.js')


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


class ReusableServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    root = sys.argv[1]
    port = int(sys.argv[2])
    os.chdir(root)
    srv = ReusableServer(('127.0.0.1', port), Handler)
    print(f'ready http://127.0.0.1:{port}/', flush=True)
    srv.serve_forever()


if __name__ == '__main__':
    main()
