"""Build the shared report data for the slide, editor and detail tables."""
import json
from collections import defaultdict
from dataclasses import dataclass

from .analytics import classify, cloud_view, ordered_leaders
from .schema import DIMS, NAMES, PUBLIC


@dataclass
class Report:
    stats: dict
    panels: list
    resources: list
    additions: list
    all_additions: list
    grouped: list
    incoming_order: list
    stock_order: list


def build_report(selected, key, dimension, query):
    stats = classify(selected, key)
    incoming = defaultdict(set)
    for group in stats["新增预占"].values():
        for row in group:
            cloud = row[DIMS["云业务"]] or "未填写"
            incoming[cloud].add(row[0])
    additions = sorted(((cloud, len(ids)) for cloud, ids in incoming.items()),
                       key=lambda item: (-item[1], item[0]))
    all_additions = additions
    settings = json.loads(query.get("表格", "{}"))
    if not isinstance(settings, dict) or not isinstance(settings.get("__sort", {}), dict):
        raise ValueError("无效的表格配置")
    cloud_order = settings.get("__sort", {})
    pinned = [(cloud, len(incoming[cloud])) for cloud in PUBLIC]
    default_in = pinned + [item for item in additions if item[0] not in PUBLIC]
    ranked = ordered_leaders(default_in, cloud_order.get("in", []))
    additions = ranked[:5]
    if len(ranked) > 5:
        remaining = set()
        for cloud, _ in ranked[5:]:
            remaining.update(incoming[cloud])
        additions.append(("其他", len(remaining)))

    def counts_for(subset):
        counts = classify(subset, key)
        return [len(counts[n]) for n in NAMES]

    def rank_by(indexes, source):
        groups = defaultdict(list)
        for row in source:
            groups[tuple(row[i] or "未填写" for i in indexes)].append(row)
        ranking = [(group, counts_for(subset)) for group, subset in groups.items()]
        ranking.sort(key=lambda item: (-item[1][1], -item[1][0], item[0]))
        return ranking, groups

    cloud_index = DIMS["云业务"]
    clouds, cloud_groups = rank_by([cloud_index], selected)
    cloud_counts = dict(clouds)
    default_stock = [(name, 0) for name in PUBLIC]
    default_stock.extend((group[0], counts[1]) for group, counts in clouds if counts[1] and group[0] not in PUBLIC)
    ordered_stock = ordered_leaders(default_stock, cloud_order.get("stock", []))
    leaders = [(name,) for name, _ in ordered_stock[:5]]
    top_clouds = [(group, cloud_counts.get(group, [0]*len(NAMES))) for group in leaders]
    tail = [row for group, subset in cloud_groups.items() if group not in leaders for row in subset]
    panels = []
    resources = []
    for group, totals in top_clouds:
        name = group[0]
        current_rows, view = cloud_view(cloud_groups[group], key, settings.get(name, {}))
        panels.append((name, totals, view))
        resources.append((name, totals, current_rows))
    if tail:
        panels.append(("其他", counts_for(tail), None))
    grouped = clouds if dimension == cloud_index else rank_by([dimension], selected)[0]
    return Report(stats, panels, resources, additions, all_additions, grouped,
                  [name for name, _ in ranked], [name for name, _ in ordered_stock])
