"""Assemble the HTML shell and the partial response used by the editor."""
import json
from collections import defaultdict
from html import escape

from ..analytics import split_public
from ..config import WEB_DIR
from ..report import build_report
from ..schema import DIMS, FIELDS, NAMES
from .tables import resource_table, table


def dashboard(rows, query, upload, books=(), workbook="", demo=False):
    def select(name, choices):
        options = "".join(f'<option{" selected" if query.get(name)==v else ""}>{escape(v)}</option>'
                          for v in choices)
        return f'<label>{name}<select name="{name}">{options}</select></label>'

    unit = query.get("单位", "台")
    key = int(unit == "单")
    if query.get("分组", "云业务") not in DIMS:
        raise ValueError("无效分组")
    dimension = DIMS.get(query.get("分组"), 10)
    detail = query.get("明细", "新增预占")
    if detail not in NAMES or unit not in ("台", "单"):
        raise ValueError("无效筛选项")
    filters = select("单位", ["台", "单"])
    rows = [split_public(row) for row in rows]
    selected = rows
    for name, index in DIMS.items():
        filters += select(name, ["全部", *sorted({r[index] for r in rows if r[index]})])
        if query.get(name, "全部") != "全部":
            selected = [r for r in selected if r[index] == query[name]]
    filters += select("分组", DIMS) + select("明细", ["新增预占", *[n for n in NAMES if n != "新增预占"]])
    report = build_report(selected, key, dimension, query)
    stats = report.stats
    addition_table = table(["云业务", "涉及台数"], report.all_additions)
    sections = []
    for name, totals, current_rows in report.resources:
        prior, current = totals[:2]
        sections.append(f"""<details class="cloud" open>
        <summary>{escape(name)}　<b>本期 {current:,} {unit}</b>　上期 {prior:,}　净增 {current-prior:+,}</summary>
        {resource_table(current_rows)}</details>""")

    def summary_table(headers, ranking):
        records = []
        for group, (a, b, *rest) in ranking:
            records.append([*group, a, b, f"{b-a:+}", *rest])
        return table([*headers, *NAMES[:2], "净增", *NAMES[2:]], records)

    summary = summary_table([FIELDS[dimension]], report.grouped)
    combined_table = "".join(sections)
    current_time = FIELDS.index("本期时间")
    cutoff = max((row[current_time] for row in rows if row[current_time]), default="")
    period = f"截止至 {cutoff}" if cutoff else "本期时间未填写"
    conditions = [f"{n} {query[n]}" for n in DIMS if query.get(n, "全部") != "全部"]
    scope = ("按 SN 去重" if not key else "按预占 ID 去重") + "   /   " + ("、".join(conditions) or "全部资源")
    if selected:
        from .board import render
        overview = render(stats, report.panels, report.additions, unit, period, scope)
    else:
        overview = "<p>没有匹配记录，请调整筛选条件。</p>"
    options = "".join(f'<option{" selected" if book == workbook else ""}>{escape(book)}</option>'
                      for book in books)
    if not workbook:
        options = '<option value="" selected>临时数据</option>' + options
    detail_rows = [r for group in stats[detail].values() for r in group]
    order_rows = defaultdict(list)
    for row in detail_rows:
        order_rows[row[1]].append(row)
    orders = []
    for order, group in order_rows.items():
        projects = "、".join(sorted({r[2] for r in group}))
        owners = "、".join(sorted({r[11] for r in group}))
        orders.append([order, projects, owners, len({r[0] for r in group})])
    orders.sort(key=lambda row: (-row[-1], row[0]))
    order_table = table(["预占 ID", "项目名称", "申请人", "涉及台数"], orders)
    details = table(FIELDS, detail_rows)
    tabs = "".join(f'<button type="button" onclick="switchList(this)">{name}</button>'
                   for name in ("新增预占", "本期预占", "转交付", "超期释放"))
    notice = "当前使用示例工作簿，请在汇报前切换业务数据。" if demo else ""
    content = f"""
    <template id="vector" data-in="{escape(json.dumps(report.incoming_order, ensure_ascii=False))}"
              data-stock="{escape(json.dumps(report.stock_order, ensure_ascii=False))}">{overview}</template>
    <div id="source"><label>Excel 数据源<select name="工作簿">{options}</select></label>
    <small>{notice}</small><button id="reload">重新读取</button></div>
    <form id="filters">{filters}<button type="button" id="reset">清空筛选</button></form>
    <template id="records">
    <section><details><summary>重点云业务完整明细</summary><div class="clouds">{combined_table}</div></details></section>
    <section><h2>新增预占分布　<small>按云业务分组，组内按 SN 去重</small></h2>{addition_table}</section>

    <section><h2>两期预占对比　<small>按组内去重，跨组订单可能重复</small></h2>{summary}</section>
    <section id="orders"><header>{tabs}</header>
    <h2 style="margin-top:16px">{detail} · 预占单清单　<small>共 {len(orders)} 个预占 ID</small></h2>{order_table}</section>
    <section><h2>{detail}明细　<small>共 {len(stats[detail])} {unit}，展开显示关联 SN</small></h2>{details}</section>
    <p>按两期在预占集合的变化统计。按单查看时，部分流出且仍有预占的订单计入持续预占。全单流出去向混合时归入待核实。
    两期分别按对应的存在标记统计预占（TRUE 存在，FALSE 不存在）。仅在上期存在、本期不存在时，按本期状态判断流出去向。标记或去向不明请查看待核实明细。</p></template>"""
    if upload:
        return content
    layout = (WEB_DIR / "editor.html").read_text(encoding="utf8")
    return layout.replace("<!--REPORT-->", content)
