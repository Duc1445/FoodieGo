#!/usr/bin/env python3
"""
Build the FoodieGo SE 403 Software Architecture Document (.docx) from Markdown.

  python docs/se403/build/build_report.py [--src DIR] [--results JSON] [--out DOCX] [--allow-missing]

Walks the fixed manifest in MANIFEST (see .superpowers/sdd/.../report-md-contract.md),
renders the supported Markdown subset, numbers figures automatically, and prints the
E1-E5 evidence table where a line `<!-- evidence-table -->` appears.
Pages: A4 portrait, A4 landscape for tables with 6+ columns.
"""

from __future__ import annotations

import json
import re
import argparse
import os
import sys
from pathlib import Path

from PIL import Image
import docx
from docx.enum.section import WD_ORIENT, WD_SECTION
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Inches, Pt, RGBColor


ROOT = Path(__file__).resolve().parents[3]
SRC_DIR = ROOT / "docs" / "se403" / "report"
DEFAULT_RESULTS = ROOT / "tests" / "perf" / "results" / "2026-12-10" / "results.json"
DEFAULT_OUT = Path(r"D:\Document\Lab1\FoodieGo_SE403_Architecture_Report.docx")

# Canonical Palette matching FoodieGo.docx & GoFood diagrams
NAVY_HEX = "1E3A5F"
TEAL_HEX = "0D9488"
SLATE_HEX = "334155"
MUTED_HEX = "64748B"
ZEBRA_HEX = "F8FAFC"
CODE_BG_HEX = "F1F5F9"
CALLOUT_BG_HEX = "F0FDFA"
FORMULA_BG_HEX = "F8FAFC"
BORDER_HEX = "CBD5E1"

NAVY_RGB = RGBColor(0x1E, 0x3A, 0x5F)
TEAL_RGB = RGBColor(0x0D, 0x94, 0x88)
SLATE_RGB = RGBColor(0x33, 0x41, 0x55)
MUTED_RGB = RGBColor(0x64, 0x74, 0x8B)
WHITE_RGB = RGBColor(0xFF, 0xFF, 0xFF)
CODE_RGB = RGBColor(0x0F, 0x17, 0x2A)

# Digital page geometry constants (inches)
PORTRAIT_W = 8.27
PORTRAIT_H = 11.69
PORTRAIT_LR = 0.50
PORTRAIT_TB = 0.60
PORTRAIT_CONTENT_W = round(PORTRAIT_W - 2 * PORTRAIT_LR, 2)  # 7.27"

LANDSCAPE_W = 11.69
LANDSCAPE_H = 8.27
LANDSCAPE_LR = 0.45
LANDSCAPE_TB = 0.55
LANDSCAPE_CONTENT_W = round(LANDSCAPE_W - 2 * LANDSCAPE_LR, 2)  # 10.79"

WIDE_W = 14.00
WIDE_H = 8.50
WIDE_LR = 0.45
WIDE_TB = 0.55
WIDE_CONTENT_W = round(WIDE_W - 2 * WIDE_LR, 2)  # 13.10"

# Body rows up to which a table is kept on one page: landscape pages hold a table with room to spare, portrait pages less.
SHORT_TABLE_ROWS_LANDSCAPE = 9
SHORT_TABLE_ROWS_PORTRAIT = 5


def set_run_font(
    run,
    font_name: str = "Segoe UI",
    size_pt: float = 10.0,
    color: RGBColor = SLATE_RGB,
    bold: bool = False,
    italic: bool = False,
) -> None:
    """Explicitly bind all four Word rFonts slots so Unicode math & Vietnamese render identically."""
    run.font.name = font_name
    run.font.size = Pt(size_pt)
    run.font.color.rgb = color
    run.bold = bold
    run.italic = italic
    r_pr = run._r.get_or_add_rPr()
    r_fonts = r_pr.find(qn("w:rFonts"))
    if r_fonts is None:
        r_fonts = OxmlElement("w:rFonts")
        r_pr.insert(0, r_fonts)
    r_fonts.set(qn("w:ascii"), font_name)
    r_fonts.set(qn("w:hAnsi"), font_name)
    r_fonts.set(qn("w:cs"), font_name)
    r_fonts.set(qn("w:eastAsia"), font_name)


def set_style_font(style, font_name: str = "Segoe UI") -> None:
    style.font.name = font_name
    r_pr = style.element.get_or_add_rPr()
    r_fonts = r_pr.find(qn("w:rFonts"))
    if r_fonts is None:
        r_fonts = OxmlElement("w:rFonts")
        r_pr.insert(0, r_fonts)
    r_fonts.set(qn("w:ascii"), font_name)
    r_fonts.set(qn("w:hAnsi"), font_name)
    r_fonts.set(qn("w:cs"), font_name)
    r_fonts.set(qn("w:eastAsia"), font_name)


def set_cell_shading(cell, hex_color: str) -> None:
    shading = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{hex_color}"/>')
    cell._tc.get_or_add_tcPr().append(shading)


def set_cell_width_twips(cell, width_in: float) -> None:
    twips = int(round(width_in * 1440))
    tc_pr = cell._tc.get_or_add_tcPr()
    existing = tc_pr.find(qn("w:tcW"))
    if existing is not None:
        tc_pr.remove(existing)
    tc_w = OxmlElement("w:tcW")
    tc_w.set(qn("w:w"), str(twips))
    tc_w.set(qn("w:type"), "dxa")
    tc_pr.append(tc_w)


def set_table_fixed_widths(table, col_widths_in: list[float]) -> None:
    """Enforce exact OOXML table width, fixed layout, and tblGrid so Word never squishes columns."""
    total_twips = sum(int(round(w * 1440)) for w in col_widths_in)
    tbl = table._tbl
    tbl_pr = tbl.tblPr

    # tblW
    old_w = tbl_pr.find(qn("w:tblW"))
    if old_w is not None:
        tbl_pr.remove(old_w)
    tbl_w = OxmlElement("w:tblW")
    tbl_w.set(qn("w:w"), str(total_twips))
    tbl_w.set(qn("w:type"), "dxa")
    tbl_pr.append(tbl_w)

    # tblLayout = fixed
    old_lay = tbl_pr.find(qn("w:tblLayout"))
    if old_lay is not None:
        tbl_pr.remove(old_lay)
    tbl_lay = OxmlElement("w:tblLayout")
    tbl_lay.set(qn("w:type"), "fixed")
    tbl_pr.append(tbl_lay)

    # tblGrid
    old_grid = tbl.find(qn("w:tblGrid"))
    if old_grid is not None:
        tbl.remove(old_grid)
    grid = OxmlElement("w:tblGrid")
    for w in col_widths_in:
        gc = OxmlElement("w:gridCol")
        gc.set(qn("w:w"), str(int(round(w * 1440))))
        grid.append(gc)
    tbl_pr.addnext(grid)


