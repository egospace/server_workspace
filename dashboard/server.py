"""Local HTTP routes and startup."""
import csv
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

from .config import ADDRESS, DATA_DIR, DEMO_BOOK, HOST, ORIGIN, PORT, WEB_DIR
from .history import SOURCE, page, parse, sample
from .presentation.page import dashboard
from .storage import read_rows, sample_csv, store_workbook, workbooks


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        self.compare(True)

    def compare(self, upload):
        url = urlsplit(self.path)
        try:
            query = {k: v[0] for k, v in parse_qs(url.query).items()}
            if url.path == "/snapshot.csv" and not upload:
                body = sample_csv()
                mime = "text/csv"
            elif url.path == "/sample.xlsx" and not upload:
                body = (DATA_DIR / DEMO_BOOK).read_bytes()
                mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            elif url.path == "/compare":
                books = workbooks()
                name = query.get("工作簿", next(iter(books), ""))
                if upload:
                    size = int(self.headers.get("Content-Length", "0"))
                    if not 0 < size <= 20_000_000:
                        raise ValueError("请上传 20 MB 以内的非空文件")
                    raw = self.rfile.read(size)
                    if self.headers.get("X-Save-Workbook") == "1":
                        if (self.headers.get("Origin") != ORIGIN or
                                self.headers.get("Host") != ADDRESS):
                            return self.send_error(403)
                        name = store_workbook(raw, query.get("文件名", ""))
                        books = workbooks()
                    else:
                        name = ""
                elif name in books:
                    raw = books[name].read_bytes()
                elif not name:
                    raw = sample_csv()
                else:
                    raise ValueError("工作簿已移除，请重新打开 /compare 选择数据源")
                rows = read_rows(raw)
                demo = name == DEMO_BOOK or (not name and not upload)
                body = dashboard(rows, query, upload, books, name, demo).encode()
                mime = "text/html"
            else:
                return self.send_error(404)
        except (ValueError, csv.Error, OSError) as error:
            body = str(error).encode()
            mime = "text/plain"
            self.send_response(400)
        else:
            self.send_response(200)
        if mime.startswith("application/"):
            self.send_header("Content-Disposition", 'attachment; filename="sample.xlsx"')
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path == "/editor.js":
            body = (WEB_DIR / "editor.js").read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if url.path in ("/compare", "/snapshot.csv", "/sample.xlsx"):
            return self.compare(False)
        download = url.path == "/sample.csv"
        if url.path not in ("/", "/sample.csv"):
            return self.send_error(404)
        try:
            if download:
                body = sample().encode("utf-8-sig")
            else:
                demo = not SOURCE.exists()
                rows = parse(sample() if demo else SOURCE.read_text(encoding="utf-8-sig"))
                query = {k: v[0] for k, v in parse_qs(url.query).items()}
                body = page(rows, query, demo).encode()
        except (ValueError, OverflowError, csv.Error, OSError) as error:
            return self.send_error(400, "Invalid CSV or filters", str(error))
        self.send_response(200)
        self.send_header("Content-Type", ("text/csv" if download else "text/html") + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


def main():
    DATA_DIR.mkdir(exist_ok=True)
    with ThreadingHTTPServer((HOST, PORT), Handler) as server:
        print(f"{ORIGIN}/compare", flush=True)
        server.serve_forever()
