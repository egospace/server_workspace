"""Requests for the local operations workspace."""
import hashlib
import hmac
import json
import secrets
import time
from http.cookies import SimpleCookie
from . import archive as ar
from .schema import FIELDS, EXITS
from .analytics import split_public, exists

sessions={}
ROLES=("只读","编辑","管理员")


def session(handler,db):
    if not db.execute("SELECT 1 FROM users LIMIT 1").fetchone():
        return "本机","管理员"
    cookie=SimpleCookie(handler.headers.get("Cookie",""))
    token=cookie["workspace"].value if "workspace" in cookie else ""
    name,expires=sessions.get(token,("",0))
    if expires>time.time():
        record=db.execute("SELECT role FROM users WHERE name=?",(name,)).fetchone()
        if record:
            return name,record[0]
    return "",""


def digest(password,salt):
    return hashlib.pbkdf2_hmac("sha256",password.encode(),salt,600000)


def signin(db,request):
    name=request["name"]
    r=db.execute("SELECT * FROM users WHERE name=?",(name,)).fetchone()
    if not r or not hmac.compare_digest(r["digest"],digest(request["password"],r["salt"])):
        raise ValueError("账号或密码不正确")
    token=secrets.token_urlsafe(32)
    sessions[token]=(name,time.time()+28800)
    return token


def save_user(db,data):
    name=data["name"].strip()
    role=data["role"]
    if not name or role not in ROLES or len(data["password"])<10:
        raise ValueError("请输入账号、有效角色和至少 10 位的密码")
    db.execute("BEGIN IMMEDIATE")
    if role!="管理员" and not db.execute("SELECT 1 FROM users WHERE role='管理员' AND name<>?",(name,)).fetchone():
        raise ValueError("需保留至少一个管理员，请先建立管理员账号")
    salt=secrets.token_bytes(16)
    db.execute("INSERT OR REPLACE INTO users VALUES(?,?,?,?)",(name,role,salt,digest(data["password"],salt)))
    for token,(user,_) in list(sessions.items()):
        if user==name:
            sessions.pop(token,None)


def catalog(db,identity):
    name,role=identity
    result=dict(user=name,role=role,versions=ar.versions(db),rules=ar.setting(db,"rules",ar.DEFAULTS),
                imports=[list(r) for r in db.execute("SELECT stamp,name,version,message FROM imports ORDER BY id DESC LIMIT 300")],
                layouts=[list(r) for r in db.execute("SELECT id,stamp,label FROM changes ORDER BY id DESC")],
                enabled=bool(db.execute("SELECT 1 FROM users LIMIT 1").fetchone()))
    if role=="管理员":
        result["users"]=[list(r) for r in db.execute("SELECT name,role FROM users")]
        result["trash"]=[dict(r) for r in db.execute("SELECT id,day,name,amount,deleted,by_user FROM versions JOIN trash USING(digest) ORDER BY deleted DESC")]
    return result


def history(db,data):
    periods=[]
    for day,rows in ar.timeline(db,data.get("start",""),data.get("end","")):
        periods.append([day,[split_public(r) for r in rows]])
    return periods


def run(db,identity,data):
    action=data["action"]
    name,role=identity
    if not role:
        raise PermissionError
    if action=="catalog":
        return catalog(db,identity)
    if action=="presentation":
        from .slides import presentation
        return presentation(data)
    if action=="history":
        return history(db,data)
    if action=="follow":
        return ar.follow_list(db)
    if action=="layout":
        row=db.execute("SELECT payload FROM changes WHERE id=?",(data["id"],)).fetchone()
        if not row:
            raise ValueError("找不到布局版本")
        return json.loads(row[0])
    if action=="raw":
        row=db.execute("SELECT raw FROM versions WHERE id=? AND digest NOT IN (SELECT digest FROM trash)",(int(data["id"]),)).fetchone()
        if not row:
            raise ValueError("找不到工作簿")
        return bytes(row[0])
    if role=="只读":
        raise PermissionError
    if action=="track":
        day,available="",{}
        if data.get("new"):
            day,rows,_=ar.load(db,data["id"])
            available={r[:2]:split_public(r)[10] for r in rows if exists(r[14]) is True}
            if not day or any(tuple(k) not in available for k in data["keys"]):
                raise ValueError("只可从有日期的正式快照中选取在占资源")
        else:
            existing={tuple(r) for r in db.execute("SELECT sn,oid FROM follow")}
            if any(tuple(k) not in existing for k in data["keys"]):
                raise ValueError("请先建立跟进记录")
        ar.track(db,data["keys"],data["patch"],day,available,name)
        return ar.follow_list(db)
    if action=="saveLayout":
        payload=data["value"]
        if not isinstance(payload,dict):
            raise ValueError("无效的布局")
        db.execute("INSERT INTO changes(stamp,label,payload) VALUES (?,?,?)",
                   (ar.now(),name+" · "+data["label"][:80],ar.encode(payload)))
        return True
    if role!="管理员":
        raise PermissionError
    if action in ("remove","restore","purge"):
        return ar.recycle(db,int(data["id"]),action,name)
    if action=="backup":
        return db.serialize()
    if action=="user":
        save_user(db,data)
        return True
    if action=="rules":
        value=data["value"]
        levels=value["thresholds"]
        if len(levels)!=3 or not all(type(x)==int and 0<x<10000 for x in levels) or sorted(set(levels))!=levels:
            raise ValueError("请输入三个递增的正整数阈值")
        for k,allowed in [("aliases",FIELDS),("states",EXITS)]:
            if not isinstance(value[k],dict) or any(not field or target not in allowed for field,target in value[k].items()):
                raise ValueError("请检查字段或状态映射的目标值")
        ar.put(db,"rules",value)
        return True
    raise ValueError("未知操作")