def set_cell_margins(cell, top=75, bottom=75, left=105, right=105) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_mar = OxmlElement("w:tcMar")
    for side, val in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        node = OxmlElement(f"w:{side}")
        node.set(qn("w:w"), str(val))
        node.set(qn("w:type"), "dxa")
        tc_mar.append(node)
    tc_pr.append(tc_mar)


def set_cell_borders(
    cell,
    top: tuple[str, int] | None = None,
    bottom: tuple[str, int] | None = None,
    left: tuple[str, int] | None = None,
    right: tuple[str, int] | None = None,
) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_borders = OxmlElement("w:tcBorders")
    for side, spec in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        edge = OxmlElement(f"w:{side}")
        if spec is None:
            edge.set(qn("w:val"), "nil")
        else:
            color, sz = spec
            edge.set(qn("w:val"), "single")
            edge.set(qn("w:sz"), str(sz))
            edge.set(qn("w:space"), "0")
            edge.set(qn("w:color"), color)
        tc_borders.append(edge)
    tc_pr.append(tc_borders)


def set_table_borders(table, color: str = BORDER_HEX, sz: int = 4) -> None:
    tbl_pr = table._tbl.tblPr
    borders = parse_xml(
        f'<w:tblBorders {nsdecls("w")}>'
        f'<w:top w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:bottom w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:left w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:right w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:insideH w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:insideV w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f"</w:tblBorders>"
    )
    tbl_pr.append(borders)


def set_row_cant_split(row) -> None:
    tr_pr = row._tr.get_or_add_trPr()
    tr_pr.append(OxmlElement("w:cantSplit"))


def set_row_header(row) -> None:
    tr_pr = row._tr.get_or_add_trPr()
    tr_pr.append(OxmlElement("w:tblHeader"))


def keep_row_with_next(row) -> None:
    """Word keeps a table row on the page of the next row when every paragraph in it is keep-with-next."""
    for cell in row.cells:
        for p in cell.paragraphs:
            p.paragraph_format.keep_with_next = True


def add_paragraph_bottom_border(paragraph, color: str = NAVY_HEX, sz: int = 8) -> None:
    p_pr = paragraph._p.get_or_add_pPr()
    p_bdr = parse_xml(
        f'<w:pBdr {nsdecls("w")}>'
        f'<w:bottom w:val="single" w:sz="{sz}" w:space="4" w:color="{color}"/>'
        f"</w:pBdr>"
    )
    p_pr.append(p_bdr)


def add_field_run(paragraph, field_name: str, font_size: float = 8.5, color: RGBColor = MUTED_RGB) -> None:
    run_begin = paragraph.add_run()
    set_run_font(run_begin, "Segoe UI", font_size, color)
    fld_begin = OxmlElement("w:fldChar")
    fld_begin.set(qn("w:fldCharType"), "begin")
    run_begin._r.append(fld_begin)

    run_instr = paragraph.add_run()
    set_run_font(run_instr, "Segoe UI", font_size, color)
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = f" {field_name} "
    run_instr._r.append(instr)

    run_sep = paragraph.add_run()
    set_run_font(run_sep, "Segoe UI", font_size, color)
    fld_sep = OxmlElement("w:fldChar")
    fld_sep.set(qn("w:fldCharType"), "separate")
    run_sep._r.append(fld_sep)

    run_val = paragraph.add_run("1")
    set_run_font(run_val, "Segoe UI", font_size, color)

    run_end = paragraph.add_run()
    set_run_font(run_end, "Segoe UI", font_size, color)
    fld_end = OxmlElement("w:fldChar")
    fld_end.set(qn("w:fldCharType"), "end")
    run_end._r.append(fld_end)


def get_current_content_width(doc: docx.Document) -> float:
    sec = doc.sections[-1]
    return round((sec.page_width - sec.left_margin - sec.right_margin) / 914400.0, 2)


def switch_page_mode(doc: docx.Document, mode: str) -> float:
    """Switch section orientation/width cleanly ('portrait', 'landscape', 'wide') with linked headers/footers."""
    cur_sec = doc.sections[-1]
    cur_w = round(cur_sec.page_width / 914400.0, 2)
    target = {
        "portrait": (PORTRAIT_W, PORTRAIT_H, PORTRAIT_LR, PORTRAIT_TB, WD_ORIENT.PORTRAIT),
        "landscape": (LANDSCAPE_W, LANDSCAPE_H, LANDSCAPE_LR, LANDSCAPE_TB, WD_ORIENT.LANDSCAPE),
        "wide": (WIDE_W, WIDE_H, WIDE_LR, WIDE_TB, WD_ORIENT.LANDSCAPE),
    }[mode]

    if abs(cur_w - target[0]) < 0.05:
        return get_current_content_width(doc)

    # A trailing page-break paragraph plus a next-page section break would leave a blank page.
    body = doc.element.body
    last = body[-2] if body[-1].tag == qn("w:sectPr") else body[-1]
    if last.tag == qn("w:p") and any(br.get(qn("w:type")) == "page" for br in last.iter(qn("w:br"))) and not "".join(last.itertext()).strip():
        body.remove(last)

    sec = doc.add_section(WD_SECTION.NEW_PAGE)
    sec.orientation = target[4]
    sec.page_width = Inches(target[0])
    sec.page_height = Inches(target[1])
    sec.left_margin = Inches(target[2])
    sec.right_margin = Inches(target[2])
    sec.top_margin = Inches(target[3])
    sec.bottom_margin = Inches(target[3])
    sec.different_first_page_header_footer = False
    sec.header.is_linked_to_previous = True
    sec.footer.is_linked_to_previous = True
    return get_current_content_width(doc)


def normalize_prose_symbols(text: str) -> str:
    """Convert raw ASCII arrows/inequalities in natural prose to clean typographic Unicode."""
    text = text.replace(" <-> ", " ↔ ")
    text = text.replace(" -> ", " → ")
    text = re.sub(r"(?<=\s)<=(?=\s|\d)", "≤", text)
    text = re.sub(r"(?<=\s)>=(?=\s|\d)", "≥", text)
    text = re.sub(r"(?<=\()<=(\s*\d)", r"≤\1", text)
    text = re.sub(r"(?<=\()>=(\s*\d)", r"≥\1", text)
    return text


