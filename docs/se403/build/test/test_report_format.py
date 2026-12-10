"""Format checks on the built SE 403 report: Times New Roman 13 pt, TOC and lists, live captions, page setup."""
import sys
import tempfile
import unittest
from pathlib import Path

import docx
from docx.enum.section import WD_ORIENT
from docx.oxml.ns import qn

BUILD = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BUILD))
import build_report as br  # noqa: E402

ALLOWED_FONTS = {"Times New Roman", "Consolas"}  # Consolas only for code


class ReportFormat(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.ctx = br.Ctx(br.SRC_DIR, br.DEFAULT_RESULTS, False)
        out = Path(cls.tmp.name) / "report.docx"
        br.build_document(cls.ctx, out)
        cls.doc = docx.Document(str(out))
        cls.body = cls.doc.element.body

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def instr(self):
        return [" ".join(i.text.split()) for i in self.body.iter(qn("w:instrText"))]

    def test_normal_style_is_times_13(self):
        normal = self.doc.styles["Normal"]
        self.assertEqual(normal.font.name, "Times New Roman")
        self.assertEqual(normal.font.size.pt, 13)

    def test_heading_sizes(self):
        st = self.doc.styles
        self.assertEqual((st["Heading 1"].font.size.pt, st["Heading 1"].font.bold), (14, True))
        self.assertEqual((st["Heading 2"].font.size.pt, st["Heading 2"].font.bold), (13, True))
        self.assertEqual((st["Heading 3"].font.size.pt, st["Heading 3"].font.bold, st["Heading 3"].font.italic), (13, True, True))
        self.assertEqual(st["Caption"].font.size.pt, 12)

    def test_only_times_and_code_fonts(self):
        parts = [self.doc.element, self.doc.styles.element]
        for sec in self.doc.sections:
            parts += [sec.header._element, sec.footer._element]
        used = set()
        for part in parts:
            for rf in part.iter(qn("w:rFonts")):
                used.update(v for k, v in rf.attrib.items() if "theme" not in k.lower())
                self.assertFalse([k for k in rf.attrib if "theme" in k.lower()], "theme font overrides the name")
        self.assertLessEqual(used, ALLOWED_FONTS)

    def test_three_toc_fields_and_front_headings_outside_toc(self):
        toc = [i for i in self.instr() if i.startswith("TOC")]
        self.assertEqual(toc, ['TOC \\o "1-2" \\h \\z \\u', 'TOC \\h \\z \\c "Figure"', 'TOC \\h \\z \\c "Table"'])
        for p in self.doc.paragraphs:
            if p.text in ("Table of Contents", "List of Figures", "List of Tables"):
                self.assertFalse(p.style.name.startswith("Heading"), p.text)
                self.assertEqual(p.style.name, "TOC Heading")

    def test_captions_use_seq_fields(self):
        seq = self.instr()
        self.assertEqual(sum(i.startswith("SEQ Figure") for i in seq), self.ctx.fig)
        self.assertEqual(sum(i.startswith("SEQ Table") for i in seq), self.ctx.tbl)
        self.assertGreater(self.ctx.fig, 0)
        self.assertGreater(self.ctx.tbl, 0)
        caps = [p for p in self.doc.paragraphs if p.style.name == "Caption"]
        self.assertEqual(len(caps), self.ctx.fig + self.ctx.tbl)
        self.assertTrue(all(p.text.startswith(("Figure ", "Table ")) for p in caps))

    def test_table_captions_sit_above_their_table(self):
        for tbl in self.body.iter(qn("w:tbl")):
            prev = tbl.getprevious()
            if prev is not None and prev.tag == qn("w:p") and "SEQ Table" in "".join(prev.itertext()) + "".join(i.text for i in prev.iter(qn("w:instrText"))):
                style = prev.find(qn("w:pPr")).find(qn("w:pStyle")).get(qn("w:val"))
                self.assertEqual(style, "Caption")

    def test_page_setup_and_title_page(self):
        s = self.doc.sections[0]
        self.assertEqual((s.page_width.twips, s.page_height.twips), (11906, 16838))
        self.assertEqual((s.top_margin.twips, s.bottom_margin.twips, s.left_margin.twips, s.right_margin.twips), (1134, 1134, 1984, 1134))
        self.assertEqual((s.header_distance.twips, s.footer_distance.twips), (567, 454))
        self.assertTrue(s.different_first_page_header_footer)
        self.assertTrue(any(sec.orientation == WD_ORIENT.LANDSCAPE for sec in self.doc.sections))

    def test_cover(self):
        paras = self.doc.paragraphs
        self.assertEqual(paras[0].text, "DUY TAN UNIVERSITY")
        self.assertTrue(paras[1]._p.findall(".//" + qn("w:drawing")), "logo in paragraph 1")
        self.assertEqual(paras[2].text, "INTERNATIONAL SCHOOL")
        self.assertEqual(paras[3].paragraph_format.space_before.twips, 1701)
        self.assertTrue(paras[7].text.startswith("Team members:"))
        self.assertEqual(paras[10].text, "Da Nang, December 2026")


if __name__ == "__main__":
    unittest.main()
