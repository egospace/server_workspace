"""Separate event-ledger view served at /."""
import csv
import io
import random
from collections import Counter
from datetime import date, timedelta
from html import escape

from .config import DATA_DIR
from .presentation.tables import table


STYLE = """<style>
    *{box-sizing:border-box}body{background:#f1f5fa;color:#162c47;margin:0;font:14px/1.6 'Microsoft YaHei',sans-serif}
    main{max-width:1460px;margin:auto;padding:3vw}header,form,.cards{display:flex;gap:14px;flex-wrap:wrap;align-items:center}
    header{justify-content:space-between}h1,h2{margin:0}h2{font-size:17px;margin-bottom:14px}
    a{color:#1857bc}small,p,label{color:#536782}small{font-size:13px}
    form,section,article{background:white;border:1px solid #dfe7f0;border-radius:14px;padding:18px}
    section,form,.cards{margin-top:18px}form{align-items:end}label{flex:auto}
    input,select,button{display:block;width:100%;padding:9px;border:1px solid #d6e0eb;border-radius:7px;background:white;color:inherit}
    input[type=number]{width:80px}button{width:auto;background:#195acd;color:white;padding:9px 22px;cursor:pointer}
    article{flex:1;min-width:170px;border-top:4px solid #3275de}article:nth-child(2){border-color:#775bd3}
    article:nth-child(3){border-color:#10977f}article:nth-child(4){border-color:#e88239}article:last-child{border-color:#8393ab}
    strong{display:block;font-size:30px}.scroll{overflow:auto;max-height:480px}table{border-collapse:collapse;width:100%;white-space:nowrap}
    th,td{text-align:right;padding:10px 13px;border-bottom:1px solid #edf1f5}th{background:#f5f8fc;position:sticky;top:0}
    td:first-child,th:first-child{text-align:left}tr:hover{background:#eff6ff}
    .bars{display:grid;grid-template-columns:100px 1fr 70px;align-items:center;gap:5px}
    i{height:10px;background:#3275de;border-radius:3px}i.old{background:#bdcee6}b{text-align:right}
    </style>"""
SOURCE = DATA_DIR / "reservations.csv"
DIMS = ["云业务", "代次", "所属服务", "Flavor", "机型"]
FIELDS = ["预占单号", "明细ID", *DIMS, "生效日期", "台数", "流出日期", "流出类型"]
OUT = ["转交付", "超期释放", "其他流出"]
LABELS = ["新增预占", "期末预占", *OUT]
DAY = timedelta(days=1)


def sample():
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(FIELDS)
    rng = random.Random(52)
    for i in range(240):
        start = date.today() - DAY * rng.randrange(84)
        generation = rng.choice([6, 7, 8])
        prefix = [f"YZ{i+1001}", "01", rng.choice(["公有云", "专属云", "混合云"]),
                  f"G{generation}", rng.choice(["云主机", "云数据库", "容器服务"]),
                  rng.choice(["c.8x", "m.4x", "s.2x"]), f"R{generation}50", start]
        for _ in range(rng.choice([1, 1, 2])):
            end = start + DAY * rng.randint(1, 35)
            kind = rng.choice([OUT[0]] * 6 + [OUT[1]] * 2 + [OUT[2]])
            writer.writerow([*prefix, rng.randint(1, 32), end if end <= date.today() else "",
                             kind if end <= date.today() else ""])
    return buf.getvalue()


def parse(data):
    reader = csv.reader(io.StringIO(data.lstrip("\ufeff")), strict=True)
    if next(reader, []) != FIELDS:
        raise ValueError("表头与模板不一致")
    rows = []
    seen = {}
    for row in reader:
        if not row:
            continue
        row = [v.strip() for v in row]
        if len(row) != len(FIELDS) or not all(row[:-2]):
            raise ValueError(f"第 {reader.line_num} 行缺少字段")
        key = tuple(row[:2])
        start = date.fromisoformat(row[7])
        qty = int(row[8])
        end = date.fromisoformat(row[9]) if row[9] else None
        kind = row[10]
        if (qty <= 0 or (end and (end < start or kind not in OUT))
                or (not end and kind) or seen.setdefault(key, row[2:8]) != row[2:8]):
            raise ValueError(f"第 {reader.line_num} 行数量、日期、流出类型或明细属性异常")
        rows.append((key, tuple(row[2:7]), start, qty, end, kind))
    return rows


def metrics(rows, first, last, orders):
    totals = Counter()
    for key, dims, start, qty, end, kind in rows:
        if start > last:
            continue
        names = []
        if start >= first:
            names.append(LABELS[0])
        if not end or end > last:
            names.append(LABELS[1])
        elif end >= first:
            names.append(kind)
        for name in names:
            totals[name, key[0]] += qty
    result = Counter()
    for (name, order), qty in totals.items():
        result[name] += 1 if orders else qty
    return result, totals