LINK_RE = re.compile(r"\[([^\]]+)\]\(([^)]+)\)")
CODE = r"`[^`\n]+`"
# code spans are opaque; bold/italic may contain them; `*` needs a non-space inside the marker
INLINE_TOKEN_RE = re.compile(
    rf"({CODE}"
    rf"|\*\*(?=\S)(?:{CODE}|[^*`\n]|\*(?!\*))+?(?<=\S)\*\*"
    rf"|\*(?=[^\s*])(?:{CODE}|[^*`\n])+?(?<=\S)\*(?!\*))"
)


def add_formatted_runs(
    paragraph,
    text: str,
    base_size: float = 9.8,
    base_color: RGBColor = SLATE_RGB,
    base_bold: bool = False,
    base_italic: bool = False,
    base_font: str = "Segoe UI",
    code_color: RGBColor | None = None,
) -> None:
    """Render inline **bold**, *italic*, `code` and links (as `text (url)`) with explicit rFonts.

    code_color overrides the colour of `code` runs (table header cells are dark, so code must be light there).
    """
    text = text.replace("<br/>", "\n").replace("<br>", "\n")
    kw = dict(base_size=base_size, base_color=base_color, base_font=base_font, code_color=code_color)

    def plain(chunk: str) -> None:
        if chunk:
            chunk = normalize_prose_symbols(LINK_RE.sub(r"\1 (\2)", chunk))
            set_run_font(paragraph.add_run(chunk), base_font, base_size, base_color, base_bold, base_italic)

    pos = 0
    for m in INLINE_TOKEN_RE.finditer(text):
        plain(text[pos : m.start()])
        tok = m.group(0)
        if tok.startswith("`"):
            inner = tok[1:-1]
            if any(sym in inner for sym in ("×", "≈", "≤", "≥")):
                set_run_font(paragraph.add_run(inner), "Cambria Math", max(base_size, 9.5), code_color or NAVY_RGB, base_bold, False)
            else:
                set_run_font(paragraph.add_run(inner), "Consolas", max(base_size - 0.6, 7.8), code_color or CODE_RGB, base_bold, False)
        elif tok.startswith("**"):
            add_formatted_runs(paragraph, tok[2:-2], base_bold=True, base_italic=base_italic, **kw)
        else:
            add_formatted_runs(paragraph, tok[1:-1], base_bold=base_bold, base_italic=True, **kw)
        pos = m.end()
    plain(text[pos:])


def configure_styles(doc: docx.Document) -> None:
    section = doc.sections[0]
    section.orientation = WD_ORIENT.PORTRAIT
    section.page_width = Inches(PORTRAIT_W)
    section.page_height = Inches(PORTRAIT_H)
    section.top_margin = Inches(PORTRAIT_TB)
    section.bottom_margin = Inches(PORTRAIT_TB)
    section.left_margin = Inches(PORTRAIT_LR)
    section.right_margin = Inches(PORTRAIT_LR)
    section.different_first_page_header_footer = True

    normal = doc.styles["Normal"]
    set_style_font(normal, "Segoe UI")
    normal.font.size = Pt(9.8)
    normal.font.color.rgb = SLATE_RGB
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(4)
    normal.paragraph_format.line_spacing = 1.15

    for lvl, size, before, after, color in (
        ("Heading 1", 15.5, 12, 6, NAVY_RGB),
        ("Heading 2", 12.5, 10, 4, NAVY_RGB),
        ("Heading 3", 10.8, 8, 3, TEAL_RGB),
        ("Heading 4", 9.8, 6, 2, NAVY_RGB),
    ):
        st = doc.styles[lvl]
        set_style_font(st, "Segoe UI")
        st.font.size = Pt(size)
        st.font.bold = True
        st.font.color.rgb = color
        st.paragraph_format.space_before = Pt(before)
        st.paragraph_format.space_after = Pt(after)
        st.paragraph_format.keep_with_next = True

    hdr = section.header
    hp = hdr.paragraphs[0]
    hp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    hrun = hp.add_run("CMU-SE 403 | FoodieGo Software Architecture Document")
    set_run_font(hrun, "Segoe UI", 8.5, MUTED_RGB)
    add_paragraph_bottom_border(hp, color=BORDER_HEX, sz=4)

    ftr = section.footer
    fp = ftr.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.LEFT
    fr1 = fp.add_run("FoodieGo (Nguyễn Tấn Đức · Nguyễn Thế Huy · Nguyễn Văn Chinh)  |  Page ")
    set_run_font(fr1, "Segoe UI", 8.5, MUTED_RGB)
    add_field_run(fp, "PAGE", 8.5, MUTED_RGB)
    fr2 = fp.add_run(" of ")
    set_run_font(fr2, "Segoe UI", 8.5, MUTED_RGB)
    add_field_run(fp, "NUMPAGES", 8.5, MUTED_RGB)


def add_heading(doc: docx.Document, text: str, level: int = 1) -> docx.text.paragraph.Paragraph:
    clean_t = text
    p = doc.add_paragraph(style=f"Heading {level}")
    add_formatted_runs(
        p,
        clean_t,
        base_size={1: 15.5, 2: 12.5, 3: 10.8, 4: 9.8}[level],
        base_color=TEAL_RGB if level == 3 else NAVY_RGB,
        base_bold=True,
    )
    if level == 1:
        p.paragraph_format.page_break_before = True
        add_paragraph_bottom_border(p, color=NAVY_HEX, sz=8)
    return p


def add_callout_box(doc: docx.Document, lines: list[str], title: str | None = None) -> None:
    content_w = get_current_content_width(doc)
    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False
    set_table_fixed_widths(tbl, [content_w])
    cell = tbl.cell(0, 0)
    set_cell_width_twips(cell, content_w)
    set_cell_shading(cell, CALLOUT_BG_HEX)
    set_cell_margins(cell, top=95, bottom=95, left=160, right=140)
    set_cell_borders(
        cell,
        top=(BORDER_HEX, 4),
        bottom=(BORDER_HEX, 4),
        right=(BORDER_HEX, 4),
        left=(TEAL_HEX, 24),
    )
    set_row_cant_split(tbl.rows[0])

    first = True
    if title:
        p = cell.paragraphs[0]
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(3)
        add_formatted_runs(p, f"**{title}**", base_size=9.5, base_color=NAVY_RGB)
        first = False

    for raw in lines:
        stripped = raw.strip()
        if not stripped:
            continue
        p = cell.paragraphs[0] if first else cell.add_paragraph()
        first = False
        p.paragraph_format.space_before = Pt(1)
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.line_spacing = 1.12
        if stripped.startswith("- ") or stripped.startswith("* "):
            p.paragraph_format.left_indent = Inches(0.18)
            r_bul = p.add_run("• ")
            set_run_font(r_bul, "Segoe UI", 9.4, TEAL_RGB, bold=True)
            add_formatted_runs(p, stripped[2:].strip(), base_size=9.4, base_color=SLATE_RGB)
        else:
            add_formatted_runs(p, stripped, base_size=9.4, base_color=SLATE_RGB)

    sp = doc.add_paragraph()
    sp.paragraph_format.space_before = Pt(0)
    sp.paragraph_format.space_after = Pt(4)


