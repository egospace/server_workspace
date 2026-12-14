"""Operational views share the selected snapshot and drill-down row indices."""
from collections import defaultdict
import re

from .analytics import classify, exists
from .schema import EXITS


def days(value):
    match = re.fullmatch(r"(\d{1,8})(?:\.\d+)?\s*(?:天|日|d)?", value, re.I)
    return int(match[1]) if match else None


def rate(n, base):
    return f"{n/base:.1%}" if base else "—"


def operations(rows, report, key, drill, missing, duplicates, thresholds=(30,60,90)):
    groups = drill["groups"]
    ids = {row:i for i,row in enumerate(rows)}
    unit = "单" if key else "台"
    stats = report.stats
    old, new, added, kept, delivered, expired, other, pending = map(len, stats.values())
    gap = old + added - delivered - expired - other - new
    current = groups["本期预占"][2]
    age = [days(row[5]) for row in rows]
    views, cell_links = {}, {}

    def register(code, title, indexes):
        groups[code] = [title, key, indexes]
        return code

    def table(name, fields, lines):
        views[name] = dict(fields=fields, rows=[r for r,c in lines], links=[c for r,c in lines])

    def count(indexes):
        return len({rows[i][key] for i in indexes})

    def longest(indexes):
        return max((age[i] for i in indexes if age[i] is not None), default=None)

    def distribution(indexes):
        grouped = defaultdict(list)
        for i in indexes:
            grouped[rows[i][key]].append(i)
        buckets = [[] for _ in range(5)]
        for members in grouped.values():
            d = longest(members)
            buckets[4 if d is None else sum(d > n for n in (7,15,30))].extend(members)
        return buckets

    buckets = distribution(current)
    lines = []
    for j,(name,indexes) in enumerate(zip(["0–7 天","8–15 天","16–30 天","超过 30 天","时长未知"],buckets)):
        n = count(indexes)
        lines.append(([name,n,rate(n,new)],register(f"age-{j}",name,indexes)))
    table("时长分布",["本期预占时长","数量","占比"],lines)
    alerts = []
    for threshold in thresholds:
        indexes = [i for i in current if age[i] is not None and age[i]>threshold]
        name = f"超过 {threshold} 天"
        alerts.append(([name,count(indexes),rate(count(indexes),new)],register(f"warn-{threshold}",name,indexes)))
    table("长期预警",["复核范围（累计）","数量","占比"],alerts)

    clouds = defaultdict(list)
    owners = defaultdict(list)
    for row in rows:
        clouds[row[10] or "未填写"].append(row)
    for i in current:
        owners[rows[i][11] or "未填写"].append(i)
    lines = []
    for j,(name,subset) in enumerate(clouds.items()):
        by = classify(subset,key)
        a,b,inc,_,out,release = list(map(len,by.values()))[:6]
        indexes = [ids[r] for members in by["本期预占"].values() for r in members]
        aged = [i for i in indexes if (age[i] or 0)>30]
        long_count = count(aged)
        code = f"biz-{j}"
        cell_links[code] = {2:code,9:register(f"aged-{j}",f"{name} / 超过30天",aged)}
        for col,category in [(1,"上期预占"),(5,"新增预占"),(6,"转交付"),(7,"超期释放")]:
            matched = [ids[r] for members in by[category].values() for r in members]
            cell_links[code][col] = register(f"cloud-{j}-{col}",f"{name} / {category}",matched)
        flag = "、".join(s for s,ok in [("增长",b>a),("长期积压",long_count>0)] if ok) or "—"
        lines.append(([name,a,b,b-a,rate(b-a,a),inc,out,release,rate(out,a),long_count,flag],
                      register(code,f"本期预占 / {name}",indexes)))
    table("业务对比",["云业务","上期","本期","净增","环比","新增","转交付","超期释放","交付转化率","超30天","关注"],sorted(lines,key=lambda x:-x[0][2]))
    lines = []
    for j,(name,indexes) in enumerate(owners.items()):
        aged = [i for i in indexes if (age[i] or 0)>30]
        cell_links[f"owner-{j}"] = {1:f"owner-{j}",2:register(f"owner-long-{j}",f"{name} / 超过30天",aged)}
        maximum = longest(indexes)
        lines.append(([name,count(indexes),count(aged),maximum if maximum is not None else "—"],
                      register(f"owner-{j}",f"本期预占 / {name}",indexes)))
    table("申请人",["申请人","本期","超30天","最长天数"],sorted(lines,key=lambda x:(-x[0][2],-x[0][1])))
    checks = {
        "SN 与预占 ID 完全重复（已合并）": lambda r: r[:2] in duplicates,
        "存在标记异常":lambda r: None in (exists(r[13]),exists(r[14])),
        "流出去向不明":lambda r: exists(r[13]) is True and exists(r[14]) is False and r[15]!="维度迁出" and not any(r[15] in s for s in EXITS.values()),
        "公有云区域待核实":lambda r:r[10]=="公有云-区域待核实",
        "缺少代次":lambda r:not r[7],
        "缺少服务":lambda r:r[:2] in missing[0],
        "缺少 Flavor":lambda r:r[:2] in missing[1],
        "时长为空或格式异常":lambda r:days(r[5]) is None,
        "缺少本期时间":lambda r:not r[17],
    }
    lines = []
    issues = set()
    for j,(label,check) in enumerate(checks.items()):
        indexes = [i for i,r in enumerate(rows) if check(r)]
        issues.update(indexes)
        lines.append(([label,len(indexes),"需复核" if indexes else "通过"],register(f"check-{j}",label,indexes)))
    lines.append((["存量平衡差额（"+unit+"）",gap,"需复核" if gap else "通过"],"待核实"))
    table("数据校验",["检查项","记录数 / 差额","结论"],lines)
    table("预占流向",["指标","数量","占上期"],[([name,len(group),rate(len(group),old) if name in ("持续预占","转交付","超期释放","其他流出") else "—"],name) for name,group in stats.items()])
    register("all-records","全部记录",list(range(len(rows))))
    summary = f"本期预占 {new} {unit}，较上期{('增加' if new>old else '减少')+str(abs(new-old))+unit if new!=old else '持平'}"+(f"（{rate(new-old,old)}）" if old else "")+f"。新增 {added}，转交付 {delivered}，超期释放 {expired}，超过 30 天 {alerts[0][0][1]}。"
    summary=summary.replace("超过 30 天",f"超过 {thresholds[0]} 天")
    return dict(views=views,cellLinks=cell_links,unit=unit,summary=summary,issues=len(issues),gap=gap,
                metrics=[old,new,added,delivered,expired,count(buckets[3]),rate(delivered,old)])
