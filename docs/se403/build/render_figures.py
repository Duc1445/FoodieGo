#!/usr/bin/env python3
"""
CMU-SE 403 | FoodieGo: architecture diagram renderer (Pillow) for the merged system.

Usage:
  python docs/se403/build/render_figures.py --diagrams   # 8 architecture PNGs
  python docs/se403/build/render_figures.py --check      # exit 1 if a PNG is missing or < 20 KB
  python docs/se403/build/render_figures.py --charts <results.json>   # 6 result charts; --check --charts-too also checks them
  python docs/se403/build/render_figures.py --slides      # 6 slide-only diagrams in figures/slides/ (large text, for the deck)
"""

from __future__ import annotations

import argparse
import json
import math
import re
import os
from pathlib import Path
from typing import Iterable, List, Optional, Sequence, Tuple

from PIL import Image, ImageDraw, ImageFont

ROOT_DIR = Path(__file__).resolve().parents[3]
DIAGRAMS_DIR = ROOT_DIR / "docs" / "se403" / "figures"
EXPECTED = ["c4-l1-context", "c4-l2-container", "c4-l3-dispatch", "deployment",
            "seq-matching-offer", "seq-gps-realtime", "state-machine", "utility-tree"]

# 2x supersampling factor for crisp anti-aliased shapes, curves, and arrowheads
SCALE = 2

# Canonical Color Palette (matches FoodieGo.docx Section 2 + GoFood v2 Teal accent)
C_BG = "#FFFFFF"
C_HEADER_BG = "#F8FAFC"
C_HEADER_ACCENT = "#0F172A"
C_TEXT = "#0F172A"
C_TEXT_MUTED = "#475569"
C_TEXT_LIGHT = "#64748B"

C_GREY_SYNC = "#475569"     # Synchronous HTTP/REST or WebSocket
C_BLUE_DATA = "#2563EB"     # Data access (PostgreSQL 15 / Redis 7 GEO & Fencing Locks)
C_ORANGE_EVENT = "#EA580C"  # Asynchronous events (RabbitMQ 3 / Redis Streams & PubSub)
C_TEAL_V2 = "#0D9488"       # NEW in GoFood v2 accent border/badge
C_RED_ERR = "#DC2626"       # Rejected / Failed / Fault
C_AMBER = "#D97706"         # Warning / Timeout / (M,H)
C_GREEN = "#059669"         # Pass / Delivered

C_V1_FILL = "#F8FAFC"
C_V1_BORDER = "#64748B"
C_V2_FILL = "#F0FDFA"
C_DATA_FILL = "#EFF6FF"
C_BUS_FILL = "#FFF7ED"
C_EXT_FILL = "#F1F5F9"
C_ZONE_FILL = "#F8FAFC"
C_TEAL_ZONE_FILL = "#F0FDFA"
C_AMBER_FILL = "#FFFBEB"
C_RED_FILL = "#FEF2F2"


def _find_font(candidates: Sequence[str], size: int) -> ImageFont.FreeTypeFont:
    font_dir = Path("C:/Windows/Fonts")
    for name in candidates:
        p = font_dir / name
        if p.exists():
            return ImageFont.truetype(str(p), size=size * SCALE)
    return ImageFont.load_default()


class Fonts:
    def __init__(self) -> None:
        self.title = _find_font(["segoeuib.ttf", "arialbd.ttf", "arial.ttf"], 28)
        self.subtitle = _find_font(["segoeui.ttf", "arial.ttf"], 16)
        self.zone = _find_font(["segoeuib.ttf", "arialbd.ttf", "arial.ttf"], 17)
        self.card_title = _find_font(["segoeuib.ttf", "arialbd.ttf", "arial.ttf"], 16)
        self.card_body = _find_font(["segoeui.ttf", "arial.ttf"], 13)
        self.mono = _find_font(["consola.ttf", "segoeui.ttf", "arial.ttf"], 13)
        self.mono_bold = _find_font(["consolab.ttf", "segoeuib.ttf", "arial.ttf"], 13)
        self.badge = _find_font(["segoeuib.ttf", "arialbd.ttf", "arial.ttf"], 11)
        self.edge = _find_font(["segoeuib.ttf", "arialbd.ttf", "arial.ttf"], 13)
        self.edge_sub = _find_font(["segoeui.ttf", "arial.ttf"], 12)
        self.legend = _find_font(["segoeuib.ttf", "arialbd.ttf", "arial.ttf"], 13)
        self.legend_sub = _find_font(["segoeui.ttf", "arial.ttf"], 13)


FONTS = Fonts()


def S(val: float) -> int:
    return int(round(val * SCALE))


def SP(pt: Tuple[float, float]) -> Tuple[int, int]:
    return (S(pt[0]), S(pt[1]))


def SBOX(box: Tuple[float, float, float, float]) -> Tuple[int, int, int, int]:
    return (S(box[0]), S(box[1]), S(box[2]), S(box[3]))


def new_canvas(w: int, h: int) -> Tuple[Image.Image, ImageDraw.ImageDraw]:
    img = Image.new("RGB", (S(w), S(h)), C_BG)
    draw = ImageDraw.Draw(img)
    return img, draw


def finish_canvas(img: Image.Image, out_path: Path, w: int, h: int) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    resized = img.resize((w, h), Image.Resampling.LANCZOS)
    resized.save(out_path, format="PNG", optimize=True)


def text_size(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont) -> Tuple[int, int]:
    bbox = draw.multiline_textbbox((0, 0), text, font=font, spacing=S(4))
    return bbox[2] - bbox[0], bbox[3] - bbox[1]


def draw_round_rect(
    draw: ImageDraw.ImageDraw,
    box: Tuple[float, float, float, float],
    radius: float = 12,
    fill: str = "#FFFFFF",
    outline: Optional[str] = None,
    width: float = 2,
) -> None:
    draw.rounded_rectangle(
        SBOX(box),
        radius=S(radius),
        fill=fill,
        outline=outline,
        width=S(width) if outline else 0,
    )


def draw_dashed_line(
    draw: ImageDraw.ImageDraw,
    p1: Tuple[float, float],
    p2: Tuple[float, float],
    color: str,
    width: float = 2.5,
    dash: float = 10,
    gap: float = 7,
) -> None:
    x1, y1 = p1
    x2, y2 = p2
    dx, dy = x2 - x1, y2 - y1
    dist = math.hypot(dx, dy)
    if dist < 1e-3:
        return
    ux, uy = dx / dist, dy / dist
    cur = 0.0
    while cur < dist:
        nxt = min(cur + dash, dist)
        sx, sy = x1 + ux * cur, y1 + uy * cur
        ex, ey = x1 + ux * nxt, y1 + uy * nxt
        draw.line([SP((sx, sy)), SP((ex, ey))], fill=color, width=S(width))
        cur += dash + gap


def draw_dashed_rect(
    draw: ImageDraw.ImageDraw,
    box: Tuple[float, float, float, float],
    color: str,
    width: float = 2,
    fill: Optional[str] = None,
    radius: float = 14,
) -> None:
    if fill:
        draw.rounded_rectangle(SBOX(box), radius=S(radius), fill=fill)
    x1, y1, x2, y2 = box
    r = min(radius, (x2 - x1) / 4, (y2 - y1) / 4)
    draw_dashed_line(draw, (x1 + r, y1), (x2 - r, y1), color, width, 10, 6)
    draw_dashed_line(draw, (x2, y1 + r), (x2, y2 - r), color, width, 10, 6)
    draw_dashed_line(draw, (x2 - r, y2), (x1 + r, y2), color, width, 10, 6)
    draw_dashed_line(draw, (x1, y2 - r), (x1, y1 + r), color, width, 10, 6)
    # Corner arcs
    d_arc = 2 * r
    draw.arc(SBOX((x1, y1, x1 + d_arc, y1 + d_arc)), 180, 270, fill=color, width=S(width))
    draw.arc(SBOX((x2 - d_arc, y1, x2, y1 + d_arc)), 270, 360, fill=color, width=S(width))
    draw.arc(SBOX((x2 - d_arc, y2 - d_arc, x2, y2)), 0, 90, fill=color, width=S(width))
    draw.arc(SBOX((x1, y2 - d_arc, x1 + d_arc, y2)), 90, 180, fill=color, width=S(width))


def draw_arrowhead(
    draw: ImageDraw.ImageDraw,
    tip: Tuple[float, float],
    from_pt: Tuple[float, float],
    color: str,
    length: float = 13,
    half_width: float = 5.5,
) -> None:
    dx = tip[0] - from_pt[0]
    dy = tip[1] - from_pt[1]
    dist = math.hypot(dx, dy)
    if dist < 1e-3:
        return
    ux, uy = dx / dist, dy / dist
    px, py = -uy, ux
    bx, by = tip[0] - ux * length, tip[1] - uy * length
    p_left = (bx + px * half_width, by + py * half_width)
    p_right = (bx - px * half_width, by - py * half_width)
    draw.polygon([SP(tip), SP(p_left), SP(p_right)], fill=color)