def add_code_block(doc: docx.Document, code_lines: list[str]) -> None:
    content_w = get_current_content_width(doc)
    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False
    set_table_fixed_widths(tbl, [content_w])
    cell = tbl.cell(0, 0)
    set_cell_width_twips(cell, content_w)
    set_cell_shading(cell, CODE_BG_HEX)
    set_cell_margins(cell, top=85, bottom=85, left=130, right=130)
    set_cell_borders(
        cell,
        top=(BORDER_HEX, 4),
        bottom=(BORDER_HEX, 4),
        left=(NAVY_HEX, 12),
        right=(BORDER_HEX, 4),
    )

    p = cell.paragraphs[0]
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.line_spacing = 1.08
    run = p.add_run("\n".join(code_lines))
    set_run_font(run, "Consolas", 8.2, CODE_RGB)

    sp = doc.add_paragraph()
    sp.paragraph_format.space_before = Pt(0)
    sp.paragraph_format.space_after = Pt(4)


def compute_smart_col_widths(headers: list[str], rows: list[list[str]], total_w: float) -> list[float]:
    """Compute balanced proportional column widths with compact caps for metadata/ID columns."""
    ncols = len(headers)
    h_lower = [h.strip().lower() for h in headers]

    # Explicit tuned layouts for known dense SE 403 tables
    if ncols == 9 and "stimulus" in h_lower and "response measure" in h_lower:
        # QA Scenarios 9-col table on 13.10" wide digital landscape
        weights = [0.62, 1.10, 1.05, 1.75, 1.25, 1.20, 2.35, 1.90, 1.75]
        s = sum(weights)
        return [round(total_w * (w / s), 3) for w in weights]

    if ncols == 8 and "team member" in h_lower[0]:
        # Team Role & M0-M5 Matrix on 13.10" wide digital landscape
        weights = [1.25, 1.45, 1.45, 1.75, 1.95, 1.65, 1.90, 1.70]
        s = sum(weights)
        return [round(total_w * (w / s), 3) for w in weights]

    if ncols == 6 and h_lower[0] == "date" and "member" in h_lower[1]:
        # AI Usage Log on 10.79" landscape
        weights = [0.82, 1.15, 0.72, 2.15, 2.15, 3.80]
        s = sum(weights)
        return [round(total_w * (w / s), 3) for w in weights]

    if ncols == 6 and "current state" in h_lower[0]:
        # Order/Ride State Machine on 10.79" landscape
        weights = [1.35, 1.70, 1.35, 1.55, 1.85, 2.99]
        s = sum(weights)
        return [round(total_w * (w / s), 3) for w in weights]

    if ncols == 6 and h_lower[0] == "id" and "severity" in h_lower[2]:
        # ATAM Risk Register on 10.79" landscape
        weights = [0.65, 0.90, 0.85, 3.45, 1.35, 3.59]
        s = sum(weights)
        return [round(total_w * (w / s), 3) for w in weights]

    if ncols == 6 and h_lower[0] == "member" and "primary roles" in h_lower[1]:
        # Member Contribution Matrix on 10.79" landscape
        weights = [1.25, 1.55, 2.75, 2.45, 1.25, 1.54]
        s = sum(weights)
        return [round(total_w * (w / s), 3) for w in weights]

    # General smart content-driven sizing
    scores = []
    min_caps = []
    max_caps = []
    for c in range(ncols):
        hl = h_lower[c]
        vals = [len(re.sub(r"[`*]", "", headers[c]))] + [
            len(re.sub(r"[`*]", "", r[c])) if c < len(r) else 0 for r in rows
        ]
        vals_sorted = sorted(vals)
        p75 = vals_sorted[int(0.75 * (len(vals_sorted) - 1))]
        max_len = max(vals)

        if hl in ("#", "no", "no."):
            scores.append(4)
            min_caps.append(0.42)
            max_caps.append(0.55)
        elif hl in ("id", "status", "verdict", "result", "severity", "slides", "date", "tool", "type"):
            scores.append(max(min(max_len, 14), 7))
            min_caps.append(0.68)
            max_caps.append(1.15)
        elif hl in ("duration", "scenarios", "category", "member", "speaker", "segment"):
            scores.append(max(min(p75, 22), 10))
            min_caps.append(0.95)
            max_caps.append(1.65)
        else:
            scores.append(max(min(p75 * 0.85 + max_len * 0.15, 120), 16))
            min_caps.append(1.10)
            max_caps.append(total_w * 0.55)

    s = sum(scores)
    widths = [total_w * (x / s) for x in scores]
    # Clamp to min/max caps and re-normalize remaining slack
    for _ in range(4):
        widths = [max(min_caps[i], min(max_caps[i], widths[i])) for i in range(ncols)]
        diff = total_w - sum(widths)
        if abs(diff) < 0.01:
            break
        adjustable = [
            i for i in range(ncols)
            if (diff > 0 and widths[i] < max_caps[i]) or (diff < 0 and widths[i] > min_caps[i])
        ]
        if not adjustable:
            break
        adj_sum = sum(scores[i] for i in adjustable)
        for i in adjustable:
            widths[i] += diff * (scores[i] / adj_sum)

    widths = [round(w, 3) for w in widths]
    widths[-1] = round(total_w - sum(widths[:-1]), 3)
    return widths


