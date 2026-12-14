"""Local HTTP routes and startup."""
import csv
import hashlib
import json
import sqlite3
from . import archive as ar, workspace
from .drilldown import export_excel, pivot_data
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

from .config import ADDRESS, DATA_DIR, DEMO_BOOK, HOST, ORIGIN, PORT, WEB_DIR
from .history import SOURCE, page, parse, sample
from .presentation.page import dashboard
from .storage import InvalidRows, read_rows, sample_csv, store_workbook, workbooks
from .schema import FIELDS, DIMS
from .analytics import split_public, exists


class Handler(BaseHTTPRequestHandler):
    def reply(self,body,mime="application/json",status=200,cookie=None):
        if not isinstance(body,bytes):
            body=ar.encode(body).encode()
        self.send_response(status)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(len(body)))
        self.send_header("Cache-Control","no-store")
        if cookie is not None:
            self.send_header("Set-Cookie","workspace="+cookie+"; HttpOnly; SameSite=Strict; Path=/")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        path = urlsplit(self.path).path
        if self.headers.get("Host")!=ADDRESS or self.headers.get("Origin") not in (None,ORIGIN):
            return self.send_error(403)
        with ar.connect() as db:
            self.identity=workspace.session(self,db)
        if path=="/desk":
            if self.headers.get("Origin")!=ORIGIN:
                return self.send_error(403)
            try:
                size=int(self.headers.get("Content-Length","0"))
                if not 0<size<=100_000_000:
                    return self.send_error(413)
                data=json.loads(self.rfile.read(size))
                with ar.connect() as db:
                    if data["action"]=="login":
                        return self.reply(True,cookie=workspace.signin(db,data))
                    if data["action"]=="logout":
                        from http.cookies import SimpleCookie
                        token=SimpleCookie(self.headers.get("Cookie","")).get("workspace")
                        if token:
                            workspace.sessions.pop(token.value,None)
                        return self.reply(True,cookie="")
                    result=workspace.run(db,self.identity,data)
                return self.reply(result,"application/octet-stream" if isinstance(result,bytes) else "application/json")
            except PermissionError:
                return self.reply({"error":"请重新登录或联系管理员授权"},status=403)
            except (KeyError,ValueError,TypeError,AttributeError,sqlite3.Error) as exc:
                return self.reply({"error":str(exc)},status=400)
        if not self.identity[1]:
            return self.send_error(403)
        if path in ("/export.xlsx", "/pivot.json"):
            if self.headers.get("Origin") != ORIGIN or self.headers.get("Host") != ADDRESS:
                return self.send_error(403)
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 100_000_000:
                    return self.send_error(413)
                payload = json.loads(self.rfile.read(size))
                if path == "/pivot.json":
                    body = json.dumps(pivot_data(payload), ensure_ascii=False).encode()
                else:
                    body = export_excel(payload)
            except (ValueError, TypeError, KeyError, AttributeError):
                return self.send_error(400)
            self.send_response(200)
            if path == "/pivot.json":
                self.send_header("Content-Type", "application/json; charset=utf-8")
            else:
                self.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
                self.send_header("Content-Disposition", 'attachment; filename="details.xlsx"')
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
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
                with ar.connect() as db:
                    rules=ar.setting(db,"rules",ar.DEFAULTS)
                    books=ar.available_files(db,books)
                name = query.get("工作簿", next(iter(books), ""))
                duplicates = set()
                vid=None
                rows=None
                context={"thresholds":rules["thresholds"],"role":self.identity[1],"user":self.identity[0]}
                with ar.connect() as db:
                    context["auth"]=bool(db.execute("SELECT 1 FROM users LIMIT 1").fetchone())
                    today=ar.now()[:10]
                    context["overdue"]=sum(t.get("状态")!="已完成" and t["observed"] not in ("转交付","超期释放")
                        and any(t.get(field,"") and t[field]<today for field in ("预计交付","预计释放"))
                        for t in ar.follow_list(db))
                if upload:
                    size = int(self.headers.get("Content-Length", "0"))
                    if not 0 < size <= 20_000_000:
                        raise ValueError("请上传 20 MB 以内的非空文件")
                    raw = self.rfile.read(size)
                    if self.headers.get("X-Save-Workbook") == "1":
                        if (self.headers.get("Origin") != ORIGIN or
                                self.headers.get("Host") != ADDRESS):
                            return self.send_error(403)
                        if self.identity[1]=="只读":
                            return self.send_error(403)
                        with ar.connect() as db:
                            fingerprint=hashlib.sha256(raw).hexdigest()
                            deleted=db.execute("SELECT purged,digest FROM fingerprints JOIN trash USING(digest) WHERE fingerprint=?",(fingerprint,)).fetchone()
                            if deleted and not deleted["purged"]:
                                raise ValueError("同一文件在回收站，请先恢复或修正文件")
                            if deleted:
                                db.execute("DELETE FROM trash WHERE digest=?",(deleted["digest"],))
                            name = store_workbook(raw, query.get("文件名", ""),rules)
                            books = ar.available_files(db,workbooks())
                    else:
                        name = ""
                elif name.startswith("@"):
                    versions=name[1:].split(":")
                    with ar.connect() as db:
                        if len(versions)==1:
                            vid=int(versions[0])
                            _,rows,duplicates=ar.load(db,vid)
                        else:
                            rows=ar.compare(db,*versions[:2])
                            context["pair"]=versions
                            context["priorRows"]=[split_public(r) for r in ar.load(db,versions[0])[1] if exists(r[14]) is True]
                    books={name:None,**books}
                elif name in books:
                    raw = books[name].read_bytes()
                elif not name:
                    raw = sample_csv()
                else:
                    raise ValueError("工作簿已移除，请重新打开 /compare 选择数据源")
                demo = name == DEMO_BOOK or (not name and not upload)
                if rows is None:
                    rows = read_rows(raw, duplicates, rules if not demo else None)
                    if name and not demo:
                        with ar.connect() as db:
                            vid=ar.archive(db,name,raw,rows,duplicates)
                context.update(version=vid,source=name or "临时分析")
                if vid or context.get("pair"):
                    with ar.connect() as db:
                        context["history"]=ar.history_summary(db,query.get("单位","台")) if all(
                            query.get(k,"全部")=="全部" for k in [*DIMS,"专项"]) else []
                        context["loaded"]=db.execute("SELECT loaded FROM versions WHERE id=?",(vid or context["pair"][1],)).fetchone()[0]
                body = dashboard(rows, query, upload, books, name, demo, duplicates,context).encode()
                mime = "text/html"
            else:
                return self.send_error(404)
        except (ValueError, csv.Error, OSError) as error:
            if upload and self.headers.get("X-Save-Workbook")=="1":
                with ar.connect() as db:
                    db.execute("INSERT INTO imports(stamp,name,message) VALUES (?,?,?)",
                               (ar.now(),query.get("文件名",""),str(error)))
            body = str(error).encode()
            mime = "text/plain"
            if isinstance(error, InvalidRows) and self.headers.get("X-Check-Rows")=="1":
                mime = "application/json"
                body = json.dumps({"message":str(error),"fields":["源表行号","原因",*FIELDS],
                                   "rows":error.issues},ensure_ascii=False).encode()
            self.send_response(400)
        else:
            self.send_response(200)
        if mime.startswith("application/vnd"):
            self.send_header("Content-Disposition", 'attachment; filename="sample.xlsx"')
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urlsplit(self.path)
        if self.headers.get("Host")!=ADDRESS:
            return self.send_error(403)
        with ar.connect() as db:
            self.identity=workspace.session(self,db)
        if not self.identity[1]:
            return self.reply((WEB_DIR/"login.html").read_bytes(),"text/html; charset=utf-8",401)
        if url.path in ("/editor.js", "/drilldown.js", "/operations.js", "/detail-tools.js","/desk.js","/studio.js","/insights.js","/desk.css","/navigation.js"):
            body = (WEB_DIR / url.path[1:]).read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", ("text/css" if url.path.endswith(".css") else "text/javascript")+"; charset=utf-8")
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
