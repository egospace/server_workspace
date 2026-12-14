"""Local immutable versions and operational records. No writes to source workbooks."""
import hashlib
import json
import sqlite3
import zlib
from contextlib import contextmanager
from datetime import datetime, timezone, timedelta
from .config import DATA_DIR
from .analytics import exists, classify
from .schema import EXITS
from .operations import days

DB = DATA_DIR / "operations.sqlite3"
DEFAULTS = {"thresholds":[30,60,90],"aliases":{},"states":{}}
SCHEMA = """
CREATE TABLE IF NOT EXISTS versions (
 id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT, name TEXT, digest TEXT UNIQUE, loaded TEXT,
 data BLOB, raw BLOB, amount INTEGER, checks TEXT, duplicates TEXT);
CREATE TABLE IF NOT EXISTS config (name TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS changes (id INTEGER PRIMARY KEY, stamp TEXT, label TEXT, payload TEXT);
CREATE TABLE IF NOT EXISTS follow (sn TEXT, oid TEXT, opened TEXT, modified TEXT, payload TEXT,
 PRIMARY KEY(sn,oid));
CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, sn TEXT, oid TEXT, stamp TEXT, payload TEXT);
CREATE TABLE IF NOT EXISTS users (name TEXT PRIMARY KEY, role TEXT, salt BLOB, digest BLOB);
CREATE TABLE IF NOT EXISTS imports (id INTEGER PRIMARY KEY, stamp TEXT, name TEXT, version INTEGER, message TEXT);
CREATE TABLE IF NOT EXISTS trash (digest TEXT PRIMARY KEY, deleted TEXT, by_user TEXT, purged INTEGER);
CREATE TABLE IF NOT EXISTS fingerprints (digest TEXT PRIMARY KEY, fingerprint TEXT);
"""


def now():
    return datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds")


def encode(data):
    return json.dumps(data,ensure_ascii=False,separators=(",",":"))


@contextmanager
def connect():
    DB.parent.mkdir(exist_ok=True,parents=True)
    db=sqlite3.connect(DB,timeout=15)
    db.row_factory=sqlite3.Row
    try:
        db.executescript(SCHEMA)
        with db:
            yield db
    finally:
        db.close()


def setting(db,key,default=None):
    r=db.execute("SELECT value FROM config WHERE name=?",(key,)).fetchone()
    return json.loads(r[0]) if r else default


def put(db,key,value):
    db.execute("INSERT OR REPLACE INTO config VALUES (?,?)",(key,encode(value)))


def archive(db,name,raw,rows,duplicates=()):
    packed=encode(rows).encode()
    digest=hashlib.sha256(raw+b'\0'+packed).hexdigest()
    db.execute("INSERT OR IGNORE INTO fingerprints VALUES(?,?)",(digest,hashlib.sha256(raw).hexdigest()))
    if db.execute("SELECT 1 FROM trash WHERE digest=?",(digest,)).fetchone():
        raise ValueError("该版本已移除。请从工作台恢复，或修正文件内容后导入")
    found=db.execute("SELECT id FROM versions WHERE digest=?",(digest,)).fetchone()
    if found:
        return found[0]
    day=max(r[17] for r in rows)
    counts={k:len(v) for k,v in classify(rows,0).items()}
    counts["重复组合"]=len(duplicates)
    counts["缺失日期"]=sum(not r[17] for r in rows)
    counts["缺失规格"]=sum(not all(r[7:10]) for r in rows)
    for key,unit in enumerate(("台","单")):
        old,new,added,_,delivered,expired,*_=map(len,classify(rows,key).values())
        aged=len({r[key] for r in rows if exists(r[14]) and (days(r[5]) or 0)>30})
        counts[unit]=[new,added,delivered,expired,aged,f"{delivered/old:.1%}" if old else "—"]
    cursor=db.execute("""INSERT OR IGNORE INTO versions
        (day,name,digest,loaded,data,raw,amount,checks,duplicates) VALUES(?,?,?,?,?,?,?,?,?)""",
        (day,name,digest,now(),zlib.compress(packed),raw,len(rows),encode(counts),encode(list(duplicates))))
    vid=db.execute("SELECT id FROM versions WHERE digest=?",(digest,)).fetchone()[0]
    if cursor.rowcount:
        db.execute("INSERT INTO imports(stamp,name,version,message) VALUES(?,?,?,?)",(now(),name,vid,"归档成功"))
    return vid


def available_files(db,books):
    hidden={r[0] for r in db.execute("SELECT fingerprint FROM fingerprints JOIN trash USING(digest)")}
    if not hidden:
        return books
    return {name:path for name,path in books.items() if hashlib.sha256(path.read_bytes()).hexdigest() not in hidden}


def versions(db):
    return [dict(r) for r in db.execute("SELECT id,day,name,loaded,amount,checks FROM versions WHERE digest NOT IN (SELECT digest FROM trash) ORDER BY day DESC,id DESC")]


def history_summary(db,unit):
    entries={}
    for item in versions(db):
        metrics=json.loads(item["checks"]).get(unit)
        if item["day"] and metrics:
            entries.setdefault(item["day"],metrics)
    return sorted(entries.items())