def add_styled_table(
    doc: docx.Document,
    headers: list[str],
    rows: list[list[str]],
    col_widths_in: list[float] | None = None,
    font_size: float | None = None,
) -> docx.table.Table:
    ncols = len(headers)
    total_w = get_current_content_width(doc)

    if font_size is None:
        if ncols >= 7:
            font_size = 8.3
        elif ncols >= 5:
            font_size = 8.6
        else:
            font_size = 9.0

    if col_widths_in is None:
        col_widths_in = compute_smart_col_widths(headers, rows, total_w)
    else:
        # Scale provided proportional widths cleanly to current section content width
        s = sum(col_widths_in)
        col_widths_in = [round(total_w * (w / s), 3) for w in col_widths_in]
        col_widths_in[-1] = round(total_w - sum(col_widths_in[:-1]), 3)

    pad_h, pad_b = (55, 40) if ncols >= 7 else (80, 65)  # dense tables get tighter rows so they fit a page
    tbl = doc.add_table(rows=1 + len(rows), cols=ncols)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False
    set_table_fixed_widths(tbl, col_widths_in)
    set_table_borders(tbl, color=BORDER_HEX, sz=4)

    hdr_row = tbl.rows[0]
    set_row_header(hdr_row)
    set_row_cant_split(hdr_row)
    for c_idx, h_text in enumerate(headers):
        cell = hdr_row.cells[c_idx]
        set_cell_width_twips(cell, col_widths_in[c_idx])
        cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        set_cell_shading(cell, NAVY_HEX)
        set_cell_margins(cell, top=pad_h, bottom=pad_h, left=85, right=85)
        p = cell.paragraphs[0]
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        p.paragraph_format.line_spacing = 1.08
        add_formatted_runs(p, h_text.strip(), base_size=font_size, base_color=WHITE_RGB, base_bold=True, code_color=WHITE_RGB)

    for r_idx, row_vals in enumerate(rows):
        row = tbl.rows[r_idx + 1]
        set_row_cant_split(row)
        bg = ZEBRA_HEX if (r_idx % 2 == 1) else "FFFFFF"
        for c_idx in range(ncols):
            raw_val = row_vals[c_idx] if c_idx < len(row_vals) else ""
            cell = row.cells[c_idx]
            set_cell_width_twips(cell, col_widths_in[c_idx])
            cell.vertical_alignment = WD_ALIGN_VERTICAL.TOP
            set_cell_shading(cell, bg)
            set_cell_margins(cell, top=pad_b, bottom=pad_b, left=85, right=85)

            parts = [part.strip() for part in re.split(r"<br\s*/?>", raw_val) if part.strip()] or [""]
            for p_idx, part in enumerate(parts):
                p = cell.paragraphs[0] if p_idx == 0 else cell.add_paragraph()
                p.paragraph_format.space_before = Pt(0)
                p.paragraph_format.space_after = Pt(1.5 if p_idx < len(parts) - 1 else 0)
                p.paragraph_format.line_spacing = 1.12
                add_formatted_runs(p, part, base_size=font_size, base_color=SLATE_RGB)

    # The header never sits alone at a page bottom. A short table stays whole; a longer one never ends on a lone row.
    last = len(tbl.rows) - 1
    short = len(rows) <= (SHORT_TABLE_ROWS_LANDSCAPE if total_w > 9.0 else SHORT_TABLE_ROWS_PORTRAIT)
    short = short and len(tbl.columns) < 8  # wide tables with tall rows may not fit one page: let them start under their heading
    for k, row in enumerate(tbl.rows):
        if k == 0 or (short and k < last) or (k == last - 1 and last > 1):
            keep_row_with_next(row)

    sp = doc.add_paragraph()
    sp.paragraph_format.space_before = Pt(0)
    sp.paragraph_format.space_after = Pt(4)
    return tbl


def add_figure(doc: docx.Document, img_path: Path, fig_num: int, caption: str, target_width_in: float | None = None) -> None:
    content_w = get_current_content_width(doc)
    max_w = target_width_in if target_width_in is not None else min(content_w - 0.15, 7.05)
    with Image.open(img_path) as im:
        w_px, h_px = im.size
    aspect = h_px / max(w_px, 1)
    width_in = max_w
    height_in = width_in * aspect
    max_h = 6.2 if content_w > 9.0 else 7.8
    if height_in > max_h:
        height_in = max_h
        width_in = height_in / aspect

    p_img = doc.add_paragraph()
    p_img.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_img.paragraph_format.space_before = Pt(6)
    p_img.paragraph_format.space_after = Pt(3)
    p_img.paragraph_format.keep_with_next = True
    run = p_img.add_run()
    run.add_picture(str(img_path), width=Inches(width_in), height=Inches(height_in))

    p_cap = doc.add_paragraph()
    p_cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_cap.paragraph_format.space_before = Pt(0)
    p_cap.paragraph_format.space_after = Pt(8)
    r_num = p_cap.add_run(f"Figure {fig_num}. ")
    set_run_font(r_num, "Segoe UI", 9.0, NAVY_RGB, bold=True)
    add_formatted_runs(p_cap, caption, base_size=9.0, base_color=MUTED_RGB, base_italic=True)


def split_md_table_row(line: str) -> list[str]:
    line = line.strip()
    if line.startswith("|"):
        line = line[1:]
    if line.endswith("|"):
        line = line[:-1]
    cells = re.split(r"(?<!\\)\|", line)
    return [c.replace(r"\|", "|").strip() for c in cells]


def is_md_separator_row(line: str) -> bool:
    cells = split_md_table_row(line)
    return bool(cells) and all(re.match(r"^:?-{2,}:?$", c.replace(" ", "")) for c in cells if c != "")


def table_page_mode(ncols: int) -> str:
    if ncols >= 9:
        return "wide"
    if ncols >= 6:
        return "landscape"
    return "portrait"


def peek_upcoming_wide_table(lines: list[str], start_idx: int) -> str | None:
    """Check if a heading is directly followed (within 0-1 short intro paragraph) by a >=5 col table."""
    n = len(lines)
    j = start_idx + 1
    non_empty_blocks = 0
    while j < n and non_empty_blocks <= 2:
        s = lines[j].strip()
        if not s or re.match(r"^---+$", s):
            j += 1
            continue
        if s.startswith("#"):
            # Allow one immediate child subheading (e.g. ## 1. -> ### 1.1 -> Table)
            non_empty_blocks += 1
            j += 1
            continue
        if "|" in s and j + 1 < n and is_md_separator_row(lines[j + 1]):
            ncols = len(split_md_table_row(s))
            return table_page_mode(ncols) if ncols >= 6 else None
        if s.startswith("```") or s.startswith(">") or s.startswith("$$"):
            return None
        # Short intro paragraph
        non_empty_blocks += 1
        while j < n and lines[j].strip() and not lines[j].strip().startswith("#") and "|" not in lines[j]:
            j += 1
    return None

