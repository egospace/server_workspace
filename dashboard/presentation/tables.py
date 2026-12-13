from html import escape
from itertools import groupby


def table(headers, records):
    def line(values, tag):
        return "<tr>" + "".join(f"<{tag}>{escape(str(v))}</{tag}>" for v in values) + "</tr>"
    body = "".join(line(row, "td") for row in records)
    return ('<div class="scroll"><table><thead>' + line(headers, "th") +
            "</thead><tbody>" + body + "</tbody></table></div>" +
            ("" if body else "<p>当前筛选下没有记录</p>"))


def merged_rows(resources):
    """Return the span at each group start, zero on continuation rows."""
    spans = [[0, 0] for _ in resources]
    for column in range(len(resources[0][0])-1 if resources else 0):
        start = 0
        for _, group in groupby(resources, key=lambda item: item[0][:column+1]):
            length = sum(1 for _ in group)
            spans[start][column] = length
            start += length
    for (fields, qty), span in zip(resources, spans):
        yield fields, qty, span


def resource_table(resources):
    if not resources:
        return "<p>本期无预占</p>"
    body = []
    for fields, qty, spans in merged_rows(resources):
        cells = "".join(f'<td rowspan="{span}">{escape(value)}</td>'
                        for value, span in zip(fields, spans) if span)
        body.append(f"<tr>{cells}<td>{escape(fields[2])}</td><td>{qty:,}</td></tr>")
    return ('<div class="scroll"><table><thead><tr><th>代次</th><th>服务</th>'
            '<th>Flavor</th><th>数量</th></tr></thead><tbody>' +
            "".join(body) + "</tbody></table></div>")
