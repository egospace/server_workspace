import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from dashboard import archive as ar, workspace
from dashboard.storage import read_rows,sample_csv
from dashboard.analytics import classify


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        db=patch.object(ar,"DB",Path(temp.name)/"a.db")
        db.start()
        self.addCleanup(db.stop)
        self.rows=read_rows(sample_csv())

    def test_versions(self):
        with ar.connect() as db:
            a=ar.archive(db,"a",b"a",self.rows)
            self.assertEqual(a,ar.archive(db,"again",b"a",self.rows))
            b=ar.archive(db,"b",b"b",self.rows)
            self.assertNotEqual(a,b)
            with self.assertRaises(ValueError): ar.compare(db,a,b)
            rows=[(*r[:17],"2026-12-20") for r in self.rows if r[14]=="FALSE"]
            c=ar.archive(db,"c",b"c",rows)
            stats=classify(ar.compare(db,b,c),0)
            self.assertEqual(len(stats["待核实"]),65)
            self.assertEqual(len(list(ar.timeline(db))),2)
            self.assertEqual(ar.load(db,a)[1],self.rows)

    def test_follow(self):
        r=next(r for r in self.rows if r[14]=="TRUE")
        with ar.connect() as db:
            ar.archive(db,"a",b"a",self.rows)
        with ar.connect() as db:
            ar.track(db,[r[:2]],{"负责人":"A"},r[17])
        with ar.connect() as db:
            ar.archive(db,"b",b"b",[(*r[:13],"TRUE","FALSE","转交付",r[17],"2026-12-20")])
            self.assertEqual(ar.follow_list(db)[0]["observed"],"转交付")
            with self.assertRaises(PermissionError):
                workspace.run(db,("viewer","只读"),dict(action="track"))
            self.assertTrue(workspace.run(db,("admin","管理员"),dict(action="backup")).startswith(b"SQLite"))

    def test_remove_database_only(self):
        file=ar.DB.parent/"input.xlsx"
        file.write_bytes(b"original workbook")
        files={file.name:file}
        with ar.connect() as db:
            vid=ar.archive(db,file.name,file.read_bytes(),self.rows)
        for action in ("remove","restore","remove","purge"):
            with ar.connect() as db:
                ar.recycle(db,vid,action,"tester")
                self.assertEqual(ar.available_files(db,files),files if action=="restore" else {})
                self.assertEqual(len(list(ar.timeline(db))),int(action=="restore"))
                self.assertEqual(file.read_bytes(),b"original workbook")
        with ar.connect() as db:
            with self.assertRaises(ValueError):ar.archive(db,file.name,file.read_bytes(),self.rows)
            self.assertIsNone(db.execute("SELECT raw FROM versions WHERE id=?",(vid,)).fetchone())
