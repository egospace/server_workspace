"""Map displayed metrics to the exact snapshot records that contributed to them."""
from collections import defaultdict
from io import BytesIO

from .analytics import resource_fields, resource_order, split_public
from .schema import FIELDS


def drill_data(rows, report, key, originals):
    index = {row: i for i, row in enumerate(rows)}
    groups = {}

    def add(code, title, records, measure=key):
        groups[code] = [title, measure, [index[row] for row in records]]

    for name, grouped in report.stats.items():
        add(name, name, (row for members in grouped.values() for row in members))
    old = report.stats["上期预占"]
    new = report.stats["本期预占"]
    add("change", "存量变动 · 新增及流出", (row for k in sorted(old.keys() ^ new.keys())
                                      for row in (old.get(k) or new[k])))
    incoming = defaultdict(list)
    for members in report.stats["新增预占"].values():
        for row in members:
            incoming[row[10] or "未填写"].append(row)
    for i, (name, _) in enumerate(report.additions):
        subset = (incoming[name] if i < 5 else
                  [r for cloud in report.incoming_order[5:] for r in incoming[cloud]])
        add(f"in-{i}", f"新增预占 / {name}", subset, 0)

    current = defaultdict(list)
    for members in new.values():
        for row in members:
            current[row[10] or "未填写"].append(row)
    leaders = {name for name, _, view in report.panels if view is not None}
    for i, (name, _, view) in enumerate(report.panels):
        title = f"本期预占 / {name}"
        subset = (current[name] if view is not None else
                  [r for cloud, records in current.items() if cloud not in leaders for r in records])
        add(f"stock-{i}", title, subset)
        if view is None:
            continue
        buckets = defaultdict(list)
        for row in subset:
            fields = resource_fields(row)
            if fields in view["matching_fields"]:
                buckets[fields[:view["depth"]]].append(row)
        visible = [fields for fields, _ in view["rows"]]
        add(f"rest-{i}", title+" / 其他", (r for r in subset if r[key] not in view["covered_ids"]))
        for j, fields in enumerate(visible):
            for level in range(1, len(fields)+1):
                prefix = fields[:level]
                if j and visible[j-1][:level] == prefix:
                    continue
                matches = (r for path in visible if path[:level] == prefix for r in buckets[path])
                add(f"row-{i}-{j}-{level}", title+" / "+" / ".join(prefix), matches)
    orders = {f"stock-{i}": view["order"] for i, (_, _, view) in enumerate(report.panels) if view}
    return {"fields": FIELDS, "rows": [originals.get(row[:2]+row[13:15]) or originals[row[:2]] for row in rows], "groups": groups,
            "orders": orders}


def validate_rows(rows):
    if not isinstance(rows, list) or len(rows) > 1048575:
        raise ValueError("明细数量超出 Excel 工作表限制")
    for row in rows:
        if not isinstance(row, list) or len(row) != len(FIELDS) or not all(isinstance(v, str) for v in row):
            raise ValueError("明细列格式错误")


def pivot_data(request):
    if not isinstance(request, dict) or request.get("key") not in (0, 1):
        raise ValueError("无效的透视参数")
    rows, key = request.get("rows"), request["key"]
    validate_rows(rows)
    dims = request.get("dims", [7,8,9])
    if not isinstance(dims,list) or not dims or len(set(dims))!=len(dims) or any(i not in (6,7,8,9,10,11,12) for i in dims):
        raise ValueError("无效的透视维度")
    groups = defaultdict(set)
    total = set()
    for row in rows:
        normalized = split_public(row)
        groups[tuple(normalized[i] or "未填写" for i in dims)].add(row[key])
        total.add(row[key])
    ordered = sorted(groups, key=resource_order(groups, request.get("order", {})) if dims==[7,8,9]
                     else lambda path:(path[:-1],-len(groups[path]),path))
    return {"fields": [{8:"服务",9:"Flavor"}.get(i,FIELDS[i]) for i in dims]+["数量（单）" if key else "数量（台）"],
            "rows": [[*fields, len(groups[fields])] for fields in ordered], "total": len(total)}


