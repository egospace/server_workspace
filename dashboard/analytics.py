"""Two-period membership, deduplication, ranking and cloud grouping."""
import re
from collections import defaultdict

from .schema import DIMS, EXITS, NAMES, PUBLIC


def split_public(row):
    if "公有云" not in row[10]:
        return row
    region = row[12]
    if region == "国内":
        cloud = PUBLIC[0]
    elif region == "海外" or any(area in region for area in ("香港", "澳门", "台湾", "港澳台")):
        cloud = PUBLIC[1]
    else:
        cloud = "公有云-区域待核实"
    return (*row[:10], cloud, *row[11:])


def exists(flag):
    if flag.lower() in {"0", "否", "不存在", "false", "无", "n"}:
        return False
    if flag.lower() in {"1", "是", "存在", "true", "有", "y"}:
        return True
    return None


def classify(rows, key):
    groups = defaultdict(list)
    for row in rows:
        groups[row[key]].append(row)
    result = {name: {} for name in NAMES}
    for identity, group in groups.items():
        old = [r for r in group if exists(r[13]) is True]
        new = [r for r in group if exists(r[14]) is True]
        if old:
            result["上期预占"][identity] = old
        if new:
            result["本期预占"][identity] = new
        if any(exists(r[13]) is None or exists(r[14]) is None for r in group):
            result["待核实"][identity] = group
        elif new:
            result["持续预占" if old else "新增预占"][identity] = new
        elif old:
            reasons = {next((name for name, states in EXITS.items() if r[15] in states), "待核实")
                       for r in old}
            reason = reasons.pop() if len(reasons) == 1 else "待核实"
            result[reason][identity] = old
    return result


NO_MODEL = "暂无机型"


def fill_resource_blanks(row):
    if row[8] and row[9]:
        return row
    return (*row[:8], row[8] or NO_MODEL, row[9] or NO_MODEL, *row[10:])


def resource_fields(row):
    return (row[7] or "未填写", *fill_resource_blanks(row)[8:10])


def generations(values):
    def natural(value):
        return (value != "未填写", tuple(int(s) if i % 2 else s.casefold()
                                        for i, s in enumerate(re.split(r"(\d+)", value))), value)
    return sorted(values, key=natural, reverse=True)


def resource_groups(rows, key):
    quantities = defaultdict(set)
    for row in rows:
        if exists(row[14]) is True:
            quantities[resource_fields(row)].add(row[key])
    return quantities


def priority(values):
    if not isinstance(values, list) or not all(isinstance(v, str) for v in values):
        raise ValueError("无效的自定义顺序")
    positions = {value: i for i, value in enumerate(values)}
    return lambda value: positions.get(value, len(values))


def ordered_leaders(ranking, order):
    """Reserve two public-cloud slots while allowing their display order to change."""
    rank = priority(order)
    ordered = sorted(ranking, key=lambda item: rank(item[0]))
    eligible = [name for name, _ in ordered if name not in PUBLIC][:3]
    leaders = [item for item in ordered if item[0] in PUBLIC or item[0] in eligible]
    return leaders + [item for item in ordered if item not in leaders]


def resource_order(combinations, order):
    if not isinstance(order, dict):
        raise ValueError("无效的分组顺序")
    ranks = [priority(order.get(name, [])) for name in ("代次", "服务", "Flavor")]
    generation_rank = priority(generations({fields[0] for fields in combinations}))

    # A single order may span several flavors of the same service.
    services = defaultdict(set)
    for fields, ids in combinations.items():
        services[fields[:2]].update(ids)

    def group_order(fields):
        result = [ranks[0](fields[0]), generation_rank(fields[0])]
        if len(fields) >= 2:
            result.extend((ranks[1](fields[1]), -len(services[fields[:2]]), fields[1]))
        if len(fields) == 3:
            result.extend((ranks[2](fields[2]), -len(combinations[fields]), fields[2]))
        return result
    return group_order


def cloud_view(rows, key, settings):
    """Choose the finest level that fits, or paginate the requested level."""
    if not isinstance(settings, dict):
        settings = {}
    limit = max(1, min(10, int(settings.get("limit", 10))))
    requested = int(settings.get("depth", 0))
    full = resource_groups(rows, key)
    options = [sorted({fields[i] for fields in full}) for i in range(3)]
    options[0] = generations(options[0])
    filters = settings.get("include", {})
    if not isinstance(filters, dict):
        raise ValueError("无效的资源筛选条件")
    choices = {}
    for index, name in enumerate(("代次", "服务", "Flavor")):
        if name in filters:
            values = filters[name]
            if not isinstance(values, list) or not all(isinstance(v, str) for v in values):
                raise ValueError("无效的资源筛选值")
            choices[index] = set(values)
    filtered = {fields: ids for fields, ids in full.items()
                if all(fields[i] in values for i, values in choices.items())}

    def aggregate(level):
        result = defaultdict(set)
        for fields, ids in filtered.items():
            result[fields[:level]].update(ids)
        return result

    depth = requested if requested in (1, 2, 3) else 3
    groups = filtered if depth == 3 else aggregate(depth)
    while not requested and len(groups) > limit and depth > 1:
        depth -= 1
        groups = aggregate(depth)
    order = settings.get("order", {})
    complete = [(fields, len(full[fields])) for fields in sorted(full, key=resource_order(full, order))]
    group_order = resource_order(filtered, order)

    ranking = sorted(groups, key=group_order)
    if settings.get("sort") == "quantity":
        # Select the largest combinations first, then merge like labels within the page.
        ranking.sort(key=lambda fields: -len(groups[fields]))
    pages = max(1, (len(ranking)+limit-1)//limit)
    page = min(pages, max(1, int(settings.get("page", 1))))
    start = (page-1)*limit
    visible = sorted(ranking[start:start+limit], key=group_order)
    covered = set()
    for fields in visible:
        covered.update(groups[fields])
    return complete, {
        "rows": [(fields, len(groups[fields])) for fields in visible],
        "depth": depth, "page": page, "pages": pages, "count": len(groups),
        "covered": len(covered), "full": len(full), "options": options,
        "covered_ids": covered, "matching_fields": filtered.keys(),
        "order": order,
    }