def recycle(db,vid,action,user):
    db.execute("BEGIN IMMEDIATE")
    row=db.execute("SELECT name,digest FROM versions WHERE id=?",(vid,)).fetchone()
    if not row:
        raise ValueError("版本不存在")
    label={"remove":"移入回收站","restore":"恢复","purge":"永久删除"}[action]
    deleted=db.execute("SELECT 1 FROM trash WHERE digest=?",(row["digest"],)).fetchone()
    if action=="remove" and not deleted:
        db.execute("INSERT INTO trash VALUES(?,?,?,0)",(row["digest"],now(),user))
    elif action=="restore" and deleted:
        db.execute("DELETE FROM trash WHERE digest=?",(row["digest"],))
    elif action=="purge" and deleted:
        db.execute("UPDATE trash SET purged=1 WHERE digest=?",(row["digest"],))
        db.execute("DELETE FROM versions WHERE id=?",(vid,))
    else:
        raise ValueError("版本状态已改变，请刷新")
    db.execute("INSERT INTO imports(stamp,name,version,message) VALUES(?,?,?,?)",(now(),row["name"],vid,user+" · "+label))
    return versions(db)


def load(db,vid):
    item=db.execute("SELECT day,data,duplicates FROM versions WHERE id=? AND digest NOT IN (SELECT digest FROM trash)",(int(vid),)).fetchone()
    if not item:
        raise ValueError("历史版本不存在")
    return item[0],[tuple(r) for r in json.loads(zlib.decompress(item[1]))],set(map(tuple,json.loads(item[2])))


def timeline(db,start="",end=""):
    for vid,day in db.execute("SELECT max(id),day FROM versions WHERE digest NOT IN (SELECT digest FROM trash) AND day<>'' AND day BETWEEN ? AND ? GROUP BY day ORDER BY day",(start,end or "9999-12-31")):
        yield day,load(db,vid)[1]


def compare(db,left,right):
    a,old,_=load(db,left)
    b,new,_=load(db,right)
    if not a or not b or a>=b:
        raise ValueError("请选择日期明确、上期早于本期的两个版本")
    prior={r[:2]:r for r in old if exists(r[14]) is True}
    current={r[:2]:r for r in new}
    result=[]
    for k in dict.fromkeys([*prior,*current]):
        r=current.get(k)
        if k not in prior and exists(r[14]) is False:
            continue
        base=r or prior[k]
        flag=r[14] if r else "FALSE"
        state=r[15] if r else "去向待核实"
        was=k in prior
        if was and exists(flag) is True and prior[k][6:13]!=base[6:13]:
            # Preserve both dimension paths for drill-down. Globally the ID is retained.
            result.append((*prior[k][:13],"TRUE","FALSE","维度迁出",a,b))
            was=False
        if was and exists(flag) is False:
            base=prior[k]
        result.append((*base[:13],"TRUE" if was else "FALSE",flag,state,a,b))
    if not result:
        raise ValueError("所选两期均无预占记录")
    return result


def observe(rows):
    result={}
    for r in rows:
        if exists(r[14]) is True:
            result[r[:2]]="仍在预占"
        elif exists(r[14]) is False and exists(r[13]) is True:
            result[r[:2]]=next((n for n,values in EXITS.items() if r[15] in values),"待核实")
    return result


def track(db,keys,patch,day,clouds=None,user="本机"):
    if not keys or not patch or not isinstance(patch,dict):
        raise ValueError("请选择资源并填写跟进信息")
    if set(patch)-set("负责人 状态 预占原因 未交付原因 预计交付 预计释放 反馈 实际结果".split()):
        raise ValueError("跟进字段错误")
    if not all(isinstance(v,str) and len(v)<=4000 for v in patch.values()):
        raise ValueError("请缩短输入内容")
    stamp=now()
    db.execute("BEGIN IMMEDIATE")
    for sn,oid in keys:
        if not sn or not oid:
            raise ValueError("缺少资源编号")
        previous=db.execute("SELECT payload FROM follow WHERE sn=? AND oid=?",(sn,oid)).fetchone()
        if previous and clouds:
            raise ValueError("该项目已经建单，请刷新后重试")
        data=json.loads(previous[0]) if previous else {"状态":"待跟进","cloud":(clouds or {}).get((sn,oid),"")}
        data.update(patch)
        db.execute("""INSERT INTO follow VALUES (?,?,?,?,?) ON CONFLICT(sn,oid)
            DO UPDATE SET modified=excluded.modified,payload=excluded.payload""",(sn,oid,day,stamp,encode(data)))
        db.execute("INSERT INTO notes(sn,oid,stamp,payload) VALUES (?,?,?,?)",(sn,oid,stamp,encode({"操作人":user,**patch})))


def follow_list(db):
    items=[dict(row) for row in db.execute("SELECT * FROM follow ORDER BY modified DESC")]
    if not items:
        return []
    by_key={(r["sn"],r["oid"]):r for r in items}
    for item in items:
        item.update(json.loads(item.pop("payload")))
        item.update(notes=[],observed="暂无后续记录",date="")
    for note in db.execute("SELECT * FROM notes ORDER BY id DESC"):
        by_key[note["sn"],note["oid"]]["notes"].append([note["stamp"],json.loads(note["payload"])])
    for day,rows in timeline(db,min(r["opened"] for r in items)):
        for key,state in observe(rows).items():
            r=by_key.get(key)
            if r and day>r["opened"]:
                r.update(observed=state,date=day)
    return items
