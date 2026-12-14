"""Create the editable vector elements shared by the iframe and PNG export."""
from html import escape
import json
from functools import lru_cache
from PIL import ImageFont
from .tables import merged_rows

NAVY = "#112e50"
MUTED = "#526b84"
BLUE = "#215ec9"
TEAL = "#00796c"
ORANGE = "#c45a15"
WHITE = "#ffffff"


def render(stats, panels, additions, unit, period, scope, ops):
    parts = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" '
             'width="100%" height="100%" font-family="Microsoft YaHei, sans-serif">',
             '<rect width="1920" height="1080" fill="#edf2f8"/>']

    def module(key, title, x, y, width, height, metadata=""):
        if len(parts) > 2:
            parts.append("</g>")
        parts.append(f'<g data-key="{escape(key)}" data-name="{escape(title)}" '
                     f'data-box="{x} {y} {width} {height}" {metadata}>')
        box(x, y, width, height, "transparent", 0)

    @lru_cache(None)
    def font(size, bold):
        return ImageFont.truetype("msyhbd.ttc" if bold else "msyh.ttc", size * 2)

    def label(x, y, text, size=26, color=NAVY, bold=False, right=False, width=0, drill=None):
        face = font(size, bold)
        if width and face.getlength(text) > width * 2:
            while size > 19 and face.getlength(text) > width * 2:
                size -= 1
                face = font(size, bold)
            if face.getlength(text) > width * 2:
                text = text[:100]
                while text and face.getlength(text + "…") > width * 2:
                    text = text[:-1]
                text += "…"
        target = f' data-drill="{drill}"' if drill else ""
        anchor = "end" if right else "start"
        parts.append(f'<text x="{x}" y="{y+size*.35}" text-anchor="{anchor}" '
                     f'font-size="{size}" font-weight="{700 if bold else 400}" '
                     f'fill="{color}" data-width="{width}"{target}>{escape(text)}</text>')

    def box(x, y, w, h, color=WHITE, radius=16):
        parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{radius}" fill="{color}"/>')

    def component(key, name, x, y, w, h, editable=False):
        parts.append(f'<g data-part="{key}" data-name="{name}" data-box="{x} {y} {w} {h}" '
                     f'data-editable="{int(editable)}">')
        box(x,y,w,h,"transparent",0)

    def end():
        parts.append("</g>")

    old, new, added, kept, delivered, expired, other, pending = map(len, stats.values())
    delta = new-old
    rate = f"{delta/old:+.1%}" if old else "—"
    module("heading", "看板标题", 44, 18, 1832, 80)
    component("title","主标题",44,18,1154,45,True)
    label(46, 39, "服务器盘活 · 预占管道分析", 40, bold=True, width=1150)
    end()
    component("date","两期日期与单位",1120,20,756,42)
    label(1874, 40, period + "   ·   单位：" + unit, 25, MUTED, right=True, width=750)
    end()
    component("summary","汇报摘要",44,70,1394,30,True)
    parts.append('<g data-feature="summary">')
    label(46, 86, ops["summary"], 21, MUTED, width=1390)
    parts.append("</g>")
    end()

    module("in", "新增预占", 44, 114, 414, 352)
    box(44, 114, 414, 352)
    component("title","新增标题",64,134,185,52,True)
    label(68, 160, "新增预占", 29, BLUE, True, width=180, drill="新增预占")
    end()
    component("value","新增数量",258,130,178,58)
    label(434, 158, f"{added:,} {unit}", 43, BLUE, True, True, 174, drill="新增预占")
    end()
    component("distribution","新增业务分布",60,199,382,253,True)
    box(60, 199, 382, 40, "#edf4ff", 6)
    label(72, 218, "云业务", 21, MUTED)
    label(430, 218, "新增台数" if unit=="台" else "涉及台数", 21, MUTED, right=True)
    if not additions:
        label(72, 331, "本期无新增预占", 24, MUTED)
    for j, (cloud, qty) in enumerate(additions):
        y = 241 + (j+0.5)*min(54, 209/len(additions))
        if j == 5:
            box(60, y-16, 382, 32, "#edf4ff", 5)
        label(72, y, cloud, 23, width=232, drill=f"in-{j}")
        label(430, y, f"{qty:,}", 24, BLUE, True, True, 96, drill=f"in-{j}")
    end()

    module("stock", "管道内预占", 478, 114, 946, 352)
    box(478, 114, 946, 352, NAVY)
    component("title","管道内标题",512,133,357,54,True)
    label(516, 161, "管道内 · 当前预占", 32, WHITE, True, width=350, drill="本期预占")
    end()
    component("value","当前预占数量",512,198,360,114)
    label(516, 257, f"{new:,}", 86, WHITE, True, width=355, drill="本期预占")
    end()
    component("prior","上期与整体环比",512,315,360,45)
    label(516, 337, f"上期  {old:,}    环比  {rate}", 26, "#c5dafe", width=355, drill="上期预占")
    end()
    trend = "增加" if delta>0 else "减少"
    movement = f"比上期{trend} {abs(delta):,} {unit}" if delta else "与上期持平"
    component("change","存量变化",516,385,345,54)
    box(516, 385, 345, 54, "#264b73", 10)
    label(536, 411, movement, 26, WHITE, True, width=306, drill="change")
    end()
    component("distribution","云业务数量与占比",890,140,514,314,True)
    box(892, 153, 1, 273, "#426387", 0)
    label(914, 163, "云业务", 24, WHITE, True, drill="本期预占")
    label(1386, 163, "数量 / 占比", 22, "#c5dafe", right=True)
    for j, (cloud, counts, _) in enumerate(panels):
        y = 216+j*min(60, 218/max(1, len(panels)-1))
        label(914, y, cloud, 21, WHITE, width=145, drill=f"stock-{j}")
        parts.append(f'<g data-drill="stock-{j}">')
        box(1070, y-8, 151, 16, "#35577a", 6)
        if new and counts[1]:
            box(1070, y-8, 151*counts[1]/new, 16, "#6fe0d0" if panels[j][2] is not None else "#b5c9df", 6)
        end()
        label(1295, y, f"{counts[1]:,}", 24, WHITE, True, True, 66, drill=f"stock-{j}")
        share = f"{counts[1]/new:.1%}" if new else "—"
        label(1386, y, share, 22, "#c5dafe", right=True, drill=f"stock-{j}")
    end()

    module("out", "预占流向", 1444, 114, 432, 352)
    box(1444, 114, 432, 352)
    component("title","流向标题",1470,133,375,53,True)
    label(1474, 161, "预占流向", 30, NAVY, True, width=364)
    end()
    box(1474, 320, 370, 1, "#dfe8f1", 0)
    for j, (name, count, color) in enumerate([("转交付", delivered, TEAL), ("超期释放", expired, ORANGE)]):
        y = 253+j*134
        component("delivery" if not j else "expiry",name,1470,y-46,377,92,True)
        label(1474, y, name, 28, color, True, drill=name)
        label(1844, y, f"{count:,}", 56, color, True, True, 240, drill=name)
        end()

    leaders = [panel for panel in panels if panel[2] is not None]
    gap = 14
    width = (1832-gap*(len(leaders)-1))/len(leaders)
    for i, (name, totals, view) in enumerate(leaders):
        x = 44+i*(width+gap)
        metadata = " ".join(f'data-{key}="{view[key]}"' for key in ("page","pages","depth","count","full"))
        metadata += ' data-options="' + escape(json.dumps(view["options"], ensure_ascii=False)) + '"'
        module("cloud-" + name, name, x, 488, width, 514, metadata)
        box(x, 488, width, 514)
        box(x+1, 488, width-2, 67, "#dceafb", 12)
        component("title","业务标题",x+10,495,width-122,50,True)
        label(x+15, 520, name, 25, NAVY, True, width=width-130, drill=f"stock-{i}")
        end()
        component("value","业务数量",x+width-119,495,109,50)
        label(x+width-16, 520, f"{totals[1]:,} {unit}", 27, BLUE, True, True, 102, drill=f"stock-{i}")
        end()
        component("body","资源分组明细",x+6,555,width-12,357)
        depth = view["depth"]
        positions = {1: [15], 2: [15, width*.30], 3: [15, width*.21, width*.52]}
        offsets = positions[depth] + [width*.795]
        for offset, title in zip(offsets[:depth], ("代次", "服务", "Flavor")):
            label(x+offset, 582, title, 21, MUTED, True)
        label(x+width-16, 582, "数量", 21, MUTED, True, True)
        box(x+10, 607, width-20, 1, "#ccdaeb", 0)
        visible = view["rows"]
        if not visible:
            label(x+18, 661, "无匹配明细" if totals[1] else "本期无预占", 23, MUTED)
        height = min(60, 300/max(1, len(visible)))
        generation_index = 0
        for j, (fields, qty, spans) in enumerate(merged_rows(visible)):
            top = 610+j*height
            mid = top + height/2
            if depth == 1 or spans[0]:
                if generation_index%2:
                    box(x+6, top, width-12, height*(spans[0] or 1), "#eff5fc", 4)
                generation_index += 1
            if j:
                first = next((k for k in range(depth-1) if spans[k]), depth-1)
                start = offsets[first]
                box(x+start, top, width-start-10, 1, "#dce6ef", 0)
            for col, value in enumerate(fields):
                span = spans[col] if col < depth-1 else 1
                if span:
                    label(x+offsets[col], top+height*span/2, value, 21, NAVY, col==0,
                          width=offsets[col+1]-offsets[col]-6, drill=f"row-{i}-{j}-{col+1}")
            label(x+width-16, mid, f"{qty:,}", 23, BLUE, True, True, width-offsets[-1]-10, drill=f"row-{i}-{j}-{depth}")
        end()
        component("rest","其他与页码",x+6,914,width-12,40,True)
        box(x+10, 914, width-20, 1, "#ccdaeb", 0)
        label(x+15, 935, "其他", 21, MUTED, drill=f"rest-{i}")
        if view["pages"] > 1:
            label(x+85, 935, f'{view["page"]}/{view["pages"]} 页', 19, MUTED, width=width-204)
        label(x+width-16, 935, f'{totals[1]-view["covered"]:,}', 22, MUTED, True, True, 108, drill=f"rest-{i}")
        end()
        component("total","业务总计",x+6,955,width-12,42,True)
        box(x+6, 955, width-12, 42, "#e2edff", 7)
        label(x+15, 975, "总计", 22, NAVY, True, drill=f"stock-{i}")
        label(x+width-16, 975, f"{totals[1]:,}", 24, BLUE, True, True, 145, drill=f"stock-{i}")
        end()
    module("footer", "统计口径与补充指标", 44, 1014, 1832, 54)
    component("scope","统计口径",44,1020,445,41)
    label(46, 1040, scope, 21, MUTED, width=439)
    end()
    parts.append('<g data-feature="alerts">')
    for j,(line,code) in enumerate(zip(ops["views"]["长期预警"]["rows"],ops["views"]["长期预警"]["links"])):
        component(code,line[0],498+211*j,1020,209,41)
        label(500+211*j,1040,f"{line[0]}  {line[1]} {unit}",21,ORANGE if line[1] else MUTED,True,width=204,drill=code)
        end()
    parts.append("</g>")
    parts.append('<g data-feature="ages">')
    for j,(line,code) in enumerate(zip(ops["views"]["时长分布"]["rows"][:4],("age-0","age-1","age-2","age-3"))):
        component(code,line[0],496+158*j,1020,158,41)
        label(498+158*j,1040,f"{line[0]}  {line[1]}",19,MUTED,True,width=155,drill=code)
        end()
    parts.append("</g>")
    for x, category, count in [(1340, "持续预占", kept), (1605, "其他流出", other), (1874, "待核实", pending)]:
        component(category,category,x-205,1020,208,41)
        label(x, 1040, f"{category}  {count:,} {unit}", 22, MUTED, right=True, width=255, drill=category)
        end()
    parts.append("</g></svg>")
    return "".join(parts)
