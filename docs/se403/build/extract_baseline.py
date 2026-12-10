"""Extract text of the old report (.docx) and deck (.pptx) to Markdown.
Usage: python extract_baseline.py <docx> <pptx> <outdir>
"""
import sys
from pathlib import Path

from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE


def cell(c):
    return c.text.replace("\x0b", " ").replace("\n", " ").replace("|", r"\|").strip()


def table_md(t):
    rows = [[cell(c) for c in r.cells] for r in t.rows]
    if not rows:
        return ""
    w = max(len(r) for r in rows)
    rows = [r + [""] * (w - len(r)) for r in rows]
    out = ["| " + " | ".join(rows[0]) + " |", "|" + "---|" * w]
    out += ["| " + " | ".join(r) + " |" for r in rows[1:]]
    return "\n".join(out)


def report(path):
    doc = Document(path)
    out = []
    for el in doc.element.body.iterchildren():
        if el.tag.endswith("}p"):
            p = Paragraph(el, doc)
            txt = p.text.strip()
            if not txt:
                continue
            s = p.style.name if p.style is not None else ""
            if s.startswith("Heading ") and s[8:].isdigit():
                out.append("#" * int(s[8:]) + " " + txt)
            elif s == "Title":
                out.append("% " + txt)
            elif "List" in s:
                out.append("- " + txt)
            else:
                out.append(txt)
        elif el.tag.endswith("}tbl"):
            out.append(table_md(Table(el, doc)))
    return "\n\n".join(out) + "\n"


def shape_text(shapes, out):
    for sh in shapes:
        if sh.shape_type == MSO_SHAPE_TYPE.GROUP:
            shape_text(sh.shapes, out)
        elif sh.has_text_frame:
            for para in sh.text_frame.paragraphs:
                t = para.text.replace("\x0b", "\n").strip()
                if t:
                    out.append(t)
        elif getattr(sh, "has_table", False) and sh.has_table:
            out.append(table_md(sh.table))


def slides(path):
    out = []
    for i, s in enumerate(Presentation(path).slides, 1):
        lines = []
        shape_text(s.shapes, lines)
        out.append(f"<!-- Slide {i} -->\n" + "\n".join(lines))
        if s.has_notes_slide and s.notes_slide.notes_text_frame is not None:
            n = s.notes_slide.notes_text_frame.text.strip()
            if n:
                out.append("Notes:\n" + n)
    return "\n\n".join(out) + "\n"


if __name__ == "__main__":
    d, p, o = sys.argv[1:4]
    o = Path(o)
    o.mkdir(parents=True, exist_ok=True)
    (o / "report.md").write_text(report(d), encoding="utf-8")
    (o / "slides.md").write_text(slides(p), encoding="utf-8")
