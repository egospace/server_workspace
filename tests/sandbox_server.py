"""Optional isolated browser fixture. Run from root with python -m tests.sandbox_server."""
from tempfile import TemporaryDirectory
from pathlib import Path
from io import BytesIO
from openpyxl import Workbook
from dashboard import archive,server,storage
from dashboard.schema import FIELDS

def run():
    with TemporaryDirectory() as target:
        base=Path(target)
        server.DATA_DIR=storage.DATA_DIR=base
        archive.DB=base/"test.db"
        server.PORT=18766
        server.ADDRESS="127.0.0.1:18766"
        server.ORIGIN="http://"+server.ADDRESS
        with archive.connect() as db:
            for index in range(1,5):
                day=f"2026-11-{index:02d}"
                book=Workbook()
                sheet=book.active
                sheet.append(FIELDS)
                for sn in range(10):
                    oid="A" if sn<3 else "B" if sn==3 and index<3 else str(sn)
                    state="超期释放" if sn==4 and index==2 else "转交付" if sn==5 and index==4 else "预占中"
                    sheet.append([str(sn),oid,"项目甲","2026-07-01",day,30*sn,"R1","G8","服务","s.x","专属云" if sn==2 and index>1 else "公有云","张","国内",index>1,state=="预占中",state,f"2026-11-{index-1:02d}" if index>1 else "",day])
                buf=BytesIO()
                book.save(buf)
                raw=buf.getvalue()
                name=f"版本{index}.xlsx"
                (base/name).write_bytes(raw)
                archive.archive(db,name,raw,storage.read_rows(raw))
        server.main()

if __name__=="__main__":
    run()