def export_excel(rows):
    if isinstance(rows,dict) and "sheets" in rows:
        return workbook_bytes(rows["sheets"])
    pivot = pivot_data(rows) if isinstance(rows, dict) else None
    if not pivot:
        validate_rows(rows)
        return workbook_bytes([dict(name="预占明细",fields=FIELDS,rows=rows)])
    total = ["总计（去重）"] + [None]*(len(pivot["fields"])-2)+[pivot["total"]]
    sheets = [dict(name="资源透视",fields=pivot["fields"],rows=pivot["rows"],footer=total,merge=True)]
    if rows.get("bundle"):
        sheets.insert(0,dict(name="汇总", fields=["指标","值"],rows=[
            ["范围",rows.get("title","")],["统计口径",rows.get("scope","")],
            ["台数",len({r[0] for r in rows["rows"]})],["单数",len({r[1] for r in rows["rows"]})],
            ["记录数",len(rows["rows"])]]))
        sheets.append(dict(name="原始明细",fields=FIELDS,rows=rows["rows"]))
    return workbook_bytes(sheets)


def workbook_bytes(sheets):
    from openpyxl import Workbook
    from openpyxl.cell import WriteOnlyCell
    from openpyxl.styles import Font, PatternFill
    from openpyxl.utils import get_column_letter

    if not isinstance(sheets,list) or not 1<=len(sheets)<=32:
        raise ValueError("工作表数量异常")
    book = Workbook(write_only=True)
    for spec in sheets:
        fields, rows = spec["fields"], spec["rows"]
        if not 1<=len(fields)<=16384 or len(rows)>1048575-bool(spec.get("footer")):
            raise ValueError("表格超出范围")
        sheet=book.create_sheet(spec["name"][:31])
        sheet.freeze_panes="C2" if fields==FIELDS else "A2"
        sheet.auto_filter.ref=f"A1:{get_column_letter(len(fields))}{len(rows)+1}"
        for i in range(1,len(fields)+1):
            sheet.column_dimensions[get_column_letter(i)].width=65 if len(fields)==2 and i==2 else 30 if i<=4 else 18

        def append(row,heading=False):
            cells=[]
            for idx,value in enumerate(row):
                cell=WriteOnlyCell(sheet,value=value)
                if isinstance(value,str):
                    cell.data_type="s"
                if isinstance(value,int):
                    cell.number_format='#,##0;[Red]-#,##0;0'
                if heading:
                    cell.font=Font(bold=True,color="FFFFFF")
                    cell.fill=PatternFill("solid",fgColor="112E50")
                elif spec.get("heat") and 1<=idx<=7 and value:
                    cell.fill=PatternFill("solid",fgColor=["E6F6EE","EEF6DA","FFF2BE","FFE2BE","FFCCB4","FFB0AD","EDF1F7"][idx-1])
                elif spec.get("merge") and idx<len(fields)-2:
                    cell.fill=PatternFill("solid",fgColor="E9F1FC")
                cells.append(cell)
            sheet.append(cells)
        append(fields,True)
        for row in rows:
            append(row,bool(row and (str(row[0]).endswith(" · 小计") or row[0]=="总计") and fields!=FIELDS))
        if spec.get("footer"):
            append(spec["footer"],True)
        if spec.get("merge"):
            for col in range(len(fields)-2):
                first=0
                for i in range(1,len(rows)+1):
                    if i==len(rows) or rows[first][:col+1]!=rows[i][:col+1]:
                        if i-first>1:
                            letter=get_column_letter(col+1)
                            sheet.merged_cells.add(f"{letter}{first+2}:{letter}{i+1}")
                        first=i
        if spec.get("chart") and rows and len(fields)>1:
            from openpyxl.chart import LineChart, BarChart, Reference
            chart=LineChart() if spec["chart"]=="line" else BarChart()
            chart.title=sheet.title
            chart.add_data(Reference(sheet,min_col=2,max_col=len(fields),min_row=1,max_row=len(rows)+1),titles_from_data=True)
            chart.set_categories(Reference(sheet,min_col=1,min_row=2,max_row=len(rows)+1))
            sheet.add_chart(chart,get_column_letter(len(fields)+2)+"2")
    output = BytesIO()
    book.save(output)
    return output.getvalue()