def draw_pill(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    text: str,
    fill: str,
    text_color: str,
    border: Optional[str] = None,
    font: Optional[ImageFont.FreeTypeFont] = None,
    pad_x: float = 10,
    pad_y: float = 6,
) -> Tuple[float, float, float, float]:
    f = font or FONTS.badge
    bbox = draw.multiline_textbbox((0, 0), text, font=f, spacing=S(4), align="center")
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    w = tw / SCALE + pad_x * 2
    h = th / SCALE + pad_y * 2
    box = (cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)
    draw_round_rect(draw, box, radius=min(12, h / 2), fill=fill, outline=border, width=1.6 if border else 0)
    draw.multiline_text(
        (S(cx) - tw // 2 - bbox[0], S(cy) - th // 2 - bbox[1]),
        text,
        fill=text_color,
        font=f,
        align="center",
        spacing=S(4),
    )
    return box


def draw_arrow(
    draw: ImageDraw.ImageDraw,
    points: Sequence[Tuple[float, float]],
    color: str = C_GREY_SYNC,
    dashed: bool = False,
    width: float = 2.6,
    bidirectional: bool = False,
    label: Optional[str] = None,
    label_pos: Optional[Tuple[float, float]] = None,
    label_t: float = 0.5,
    label_bg: str = "#FFFFFF",
    label_border: Optional[str] = None,
    head_len: float = 13,
    label_font: Optional[ImageFont.FreeTypeFont] = None,
    label_pad: Tuple[float, float] = (9, 4),
) -> None:
    pts = list(points)
    if len(pts) < 2:
        return
    # Draw segments
    for i in range(len(pts) - 1):
        p1, p2 = pts[i], pts[i + 1]
        if dashed:
            draw_dashed_line(draw, p1, p2, color=color, width=width, dash=10, gap=6)
        else:
            draw.line([SP(p1), SP(p2)], fill=color, width=S(width))

    # Arrowhead at end
    draw_arrowhead(draw, pts[-1], pts[-2], color=color, length=head_len)
    if bidirectional:
        draw_arrowhead(draw, pts[0], pts[1], color=color, length=head_len)

    if label:
        if label_pos is not None:
            lx, ly = label_pos
        else:
            # Interpolate along total path length
            seg_lens = [math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(len(pts) - 1)]
            total = sum(seg_lens) or 1.0
            target = total * label_t
            acc = 0.0
            lx, ly = pts[0]
            for i, sl in enumerate(seg_lens):
                if acc + sl >= target or i == len(seg_lens) - 1:
                    frac = (target - acc) / (sl or 1.0)
                    frac = max(0.0, min(1.0, frac))
                    lx = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * frac
                    ly = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * frac
                    break
                acc += sl
        draw_pill(
            draw,
            lx,
            ly,
            label,
            fill=label_bg,
            text_color=color if color != C_GREY_SYNC else C_TEXT,
            border=label_border or color,
            font=label_font or FONTS.edge,
            pad_x=label_pad[0],
            pad_y=label_pad[1],
        )


def draw_header(draw: ImageDraw.ImageDraw, w: int, title: str, subtitle: str, tag: str = "CMU-SE 403 | FoodieGo") -> None:
    draw.rectangle(SBOX((0, 0, w, 92)), fill=C_HEADER_BG)
    draw.rectangle(SBOX((0, 0, w, 6)), fill=C_TEAL_V2)
    draw.line([SP((0, 92)), SP((w, 92))], fill="#CBD5E1", width=S(1.5))
    draw.text(SP((40, 18)), title, fill=C_TEXT, font=FONTS.title)
    draw.text(SP((40, 56)), subtitle, fill=C_TEXT_MUTED, font=FONTS.subtitle)
    draw_pill(draw, w - 155, 48, tag, fill=C_V2_FILL, text_color=C_TEAL_V2, border=C_TEAL_V2, font=FONTS.legend, pad_x=14, pad_y=6)


def draw_legend(
    draw: ImageDraw.ImageDraw,
    w: int,
    y_top: float,
    extra_item: Optional[Tuple[str, str, str]] = None,
) -> None:
    box = (40, y_top, w - 40, y_top + 74)
    draw_round_rect(draw, box, radius=10, fill="#F8FAFC", outline="#CBD5E1", width=1.8)
    draw.text(SP((58, y_top + 27)), "LEGEND:", fill=C_TEXT, font=FONTS.legend)

    items = [
        ("sync", C_GREY_SYNC, "Sync HTTP or WebSocket"),
        ("data", C_BLUE_DATA, "Data (Postgres / Redis GEO, locks)"),
        ("event", C_ORANGE_EVENT, "Async events (RabbitMQ / Redis pub/sub)"),
        ("v2", C_TEAL_V2, "New: location, dispatch, realtime"),
    ]
    if extra_item:
        items.append(extra_item)

    # Measure exact widths so legend items NEVER overlap
    rendered = []
    total_items_w = 0.0
    for kind, color, text in items:
        tw, th = text_size(draw, text, FONTS.legend_sub)
        icon_w = 56.0 if kind in ("v2", "err", "amber", "warn") else 46.0
        item_w = icon_w + 10.0 + tw / SCALE
        rendered.append((kind, color, text, icon_w, item_w, th / SCALE))
        total_items_w += item_w

    start_x = 148.0
    end_x = w - 60.0
    avail_w = end_x - start_x
    gap = max(14.0, (avail_w - total_items_w) / max(1, len(rendered) - 1))
    # If slightly tight with 5 items, scale gap cleanly
    cur_x = start_x
    y_mid = y_top + 37
    for kind, color, text, icon_w, item_w, th_px in rendered:
        if kind == "sync":
            draw_arrow(draw, [(cur_x, y_mid), (cur_x + 42, y_mid)], color=color, dashed=False, width=3, head_len=10)
        elif kind == "data":
            draw_arrow(draw, [(cur_x, y_mid), (cur_x + 42, y_mid)], color=color, dashed=False, width=3, head_len=10)
        elif kind == "event":
            draw_arrow(draw, [(cur_x, y_mid), (cur_x + 42, y_mid)], color=color, dashed=True, width=3, head_len=10)
        elif kind == "v2":
            draw_round_rect(draw, (cur_x, y_mid - 12, cur_x + 54, y_mid + 12), radius=6, fill=C_V2_FILL, outline=C_TEAL_V2, width=2.2)
            draw.text(SP((cur_x + 14, y_mid - 7)), "NEW", fill=C_TEAL_V2, font=FONTS.badge)
        elif kind == "err":
            draw_round_rect(draw, (cur_x, y_mid - 12, cur_x + 54, y_mid + 12), radius=6, fill=C_RED_FILL, outline=C_RED_ERR, width=2.2)
            draw.text(SP((cur_x + 15, y_mid - 7)), "ERR", fill=C_RED_ERR, font=FONTS.badge)
        elif kind == "warn":
            draw_round_rect(draw, (cur_x, y_mid - 12, cur_x + 54, y_mid + 12), radius=6, fill=C_AMBER_FILL, outline=C_AMBER, width=2.2)
            draw.text(SP((cur_x + 11, y_mid - 7)), "RETRY", fill=C_AMBER, font=FONTS.badge)
        elif kind == "amber":
            draw_round_rect(draw, (cur_x, y_mid - 12, cur_x + 54, y_mid + 12), radius=6, fill=C_AMBER_FILL, outline=C_AMBER, width=2.2)
            draw.text(SP((cur_x + 11, y_mid - 7)), "(M,H)", fill=C_AMBER, font=FONTS.badge)
        tx = cur_x + icon_w + 8
        draw.text(SP((tx, y_mid - th_px / 2 - 1)), text, fill=C_TEXT, font=FONTS.legend_sub)
        cur_x += item_w + gap


def draw_card(
    draw: ImageDraw.ImageDraw,
    box: Tuple[float, float, float, float],
    title: str,
    lines: Sequence[str],
    v2: bool = False,
    fill: Optional[str] = None,
    border: Optional[str] = None,
    badge: Optional[str] = None,
    badge_color: Optional[str] = None,
    port: Optional[str] = None,
    center: bool = True,
) -> None:
    x1, y1, x2, y2 = box
    f = fill or (C_V2_FILL if v2 else C_V1_FILL)
    b = border or (C_TEAL_V2 if v2 else C_V1_BORDER)
    bw = 2.6 if v2 else 2.0
    draw_round_rect(draw, box, radius=12, fill=f, outline=b, width=bw)

    # Top accent bar for v2 or colored cards
    if v2:
        draw.rounded_rectangle(SBOX((x1, y1, x2, y1 + 8)), radius=S(4), fill=b)

    badge_txt = badge or ("NEW" if v2 else None)
    if badge_txt:
        bc = badge_color or b
        draw_pill(draw, x2 - 42, y1 + 20, badge_txt, fill="#FFFFFF", text_color=bc, border=bc, font=FONTS.badge, pad_x=7, pad_y=3)
    if port:
        draw_pill(draw, x1 + 42, y1 + 20, port, fill="#E2E8F0", text_color=C_TEXT, border="#94A3B8", font=FONTS.badge, pad_x=7, pad_y=3)

    cx = (x1 + x2) / 2
    title_y = y1 + (34 if (badge_txt or port) else 18)
    tw, th = text_size(draw, title, FONTS.card_title)
    if center:
        draw.multiline_text((S(cx) - tw // 2, S(title_y)), title, fill=C_TEXT, font=FONTS.card_title, align="center")
    else:
        draw.multiline_text(SP((x1 + 16, title_y)), title, fill=C_TEXT, font=FONTS.card_title)

    body_y = title_y + th / SCALE + 8
    body_text = "\n".join(lines)
    if body_text:
        bw_t, _ = text_size(draw, body_text, FONTS.card_body)
        if center:
            draw.multiline_text((S(cx) - bw_t // 2, S(body_y)), body_text, fill=C_TEXT_MUTED, font=FONTS.card_body, align="center", spacing=S(4))
        else:
            draw.multiline_text(SP((x1 + 16, body_y)), body_text, fill=C_TEXT_MUTED, font=FONTS.card_body, spacing=S(4))


def draw_cylinder(
    draw: ImageDraw.ImageDraw,
    box: Tuple[float, float, float, float],
    title: str,
    lines: Sequence[str],
    v2: bool = False,
    fill: str = C_DATA_FILL,
    border: str = C_BLUE_DATA,
) -> None:
    x1, y1, x2, y2 = box
    eh = 22
    draw.rectangle(SBOX((x1, y1 + eh / 2, x2, y2 - eh / 2)), fill=fill)
    draw.arc(SBOX((x1, y2 - eh, x2, y2)), 0, 180, fill=border, width=S(2.4))
    draw.pieslice(SBOX((x1, y2 - eh, x2, y2)), 0, 180, fill=fill)
    draw.arc(SBOX((x1, y2 - eh, x2, y2)), 0, 180, fill=border, width=S(2.4))
    draw.line([SP((x1, y1 + eh / 2)), SP((x1, y2 - eh / 2))], fill=border, width=S(2.4))
    draw.line([SP((x2, y1 + eh / 2)), SP((x2, y2 - eh / 2))], fill=border, width=S(2.4))
    draw.ellipse(SBOX((x1, y1, x2, y1 + eh)), fill="#DBEAFE" if not v2 else "#CCFBF1", outline=border, width=S(2.4))
    if v2:
        draw_pill(draw, x2 - 44, y1 + 34, "NEW", fill="#FFFFFF", text_color=C_TEAL_V2, border=C_TEAL_V2, font=FONTS.badge, pad_x=6, pad_y=2)

    cx = (x1 + x2) / 2
    tw, th = text_size(draw, title, FONTS.card_title)
    ty = y1 + eh + 10
    draw.multiline_text((S(cx) - tw // 2, S(ty)), title, fill=C_TEXT, font=FONTS.card_title, align="center")
    body = "\n".join(lines)
    if body:
        bw_t, _ = text_size(draw, body, FONTS.card_body)
        draw.multiline_text((S(cx) - bw_t // 2, S(ty) + th + S(6)), body, fill=C_TEXT_MUTED, font=FONTS.card_body, align="center", spacing=S(4))


def draw_actor(
    draw: ImageDraw.ImageDraw,
    box: Tuple[float, float, float, float],
    title: str,
    lines: Sequence[str],
) -> None:
    x1, y1, x2, y2 = box
    draw_round_rect(draw, box, radius=14, fill="#F8FAFC", outline="#334155", width=2.2)
    cx = (x1 + x2) / 2
    # Minimalist person icon at top-center
    draw.ellipse(SBOX((cx - 12, y1 + 12, cx + 12, y1 + 36)), fill="#E2E8F0", outline="#334155", width=S(2))
    draw.arc(SBOX((cx - 20, y1 + 36, cx + 20, y1 + 60)), 180, 360, fill="#334155", width=S(2.2))

    tw, th = text_size(draw, title, FONTS.card_title)
    draw.text((S(cx) - tw // 2, S(y1 + 54)), title, fill=C_TEXT, font=FONTS.card_title)
    body = "\n".join(lines)
    if body:
        bw_t, _ = text_size(draw, body, FONTS.card_body)
        draw.multiline_text((S(cx) - bw_t // 2, S(y1 + 54) + th + S(6)), body, fill=C_TEXT_MUTED, font=FONTS.card_body, align="center", spacing=S(4))


def draw_zone(
    draw: ImageDraw.ImageDraw,
    box: Tuple[float, float, float, float],
    title: str,
    fill: str = C_ZONE_FILL,
    border: str = "#94A3B8",
    dashed: bool = True,
    badge: Optional[str] = None,
) -> None:
    if dashed:
        draw_dashed_rect(draw, box, color=border, width=2.2, fill=fill, radius=16)
    else:
        draw_round_rect(draw, box, radius=16, fill=fill, outline=border, width=2.4)
    x1, y1, x2, _ = box
    draw.text(SP((x1 + 18, y1 + 12)), title, fill=border if border != "#94A3B8" else C_TEXT, font=FONTS.zone)
    if badge:
        draw_pill(draw, x2 - 52, y1 + 22, badge, fill="#FFFFFF", text_color=border, border=border, font=FONTS.badge, pad_x=8, pad_y=3)




# ==============================================================================
# DIAGRAM 1: C4 Level 1 System Context
# ==============================================================================
def render_c4_l1_context() -> None:
    W, H = 1800, 1060
    img, draw = new_canvas(W, H)
    draw_header(draw, W, "FoodieGo - C4 Level 1: System Context",
                "Four kinds of users, the FoodieGo platform (food ordering plus real-time driver dispatch), and two outside systems")

    actors = [
        ((70, 130, 445, 290), "Customer", ["Web app (:8080)", "Browse menus, place orders,", "watch the order and driver live"]),
        ((495, 130, 870, 290), "Driver", ["Web app or driver-bot", "Send a GPS ping every 3 s,", "accept offers, pick up, deliver"]),
        ((930, 130, 1305, 290), "Merchant", ["Merchant pages in the web app", "Manage menus, accept and", "prepare orders"]),
        ((1355, 130, 1730, 290), "Admin / Ops", ["Admin pages + live map", "Approve users, watch dispatch,", "run demo and peak controls"]),
    ]
    for box, t, ls in actors:
        draw_actor(draw, box, t, ls)

    draw_card(draw, (300, 435, 1500, 655), "FoodieGo platform",
              ["Existing core: identity, restaurant, order (saga), inventory, payment, chat-review",
               "New: location-service (GPS ingest), dispatch-service x2 (leased queue, 2/5/8 km matching, 15 s offers,",
               "fencing token), realtime-gateway (WebSocket map), driver-bot, Prometheus + Grafana"],
              v2=True, port="web :8080 | API :3000 | :3001-3009")

    exts = [
        ((250, 800, 800, 950), "Payment provider", ["Mock gateway / PSP adapter", "Capture and refund calls,", "HMAC-signed webhooks back"]),
        ((1000, 800, 1550, 950), "OpenStreetMap", ["Map tiles for the Leaflet map", "Road data is bundled in", "packages/geo (no live call)"]),
    ]
    for box, t, ls in exts:
        draw_dashed_rect(draw, box, color="#64748B", width=2.2, fill=C_EXT_FILL, radius=12)
        draw_card(draw, box, t, ls, v2=False, fill=C_EXT_FILL, border="#64748B", badge="External", badge_color="#475569")

    draw_arrow(draw, [(257, 290), (470, 435)], bidirectional=True, label="HTTPS + WebSocket: orders, live map", label_t=0.52)
    draw_arrow(draw, [(682, 290), (760, 435)], bidirectional=True, label="HTTPS + WS: GPS pings, offers", label_t=0.52)
    draw_arrow(draw, [(1117, 290), (1040, 435)], bidirectional=True, label="HTTPS: menus, order prep", label_t=0.52)
    draw_arrow(draw, [(1542, 290), (1330, 435)], bidirectional=True, label="HTTPS + WS: admin, demo", label_t=0.52)

    draw_arrow(draw, [(480, 655), (400, 800)], label="HTTPS: pay / refund", label_pos=(380, 725))
    draw_arrow(draw, [(640, 800), (640, 655)], color=C_ORANGE_EVENT, dashed=True, label="Webhook (HMAC)", label_pos=(700, 725))
    draw_arrow(draw, [(1250, 655), (1250, 800)], label="Browser loads map tiles", label_pos=(1250, 727))

    draw_legend(draw, W, 985)
    finish_canvas(img, DIAGRAMS_DIR / "c4-l1-context.png", W, H)


# ==============================================================================
# DIAGRAM 2: C4 Level 2 Container Diagram
# ==============================================================================
def render_c4_l2_container() -> None:
    W, H = 1880, 1370
    img, draw = new_canvas(W, H)
    draw_header(draw, W, "FoodieGo - C4 Level 2: Containers",
                "Existing services in grey, the new real-time mobility parts in teal. Docker Compose runs them on one machine")

    # Row 1: edge and clients
    draw_card(draw, (40, 115, 420, 235), "API gateway", ["Express: JWT, rate limit,", "proxies /api/v1/*"], port=":3000")
    draw_card(draw, (480, 115, 860, 235), "web", ["nginx + React SPA", "(host port 8080 via override)"], port=":8080")
    draw_card(draw, (930, 115, 1230, 235), "driver-bot", ["Simulated drivers and", "customers (public APIs)"], v2=True, port="no port")
    draw_card(draw, (1300, 115, 1760, 235), "realtime-gateway", ["WebSocket /ws, JWT per channel", "admin map batches 10/s, /metrics"], v2=True, port=":3009")

    draw_arrow(draw, [(480, 175), (420, 175)], bidirectional=True, head_len=9)
    draw_arrow(draw, [(1230, 175), (1300, 175)], color=C_GREY_SYNC, head_len=9)
    draw_arrow(draw, [(800, 235), (800, 262), (1500, 262), (1500, 235)], label="WebSocket /ws (JWT)", label_pos=(1150, 262))

    # Core zone
    draw_zone(draw, (40, 305, 1000, 700), "Existing core services", dashed=True)
    cw = 290
    xs = [60, 375, 690]
    draw_card(draw, (xs[0], 355, xs[0] + cw, 495), "identity-service", ["Users, JWT, roles"], port=":3001")
    draw_card(draw, (xs[1], 355, xs[1] + cw, 495), "restaurant-service", ["Menus, search, cache"], port=":3002")
    draw_card(draw, (xs[2], 355, xs[2] + cw, 495), "chat-review-service", ["Chat and reviews,", "isolated from ordering"], port=":3006")
    draw_card(draw, (xs[0], 530, xs[0] + cw, 670), "inventory-service", ["Stock reserve / release"], port=":3004")
    draw_card(draw, (xs[1], 530, xs[1] + cw, 670), "payment-service", ["Capture, refund, webhooks"], port=":3005")
    draw_card(draw, (xs[2], 530, xs[2] + cw, 670), "order-service", ["Checkout, saga, 7-state", "machine, outbox, assign API"], port=":3003")

    # New zone
    draw_zone(draw, (1110, 305, 1760, 700), "New: real-time mobility", fill=C_TEAL_ZONE_FILL, border=C_TEAL_V2, dashed=True, badge="NEW")
    draw_card(draw, (1130, 355, 1330, 640), "dispatch-1", ["Leased queue (Lua)", "Reclaim sweep 500 ms", "Matcher 2/5/8 km", "Offer 15 s", "Surge tick 3 s", "/metrics"], v2=True, port=":3008", badge="NEW")
    draw_card(draw, (1340, 355, 1540, 640), "dispatch-2", ["Same image, second", "instance (INSTANCE_ID)", "Active-active: shares", "one Redis queue", "Takes over if", "dispatch-1 dies"], v2=True, port=":3008", badge="NEW")
    draw_card(draw, (1550, 355, 1750, 640), "location-service", ["POST /location/ping", "bbox + 120 km/h check", "Keeps the newest", "ping per driver", "GEOADD + PUBLISH", "/metrics"], v2=True, port=":3007", badge="NEW")

    # Data row
    draw_cylinder(draw, (40, 820, 380, 1030), "PostgreSQL", ["orders (driver_id,", "dispatch_fencing_token),", "outbox, trips, history"])
    draw_round_rect(draw, (420, 820, 1000, 1030), radius=14, fill=C_BUS_FILL, outline=C_ORANGE_EVENT, width=2.4)
    draw_pill(draw, 710, 848, "ASYNC BROKER", fill="#FFFFFF", text_color=C_ORANGE_EVENT, border=C_ORANGE_EVENT, font=FONTS.badge)
    draw.text(SP((642, 872)), "RabbitMQ  :5672", fill=C_TEXT, font=FONTS.card_title)
    draw.multiline_text(SP((460, 918)),
                        "Carries OrderStatusChanged and the saga events\n(order, inventory, payment). Dispatch reads\nOrderStatusChanged from one shared durable queue.",
                        fill=C_TEXT_MUTED, font=FONTS.card_body, align="center", spacing=S(4))
    draw_cylinder(draw, (1110, 820, 1760, 1030), "Redis  :6379", ["GEO index geo:{city}, driver locks, fencing counter, leased job queue,",
                                                                   "offers, and pub/sub channels for realtime"], v2=True, border=C_TEAL_V2)

    # Ops row
    draw_card(draw, (40, 1090, 490, 1190), "Prometheus", ["Scrapes /metrics of gateway, core,", "location, dispatch-1/2, realtime"], port=":9090")
    draw_card(draw, (530, 1090, 1000, 1190), "Grafana", ["Dashboards on Prometheus", "(Loki, Tempo for logs and traces)"], port="host :3100")
    draw_arrow(draw, [(490, 1140), (530, 1140)], head_len=9)

    # Edges
    draw_arrow(draw, [(330, 235), (330, 305)], label="REST", label_pos=(330, 270))
    draw_arrow(draw, [(390, 235), (390, 285), (1440, 285), (1440, 305)], label="/location, /dispatch", label_pos=(900, 285))
    draw_arrow(draw, [(740, 670), (740, 745), (330, 745), (330, 820)], color=C_BLUE_DATA, bidirectional=True, label="SQL", label_pos=(560, 745))
    draw_arrow(draw, [(865, 670), (865, 820)], color=C_ORANGE_EVENT, dashed=True, label="outbox events", label_pos=(865, 760))
    draw_arrow(draw, [(1000, 940), (1055, 940), (1055, 430), (1130, 430)], color=C_ORANGE_EVENT, dashed=True, label="OrderStatus\nChanged\n(dispatch-1\nand -2)", label_pos=(1055, 850))
    draw_arrow(draw, [(1130, 590), (980, 590)], color=C_GREY_SYNC, label="assign\n+ token\n(both)", label_pos=(1055, 590))
    draw_arrow(draw, [(1230, 640), (1230, 820)], color=C_BLUE_DATA, bidirectional=True, label="GEO, locks,\nqueue", label_pos=(1230, 730))
    draw_arrow(draw, [(1440, 640), (1440, 820)], color=C_BLUE_DATA, bidirectional=True, label="same keys", label_pos=(1440, 730))
    draw_arrow(draw, [(1650, 640), (1650, 820)], color=C_BLUE_DATA, label="GEOADD,\nPUBLISH", label_pos=(1650, 730))
    draw_arrow(draw, [(1760, 925), (1810, 925), (1810, 175), (1760, 175)], color=C_ORANGE_EVENT, dashed=True)
    draw_pill(draw, 1810, 560, "Redis\npub/sub", fill="#FFFFFF", text_color=C_ORANGE_EVENT, border=C_ORANGE_EVENT, font=FONTS.edge, pad_x=7, pad_y=4)

    # Notes
    draw_round_rect(draw, (1110, 1090, 1760, 1190), radius=10, fill="#F8FAFC", outline="#CBD5E1", width=1.8)
    draw.multiline_text(SP((1130, 1100)),
                        "Redis carries: GEO positions, driver locks, fencing counter, job queue,\noffers, pub/sub for the live map and offers.\nRabbitMQ carries: OrderStatusChanged and saga events only.",
                        fill=C_TEXT_MUTED, font=FONTS.card_body, spacing=S(5))

    draw_legend(draw, W, 1265)
    finish_canvas(img, DIAGRAMS_DIR / "c4-l2-container.png", W, H)


# ==============================================================================
# DIAGRAM 3: C4 Level 3 Component Diagram (dispatch-service)
# ==============================================================================
def render_c4_l3_dispatch() -> None:
    W, H = 1800, 1320
    img, draw = new_canvas(W, H)
    draw_header(draw, W, "FoodieGo - C4 Level 3: dispatch-service components",
                "One image, run as dispatch-1 and dispatch-2 (:3008). Every loop below runs in both instances")

    draw_round_rect(draw, (50, 195, 355, 345), radius=12, fill=C_BUS_FILL, outline=C_ORANGE_EVENT, width=2.2)
    draw.text(SP((140, 215)), "RabbitMQ", fill=C_TEXT, font=FONTS.card_title)
    draw.multiline_text(SP((72, 255)), "OrderStatusChanged\n(SEARCHING_DRIVER, ASSIGNED,\nterminal states)", fill=C_TEXT_MUTED, font=FONTS.card_body, align="center", spacing=S(4))
    draw_card(draw, (50, 565, 355, 725), "Driver / admin clients", ["accept, decline, release offer", "admin snapshot, demo actions"], port="via :3000")
    draw_card(draw, (50, 945, 355, 1105), "config/cities.json", ["Cities, bbox, radii, offer and", "search timeouts; matcher, offers", "and surge reload it on change"], badge="Config")

    draw_zone(draw, (430, 134, 1365, 1145), "dispatch-service (dispatch-1 and dispatch-2, :3008)", fill=C_TEAL_ZONE_FILL, border=C_TEAL_V2, dashed=False, badge="NEW")

    c_w, c_h = 415, 160
    col1, col2 = 465, 920
    rows = [185, 375, 565, 755, 945]

    def comp(col, row, title, lines):
        draw_card(draw, (col, rows[row], col + c_w, rows[row] + c_h), title, lines, v2=True)

    comp(col1, 0, "1. Order consumer", ["Reads OrderStatusChanged; on SEARCHING_DRIVER", "enqueues the order (idempotent), on ASSIGNED", "or a terminal state removes the job"])
    comp(col2, 0, "2. Leased queue (Lua)", ["Redis ZSET pending + job hash. A worker", "claims a job with a 2 s lease (claim.lua),", "all moves are atomic Lua scripts"])
    comp(col1, 1, "3. Reclaim sweep, every 500 ms", ["Returns jobs whose lease expired to pending,", "so a dead instance's orders are picked up", "by the other instance (<= 10 s)"])
    comp(col2, 1, "4. Matcher (worker tick 200 ms)", ["GEOSEARCH radius 2 / 5 / 8 km at 0 / 40 / 80 s,", "locks the driver (SET NX PX 20000);", "order times out after 120 s"])
    comp(col1, 2, "5. HTTP API", ["Driver: offers/current, accept, decline, release.", "Admin: live snapshot, cities. Demo actions only", "when DEMO_MODE=true. /health"])
    comp(col2, 2, "6. Offers", ["INCR fencing counter, DispatchOffer valid 15 s,", "accept / decline / release; expiry check", "every 500 ms re-queues the order"])
    comp(col1, 3, "7. Sweepers", ["Driver sweep 5 s: lost > 120 s on ASSIGNED requeues,", "on PICKED_UP keeps the trip + alert.", "Stuck sweep 30 s: ASSIGNED > 15 min, PICKED_UP > 60 min"])
    comp(col2, 3, "8. Order client", ["POST /internal/orders/:id/assign|fail|requeue", "with {fencingToken}; 409 means a newer", "decision exists, so drop the stale one"])
    comp(col1, 4, "9. Surge (every 3 s)", ["Searching orders vs. available drivers per city", "gives the multiplier; publishes SurgeUpdated,", "sets surge_multiplier and queue depth"])
    comp(col2, 4, "10. /metrics + heartbeat", ["Prometheus text: offers_total, surge_multiplier,", "dispatch_queue_depth. Heartbeat every 1 s:", "SET dispatch hb instance PX 3000"])

    draw_cylinder(draw, (1440, 175, 1750, 520), "Redis", ["pending / lease ZSET, job hash,", "geo:{city}, driver + order locks,", "fencing counter, offers, surge,", "heartbeat keys, pub/sub"])
    draw_card(draw, (1440, 565, 1750, 725), "realtime-gateway :3009", ["Receives pub/sub:", "DispatchOffer, DriverMatched,", "SurgeUpdated"], v2=True, port=":3009")
    draw_card(draw, (1440, 755, 1750, 915), "order-service :3003", ["/internal/orders/:id/assign", "UPDATE orders (driver_id,", "dispatch_fencing_token)"], port=":3003")
    draw_card(draw, (1440, 945, 1750, 1105), "Prometheus :9090", ["Scrapes dispatch-1:3008", "and dispatch-2:3008 /metrics"], port=":9090")

    draw_arrow(draw, [(355, 270), (465, 270)], color=C_ORANGE_EVENT, dashed=True, label="consume", label_pos=(410, 270))
    draw_arrow(draw, [(355, 645), (465, 645)], label="REST", label_pos=(410, 645))
    draw_arrow(draw, [(355, 1025), (430, 1025)], color=C_GREY_SYNC, dashed=True, head_len=9)

    draw_arrow(draw, [(880, 265), (920, 265)])
    draw_arrow(draw, [(880, 455), (900, 455), (900, 310), (920, 310)], head_len=9)
    draw_arrow(draw, [(1125, 345), (1125, 375)], head_len=8)
    draw_arrow(draw, [(1125, 535), (1125, 565)], head_len=8)
    draw_arrow(draw, [(1125, 725), (1125, 755)], head_len=8)
    draw_arrow(draw, [(880, 645), (920, 645)])
    draw_arrow(draw, [(880, 835), (920, 835)])

    draw_arrow(draw, [(1335, 265), (1440, 265)], color=C_BLUE_DATA, bidirectional=True, label="Lua", label_pos=(1388, 265))
    draw_arrow(draw, [(1335, 455), (1440, 455)], color=C_BLUE_DATA, bidirectional=True, label="GEO,\nlocks", label_pos=(1388, 455))
    draw_arrow(draw, [(1335, 645), (1440, 645)], color=C_ORANGE_EVENT, dashed=True, label="PUBLISH", label_pos=(1388, 645))
    draw_arrow(draw, [(1335, 835), (1440, 835)], color=C_GREY_SYNC, label="HTTP", label_pos=(1388, 835))
    draw_arrow(draw, [(1440, 1025), (1335, 1025)], color=C_GREY_SYNC, label="scrape", label_pos=(1388, 1025))

    draw_legend(draw, W, 1190)
    finish_canvas(img, DIAGRAMS_DIR / "c4-l3-dispatch.png", W, H)


# ==============================================================================
# DIAGRAM 4: Deployment view
# ==============================================================================
def render_deployment() -> None:
    W, H = 1800, 1130
    img, draw = new_canvas(W, H)
    draw_header(draw, W, "FoodieGo - Deployment view",
                "What runs today: one machine, Docker Compose, 21 long-running containers (24 compose services incl. migration runner + optional SonarQube pair). Production: design only")

    # Left: what runs today
    draw_zone(draw, (40, 115, 1040, 1010), "Today: one Docker host, docker compose up (network foodiego-net)", fill="#F8FAFC", border="#334155", dashed=False)

    draw_card(draw, (70, 175, 1010, 255), "web :8080 (host)  ->  API gateway :3000", ["Browser also opens WebSocket to realtime-gateway :3009 (JWT)"], port="edge")

    draw_zone(draw, (70, 290, 540, 590), "Existing core", fill="#FFFFFF", border="#64748B", dashed=True)
    draw_card(draw, (90, 335, 290, 395), "identity :3001", [])
    draw_card(draw, (310, 335, 520, 395), "restaurant :3002", [])
    draw_card(draw, (90, 410, 290, 470), "order :3003", [])
    draw_card(draw, (310, 410, 520, 470), "inventory :3004", [])
    draw_card(draw, (90, 485, 290, 545), "payment :3005", [])
    draw_card(draw, (310, 485, 520, 545), "chat-review :3006", [])

    draw_zone(draw, (565, 290, 1010, 590), "New real-time mobility", fill=C_TEAL_ZONE_FILL, border=C_TEAL_V2, dashed=True, badge="NEW")
    draw_card(draw, (585, 335, 790, 395), "location :3007", [], v2=True)
    draw_card(draw, (805, 335, 995, 395), "realtime-gw :3009", [], v2=True)
    draw_card(draw, (585, 410, 790, 470), "dispatch-1 :3008", [], v2=True)
    draw_card(draw, (805, 410, 995, 470), "dispatch-2 :3008", [], v2=True)
    draw_card(draw, (585, 485, 995, 545), "driver-bot (no port)", [], v2=True)

    draw_cylinder(draw, (70, 625, 340, 800), "Postgres", [":5432", "one DB, migration-runner"])
    draw_round_rect(draw, (370, 625, 700, 800), radius=12, fill=C_BUS_FILL, outline=C_ORANGE_EVENT, width=2.2)
    draw.text(SP((465, 645)), "RabbitMQ", fill=C_TEXT, font=FONTS.card_title)
    draw.multiline_text(SP((395, 685)), ":5672, UI :15672\nOrderStatusChanged,\nsaga events", fill=C_TEXT_MUTED, font=FONTS.card_body, align="center", spacing=S(4))
    draw_cylinder(draw, (730, 625, 1010, 800), "Redis", [":6379", "GEO, locks, queue, pub/sub"], v2=True, border=C_TEAL_V2)

    draw_card(draw, (70, 835, 1010, 975), "Observability and quality (same Compose network)",
              ["Prometheus :9090 scrapes /metrics of gateway, core services, location, dispatch-1/2, realtime-gateway",
               "Grafana (host :3100), Loki :3101, Promtail, Tempo :3200 (OTLP :4317/:4318)",
               "SonarQube :9000 + its Postgres: optional, not started in the demo stack"], fill="#F1F5F9", border="#475569", center=False)

    draw_arrow(draw, [(540, 255), (540, 290)], head_len=9)
    draw_arrow(draw, [(205, 590), (205, 625)], color=C_BLUE_DATA, bidirectional=True, head_len=9)
    draw_arrow(draw, [(535, 590), (535, 625)], color=C_ORANGE_EVENT, dashed=True, bidirectional=True, head_len=9)
    draw_arrow(draw, [(870, 590), (870, 625)], color=C_BLUE_DATA, bidirectional=True, head_len=9)

    # Right: production direction (design only)
    draw_dashed_rect(draw, (1080, 115, 1760, 1010), color=C_AMBER, width=2.4, fill=C_AMBER_FILL, radius=16)
    draw.text(SP((1100, 127)), "Production direction", fill=C_AMBER, font=FONTS.zone)
    draw_pill(draw, 1650, 142, "DESIGN ONLY - NOT BUILT", fill="#FFFFFF", text_color=C_AMBER, border=C_AMBER, font=FONTS.badge, pad_x=8, pad_y=4)

    prod = [
        (190, 285, "TLS at the edge", ["HTTPS and WSS terminate at a load", "balancer in front of web and gateway"]),
        (315, 410, "One dispatch per city", ["danang and hue each get their own", "dispatch group; cities.json keys the split"]),
        (440, 535, "Redis with a replica", ["Primary + standby for GEO, locks,", "fencing counter and the job queue"]),
        (565, 660, "RabbitMQ cluster", ["Durable queues mirrored across nodes"]),
        (690, 785, "Postgres with a standby", ["Primary + replica, backups"]),
    ]
    for y1, y2, t, ls in prod:
        draw_card(draw, (1110, y1 + 0, 1730, y1 + 100), t, ls, fill="#FFFFFF", border=C_AMBER)
    draw.multiline_text(SP((1110, 820)),
                        "Not measured, not claimed. The experiments in this\nreport ran on the single-host stack on the left.",
                        fill=C_TEXT_MUTED, font=FONTS.card_body, spacing=S(5))

    draw_legend(draw, W, 1040)
    finish_canvas(img, DIAGRAMS_DIR / "deployment.png", W, H)


# ==============================================================================
# Sequence helpers
# ==============================================================================
def _lifelines(draw, cols, y_top, y_bot, y_end, half=100):
    for cx, title, is_v2 in cols:
        draw_card(draw, (cx - half, y_top, cx + half, y_bot), title, [], v2=is_v2)
        draw_dashed_line(draw, (cx, y_bot), (cx, y_end), color="#94A3B8", width=2, dash=8, gap=6)


# ==============================================================================
# DIAGRAM 5: Sequence - matching and offer
# ==============================================================================
def render_seq_matching_offer() -> None:
    W, H = 1960, 1630
    img, draw = new_canvas(W, H)
    draw_header(draw, W, "FoodieGo - Sequence: order to driver, with a fencing token",
                "From OrderStatusChanged(SEARCHING_DRIVER) to ASSIGNED. A stale dispatcher is rejected by the token check")

    X = {"ord": 150, "mq": 480, "dsp": 860, "rds": 1290, "drv": 1640, "db": 1850}
    cols = [
        (X["ord"], "order-service\n:3003", False),
        (X["mq"], "RabbitMQ", False),
        (X["dsp"], "dispatch-1 / -2\n:3008", True),
        (X["rds"], "Redis", True),
        (X["drv"], "Driver\n(web or bot)", False),
        (X["db"], "Postgres", False),
    ]
    _lifelines(draw, cols, 115, 195, 1440, half=95)

    y = 250
    step = 82
    def msg(x1, x2, text, color=C_GREY_SYNC, dashed=False, t=0.5, bg="#FFFFFF"):
        nonlocal y
        draw_arrow(draw, [(x1, y), (x2, y)], color=color, dashed=dashed, label=text, label_t=t, label_bg=bg)
        y += step

    msg(X["ord"], X["mq"], "1. OrderStatusChanged(SEARCHING_DRIVER)", C_ORANGE_EVENT, True)
    msg(X["mq"], X["dsp"], "2. consume (shared queue)", C_ORANGE_EVENT, True)
    msg(X["dsp"], X["rds"], "3. ZADD pending + HSET job (enqueue.lua)", C_BLUE_DATA)
    msg(X["dsp"], X["rds"], "4. claim with 2 s lease (claim.lua), tick 200 ms", C_BLUE_DATA)
    msg(X["dsp"], X["rds"], "5. GEOSEARCH geo:{city} 2 km (5 / 8 km at 40 / 80 s)", C_BLUE_DATA)
    msg(X["dsp"], X["rds"], "6. SET lock:driver NX PX 20000", C_BLUE_DATA)
    msg(X["dsp"], X["rds"], "7. INCR fencing -> token T", C_BLUE_DATA, bg=C_V2_FILL)
    msg(X["rds"], X["drv"], "8. DispatchOffer, valid 15 s\n(pub/sub + realtime-gateway)", C_ORANGE_EVENT, True)
    msg(X["drv"], X["dsp"], "9. POST /dispatch/offers/:id/accept", C_GREY_SYNC)
    msg(X["dsp"], X["ord"], "10. POST /internal/orders/:id/assign {driverId, fencingToken: T}", C_GREY_SYNC, t=0.5)
    msg(X["ord"], X["db"], "11. SELECT ... FOR UPDATE; if T <= dispatch_fencing_token -> 409", C_BLUE_DATA, t=0.45)
    msg(X["ord"], X["db"], "12. UPDATE driver_id, token = T; status ASSIGNED", C_BLUE_DATA, t=0.45)

    # stale branch
    draw_dashed_rect(draw, (60, y - 18, 1840, y + 190), color=C_RED_ERR, width=2.2, fill=C_RED_FILL, radius=12)
    draw_pill(draw, 400, y + 6, "alt [older dispatcher answers late with token T-1]", fill="#FFFFFF", text_color=C_RED_ERR, border=C_RED_ERR, font=FONTS.edge)
    for cx in (X["ord"], X["dsp"]):
        draw_dashed_line(draw, (cx, y + 24), (cx, y + 182), color="#94A3B8", width=2, dash=8, gap=6)
    y += 70
    draw_arrow(draw, [(X["dsp"], y), (X["ord"], y)], color=C_RED_ERR, label="13. assign {fencingToken: T-1}", label_t=0.5, label_bg=C_RED_FILL)
    y += 66
    draw_arrow(draw, [(X["ord"], y), (X["dsp"], y)], color=C_RED_ERR, label="14. 409 STALE_FENCING_TOKEN, job dropped", label_t=0.5, label_bg=C_RED_FILL)
    y += 80

    draw_pill(draw, 950, y + 20, "Invariant: only the highest token reaches Postgres, so an order never has two drivers",
              fill=C_V2_FILL, text_color=C_TEAL_V2, border=C_TEAL_V2, font=FONTS.legend, pad_x=18, pad_y=7)
    draw_legend(draw, W, 1535, extra_item=("err", C_RED_ERR, "409 stale token"))
    finish_canvas(img, DIAGRAMS_DIR / "seq-matching-offer.png", W, H)


# ==============================================================================
# DIAGRAM 6: Sequence - GPS to map
# ==============================================================================
def render_seq_gps_realtime() -> None:
    W, H = 1900, 1260
    img, draw = new_canvas(W, H)
    draw_header(draw, W, "FoodieGo - Sequence: a GPS ping to the live map",
                "Validation in location-service, fan-out through Redis, batched delivery, and how a client recovers from a dropped socket")

    X = {"drv": 140, "gw": 520, "loc": 900, "rds": 1280, "rt": 1560, "web": 1790}
    cols = [
        (X["drv"], "Driver app\nor driver-bot", False),
        (X["gw"], "API gateway\n:3000", False),
        (X["loc"], "location-service\n:3007", True),
        (X["rds"], "Redis", True),
        (X["rt"], "realtime-gateway\n:3009", True),
        (X["web"], "Web map\n(admin / customer)", False),
    ]
    _lifelines(draw, cols, 115, 195, 1130, half=88)

    # Phase A
    draw_dashed_rect(draw, (50, 215, 1850, 770), color=C_TEAL_V2, width=2.2, fill="#F8FAFC", radius=12)
    draw_pill(draw, 950, 238, "A. Every 3 s per driver", fill="#FFFFFF", text_color=C_TEAL_V2, border=C_TEAL_V2, font=FONTS.legend)
    for cx, _, _ in cols:
        draw_dashed_line(draw, (cx, 258), (cx, 762), color="#94A3B8", width=2, dash=8, gap=6)

    draw_arrow(draw, [(X["drv"], 290), (X["gw"], 290)], label="1. POST /location/ping {lat, lng}", label_t=0.5)
    draw_arrow(draw, [(X["gw"], 355), (X["loc"], 355)], label="2. proxy with JWT (driverId from token)", label_t=0.5)
    draw_arrow(draw, [(X["loc"], 410), (X["loc"] + 95, 410), (X["loc"] + 95, 470), (X["loc"], 470)], color=C_TEAL_V2,
               label="3. inside bbox? speed <= 120 km/h?\nolder than stored ping? keep newest only", label_pos=(X["loc"] + 245, 440), label_bg=C_V2_FILL)
    draw_arrow(draw, [(X["loc"], 540), (X["rds"], 540)], color=C_BLUE_DATA, label="4. GEOADD geo:{city} + HSET driver", label_t=0.5)
    draw_arrow(draw, [(X["loc"], 600), (X["rds"], 600)], color=C_ORANGE_EVENT, dashed=True, label="5. PUBLISH city and order channels", label_t=0.5)
    draw_arrow(draw, [(X["rds"], 660), (X["rt"], 660)], color=C_ORANGE_EVENT, dashed=True, label="6. pub/sub message", label_t=0.5)
    draw_arrow(draw, [(X["rt"], 725), (X["web"], 725)], color=C_GREY_SYNC, label="7. WS batch, 10/s", label_t=0.5)

    # Phase B
    draw_dashed_rect(draw, (50, 795, 1850, 1100), color=C_AMBER, width=2.2, fill=C_AMBER_FILL, radius=12)
    draw_pill(draw, 950, 818, "B. The socket drops", fill="#FFFFFF", text_color=C_AMBER, border=C_AMBER, font=FONTS.legend)
    for cx, _, _ in cols:
        draw_dashed_line(draw, (cx, 840), (cx, 1092), color="#94A3B8", width=2, dash=8, gap=6)
    draw_arrow(draw, [(X["web"], 880), (X["web"] - 85, 880), (X["web"] - 85, 940), (X["web"], 940)], color=C_AMBER,
               label="8. reconnect after 1, 2, 4, 8, then 15 s", label_pos=(X["web"] - 220, 910), label_bg=C_AMBER_FILL)
    draw_arrow(draw, [(X["web"], 1000), (X["gw"], 1000)], color=C_GREY_SYNC, label="9. while down: refetch the order over REST every 5 s", label_t=0.5, label_bg=C_AMBER_FILL)
    draw_arrow(draw, [(X["web"], 1058), (X["rt"], 1058)], color=C_GREY_SYNC, label="10. new socket", label_t=0.5, label_bg=C_AMBER_FILL)

    draw_legend(draw, W, 1160, extra_item=("warn", C_AMBER, "Reconnect / polling path"))
    finish_canvas(img, DIAGRAMS_DIR / "seq-gps-realtime.png", W, H)


# ==============================================================================
# DIAGRAM 7: State machine
# ==============================================================================
def draw_state_node(draw, box, name, subtitle, terminal=False, fill="#F8FAFC", border="#334155") -> None:
    draw_round_rect(draw, box, radius=16, fill=fill, outline=border, width=2.8)
    if terminal:
        x1, y1, x2, y2 = box
        draw_round_rect(draw, (x1 + 5, y1 + 5, x2 - 5, y2 - 5), radius=12, fill=fill, outline=border, width=1.6)
    cx = (box[0] + box[2]) / 2
    tw, th = text_size(draw, name, FONTS.card_title)
    draw.text((S(cx) - tw // 2, S(box[1] + 22)), name, fill=C_TEXT, font=FONTS.card_title)
    if subtitle:
        sw, _ = text_size(draw, subtitle, FONTS.card_body)
        draw.multiline_text((S(cx) - sw // 2, S(box[1] + 22) + th + S(6)), subtitle, fill=C_TEXT_MUTED, font=FONTS.card_body, align="center")


def render_state_machine() -> None:
    W, H = 1800, 1010
    img, draw = new_canvas(W, H)
    draw_header(draw, W, "FoodieGo - Order state machine",
                "Seven states and the edges allowed by TRANSITION_MATRIX in platform-sdk (used by order-service)")

    y1, y2 = 150, 268
    yc = (y1 + y2) // 2
    draw.ellipse(SBOX((65, yc - 17, 99, yc + 17)), fill=C_TEXT)
    draw_state_node(draw, (175, y1, 385, y2), "CREATED", "order persisted", fill=C_V1_FILL, border=C_V1_BORDER)
    draw_state_node(draw, (545, y1, 815, y2), "SEARCHING_DRIVER", "dispatch queue, 2/5/8 km", fill=C_V2_FILL, border=C_TEAL_V2)
    draw_state_node(draw, (975, y1, 1235, y2), "ASSIGNED", "driver + fencing token", fill=C_V2_FILL, border=C_TEAL_V2)
    draw_state_node(draw, (1395, y1, 1695, y2), "PICKED_UP", "driver has the food", fill=C_V2_FILL, border=C_TEAL_V2)
    ty1, ty2 = 640, 760
    draw_state_node(draw, (545, ty1, 815, ty2), "CANCELLED", "terminal", terminal=True, fill=C_AMBER_FILL, border=C_AMBER)
    draw_state_node(draw, (975, ty1, 1235, ty2), "FAILED", "terminal", terminal=True, fill=C_RED_FILL, border=C_RED_ERR)
    draw_state_node(draw, (1410, ty1, 1680, ty2), "DELIVERED", "terminal", terminal=True, fill="#ECFDF5", border=C_GREEN)

    draw_arrow(draw, [(99, yc), (175, yc)], label="checkout", label_pos=(137, yc - 30))
    draw_arrow(draw, [(385, 185), (545, 185)], color=C_ORANGE_EVENT, dashed=True, label="merchant\naccepts", label_pos=(465, 140))
    draw_arrow(draw, [(815, 185), (975, 185)], color=C_BLUE_DATA, label="driver accepts\n(token T)", label_pos=(895, 140))
    draw_arrow(draw, [(975, 235), (815, 235)], color=C_AMBER, label="requeue\n(release, lost)", label_pos=(895, 285), label_bg=C_AMBER_FILL)
    draw_arrow(draw, [(1235, yc), (1395, yc)], label="driver\npicks up", label_pos=(1315, 140))
    draw_arrow(draw, [(1620, y2), (1620, ty1)], color=C_GREEN, label="driver or admin\nconfirms delivery", label_pos=(1620, 520), label_bg="#ECFDF5")

    cy_, fy_ = 380, 450
    for x in (230, 600, 1020, 1450):
        draw.line([SP((x, y2)), SP((x, cy_))], fill=C_AMBER, width=S(2.6))
    draw.line([SP((230, cy_)), SP((1450, cy_))], fill=C_AMBER, width=S(2.6))
    draw_arrow(draw, [(560, cy_), (560, ty1)], color=C_AMBER)
    draw_pill(draw, 830, cy_, "cancel\n(customer, merchant, system, admin;\nafter pickup: admin, system only)", fill=C_AMBER_FILL, text_color=C_AMBER, border=C_AMBER, font=FONTS.edge, pad_x=9, pad_y=4)
    for x in (330, 700, 1180, 1550):
        draw.line([SP((x, y2)), SP((x, fy_))], fill=C_RED_ERR, width=S(2.6))
    draw.line([SP((330, fy_)), SP((1550, fy_))], fill=C_RED_ERR, width=S(2.6))
    draw_arrow(draw, [(1100, fy_), (1100, ty1)], color=C_RED_ERR)
    draw_pill(draw, 900, fy_, "fail: system, dispatch (120 s, no driver),\nadmin (from ASSIGNED, PICKED_UP)", fill=C_RED_FILL, text_color=C_RED_ERR, border=C_RED_ERR, font=FONTS.edge, pad_x=9, pad_y=4)

    draw_card(draw, (55, 520, 455, 880), "Rules in the code",
              ["Edge not in the matrix -> 409 INVALID_TRANSITION",
               "Edge exists, wrong role -> 403 FORBIDDEN_ROLE",
               "",
               "Timers (dispatch-service):",
               "  - SEARCHING_DRIVER: 120 s search timeout",
               "  - ASSIGNED: flagged stuck after 15 min",
               "  - PICKED_UP: flagged stuck after 60 min",
               "  - Driver silent > 120 s: ASSIGNED is re-queued,",
               "    PICKED_UP keeps the trip and raises an alert",
               "",
               "Dispatch writes carry a fencing token;",
               "an older token gets 409 STALE_FENCING_TOKEN."],
              fill="#F8FAFC", border="#475569", center=False)

    draw_legend(draw, W, 910, extra_item=("err", C_RED_ERR, "Failure"))
    finish_canvas(img, DIAGRAMS_DIR / "state-machine.png", W, H)


# ==============================================================================
def render_utility_tree() -> None:
    W, H = 1800, 1180
    img, draw = new_canvas(W, H)
    draw_header(draw, W, "FoodieGo - Quality attribute utility tree",
                "Quality attributes, refinements and the eight scenarios (QA-01 to QA-08). (H,H) are the architecturally significant ones")

    leaves = [
        ("QA-01", "(H, H) ASR-1", "hh", "800 orders in a 5 min peak: match p95 <= 10 s, surge > 1.0 (D/S > 1.5)", "Performance", "Peak Burst Dispatch"),
        ("QA-06", "(H, H) ASR-5", "hh", "3,000 drivers (1,000 msg/s): map latency p95 <= 2,000 ms", "Performance", "GPS Stream & Map Push"),
        ("QA-02", "(H, H) ASR-2", "hh", "45 s blackout in PICKED_UP: 0 lost, sync <= 5 s (120 s grace)", "Reliability &\nFault Tolerance", "Offline Resilience"),
        ("QA-03", "(H, H) ASR-3", "hh", "2 dispatchers race for one order: double_assigned = 0 (fencing)", "Reliability &\nFault Tolerance", "Concurrency Guard"),
        ("QA-08", "(M, H) ASR-3", "mh", "Hard-kill 1 of 2 dispatchers: reclaim <= 10 s, 0 lost, 0 double", "Reliability &\nFault Tolerance", "Dispatcher Failover"),
        ("QA-04", "(H, H) ASR-4", "hh", "Onboard Hue via cities.json in <= 1 day, 0 core edits, 0 leaks", "Scalability /\nModifiability", "Multi-City Expansion"),
        ("QA-05", "(H, M)", "hm", "chat-review-service (:3006) fails at peak: ordering >= 99.9% available", "Availability", "Fault Isolation"),
        ("QA-07", "(H, M)", "hm", "Forged webhook or bad role transition: 100% rejected (401/403)", "Security", "Webhook & RBAC"),
    ]

    ref_boxes: List[Tuple[float, float, float, float]] = []
    y0, lh, gap = 122, 98, 16
    for idx, (qid, rating, tier, desc, _attr, ref_name) in enumerate(leaves):
        ly1 = y0 + idx * (lh + gap)
        ly2 = ly1 + lh
        lbox = (1135, ly1, 1745, ly2)
        if tier == "hh":
            fill, border, bcolor, r_fill, r_text = C_V2_FILL, C_TEAL_V2, C_TEAL_V2, "#FEF3C7", "#92400E"
        elif tier == "mh":
            fill, border, bcolor, r_fill, r_text = C_AMBER_FILL, C_AMBER, C_AMBER, "#FFFFFF", C_AMBER
        else:
            fill, border, bcolor, r_fill, r_text = C_V1_FILL, C_V1_BORDER, "#475569", "#FFFFFF", "#475569"
        draw_round_rect(draw, lbox, radius=10, fill=fill, outline=border, width=2.6 if tier == "hh" else 2.0)
        draw.text(SP((1154, ly1 + 14)), qid, fill=C_TEXT, font=FONTS.card_title)
        draw_pill(draw, 1658, ly1 + 25, rating, fill=r_fill, text_color=r_text, border=bcolor, font=FONTS.badge, pad_x=10, pad_y=4)
        draw.text(SP((1154, ly1 + 52)), desc, fill=C_TEXT_MUTED, font=FONTS.card_body)

        rbox = (760, ly1 + 14, 1055, ly2 - 14)
        ref_boxes.append(rbox)
        draw_round_rect(draw, rbox, radius=10, fill="#F8FAFC", outline="#64748B", width=1.8)
        rw, rh = text_size(draw, ref_name, FONTS.card_title)
        rcx = (rbox[0] + rbox[2]) / 2
        rcy = (rbox[1] + rbox[3]) / 2
        draw.text((S(rcx) - rw // 2, S(rcy) - rh // 2), ref_name, fill=C_TEXT, font=FONTS.card_title)
        draw_arrow(draw, [(1055, rcy), (1135, rcy)], color=border, width=2.4, head_len=10)

    attr_groups = [("Performance", [0, 1]), ("Reliability &\nFault Tolerance", [2, 3, 4]),
                   ("Scalability /\nModifiability", [5]), ("Availability", [6]), ("Security", [7])]
    attr_boxes: List[Tuple[float, float, float, float]] = []
    for attr_name, idxs in attr_groups:
        cy = (ref_boxes[idxs[0]][1] + ref_boxes[idxs[-1]][3]) / 2
        ah = 76
        abox = (380, cy - ah / 2, 675, cy + ah / 2)
        attr_boxes.append(abox)
        draw_round_rect(draw, abox, radius=12, fill="#F1F5F9", outline="#334155", width=2.2)
        aw, aht = text_size(draw, attr_name, FONTS.card_title)
        draw.multiline_text((S(527.5) - aw // 2, S(cy) - aht // 2), attr_name, fill=C_TEXT, font=FONTS.card_title, align="center")
        trunk_x = 718
        draw.line([SP((675, cy)), SP((trunk_x, cy))], fill="#475569", width=S(2.4))
        ys = [(ref_boxes[i][1] + ref_boxes[i][3]) / 2 for i in idxs]
        draw.line([SP((trunk_x, min(ys))), SP((trunk_x, max(ys)))], fill="#475569", width=S(2.4))
        for ry in ys:
            draw_arrow(draw, [(trunk_x, ry), (760, ry)], color="#475569", width=2.4, head_len=10)

    root_cy = (attr_boxes[0][1] + attr_boxes[-1][3]) / 2
    draw_round_rect(draw, (55, root_cy - 52, 295, root_cy + 52), radius=14, fill="#0F172A", outline="#0F172A", width=2)
    rw, rht = text_size(draw, "FoodieGo\nQuality", FONTS.zone)
    draw.multiline_text((S(175) - rw // 2, S(root_cy) - rht // 2), "FoodieGo\nQuality", fill="#FFFFFF", font=FONTS.zone, align="center")
    root_trunk_x = 338
    draw.line([SP((295, root_cy)), SP((root_trunk_x, root_cy))], fill="#0F172A", width=S(2.8))
    ays = [(b[1] + b[3]) / 2 for b in attr_boxes]
    draw.line([SP((root_trunk_x, min(ays))), SP((root_trunk_x, max(ays)))], fill="#0F172A", width=S(2.8))
    for ay in ays:
        draw_arrow(draw, [(root_trunk_x, ay), (380, ay)], color="#0F172A", width=2.6, head_len=10)

    draw_legend(draw, W, 1068, extra_item=("amber", C_AMBER, "(M,H) via failover test"))
    finish_canvas(img, DIAGRAMS_DIR / "utility-tree.png", W, H)

# ==============================================================================
# RESULT CHARTS (--charts <results.json>): 1600x900, drawn from the E1-E3 results
# ==============================================================================
CHART_NAMES = ["chart-e1-throughput", "chart-e1-map-latency", "chart-e1-cpu",
               "chart-e2-match-time", "chart-e2-surge", "chart-e3-failover"]
CW, CH = 1600, 900
PL, PR, PT, PB = 175, 1550, 160, 750   # plot box
NAVY, TEAL, SLATE, MUTED, ORANGE = "#1E3A5F", "#0D9488", "#334155", "#64748B", "#A64D00"
GRID = "#E2E8F0"
SERIES = [NAVY, TEAL, "#7DD3C8"]
_CF: dict = {}


def _cf(kind: str):
    if not _CF:
        _CF.update(
            title=_find_font(["segoeuib.ttf", "arialbd.ttf"], 40), sub=_find_font(["segoeui.ttf", "arial.ttf"], 26),
            axis=_find_font(["segoeuib.ttf", "arialbd.ttf"], 30), tick=_find_font(["segoeui.ttf", "arial.ttf"], 28),
            val=_find_font(["segoeuib.ttf", "arialbd.ttf"], 26), wm=_find_font(["segoeuib.ttf", "arialbd.ttf"], 150))
    return _CF[kind]


def _txt(d, xy, s, kind, fill=SLATE, anchor="la"):
    for i, line in enumerate(s.split("\n")):  # "\n" = one more line, 34 px lower
        d.text(SP((xy[0], xy[1] + 34 * i)), line, font=_cf(kind), fill=fill, anchor=anchor)


def _fmt(v: float) -> str:
    return f"{v:,.0f}" if abs(v) >= 100 or v == int(v) else f"{v:,.2f}".rstrip("0").rstrip(".") if abs(v) < 10 else f"{v:,.1f}"


def _nice_max(v: float) -> Tuple[float, float]:
    """(axis max, tick step) with 4-6 ticks."""
    step = 10 ** math.floor(math.log10(v / 5 or 1))
    for m in (1, 2, 2.5, 5, 10):
        if v / (step * m) <= 6:
            step *= m
            break
    return math.ceil(v / step) * step, step


def _frame(title, subtitle, ylabel, xlabel, ymax, yfmt=_fmt, horizontal=False):
    img, d = new_canvas(CW, CH)
    _txt(d, (PL, 24), title, "title", NAVY)
    _txt(d, (PL, 82), subtitle, "sub", MUTED)
    y_of = lambda v: PB - (PB - PT) * v / ymax
    if not horizontal:
        _, step = _nice_max(ymax)
        v = 0.0
        while v <= ymax + 1e-9:
            d.line([SP((PL, y_of(v))), SP((PR, y_of(v)))], fill=GRID if v else MUTED, width=S(1.5))
            _txt(d, (PL - 12, y_of(v)), yfmt(v), "tick", MUTED, "rm")
            v += step
        d.line([SP((PL, PT)), SP((PL, PB))], fill=MUTED, width=S(1.5))
    if ylabel:
        lab = Image.new("RGBA", (S(PB - PT), S(40)), (255, 255, 255, 0))
        ImageDraw.Draw(lab).text((S((PB - PT) / 2), S(20)), ylabel, font=_cf("axis"), fill=SLATE, anchor="mm")
        img.paste(lab.rotate(90, expand=True), (S(28), S(PT)), lab.rotate(90, expand=True))
    if xlabel:
        _txt(d, ((PL + PR) / 2, PB + 84), xlabel, "axis", SLATE, "ma")
    return img, d, y_of


def _target_h(d, y, label, x0=PL, x1=PR, below=False, dy=0, color=ORANGE, fill="#FFF7ED"):
    draw_dashed_line(d, (x0, y), (x1, y), color=color, width=3, dash=14, gap=9)
    w, _ = text_size(d, label, _cf("val"))
    w /= SCALE
    ly = y + 46 if below else y - 6
    ly += dy
    d.rounded_rectangle(SBOX((x0 + 8, ly - 40, x0 + w + 30, ly)), radius=S(6), fill=fill)
    _txt(d, (x0 + 19, ly - 20), label, "val", color, "lm")


def _legend(d, items, x=None, y=112):
    x = PR if x is None else x
    for name, col in reversed(items):
        w = text_size(d, name, _cf("tick"))[0] / SCALE
        x -= w
        _txt(d, (x, y), name, "tick", SLATE, "lm")
        d.rectangle(SBOX((x - 36, y - 11, x - 14, y + 11)), fill=col)
        x -= 58


def _save(img, name, sample):
    if sample:
        ov = Image.new("RGBA", img.size, (255, 255, 255, 0))
        t = Image.new("RGBA", (S(1300), S(260)), (255, 255, 255, 0))
        ImageDraw.Draw(t).text((S(650), S(130)), "SAMPLE DATA", font=_cf("wm"), fill=(71, 85, 105, 85), anchor="mm")
        t = t.rotate(24, expand=True, resample=Image.Resampling.BICUBIC)
        ov.paste(t, ((img.width - t.width) // 2, (img.height - t.height) // 2), t)
        img = Image.alpha_composite(img.convert("RGBA"), ov).convert("RGB")
    finish_canvas(img, DIAGRAMS_DIR / f"{name}.png", CW, CH)


def _xcat(d, labels, n_groups):
    gw = (PR - PL) / n_groups
    for i, lab in enumerate(labels):
        _txt(d, (PL + gw * (i + .5), PB + 14), lab, "tick", SLATE, "ma")
    return gw


def _grouped(d, y_of, groups, series_vals, gw, fmt):
    k = len(series_vals)
    bw = min(86, gw * 0.7 / k)
    for g in range(len(groups)):
        x0 = PL + gw * (g + .5) - bw * k / 2
        for s, vals in enumerate(series_vals):
            v = vals[g]
            bx = x0 + s * bw
            if v is None:
                _txt(d, (bx + bw / 2, PB - 6), "n/a", "val", MUTED, "ms")
                continue
            d.rectangle(SBOX((bx + 3, y_of(v), bx + bw - 3, PB)), fill=SERIES[s])
            _txt(d, (bx + bw / 2, y_of(v) - 6), fmt(v), "val", SLATE, "ms")


def _fleet_label(st, sep="\n", pre="", post=""):
    """'2,000 target' + sep + '<pre>1,661 online<post>'; the measured count comes from the step."""
    t = f"{st['drivers']:,} target"
    return t + (f"{sep}{pre}{st['online']:,} online{post}" if st.get("online") is not None else "")


def chart_throughput(r, sample):
    e1 = r["E1"]; tl = e1["timeline"]; tgt = e1["target"]["acceptedPerS"]
    bands, t = [], 0  # (step, start, end); startS/endS exclude the fleet ramp-up before each step
    for st in e1["steps"]:
        if "startS" in st and "endS" in st:
            bands.append((st, st["startS"], st["endS"]))
        else:  # ponytail: old results without startS/endS, cumulative durations ignore ramp gaps
            bands.append((st, t, t + st["durationS"])); t += st["durationS"]
    ymax, _ = _nice_max(max(max((p["acceptedPerS"] for p in tl), default=0), tgt) * 1.35)
    xmax = max([b[2] for b in bands] + [p["t"] for p in tl]) + 10
    img, d, y_of = _frame("E1: accepted GPS pings per second", "Gateway ping rate; shaded bands are the measured steps, gaps are fleet ramp-up",
                          "Accepted pings per second", "Time since start of run (s)", ymax)
    x_of = lambda t: PL + (PR - PL) * t / xmax
    for i, (st, s0, s1) in enumerate(bands):
        d.rectangle(SBOX((x_of(s0), PT, x_of(s1), PB - 2)), fill="#F0FDFA")
        d.line([SP((x_of(s0), PT)), SP((x_of(s0), PB))], fill="#99F6E4", width=S(2))
        _txt(d, ((x_of(s0) + x_of(s1)) / 2, PT + 8), _fleet_label(st, "\n", "(", ")"), "tick", SLATE, "ma")
        pts = [(x_of(p["t"]), y_of(p["acceptedPerS"])) for p in tl if s0 <= p["t"] <= s1]
        if len(pts) > 1:
            d.line([SP(q) for q in pts], fill=TEAL, width=S(4), joint="curve")
    for v in range(0, int(xmax) + 1, 120 if xmax > 500 else 60):
        _txt(d, (x_of(v), PB + 14), str(v), "tick", MUTED, "ma")
    last = bands[-1]
    _target_h(d, y_of(tgt), f"Target {tgt:,}/s at {last[0]['drivers']:,} drivers", x_of(last[1]), x_of(last[2]), dy=-34)
    _save(img, "chart-e1-throughput", sample)


def chart_map_latency(r, sample):
    e1 = r["E1"]; steps = e1["steps"]; tgt = e1["target"]["mapP95Ms"]
    ymax, _ = _nice_max(max([tgt] + [s["mapLatencyMs"][k] or 0 for s in steps for k in ("p50", "p95", "p99")]) * 1.15)
    img, d, y_of = _frame("E1: map latency by fleet size", "Time from a driver ping to the same position arriving at a map viewer",
                          "Latency (ms)", "Fleet step (target / measured online)", ymax)
    _legend(d, [("p50", SERIES[0]), ("p95", SERIES[1]), ("p99", SERIES[2])])
    gw = _xcat(d, [_fleet_label(s) for s in steps], len(steps))
    _grouped(d, y_of, steps, [[s["mapLatencyMs"][k] for s in steps] for k in ("p50", "p95", "p99")], gw, _fmt)
    _target_h(d, y_of(tgt), f"Target p95 {tgt:,} ms", PL, PR)
    _save(img, "chart-e1-map-latency", sample)


def chart_cpu(r, sample):
    rows = sorted(r["E1"]["cpuByContainer"], key=lambda c: -c["cpuPctAvg"])[:12]
    xmax, step = _nice_max(max(max(c["cpuPctAvg"] for c in rows), 100) * 1.12)
    img, d, _ = _frame("E1: CPU by container, run average", "12 busiest containers; 100% equals one CPU core",
                       None, "Average CPU (% of one core)", xmax, horizontal=True)
    lw = 290; x0 = PL + lw
    x_of = lambda v: x0 + (PR - x0 - 20) * v / xmax
    v = 0.0
    while v <= xmax + 1e-9:
        d.line([SP((x_of(v), PT)), SP((x_of(v), PB))], fill=GRID if v else MUTED, width=S(1.5))
        _txt(d, (x_of(v), PB + 14), _fmt(v), "tick", MUTED, "ma")
        v += step
    rh = (PB - PT) / len(rows)
    for i, c in enumerate(rows):
        yc = PT + rh * (i + .5)
        name = c["name"].replace("foodiego-", "")
        _txt(d, (x0 - 14, yc), name, "tick", SLATE, "rm")
        d.rectangle(SBOX((x0, yc - rh * .3, x_of(c["cpuPctAvg"]), yc + rh * .3)), fill=TEAL)
        _txt(d, (x_of(c["cpuPctAvg"]) + 10, yc), _fmt(c["cpuPctAvg"]) + "%", "val", SLATE, "lm")
    draw_dashed_line(d, (x_of(100), PT), (x_of(100), PB), color=MUTED, width=3, dash=14, gap=9)
    _txt(d, (x_of(100) - 10, PT - 16), "Reference: 1 core (100%)", "val", MUTED, "rm")
    _save(img, "chart-e1-cpu", sample)


def chart_match_time(r, sample):
    e2 = r["E2"]; tgt = e2["target"]["assignedP95Ms"] / 1000
    pairs = [("firstOfferMs", "Time to first offer"), ("assignedMs", "Time to ASSIGNED")]
    vals = [[None if e2[k][p] is None else e2[k][p] / 1000 for k, _ in pairs] for p in ("p50", "p95")]
    ymax, _ = _nice_max(max([tgt] + [v for row in vals for v in row if v is not None]) * 1.15)
    img, d, y_of = _frame("E2: lunch-rush matching time", f"{e2['orders']} rides in {e2['durationS']} s; {e2['assignedMs']['n']} matched, {e2['unmatched']} unmatched",
                          "Time since order placed (s)", None, ymax)
    _legend(d, [("p50", SERIES[0]), ("p95", SERIES[1])])
    gw = _xcat(d, [n for _, n in pairs], 2)
    _grouped(d, y_of, pairs, vals, gw, lambda v: f"{v:,.1f} s")
    _target_h(d, y_of(tgt), f"Target p95 {tgt:,.0f} s to ASSIGNED")
    _save(img, "chart-e2-match-time", sample)


def chart_surge(r, sample):
    e2 = r["E2"]; main, con = e2["surgeTimeline"], e2["constrained"]["surgeTimeline"]
    # the two runs log t from different origins: plot each against its own first sample
    main = [{**p, "t": p["t"] - main[0]["t"]} for p in main]  # (no-op on an empty series)
    con = [{**p, "t": p["t"] - con[0]["t"]} for p in con]
    ymax, _ = _nice_max(max([1.0] + [p["multiplier"] for p in main + con]) * 1.15)
    xmax = max([p["t"] for p in main + con] + [1]) + 5
    img, d, y_of = _frame("E2: surge multiplier, normal rush vs. short supply",
                          f"Same city; second run takes {e2['constrained']['offlineFraction']:.0%} of drivers offline first",
                          "Surge multiplier (x)", "Time since first sample of each run (s)", ymax, yfmt=lambda v: f"{v:.1f}")
    x_of = lambda t: PL + (PR - PL) * t / xmax
    _legend(d, [("Normal rush" + ("" if main else " (n/a)"), TEAL), ("Short supply" + ("" if con else " (n/a)"), NAVY)])
    for v in range(0, int(xmax) + 1, 60 if xmax > 150 else 30):
        _txt(d, (x_of(v), PB + 14), str(v), "tick", MUTED, "ma")
    _target_h(d, y_of(1.0), "Reference: base price 1.0x", below=True, color=MUTED, fill="#F1F5F9")
    for ser, col, w in ((main, TEAL, 9), (con, NAVY, 4)):  # data over the reference; thinner navy stays visible on the teal where both sit at 1.0x
        if len(ser) > 1:
            d.line([SP((x_of(p["t"]), y_of(p["multiplier"]))) for p in ser], fill=col, width=S(w), joint="curve")
    _save(img, "chart-e2-surge", sample)


def chart_failover(r, sample):
    e3 = r["E3"]; ev = e3["timeline"]; tgt = e3["target"]["reclaimMs"] / 1000
    kill = e3["killAtMs"] / 1000
    xmax = max(max(e["t"] for e in ev) / 1000, kill + tgt) * 1.06
    img, d, _ = _frame("E3: dispatcher failover timeline",
                       f"{e3['orders']} concurrent rides; dispatch-1 is stopped, dispatch-2 must take its orders over",
                       None, "Time since start of run (s)", 1, horizontal=True)
    x_of = lambda t: PL + 30 + (PR - PL - 60) * t / xmax
    ay = 470
    d.line([SP((PL, ay)), SP((PR, ay))], fill=MUTED, width=S(3))
    step = 5 if xmax <= 40 else 10
    for v in range(0, int(xmax) + 1, step):
        d.line([SP((x_of(v), ay)), SP((x_of(v), ay + 10))], fill=MUTED, width=S(2))
        _txt(d, (x_of(v), ay + 16), str(v), "tick", MUTED, "ma")
    colors = {"orders": NAVY, "kill": "#B91C1C", "reclaimed": TEAL, "settled": "#047857"}
    rows = [(-120, -1), (120, 1), (-240, -1), (240, 1), (-120, -1)]
    for i, e in enumerate(ev):
        x = x_of(e["t"] / 1000)
        key = next((k for k in colors if k in e["event"]), "orders")
        off, sgn = rows[i % len(rows)] if i < 5 else (-120 if i % 2 else 120, 1)
        d.line([SP((x, ay)), SP((x, ay + off))], fill=colors[key], width=S(2.5))
        d.ellipse(SBOX((x - 9, ay - 9, x + 9, ay + 9)), fill=colors[key], outline="#FFFFFF", width=S(2))
        lab = re.sub(r"^(orders|kill)-", r"\1 ", e["event"])
        _txt(d, (x, ay + off + (-8 if off < 0 else 8)), lab, "val", colors[key], "ms" if off < 0 else "ma")
        _txt(d, (x, ay + off + (-34 if off < 0 else 34)), f"{e['t'] / 1000:.1f} s", "tick", MUTED, "ms" if off < 0 else "ma")
    # reclaim window: kill -> deadline (dashed target) and the measured reclaim bar
    dx = x_of(kill + tgt)
    draw_dashed_line(d, (dx, PT + 30), (dx, PB - 20), color=ORANGE, width=3, dash=14, gap=9)
    _txt(d, (dx + 12, PT + 38), f"Target: reclaim within {tgt:,.0f} s of the kill", "val", ORANGE, "lm")
    if e3.get("reclaimMs") is not None:
        x1, x2 = x_of(kill), x_of(kill + e3["reclaimMs"] / 1000)
        d.rectangle(SBOX((x1, ay - 52, x2, ay - 30)), fill=TEAL)
        _txt(d, ((x1 + x2) / 2, ay - 63), f"reclaim {e3['reclaimMs'] / 1000:.2f} s", "val", TEAL, "ms")
    _save(img, "chart-e3-failover", sample)


def render_charts(results_path: Path) -> None:
    r = json.loads(results_path.read_text(encoding="utf-8"))
    sample = bool(r.get("sample"))
    for fn in (chart_throughput, chart_map_latency, chart_cpu, chart_match_time, chart_surge, chart_failover):
        fn(r, sample)
    print(f"Rendered {len(CHART_NAMES)} charts to {DIAGRAMS_DIR}" + (" (SAMPLE DATA watermark)" if sample else ""))



# ==============================================================================
# SLIDE FIGURES (--slides): drawn for the deck, never used by the report.
# 120 px per inch of slide, so 24 px text is about 14 pt when projected. Box names
# only, no sub-descriptions; the dropped detail is in the speaker notes. The report
# figures above are untouched.
# ==============================================================================
SLIDE_DIR = DIAGRAMS_DIR / "slides"
SLIDE_NAMES = ["s-c4-l1", "s-c4-l2", "s-seq-matching", "s-seq-gps", "s-state", "s-deploy"]
SW, SH = 1432, 594          # 11.93 x 4.95 in: the box build_deck.mjs gives a diagram
SLIDE_BG = "#FCFCFA"        # same as the card behind the picture
_SF: dict = {}
KINDS = {"v1": (C_V1_FILL, C_V1_BORDER), "v2": (C_V2_FILL, C_TEAL_V2), "data": (C_DATA_FILL, C_BLUE_DATA),
         "bus": (C_BUS_FILL, C_ORANGE_EVENT), "amber": (C_AMBER_FILL, C_AMBER), "red": (C_RED_FILL, C_RED_ERR),
         "ext": ("#F1F5F9", "#64748B")}


def _sf(kind: str):
    if not _SF:
        bold, reg = ["segoeuib.ttf", "arialbd.ttf"], ["segoeui.ttf", "arial.ttf"]
        _SF.update(name=_find_font(bold, 27), sub=_find_font(reg, 24), edge=_find_font(bold, 24),
                   zone=_find_font(bold, 26), big=_find_font(bold, 31))
    return _SF[kind]


def _canvas():
    img, d = new_canvas(SW, SH)
    d.rectangle(SBOX((0, 0, SW, SH)), fill=SLIDE_BG)
    return img, d


def _text(d, xy, text, kind="sub", fill=C_TEXT_MUTED, anchor="mm"):
    d.multiline_text(SP(xy), text, font=_sf(kind), fill=fill, anchor=anchor,
                     align="center" if anchor[0] == "m" else "left", spacing=S(4))


def _node(d, box, name, sub=None, kind="v1"):
    fill, border = KINDS[kind]
    if kind == "ext":
        draw_dashed_rect(d, box, border, 2.4, fill=fill, radius=12)
    else:
        draw_round_rect(d, box, 12, fill=fill, outline=border, width=3 if kind == "v2" else 2.2)
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    if sub:
        _text(d, (cx, cy - 17), name, "name", C_TEXT)
        _text(d, (cx, cy + 17), sub, "sub", C_TEXT_MUTED)
    else:
        _text(d, (cx, cy), name, "name", C_TEXT)


def _zone(d, box, title, color, fill):
    draw_dashed_rect(d, box, color=color, width=2.4, fill=fill, radius=14)
    _text(d, (box[0] + 16, box[1] + 9), title, "zone", C_TEXT_MUTED if color == "#94A3B8" else color, "la")


def _arrow(d, pts, color=C_GREY_SYNC, label=None, dashed=False, both=False, at=None, t=0.5, bg="#FFFFFF"):
    draw_arrow(d, pts, color=color, dashed=dashed, width=3.4, bidirectional=both, label=label, label_pos=at,
               label_t=t, label_bg=bg, head_len=16, label_font=_sf("edge"), label_pad=(9, 3))


def _tab(d, x, y, text, color, fill="#FFFFFF"):
    """pill whose left edge is x"""
    w = text_size(d, text, _sf("edge"))[0] / SCALE
    draw_pill(d, x + w / 2 + 11, y, text, fill=fill, text_color=color, border=color, font=_sf("edge"), pad_x=11, pad_y=4)


def _note(d, cx, cy, text, color=C_TEAL_V2, fill="#FFFFFF"):
    draw_pill(d, cx, cy, text, fill=fill, text_color=color, border=color, font=_sf("edge"), pad_x=12, pad_y=4)


def _lifeline(d, x, name, kind, half):
    _node(d, (x - half, 8, x + half, 72), name, None, kind)
    draw_dashed_line(d, (x, 72), (x, SH - 6), color="#94A3B8", width=2, dash=8, gap=6)


def _save_slide(img, name):
    finish_canvas(img, SLIDE_DIR / f"{name}.png", SW, SH)


def render_slide_c4_l1() -> None:
    img, d = _canvas()
    actors = [("Customer", "orders and rides", "orders, live map"), ("Driver", "offers and GPS pings", "pings, offers"),
              ("Merchant", "menus and preparing", "menus, orders"), ("Admin / ops", "live map and controls", "monitor, control")]
    w = 312
    gap = (SW - 24 - 4 * w) / 3
    for i, (name, sub, edge) in enumerate(actors):
        x = 12 + i * (w + gap)
        _node(d, (x, 12, x + w, 112), name, sub, "v1")
        _arrow(d, [(x + w / 2, 112), (x + w / 2, 205)], both=True, label=edge, at=(x + w / 2, 158))
    plat = (130, 205, 1302, 375)
    draw_round_rect(d, plat, 12, fill=C_V2_FILL, outline=C_TEAL_V2, width=3)
    _text(d, (716, 232), "FoodieGo platform", "big", C_TEXT)
    _text(d, (716, 287), "Web app, API gateway and the version 1 services: orders, stock, payment, chat", "sub", C_TEXT_MUTED)
    _text(d, (716, 332), "New: location, dispatch (two copies), realtime gateway, driver-bot", "sub", C_TEAL_V2)
    pay, osm = (230, 455, 690, 555), (760, 455, 1200, 555)
    _node(d, pay, "Payment provider", "external: mock gateway, cash", "ext")
    _node(d, osm, "OpenStreetMap", "external: map tiles", "ext")
    _arrow(d, [(460, 375), (460, 455)], both=True, label="pay, refund", at=(460, 415))
    _arrow(d, [(980, 375), (980, 455)], label="map tiles", at=(980, 415))
    _save_slide(img, "s-c4-l1")


def render_slide_c4_l2() -> None:
    img, d = _canvas()
    # top row: clients and the gateway
    _node(d, (8, 10, 288, 86), "driver-bot", "simulated drivers", "v2")
    _node(d, (330, 10, 640, 86), "API gateway", ":3000", "v1")
    _node(d, (1112, 10, 1408, 86), "web", ":8080", "v1")
    _arrow(d, [(288, 48), (330, 48)])
    _arrow(d, [(1112, 48), (640, 48)], label="HTTPS", at=(876, 48))
    # zones
    _zone(d, (8, 172, 668, 394), "Existing core services", "#94A3B8", "#F8FAFC")
    _zone(d, (800, 172, 1424, 394), "New: real-time mobility", C_TEAL_V2, C_TEAL_ZONE_FILL)
    core = [("identity", "users, roles"), ("restaurant", "menus, search"), ("order", "checkout, saga"),
            ("inventory", "stock holds"), ("payment", "pay, refund"), ("chat-review", "chat, reviews")]
    for i, (n, s) in enumerate(core):
        x = [24, 239, 454][i % 3]
        y = 216 if i < 3 else 306
        _node(d, (x, y, x + 198, y + 78), n, s, "v1")
    _node(d, (816, 216, 1094, 294), "dispatch-1", ":3008", "v2")
    _node(d, (816, 306, 1094, 384), "dispatch-2", ":3008", "v2")
    _node(d, (1112, 216, 1408, 294), "realtime-gateway", ":3009", "v2")
    _node(d, (1112, 306, 1408, 384), "location-service", ":3007", "v2")
    # data row
    _node(d, (8, 458, 330, 548), "PostgreSQL", "orders, fencing token", "data")
    _node(d, (350, 458, 668, 548), "RabbitMQ :5672", "order and payment events", "bus")
    _node(d, (800, 458, 1424, 548), "Redis :6379", "positions, locks, queue, pub/sub", "data")
    # edges
    _arrow(d, [(400, 86), (400, 172)], label="REST", at=(400, 129))
    _arrow(d, [(580, 86), (580, 129), (960, 129), (960, 172)], label="/location, /dispatch", at=(770, 129))
    _arrow(d, [(1260, 86), (1260, 216)], both=True, label="WebSocket", at=(1260, 129))
    _arrow(d, [(816, 255), (652, 255)], label="assign\n+ token", at=(734, 255))
    _arrow(d, [(140, 394), (140, 458)], C_BLUE_DATA, both=True, label="SQL", at=(140, 428))
    _arrow(d, [(510, 394), (510, 458)], C_ORANGE_EVENT, dashed=True, label="events", at=(510, 428))
    _arrow(d, [(668, 503), (734, 503), (734, 345), (816, 345)], C_ORANGE_EVENT, dashed=True, label="events", at=(734, 440))
    _arrow(d, [(1000, 394), (1000, 458)], C_BLUE_DATA, both=True, label="GEO, locks, pub/sub", at=(1000, 428))
    # key
    draw_round_rect(d, (10, 564, 34, 584), 5, fill=C_V2_FILL, outline=C_TEAL_V2, width=2.4)
    _text(d, (44, 574), "New in this project", "sub", C_TEXT_MUTED, "lm")
    draw_round_rect(d, (270, 564, 294, 584), 5, fill=C_V1_FILL, outline=C_V1_BORDER, width=2.2)
    _text(d, (304, 574), "Existing", "sub", C_TEXT_MUTED, "lm")
    _save_slide(img, "s-c4-l2")


def render_slide_seq_matching() -> None:
    img, d = _canvas()
    X = dict(ord=135, dsp=470, rds=800, drv=1085, db=1318)
    draw_dashed_rect(d, (30, 452, 1402, 590), color=C_RED_ERR, width=2.4, fill=C_RED_FILL, radius=12)
    for k, name, kind, half in [("ord", "order-service", "v1", 108), ("dsp", "dispatch-1/-2", "v2", 108),
                                ("rds", "Redis", "v2", 80), ("drv", "Driver", "v1", 80), ("db", "Postgres", "v1", 92)]:
        _lifeline(d, X[k], name, kind, half)
    y = 112

    def msg(a, b, text, color=C_GREY_SYNC, dashed=False, bg="#FFFFFF"):
        nonlocal y
        _arrow(d, [(X[a], y), (X[b], y)], color, text, dashed, bg=bg)
        y += 46

    msg("ord", "dsp", "order, via RabbitMQ", C_ORANGE_EVENT, True)
    msg("dsp", "rds", "lease the job, 2 s", C_BLUE_DATA)
    msg("dsp", "rds", "nearest driver, 2-8 km", C_BLUE_DATA)
    msg("dsp", "rds", "next fencing token, T", C_BLUE_DATA)
    msg("rds", "drv", "offer, 15 s", C_ORANGE_EVENT, True)
    msg("drv", "dsp", "accept")
    msg("dsp", "ord", "assign + token T")
    msg("ord", "db", "lock row, newest token wins", C_BLUE_DATA)
    _tab(d, 48, 475, "alt: a late dispatcher still holds token T-1", C_RED_ERR)
    y = 523
    msg("dsp", "ord", "assign + token T-1", C_RED_ERR, bg=C_RED_FILL)
    msg("ord", "dsp", "409 stale token", C_RED_ERR, bg=C_RED_FILL)
    _save_slide(img, "s-seq-matching")


def render_slide_seq_gps() -> None:
    img, d = _canvas()
    X = dict(drv=125, loc=430, rds=730, rt=1010, web=1310)
    draw_dashed_rect(d, (20, 86, 1412, 352), color=C_TEAL_V2, width=2.4, fill="#F8FAFC", radius=12)
    draw_dashed_rect(d, (20, 362, 1412, 442), color=C_AMBER, width=2.4, fill=C_AMBER_FILL, radius=12)
    draw_dashed_rect(d, (20, 452, 1412, 590), color=C_GREEN, width=2.4, fill="#ECFDF5", radius=12)
    for k, name, kind, half in [("drv", "Driver phone", "v1", 105), ("loc", "location-service", "v2", 135),
                                ("rds", "Redis", "v2", 75), ("rt", "realtime-gateway", "v2", 135), ("web", "Live map", "v1", 90)]:
        _lifeline(d, X[k], name, kind, half)
    _tab(d, 34, 108, "A. Signal ok: a ping every 3 s", C_TEAL_V2)

    def msg(y, a, b, text, color=C_GREY_SYNC, dashed=False, bg="#FFFFFF"):
        _arrow(d, [(X[a], y), (X[b], y)], color, text, dashed, bg=bg)

    msg(154, "drv", "loc", "ping, every 3 s")
    _note(d, X["loc"], 198, "keep only the newest")
    msg(242, "loc", "rds", "save position, publish", C_BLUE_DATA)
    msg(286, "rds", "rt", "pub/sub", C_ORANGE_EVENT, True)
    msg(330, "rt", "web", "batch, 100 ms")
    _tab(d, 34, 384, "B. Dead zone, 45 s", C_AMBER)
    _note(d, 716, 424, "No signal: the phone keeps its pings. The order stays PICKED_UP (grace 120 s).", C_AMBER, C_AMBER_FILL)
    _tab(d, 34, 474, "C. Signal returns", C_GREEN)
    msg(518, "drv", "loc", "one batch of pings", C_GREEN, bg="#ECFDF5")
    msg(564, "loc", "rds", "accepted, oldest first", C_BLUE_DATA, bg="#ECFDF5")
    _save_slide(img, "s-seq-gps")


def _rule(d, y, lead, rest, color):
    w = text_size(d, lead + " ", _sf("edge"))[0] / SCALE
    _text(d, (30, y), lead, "edge", color, "lm")
    _text(d, (30 + w, y), rest, "sub", C_TEXT_MUTED, "lm")


def render_slide_state() -> None:
    img, d = _canvas()
    ya, yb = 104, 184           # top row boxes
    ym = (ya + yb) // 2
    d.ellipse(SBOX((12, ym - 13, 38, ym + 13)), fill=C_TEXT)
    boxes = {"CREATED": (64, 226, C_V1_FILL, C_V1_BORDER), "SEARCHING_DRIVER": (420, 700, C_V2_FILL, C_TEAL_V2),
             "ASSIGNED": (880, 1050, C_V2_FILL, C_TEAL_V2), "PICKED_UP": (1220, 1400, C_V2_FILL, C_TEAL_V2)}
    for n, (x1, x2, f, b) in boxes.items():
        draw_round_rect(d, (x1, ya, x2, yb), 16, fill=f, outline=b, width=3)
        _text(d, ((x1 + x2) / 2, ym), n, "name", C_TEXT)
    ty1, ty2 = 330, 410
    terms = {"CANCELLED": (470, 650, C_AMBER_FILL, C_AMBER), "FAILED": (880, 1050, C_RED_FILL, C_RED_ERR),
             "DELIVERED": (1220, 1400, "#ECFDF5", C_GREEN)}
    for n, (x1, x2, f, b) in terms.items():
        draw_round_rect(d, (x1, ty1, x2, ty2), 16, fill=f, outline=b, width=3)
        draw_round_rect(d, (x1 + 5, ty1 + 5, x2 - 5, ty2 - 5), 12, fill=f, outline=b, width=1.6)
        _text(d, ((x1 + x2) / 2, (ty1 + ty2) / 2), n, "name", C_TEXT)
    _arrow(d, [(38, ym), (64, ym)])
    _arrow(d, [(226, ym), (420, ym)], C_ORANGE_EVENT, dashed=True, label="merchant\naccepts", at=(323, ym - 62))
    _arrow(d, [(700, ym - 18), (880, ym - 18)], C_BLUE_DATA, label="driver\naccepts", at=(790, ym - 80))
    _arrow(d, [(880, ym + 22), (700, ym + 22)], C_AMBER, label="requeue", at=(790, 211), bg=C_AMBER_FILL)
    _arrow(d, [(1050, ym), (1220, ym)], label="driver\npicks up", at=(1135, ym - 62))
    _arrow(d, [(1310, yb), (1310, ty1)], C_GREEN)
    # cancel bus (amber) and fail bus (red)
    cy_, fy_ = 252, 296
    for cx in (145, 560, 965, 1310):
        d.line([SP((cx - 60, yb)), SP((cx - 60, cy_))], fill=C_AMBER, width=S(3.2))
        d.line([SP((cx + 60, yb)), SP((cx + 60, fy_))], fill=C_RED_ERR, width=S(3.2))
    d.line([SP((85, cy_)), SP((1250, cy_))], fill=C_AMBER, width=S(3.2))
    d.line([SP((205, fy_)), SP((1370, fy_))], fill=C_RED_ERR, width=S(3.2))
    _arrow(d, [(540, cy_), (540, ty1)], C_AMBER)
    _arrow(d, [(940, fy_), (940, ty1)], C_RED_ERR)
    _note(d, 300, cy_, "cancel", C_AMBER, C_AMBER_FILL)
    _note(d, 300, fy_, "fail", C_RED_ERR, C_RED_FILL)
    _rule(d, 462, "Cancel:", "customer, merchant, admin or system. After pickup only admin or system.", C_AMBER)
    _rule(d, 506, "Fail:", "system, the dispatcher after 120 s with no driver, or admin.", C_RED_ERR)
    _rule(d, 550, "Delivered:", "the driver or an admin confirms. A move not in the table gets 409, a wrong role 403.", C_GREEN)
    _save_slide(img, "s-state")


def render_slide_deploy() -> None:
    img, d = _canvas()
    _zone(d, (8, 8, 900, 530), "Today: one Docker host, docker compose up", "#334155", "#F8FAFC")
    _node(d, (28, 56, 300, 132), "web", ":8080", "v1")
    _node(d, (350, 56, 650, 132), "API gateway", ":3000", "v1")
    _arrow(d, [(300, 94), (350, 94)], both=True)
    _zone(d, (28, 152, 440, 292), "Existing core", "#94A3B8", "#FFFFFF")
    _text(d, (234, 242), "identity, restaurant, order,\ninventory, payment, chat-review", "sub", C_TEXT_MUTED)
    _zone(d, (468, 152, 880, 292), "New", C_TEAL_V2, C_TEAL_ZONE_FILL)
    _text(d, (674, 242), "location, dispatch-1, dispatch-2,\nrealtime-gateway, driver-bot", "sub", C_TEXT_MUTED)
    _node(d, (28, 330, 300, 420), "PostgreSQL", ":5432", "data")
    _node(d, (326, 330, 598, 420), "RabbitMQ", ":5672", "bus")
    _node(d, (624, 330, 880, 420), "Redis", ":6379", "data")
    _node(d, (28, 446, 880, 516), "Prometheus and Grafana: dispatchers, reclaims, map delay", None, "v1")
    # production direction
    draw_dashed_rect(d, (930, 8, 1424, 530), color=C_AMBER, width=2.4, fill=C_AMBER_FILL, radius=14)
    _text(d, (948, 17), "Production direction", "zone", C_AMBER, "la")
    _text(d, (948, 52), "design only, not built", "sub", C_AMBER, "la")
    prod = ["TLS at the edge", "One dispatch group per city", "Redis with a replica", "RabbitMQ cluster", "PostgreSQL standby"]
    for i, t in enumerate(prod):
        y = 94 + i * 85
        draw_round_rect(d, (950, y, 1404, y + 70), 12, fill="#FFFFFF", outline=C_AMBER, width=2.2)
        _text(d, (1177, y + 35), t, "name", C_TEXT)
    # Hue
    draw_round_rect(d, (8, 540, 1424, 590), 12, fill=C_V2_FILL, outline=C_TEAL_V2, width=2.6)
    _text(d, (716, 565), "Add Hue: one new entry in config/cities.json, no code change", "name", C_TEAL_V2)
    _save_slide(img, "s-deploy")


def render_slides() -> None:
    for fn in (render_slide_c4_l1, render_slide_c4_l2, render_slide_seq_matching, render_slide_seq_gps,
               render_slide_state, render_slide_deploy):
        fn()
    print(f"Rendered {len(SLIDE_NAMES)} slide figures to {SLIDE_DIR}")


def render_all_diagrams() -> None:
    render_c4_l1_context()
    render_c4_l2_container()
    render_c4_l3_dispatch()
    render_deployment()
    render_seq_matching_offer()
    render_seq_gps_realtime()
    render_state_machine()
    render_utility_tree()
    print(f"Rendered 8 PNG diagrams to {DIAGRAMS_DIR}")


def check(charts: bool = False) -> int:
    bad = [n for n in EXPECTED + (CHART_NAMES if charts else [])
           if not (DIAGRAMS_DIR / f"{n}.png").exists() or (DIAGRAMS_DIR / f"{n}.png").stat().st_size < 20 * 1024]
    for n in bad:
        print(f"MISSING or < 20 KB: {n}.png")
    if not bad:
        print(f"OK: {len(EXPECTED) + (len(CHART_NAMES) if charts else 0)} figures present")
    return 1 if bad else 0


def main() -> None:
    parser = argparse.ArgumentParser(description="Render FoodieGo architecture diagrams.")
    parser.add_argument("--diagrams", action="store_true", help="Render the 8 architecture PNGs (no results JSON needed).")
    parser.add_argument("--check", action="store_true", help="Exit 1 if a diagram is missing or smaller than 20 KB.")
    parser.add_argument("--charts", metavar="RESULTS_JSON", help="Render the 6 result charts from a results JSON.")
    parser.add_argument("--charts-too", action="store_true", help="With --check: also require the 6 chart PNGs.")
    parser.add_argument("--slides", action="store_true", help="Render the slide-only versions (figures/slides/, large text, for the deck).")
    args = parser.parse_args()
    if not (args.diagrams or args.check or args.charts or args.slides):
        parser.print_help()
        raise SystemExit(1)
    if args.diagrams:
        render_all_diagrams()
    if args.charts:
        render_charts(Path(args.charts))
    if args.slides:
        render_slides()
    if args.check:
        raise SystemExit(check(args.charts_too))


if __name__ == "__main__":
    main()
