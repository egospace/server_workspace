"""Read, validate and store local Excel and CSV snapshots."""
import csv
import io
import random
from datetime import date, datetime, timedelta
from tempfile import NamedTemporaryFile
from uuid import uuid4

from .config import DATA_DIR, DEMO_BOOK
from .schema import FIELDS


def sample_csv():
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(FIELDS)
    rng = random.Random(42)
    for i in range(137):
        old, new = [("预占中", "预占中"), ("", "预占中"), ("预占中", "转交付"),
                    ("预占中", "超期释放"), ("预占中", "预占中"), ("", "预占中"),
                    ("预占中", "预占中"), ("预占中", ""), ("预占中", "主动取消"),
                    ("预占中", "转交付"), ("预占中", "转交付"), ("", "预占中")][rng.randrange(12)]
        profile = rng.choices(range(8), weights=[28,21,14,10,9,8,6,4])[0]
        generation = [7,6,7,8,5,6,8,7][profile]
        writer.writerow([f"SN{i+1000}", f"YZ{100+i//2}", f"项目{i//2}", "2026-12-01",
                         "2026-12-13", 12, f"R{generation}{profile%2+4}0", f"G{generation}",
                         ["云主机", "云数据库", "容器服务", "云存储"][(profile + i%3//2)%4],
                         ["c.8x", "s.4x", "m.4x", "r.2x"][(profile + i%5%3)%4],
                         ["公有云", "专属云", "混合云", "公有云", "政务云", "金融云",
                          "行业云", "边缘云"][profile], f"申请人{i//2}",
                         "海外" if i%4==0 else "国内", "TRUE" if old else "FALSE",
                         "TRUE" if new == "预占中" else "FALSE", new, "2026-12-06", "2026-12-13"])
    return buf.getvalue().encode("utf-8-sig")


def read_rows(raw):
    if raw.startswith(b"PK"):
        try:
            from openpyxl import load_workbook
        except ImportError:
            raise ValueError("请使用项目 .venv 启动以读取 XLSX，或上传 CSV") from None
        try:
            book = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
            try:
                return normalize(book.worksheets[0].values)
            finally:
                book.close()
        except ValueError:
            raise
        except Exception as error:
            raise ValueError("无法读取工作簿，请检查首个工作表或另存为 CSV") from error
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("gb18030")
    header = text.partition("\n")[0]
    delimiter = max([",", "\t", "|"], key=header.count)
    return normalize(csv.reader(io.StringIO(text), delimiter=delimiter))


def period_date(value):
    if not value:
        return ""
    text = value.split()[0].split("T")[0].replace("/", "-").replace(".", "-")
    text = text.replace("年", "-").replace("月", "-").rstrip("日")
    try:
        if text.isdigit() and len(text) == 8:
            return datetime.strptime(text, "%Y%m%d").date().isoformat()
        if text.isdigit() and len(text) == 5:
            return (date(1899, 12, 30) + timedelta(days=int(text))).isoformat()
        return datetime.strptime(text, "%Y-%m-%d").date().isoformat()
    except ValueError:
        return ""


def normalize(lines):
    lines = iter(lines)
    header = [str(v).strip() for v in next(lines, [])]
    missing = [name for name in FIELDS if header.count(name) != 1
               and not (name in FIELDS[-2:] and name not in header)]
    if missing:
        raise ValueError("表头缺失或重复：" + "、".join(missing))
    indexes = [header.index(name) if name in header else None for name in FIELDS]
    unique = {}
    for number, line in enumerate(lines, 2):
        row = [str(line[i]).strip() if i is not None and i < len(line) and line[i] is not None else ""
               for i in indexes]
        if not any(row):
            continue
        if not all(row[:2]):
            raise ValueError(f"第 {number} 行缺少 SN 或预占 ID")
        if indexes[-1] is None:
            row[-1] = period_date(row[4])
        for i in (-2, -1):
            if row[i]:
                parsed = period_date(row[i])
                if not parsed:
                    raise ValueError(f"第 {number} 行的{FIELDS[i]}格式有误，请使用 YYYY-MM-DD")
                row[i] = parsed
        row = tuple(row)
        if unique.setdefault(row[:2], row) != row:
            raise ValueError(f"第 {number} 行同一 SN 和预占 ID 有冲突记录")
    if not unique:
        raise ValueError("未找到数据行")
    return list(unique.values())


def workbooks():
    books = [p for p in DATA_DIR.glob("*.xlsx")
             if p.is_file() and not p.is_symlink() and not p.name.startswith("~$")]
    books.sort(key=lambda p: (p.name != DEMO_BOOK, p.stat().st_mtime_ns), reverse=True)
    return {p.name: p for p in books}


def store_workbook(raw, name):
    if not raw.startswith(b"PK") or not name.lower().endswith(".xlsx"):
        raise ValueError("保存数据源需要 XLSX 工作簿")
    read_rows(raw)
    stem = "".join(c for c in name[:-5] if c.isalnum() or c in "-_ ")[:60].strip()
    path = DATA_DIR / f"{stem or '预占数据'}-{uuid4().hex[:8]}.xlsx"
    with NamedTemporaryFile(dir=DATA_DIR, delete=False) as f:
        temp = Path(f.name)
    try:
        temp.write_bytes(raw)
        temp.rename(path)
    finally:
        temp.unlink(missing_ok=True)
    return path.name