def trailing_note(lines: list[str], start: int) -> tuple[str, int] | None:
    """A single short plain paragraph that follows a table and is itself followed by a heading (or the end)."""
    n = len(lines)
    j = start
    while j < n and not lines[j].strip():
        j += 1
    if j >= n or re.match(r"^(#|>|```|<!--|\||!\[|---|\s*([-*]|\d+\.)\s)", lines[j]):
        return None
    k = j
    while k < n and lines[k].strip():
        k += 1
    nxt = k
    while nxt < n and not lines[nxt].strip():
        nxt += 1
    text = " ".join(s.strip() for s in lines[j:k])
    if len(text) > 400 or (nxt < n and not lines[nxt].lstrip().startswith("#")):
        return None
    return text, k


# ---------------------------------------------------------------------------
# Markdown rendering
# ---------------------------------------------------------------------------

IMG_RE = re.compile(r"^!\[(.*)\]\((.+)\)$")
PAGEBREAK = "<!-- pagebreak -->"
EVIDENCE = "<!-- evidence-table -->"


class Ctx:
    """Per-build state: figure counter, input paths, flags."""

    def __init__(self, src: Path, results: Path | None, allow_missing: bool):
        self.src = src
        self.results = results
        self.allow_missing = allow_missing
        self.fig = 0


def warn(msg: str) -> None:
    print(f"warning: {msg}", file=sys.stderr)


def add_plain_para(doc, text: str, size: float = 9.8, color: RGBColor = SLATE_RGB, italic: bool = False) -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(4.5)
    add_formatted_runs(p, text, base_size=size, base_color=color, base_italic=italic)


def figure_from_md(doc, ctx: Ctx, md_dir: Path, caption: str, rel: str) -> None:
    path = (md_dir / rel).resolve()
    if not path.is_file():
        warn(f"missing figure {rel} (referenced from {md_dir})")
        add_plain_para(doc, f"[missing figure: {Path(rel).name}]", color=RGBColor(0xB9, 0x1C, 0x1C), italic=True)
        return
    ctx.fig += 1
    add_figure(doc, path, ctx.fig, caption)