def page(rows, query, demo):
    def select(name, choices):
        options = "".join(f'<option{" selected" if query.get(name)==v else ""}>{escape(v)}</option>'
                          for v in choices)
        return f'<label>{name}<select name="{name}">{options}</select></label>'

    last = date.fromisoformat(query.get("截止", str(date.today())))
    days = int(query.get("天数", "7"))
    if not 1 <= days <= 366:
        raise ValueError("周期应为 1 至 366 天")
    first = last - days * DAY + DAY
    previous = first - days * DAY
    unit = query.get("单位", "台")
    orders = unit == "单"
    dimension = DIMS.index(query.get("分组", DIMS[0]))
    detail = query.get("明细", LABELS[0])
    filters = ""
    selected = rows
    for i, name in enumerate(DIMS):
        filters += select(name, ["全部", *sorted({r[1][i] for r in rows})])
        if query.get(name, "全部") != "全部":
            selected = [r for r in selected if r[1][i] == query[name]]
    current, _ = metrics(selected, first, last, orders)
    prior, _ = metrics(selected, previous, first - DAY, orders)
    source = "模拟数据" if demo else "本地 CSV"
    html = f"""<!doctype html><html lang="zh"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>服务器盘活 · 预占分析</title>{STYLE}<main><header><h1>服务器盘活 · 预占分析</h1><span>{source}　<a href="/compare">两期对照表分析</a>　<a href="/sample.csv">下载示例 CSV</a></span></header>
    <p>本期 {first} 至 {last}　 /　上期 {previous} 至 {first-DAY}　 ·　按自然日统计</p>
    <form><label>截止日期<input name="截止" type="date" value="{last}" required></label>
    <label>每期天数<input type="number" name="天数" min="1" max="366" value="{days}" required></label>
    {select("单位", ["台","单"])}{filters}{select("分组", DIMS)}{select("明细", LABELS)}
    <button>更新分析</button><a href="/">重置</a></form><div class="cards">"""
    for name in LABELS:
        now, old = current[name], prior[name]
        rate = f"{(now-old)/old:+.1%}" if old else "—"
        html += f"<article>{name}<strong>{now:,} <small>{escape(unit)}</small></strong>上期 {old:,}　{rate}<br><small>变化 {now-old:+,}</small></article>"
    html += '</div><section><h2>两期对比　<small>浅色为上期，蓝色为本期</small></h2><div class="bars">'
    peak = max([1, *current.values(), *prior.values()])
    for name in LABELS:
        for label, values, cls in [("", prior, "old"), (name, current, "")]:
            html += f'<span>{label}</span><i class="{cls}" style="width:{100*values[name]/peak}%"></i><b>{values[name]:,}</b>'
    html += "</div>"
    if orders:
        html += "<p>各项按单号独立去重。部分流出的订单可同时出现在流出和期末预占中，跨组单数不可直接相加。</p>"
    else:
        html += f"<p>期初 {prior[LABELS[1]]} ＋ 新增 {current[LABELS[0]]} − 转交付 {current[OUT[0]]} − 超期释放 {current[OUT[1]]} − 其他流出 {current[OUT[2]]} ＝ 期末 {current[LABELS[1]]} 台</p>"
    groups = {}
    for row in selected:
        groups.setdefault(row[1][dimension], []).append(row)
    records = []
    for group, subset in sorted(groups.items()):
        now, _ = metrics(subset, first, last, orders)
        old, _ = metrics(subset, previous, first-DAY, orders)
        if now or old:
            records.append([group, *(f"{old[n]} → {now[n]} ({now[n]-old[n]:+})" for n in LABELS)])
    html += f"</section><section><h2>{DIMS[dimension]}分析　<small>上期 → 本期（变化量）</small></h2>"
    html += table([DIMS[dimension], *LABELS], records)
    html += f"</section><section><h2>{escape(detail)}明细　<small>按预占明细汇总台数</small></h2>"
    data = Counter()
    for row in selected:
        key, dims, start, qty, end, kind = row
        if metrics([row], first, last, False)[0][detail]:
            data[(*key, *dims, start, end if detail in OUT else "—")] += qty
    html += table([*FIELDS[:8], "流出日期", "台数"], [(*k,v) for k,v in sorted(data.items())])
    return html + """</section><p>使用完整历史数据替换示例时，将 UTF-8 文件保存为 data/reservations.csv 后刷新。
    每行代表一批台数，未流出时末两列留空。部分流出请拆行，沿用原明细 ID 和生效日期。
    例如预占 100 台、已转交付 60 台，填 60 台转交付和 40 台未流出两行。流出类型支持转交付、超期释放、其他流出。</p></main></html>"""
