"""Run with python -m unittest discover -s tests."""
import unittest
from io import BytesIO
from xml.etree import ElementTree

from openpyxl import load_workbook
from dashboard.analytics import split_public
from dashboard.drilldown import drill_data, export_excel
from dashboard.operations import operations
from dashboard.report import build_report
from dashboard.presentation.board import render
from dashboard.schema import FIELDS
from dashboard.storage import InvalidRows, normalize, read_rows, sample_csv


def analyze(source, key):
    rows = [split_public(r) for r in source]
    report = build_report(rows, key, 10, {})
    drill = drill_data(rows, report, key, {r[:2]:r for r in source})
    return operations(rows,report,key,drill,[set(),set()],set()), drill


class OperationsTests(unittest.TestCase):
    def test_board_parts_and_shares(self):
        rows = read_rows(sample_csv())
        ops, _ = analyze(rows,0)
        report = build_report([split_public(r) for r in rows],0,10,{})
        vector = render(report.stats,report.panels,report.additions,"台","截止日期","统计口径",ops)
        root = ElementTree.fromstring(vector)
        self.assertIn("数量 / 占比",vector)
        self.assertNotIn("净增 / 环比",vector)
        self.assertNotIn("转化率",vector)
        for parent in root.findall(".//*[@data-key]"):
            parts = [part.attrib["data-part"] for part in parent.findall(".//*[@data-part]")]
            self.assertTrue(parts)
            self.assertEqual(len(parts),len(set(parts)))
        chart = root.find(".//*[@data-key='stock']//*[@data-part='distribution']")
        bar = chart.find("{*}g[@data-drill='stock-0']")
        self.assertAlmostEqual(float(bar[1].get("width"))/float(bar[0].get("width")),28/65)

    def test_example(self):
        ops, drill = analyze(read_rows(sample_csv()),0)
        self.assertEqual(ops["metrics"], [109,65,28,30,13,0,"27.5%"])
        self.assertEqual(ops["gap"], 12)
        self.assertEqual(ops["issues"],12)
        view = ops["views"]["业务对比"]
        for row,code in zip(view["rows"],view["links"]):
            for col,target in ops["cellLinks"][code].items():
                self.assertEqual(row[col],len({drill["rows"][i][0] for i in drill["groups"][target][2]}))

    def test_thresholds(self):
        example = read_rows(sample_csv())[0]
        rows = [(str(i),str(i),*example[2:5],str(d),*example[6:13],"TRUE","TRUE",*example[15:])
                for i,d in enumerate((0,7,8,15,16,30,31,60,61,90,91,-1))]
        ops,_ = analyze(rows,0)
        self.assertEqual([r[1] for r in ops["views"]["时长分布"]["rows"]],[2,2,2,5,1])
        self.assertEqual([r[1] for r in ops["views"]["长期预警"]["rows"]],[5,3,1])
        ops,_ = analyze([(r[0],"one",*r[2:]) for r in rows],1)
        self.assertEqual([r[1] for r in ops["views"]["时长分布"]["rows"]],[0,0,0,1,0])

    def test_duplicate_conflict(self):
        r = read_rows(sample_csv())[0]
        duplicates=set()
        self.assertEqual(normalize([FIELDS,r,r],duplicates),[r])
        self.assertEqual(duplicates,{r[:2]})
        with self.assertRaises(InvalidRows) as caught:
            normalize([FIELDS,r,(*r[:2],"other",*r[3:])])
        self.assertEqual(caught.exception.issues[0][0],3)

    def test_export(self):
        row = list(read_rows(sample_csv())[0])
        row[0:3] = ["0001","same","=1+1"]
        row[10:13] = ["业务公有云","张","香港"]
        other = row.copy()
        other[0],other[9] = "0002","other"
        blob=export_excel(dict(rows=[row,other],dims=[10,9],key=1,bundle=True))
        book=load_workbook(BytesIO(blob))
        self.assertEqual(book.sheetnames,["汇总","资源透视","原始明细"])
        self.assertEqual(book["资源透视"]["A2"].value,"公有云-海外")
        self.assertEqual(book["资源透视"]["C4"].value,1)
        self.assertEqual(book["原始明细"]["A2"].value,"0001")
        self.assertEqual(book["原始明细"]["C2"].data_type,"s")