def render_markdown(doc, md_text: str, ctx: Ctx, md_dir: Path, heading_offset: int = 0, skip_first_h1: bool = False) -> None:
    """Render the contract's Markdown subset into the document."""
    lines = md_text.splitlines()
    i, n = 0, len(lines)
    skipped = not skip_first_h1
    in_auto_wide = False
    heads: list[tuple[str, int]] = []  # headings wait until body text follows, so a section break can go before them

    def flush_heads() -> None:
        for text_h, lvl_h in heads:
            add_heading(doc, text_h, level=lvl_h)
        heads.clear()

    while i < n:
        line = lines[i]
        stripped = line.strip()

        if not stripped or re.match(r"^---+$", stripped):
            i += 1
            continue

        if not stripped.startswith("#"):
            flush_heads()

        if stripped == PAGEBREAK:
            doc.add_page_break()
            i += 1
            continue

        if stripped == EVIDENCE:
            build_json_evidence_summary(doc, ctx)
            i += 1
            continue

        m = IMG_RE.match(stripped)
        if m:
            figure_from_md(doc, ctx, md_dir, m.group(1).strip(), m.group(2).strip())
            i += 1
            continue

        if not skipped and stripped.startswith("# "):
            skipped = True
            i += 1
            continue

        if stripped.startswith("```"):
            i += 1
            code_lines = []
            while i < n and not lines[i].strip().startswith("```"):
                code_lines.append(lines[i])
                i += 1
            i += 1
            add_code_block(doc, code_lines)
            continue

        if stripped.startswith(">"):
            quote = []
            while i < n and lines[i].strip().startswith(">"):
                quote.append(lines[i].strip()[1:].strip())
                i += 1
            add_callout_box(doc, quote)
            continue

        if "|" in stripped and i + 1 < n and is_md_separator_row(lines[i + 1]):
            headers = split_md_table_row(stripped)
            i += 2
            t_rows = []
            while i < n and lines[i].strip().startswith("|"):
                t_rows.append(split_md_table_row(lines[i]))
                i += 1
            mode = table_page_mode(len(headers))
            switched = False
            if mode != "portrait" and not in_auto_wide:
                switch_page_mode(doc, mode)
                switched = True
            add_styled_table(doc, headers, t_rows)
            if in_auto_wide or switched:
                j = i
                while j < n and not lines[j].strip():
                    j += 1
                same_next = (
                    j + 1 < n
                    and "|" in lines[j]
                    and is_md_separator_row(lines[j + 1])
                    and table_page_mode(len(split_md_table_row(lines[j]))) == mode
                )
                if not same_next:
                    note = trailing_note(lines, i)
                    if note:  # a short closing note stays with its table instead of owning a portrait page
                        add_plain_para(doc, note[0])
                        i = note[1]
                    switch_page_mode(doc, "portrait")
                    in_auto_wide = False
            continue

        hm = re.match(r"^(#{1,4})\s+(.+)$", stripped)
        if hm:
            lvl = min(len(hm.group(1)) + heading_offset, 4)
            if not in_auto_wide:
                upcoming = peek_upcoming_wide_table(lines, i)
                if upcoming is not None:
                    switch_page_mode(doc, upcoming)
                    in_auto_wide = True
            flush_heads()
            heads.append((hm.group(2).strip(), lvl))
            i += 1
            continue

        bm = re.match(r"^(\s*)[-*]\s+(.+)$", line)
        nm = re.match(r"^(\s*)(\d+\.)\s+(.+)$", line)
        if bm or nm:
            indent = len((bm or nm).group(1))
            text_item = (bm.group(2) if bm else nm.group(3)).strip()
            while i + 1 < n:  # continuation lines are indented under the item
                nxt = lines[i + 1]
                if nxt.strip() and nxt.startswith("  ") and not re.match(r"^\s*([-*]|\d+\.)\s+", nxt):
                    text_item += " " + nxt.strip()
                    i += 1
                else:
                    break
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = Inches((0.22 if bm else 0.25) + 0.22 * (indent // 2))
            p.paragraph_format.first_line_indent = Inches(-0.14 if bm else -0.22)
            p.paragraph_format.space_before = Pt(1)
            p.paragraph_format.space_after = Pt(2.5)
            label = ("•  " if indent < 2 else "◦  ") if bm else f"{nm.group(2)} "
            r = p.add_run(label)
            set_run_font(r, "Segoe UI", 9.6, TEAL_RGB if bm else NAVY_RGB, bold=True)
            add_formatted_runs(p, text_item, base_size=9.6)
            i += 1
            continue

        para = [stripped]
        while i + 1 < n:
            nxt = lines[i + 1]
            ns = nxt.strip()
            if (
                not ns
                or ns.startswith(("#", ">", "```", "<!--"))
                or IMG_RE.match(ns)
                or re.match(r"^---+$", ns)
                or ("|" in ns and i + 2 < n and is_md_separator_row(lines[i + 2]))
                or re.match(r"^\s*([-*]|\d+\.)\s+", nxt)
            ):
                break
            para.append(ns)
            i += 1
        add_plain_para(doc, " ".join(para))
        i += 1

    flush_heads()
    if in_auto_wide:
        switch_page_mode(doc, "portrait")


# ---------------------------------------------------------------------------
# Front matter
# ---------------------------------------------------------------------------

def front_title(doc, text: str) -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(6)
    add_formatted_runs(p, text, base_size=15.5, base_color=NAVY_RGB, base_bold=True)
    add_paragraph_bottom_border(p)


def build_cover_page(doc) -> None:
    content_w = get_current_content_width(doc)
    banner = doc.add_table(rows=1, cols=1)
    banner.alignment = WD_TABLE_ALIGNMENT.CENTER
    banner.autofit = False
    set_table_fixed_widths(banner, [content_w])
    cell = banner.cell(0, 0)
    set_cell_width_twips(cell, content_w)
    set_cell_shading(cell, NAVY_HEX)
    set_cell_margins(cell, top=180, bottom=180, left=200, right=200)
    set_cell_borders(cell, bottom=(TEAL_HEX, 36))

    def line(par, text, size, color, bold=False, before=0, after=0):
        par.paragraph_format.space_before = Pt(before)
        par.paragraph_format.space_after = Pt(after)
        set_run_font(par.add_run(text), "Segoe UI", size, color, bold=bold)

    line(cell.paragraphs[0], "DUY TAN UNIVERSITY  ·  INTERNATIONAL SCHOOL", 9.5, RGBColor(0xE2, 0xE8, 0xF0), after=2)
    line(cell.add_paragraph(), "CMU-SE 403: SOFTWARE ARCHITECTURE", 10.0, RGBColor(0x99, 0xF6, 0xE4), bold=True, after=2)
    line(cell.add_paragraph(), "FoodieGo: Real-Time Food Delivery and Motorbike Rides", 22.0, WHITE_RGB, bold=True, before=8, after=2)
    line(cell.add_paragraph(), "Software Architecture Document", 16.0, WHITE_RGB, bold=True, after=4)
    line(cell.add_paragraph(), "Da Nang launch, Hue expansion", 11.5, RGBColor(0xE2, 0xE8, 0xF0), before=4)

    doc.add_paragraph().paragraph_format.space_after = Pt(10)
    p = doc.add_paragraph()
    set_run_font(p.add_run("DOCUMENT CONTROL"), "Segoe UI", 10.0, NAVY_RGB, bold=True)
    add_styled_table(
        doc,
        ["Attribute", "Specification"],
        [
            ["Course", "CMU-SE 403: Software Architecture"],
            ["Lecturer", "@ManNguyen"],
            ["Baseline", "`FoodieGo.docx`, FoodieGo Software Architecture Document v1.0 (25/11/2026)"],
            ["Language", "English"],
            ["Date", "Da Nang, December 2026"],
        ],
        col_widths_in=[2.1, 5.17],
        font_size=9.2,
    )
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(6)
    set_run_font(p.add_run("PROJECT TEAM"), "Segoe UI", 10.0, NAVY_RGB, bold=True)
    add_styled_table(
        doc,
        ["Team Member", "Assigned SE 403 Roles", "Primary Ownership"],
        [
            ["**Nguyễn Tấn Đức**", "Lead Architect & Prototype Lead",
             "Constraints, load math, ASR-1..5, tactics, C4 and deployment views, ADR-001/003/006/008/009, ATAM v2 redesign, core mobility services"],
            ["**Nguyễn Thế Huy**", "QA/Test Lead & Prototype Co-Lead",
             "QA-01..08 scenarios, utility tree, ADR-005, ATAM risks RK-01..06, load tests, measured evidence and charts"],
            ["**Nguyễn Văn Chinh**", "Requirements Owner & Documentation Owner",
             "Stage 0 assumptions, BG-01..05, stakeholders, UC-01..10, Decree 13/2023, state machine and sequence narratives, ADR-002/004/007, R1–R10 closure, report and deck"],
        ],
        col_widths_in=[1.65, 1.95, 3.67],
        font_size=9.0,
    )
    doc.add_page_break()


def add_toc(doc) -> None:
    """Insert a TOC field; office.ps1 -UpdateToc fills it."""
    front_title(doc, "Table of Contents")
    p = doc.add_paragraph()
    for kind, text in (("begin", None), ("instr", ' TOC \\o "1-2" \\h \\z \\u '), ("separate", None), ("text", "Table of contents: open in Word and update fields (F9)."), ("end", None)):
        r = p.add_run()
        set_run_font(r, "Segoe UI", 9.8, SLATE_RGB)
        if kind == "instr":
            el = OxmlElement("w:instrText")
            el.set(qn("xml:space"), "preserve")
            el.text = text
            r._r.append(el)
        elif kind == "text":
            r.text = text
        else:
            el = OxmlElement("w:fldChar")
            el.set(qn("w:fldCharType"), kind)
            r._r.append(el)
    doc.add_page_break()


def build_crossref(doc) -> None:
    front_title(doc, "Requirement Cross-Reference")
    add_plain_para(doc, "Each SE 403 deliverable and where this document covers it.")
    add_styled_table(
        doc,
        ["Course deliverable", "Where", "What it contains"],
        [
            ["Stage 0: kickoff", "Section 0", "Team roles, architectural assumptions ASM-01..10"],
            ["Milestone 1: drivers", "Section 1", "Business goals, load math, QA-01..08 scenarios, utility tree"],
            ["Milestone 2: design", "Section 2", "Tactics, technology comparisons, C4 views, state machine, sequences"],
            ["Architecture decisions", "Section 3", "ADR-001 to ADR-009 and the report-to-repository numbering map"],
            ["Milestone 3: ATAM", "Section 4", "Shortened ATAM, architecture v2, R1–R10 status"],
            ["Milestone 4: prototype", "Section 5", "Merged FoodieGo stack and measured QA evidence E1–E5"],
            ["Milestone 5: lessons", "Section 6", "Lessons learned, postmortem, presentation plan"],
            ["AI usage log", "Appendix A", "Entries for every team member"],
            ["Oral defense", "Appendix B", "Question bank by Bloom level"],
            ["Contribution", "Appendix C", "Team member contribution and peer review"],
            ["Submission checklist", "Appendix D", "Pre-submission checklist"],
        ],
        col_widths_in=[2.0, 1.2, 4.07],
        font_size=9.0,
    )
    doc.add_page_break()


# ---------------------------------------------------------------------------
# Measured evidence (E1-E5) from results.json
# ---------------------------------------------------------------------------

def _pct(v: float) -> str:
    return f"{v * 100 if v <= 1 else v:.2f}%"


def evidence_rows(data: dict) -> list[list[str]]:
    def g(d, *keys):
        for k in keys:
            d = d.get(k) if isinstance(d, dict) else None
        return d

    def num(v, fmt="{:,.0f}"):
        return fmt.format(v) if isinstance(v, (int, float)) else "n/a"

    e = {k: data.get(k) or {} for k in ("E1", "E2", "E3", "E4", "E5")}
    step = (e["E1"].get("steps") or [{}])[-1]
    spec = [
        ("E1 Position flood (QA-06)", "≥ 1,000 accepted pings/s; map p95 ≤ 2,000 ms",
         f"{num(step.get('acceptedPerS'))}/s, map p95 {num(g(step, 'mapLatencyMs', 'p95'))} ms at {num(step.get('drivers'))} target / {num(step.get('online'))} online drivers"),
        ("E2 Lunch peak (QA-01, QA-07)", "Match p95 ≤ 10 s to ASSIGNED; errors < 1%",
         f"p95 {num(g(e['E2'], 'assignedMs', 'p95'), '{:,.0f}')} ms, errors {_pct(e['E2']['errorRate']) if isinstance(e['E2'].get('errorRate'), (int, float)) else 'n/a'}"),
        ("E3 Dispatcher kill (QA-03, QA-08)", "No double assignment; reclaim ≤ 10 s; all settled within 60 s",
         f"double-assigned {num(e['E3'].get('doubleAssignedOrders'))}, reclaim {num(e['E3'].get('reclaimMs'))} ms, settled in {num(e['E3'].get('settledWithinS'), '{:,.1f}')} s"),
        ("E4 Dead zone and Hue (QA-02, QA-04)", "No trip cancelled; replay ≤ 5 s; Hue without code change; 0 leaks",
         f"trip {e['E4'].get('tripOutcome', 'n/a')}, replay {num(e['E4'].get('replayMs'))} ms, leaks {num(g(e['E4'], 'hue', 'crossCityLeaks'))}"),
        ("E5 Chat failure (QA-05)", "≥ 99.9% of orders succeed",
         _pct(e["E5"]["successRate"]) if isinstance(e["E5"].get("successRate"), (int, float)) else "n/a"),
    ]
    rows = []
    for (name, target, measured), key in zip(spec, ("E1", "E2", "E3", "E4", "E5")):
        met = e[key].get("met")
        rows.append([name, target, measured if e[key] else "not run", "Met" if met is True else "Not met" if e[key] else "Not run"])
    return rows


def build_json_evidence_summary(doc, ctx: Ctx) -> None:
    """E1-E5 table from the results JSON, or a visible placeholder when it does not exist."""
    if ctx.results is None or not ctx.results.is_file():
        warn("results JSON not found; inserting placeholder")
        add_plain_para(doc, "Results pending.", italic=True, color=MUTED_RGB)
        return
    data = json.loads(ctx.results.read_text(encoding="utf-8"))
    add_styled_table(doc, ["Experiment (QA)", "Target", "Measured", "Result"], evidence_rows(data), col_widths_in=[1.9, 2.3, 2.3, 0.77])


# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------

MANIFEST = [
    "00-kickoff.md", "01-drivers.md", "02-design.md", "@adr-intro",
    *[f"adr/ADR-00{k}.md" for k in range(1, 10)], "adr/mapping.md",
    "03-atam.md", "04-prototype-evidence.md", "05-lessons-defense.md", "06-presentation-plan.md",
    "ai-log.md", "appendices.md",
]
ADR_INTRO = (
    "This section holds the nine Architecture Decision Records. Each one lists the alternatives, the reasons "
    "for the choice, the consequences and the conditions for revisiting it. The last entry maps report numbers "
    "to the ADR files in the repository."
)


def build_document(ctx: Ctx, out: Path) -> None:
    doc = docx.Document()
    configure_styles(doc)
    build_cover_page(doc)
    add_toc(doc)
    build_crossref(doc)

    adr_n = 0
    for rel in MANIFEST:
        if rel == "@adr-intro":
            add_heading(doc, "Section 3. Architecture Decision Records (ADR-001 to ADR-009)", level=1)
            add_plain_para(doc, ADR_INTRO)
            continue
        path = ctx.src / rel
        is_adr = rel.startswith("adr/")
        if is_adr:
            adr_n += 1
        if not path.is_file():  # only reachable with --allow-missing
            add_plain_para(doc, f"Section pending. ({rel})", italic=True, color=MUTED_RGB)
            continue
        text = path.read_text(encoding="utf-8")
        if is_adr:
            first = next((l for l in text.splitlines() if l.startswith("# ")), f"# {rel}")[2:].strip()
            add_heading(doc, f"3.{adr_n} {first}", level=2)
            render_markdown(doc, text, ctx, path.parent, heading_offset=1, skip_first_h1=True)
        else:
            render_markdown(doc, text, ctx, path.parent)

    out.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(out))
    print(f"Saved: {out} ({out.stat().st_size:,} bytes), {ctx.fig} figures")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--src", type=Path, default=SRC_DIR)
    ap.add_argument("--results", type=Path, default=None, help="results JSON (default: tests/perf/results/2026-12-10/results.json)")
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    ap.add_argument("--allow-missing", action="store_true", help="testing only: render 'Section pending.' for missing files")
    a = ap.parse_args()

    out = a.out.resolve()
    lab1 = DEFAULT_OUT.parent
    if os.path.normcase(str(out.parent)) == os.path.normcase(str(lab1)) and os.path.normcase(str(out)) != os.path.normcase(str(DEFAULT_OUT)):
        print(f"error: refusing to write {out}; the only file allowed in {lab1} is {DEFAULT_OUT.name}", file=sys.stderr)
        return 1

    src = a.src.resolve()
    missing = [r for r in MANIFEST if not r.startswith("@") and not (src / r).is_file()]
    if missing and not a.allow_missing:
        print("error: missing manifest files under " + str(src) + ":\n  " + "\n  ".join(missing), file=sys.stderr)
        return 1

    build_document(Ctx(src, (a.results or DEFAULT_RESULTS), a.allow_missing), out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
