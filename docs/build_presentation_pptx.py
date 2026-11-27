#!/usr/bin/env python3
"""Generate Logivo full English pitch deck (product + business plan + required sections)."""

from __future__ import annotations

import os
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN
from pptx.util import Inches, Pt

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "presentation-assets"
TEAM = ASSETS / "team"
OUT = ROOT / "Logivo-Product-Presentation.pptx"
DESKTOP = Path("/Users/mirzohidkenjayev/Desktop/Logivo-Product-Presentation.pptx")

PRIMARY = RGBColor(0x18, 0xC5, 0xC8)
SECONDARY = RGBColor(0x20, 0xA9, 0x8F)
ACCENT = RGBColor(0xF2, 0xA6, 0x5A)
BG = RGBColor(0x09, 0x15, 0x1B)
SURFACE = RGBColor(0x11, 0x24, 0x2D)
SURFACE_ELEV = RGBColor(0x16, 0x2B, 0x35)
TEXT = RGBColor(0xF6, 0xFB, 0xFB)
TEXT_SEC = RGBColor(0xA4, 0xB6, 0xBC)
TEXT_TER = RGBColor(0x74, 0x8A, 0x92)
BORDER = RGBColor(0x2A, 0x3E, 0x48)

SLIDE_W = Inches(13.333)
SLIDE_H = Inches(7.5)
TOTAL = 18


def set_run(run, size=18, bold=False, color=TEXT, name="Calibri"):
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color
    run.font.name = name


def add_bg(slide):
    shape = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, SLIDE_W, SLIDE_H)
    shape.fill.solid()
    shape.fill.fore_color.rgb = BG
    shape.line.fill.background()
    bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, SLIDE_W, Inches(0.06))
    bar.fill.solid()
    bar.fill.fore_color.rgb = PRIMARY
    bar.line.fill.background()


def add_brand(slide, page):
    mark = slide.shapes.add_shape(
        MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.55), Inches(0.32), Inches(0.36), Inches(0.36)
    )
    mark.fill.solid()
    mark.fill.fore_color.rgb = PRIMARY
    mark.line.fill.background()
    box = slide.shapes.add_textbox(Inches(1.05), Inches(0.32), Inches(3), Inches(0.4))
    run = box.text_frame.paragraphs[0].add_run()
    run.text = "Logivo"
    set_run(run, 16, True, TEXT)
    num = slide.shapes.add_textbox(Inches(11.2), Inches(0.35), Inches(1.6), Inches(0.35))
    p = num.text_frame.paragraphs[0]
    p.alignment = PP_ALIGN.RIGHT
    run = p.add_run()
    run.text = f"{page:02d} / {TOTAL:02d}"
    set_run(run, 12, True, TEXT_TER)


def add_eyebrow(slide, text, top=0.9):
    box = slide.shapes.add_textbox(Inches(0.7), Inches(top), Inches(11.5), Inches(0.32))
    run = box.text_frame.paragraphs[0].add_run()
    run.text = text.upper()
    set_run(run, 11, True, PRIMARY)


def add_title(slide, text, top=1.2, size=30, width=11.8, left=0.7):
    box = slide.shapes.add_textbox(Inches(left), Inches(top), Inches(width), Inches(1.25))
    tf = box.text_frame
    tf.word_wrap = True
    run = tf.paragraphs[0].add_run()
    run.text = text
    set_run(run, size, True, TEXT)


def add_lead(slide, text, top=2.5, width=11.5, left=0.7, size=15):
    box = slide.shapes.add_textbox(Inches(left), Inches(top), Inches(width), Inches(1.05))
    tf = box.text_frame
    tf.word_wrap = True
    run = tf.paragraphs[0].add_run()
    run.text = text
    set_run(run, size, False, TEXT_SEC)


def add_card(slide, left, top, width, height, title, body, accent=False):
    shape = slide.shapes.add_shape(
        MSO_SHAPE.ROUNDED_RECTANGLE, Inches(left), Inches(top), Inches(width), Inches(height)
    )
    shape.fill.solid()
    shape.fill.fore_color.rgb = SURFACE_ELEV if accent else SURFACE
    shape.line.color.rgb = PRIMARY if accent else BORDER
    box = slide.shapes.add_textbox(
        Inches(left + 0.2), Inches(top + 0.18), Inches(width - 0.4), Inches(height - 0.3)
    )
    tf = box.text_frame
    tf.word_wrap = True
    run = tf.paragraphs[0].add_run()
    run.text = title
    set_run(run, 14, True, TEXT)
    if body:
        p2 = tf.add_paragraph()
        p2.space_before = Pt(8)
        run2 = p2.add_run()
        run2.text = body
        set_run(run2, 12, False, TEXT_SEC)


def add_metric(slide, left, top, value, label, width=2.8):
    shape = slide.shapes.add_shape(
        MSO_SHAPE.ROUNDED_RECTANGLE, Inches(left), Inches(top), Inches(width), Inches(1.05)
    )
    shape.fill.solid()
    shape.fill.fore_color.rgb = SURFACE_ELEV
    shape.line.color.rgb = BORDER
    box = slide.shapes.add_textbox(Inches(left + 0.16), Inches(top + 0.14), Inches(width - 0.3), Inches(0.8))
    tf = box.text_frame
    run = tf.paragraphs[0].add_run()
    run.text = value
    set_run(run, 20, True, PRIMARY)
    p2 = tf.add_paragraph()
    run2 = p2.add_run()
    run2.text = label
    set_run(run2, 11, True, TEXT_TER)


def add_picture(slide, path, left, top, width, height=None):
    if not Path(path).exists():
        return
    if height is None:
        slide.shapes.add_picture(str(path), Inches(left), Inches(top), width=Inches(width))
    else:
        slide.shapes.add_picture(
            str(path), Inches(left), Inches(top), width=Inches(width), height=Inches(height)
        )


def blank_slide(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    add_bg(slide)
    return slide


def _font(size):
    for name in (
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
        "/Library/Fonts/Arial.ttf",
    ):
        if os.path.exists(name):
            try:
                return ImageFont.truetype(name, size)
            except OSError:
                continue
    return ImageFont.load_default()


def darken_photo(src: Path, dst: Path, size=(1600, 900), overlay=(9, 21, 27, 120)):
    img = Image.open(src).convert("RGB").resize(size, Image.Resampling.LANCZOS)
    overlay_img = Image.new("RGBA", size, overlay)
    out = Image.alpha_composite(img.convert("RGBA"), overlay_img).convert("RGB")
    out.save(dst, quality=90)


def make_square_portrait(src: Path, dst: Path, size=520, focus="center"):
    img = Image.open(src).convert("RGB")
    w, h = img.size
    side = min(w, h)
    if focus == "top":
        left, top = (w - side) // 2, int(h * 0.05)
    elif focus == "face_high":
        left, top = (w - side) // 2, max(0, int(h * 0.08))
    else:
        left, top = (w - side) // 2, (h - side) // 2
    if top + side > h:
        top = h - side
    crop = img.crop((left, top, left + side, top + side)).resize((size, size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size - 1, size - 1), radius=42, fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(crop, (0, 0))
    out.putalpha(mask)
    ring = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(ring).rounded_rectangle(
        (3, 3, size - 4, size - 4), radius=42, outline=(24, 197, 200, 255), width=6
    )
    out = Image.alpha_composite(out, ring)
    out.save(dst)


def make_logo_mark(path: Path):
    size = 360
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((20, 20, 340, 340), radius=56, fill=(24, 197, 200, 255))
    d.text((78, 118), "L", fill=(9, 21, 27, 255), font=_font(160))
    img.save(path)


def make_flow_graphic(path: Path):
    w, h = 1400, 380
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    steps = [("01", "Publish"), ("02", "Bid"), ("03", "Agree"), ("04", "Track"), ("05", "Deliver")]
    for i, (num, label) in enumerate(steps):
        x = 60 + i * 250
        d.rounded_rectangle((x, 70, x + 180, 280), radius=22, fill=(22, 43, 53), outline=(24, 197, 200), width=3)
        d.text((x + 28, 105), num, fill=(24, 197, 200), font=_font(34))
        d.text((x + 28, 170), label, fill=(246, 251, 251), font=_font(28))
        if i < len(steps) - 1:
            ax = x + 190
            d.polygon([(ax, 165), (ax + 35, 180), (ax, 195)], fill=(24, 197, 200))
    img.save(path)


def make_map_graphic(path: Path):
    w, h = 1200, 900
    img = Image.new("RGB", (w, h), (14, 30, 38))
    d = ImageDraw.Draw(img)
    for x in range(0, w, 50):
        d.line([(x, 0), (x, h)], fill=(30, 50, 58), width=1)
    for y in range(0, h, 50):
        d.line([(0, y), (w, y)], fill=(30, 50, 58), width=1)
    route = [(140, 700), (300, 540), (480, 470), (700, 340), (920, 250), (1080, 180)]
    d.line(route, fill=(24, 197, 200), width=8)
    for i, (x, y) in enumerate(route):
        r = 10 if i in (0, len(route) - 1) else 6
        color = (34, 169, 121) if i == 0 else ((226, 85, 85) if i == len(route) - 1 else (24, 197, 200))
        d.ellipse((x - r, y - r, x + r, y + r), fill=color)
    cx, cy = route[3]
    d.polygon([(cx + 22, cy), (cx - 14, cy - 12), (cx - 14, cy + 12)], fill=(246, 251, 251))
    d.rounded_rectangle((40, 40, 420, 190), radius=18, fill=(17, 36, 45), outline=(42, 62, 72), width=2)
    d.text((65, 60), "LIVE TRACKING", fill=(24, 197, 200), font=_font(22))
    d.text((65, 100), "Tashkent → Samarkand", fill=(246, 251, 251), font=_font(28))
    d.text((65, 145), "ETA  2h 14m   ·   186 km left", fill=(164, 182, 188), font=_font(20))
    img.save(path, quality=92)


def make_roles_graphic(path: Path):
    w, h = 1200, 700
    img = Image.new("RGB", (w, h), (9, 21, 27))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((40, 40, 560, 660), radius=28, fill=(17, 36, 45), outline=(24, 197, 200), width=3)
    d.ellipse((220, 90, 380, 250), fill=(24, 197, 200))
    d.text((250, 145), "C", fill=(9, 21, 27), font=_font(72))
    d.text((90, 290), "CLIENT", fill=(24, 197, 200), font=_font(28))
    d.text((90, 340), "Shipper", fill=(246, 251, 251), font=_font(48))
    for i, line in enumerate(["Publish cargo ads", "Compare driver bids", "Watch live map", "Confirm delivery"]):
        d.text((90, 430 + i * 45), f">  {line}", fill=(164, 182, 188), font=_font(26))
    d.rounded_rectangle((640, 40, 1160, 660), radius=28, fill=(17, 36, 45), outline=(32, 169, 143), width=3)
    d.ellipse((820, 90, 980, 250), fill=(32, 169, 143))
    d.text((865, 145), "D", fill=(9, 21, 27), font=_font(72))
    d.text((690, 290), "DRIVER", fill=(32, 169, 143), font=_font(28))
    d.text((690, 340), "Carrier", fill=(246, 251, 251), font=_font(48))
    for i, line in enumerate(["Browse open loads", "Submit price bids", "Share GPS live", "Complete stops"]):
        d.text((690, 430 + i * 45), f">  {line}", fill=(164, 182, 188), font=_font(26))
    img.save(path, quality=92)


def make_charts():
    fig, ax = plt.subplots(figsize=(8, 4.2), facecolor="#09151B")
    ax.set_facecolor("#11242D")
    labels = ["Ads", "Bids", "Agreed", "In transit", "Delivered"]
    values = [100, 72, 48, 41, 38]
    colors = ["#18C5C8", "#20A98F", "#35A8D4", "#F2A65A", "#22A979"]
    bars = ax.bar(labels, values, color=colors, width=0.62, edgecolor="#2A3E48")
    ax.set_ylim(0, 120)
    ax.tick_params(colors="#A4B6BC")
    ax.spines["bottom"].set_color("#2A3E48")
    ax.spines["left"].set_color("#2A3E48")
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.set_ylabel("Relative volume", color="#748A92")
    for bar, val in zip(bars, values):
        ax.text(bar.get_x() + bar.get_width() / 2, bar.get_height() + 3, f"{val}%", ha="center", color="#F6FBFB", fontsize=11, fontweight="bold")
    ax.set_title("Illustrative order funnel", color="#F6FBFB", fontsize=14, pad=12)
    fig.tight_layout()
    fig.savefig(ASSETS / "chart_funnel.png", dpi=160, facecolor=fig.get_facecolor())
    plt.close(fig)

    fig, ax = plt.subplots(figsize=(5.2, 4.2), facecolor="#09151B")
    ax.set_facecolor("#09151B")
    sizes = [68, 18, 14]
    labels = ["Online", "Stale", "Offline"]
    colors = ["#22A979", "#D98B3A", "#E25555"]
    wedges, texts, autotexts = ax.pie(
        sizes, labels=labels, colors=colors, autopct="%1.0f%%", startangle=90, pctdistance=0.75,
        wedgeprops=dict(width=0.42, edgecolor="#09151B"), textprops=dict(color="#A4B6BC"),
    )
    for t in autotexts:
        t.set_color("#F6FBFB")
        t.set_fontweight("bold")
    ax.set_title("Live presence mix", color="#F6FBFB", fontsize=14, pad=10)
    ax.add_artist(plt.Circle((0, 0), 0.35, fc="#11242D"))
    ax.text(0, 0, "GPS", ha="center", va="center", color="#18C5C8", fontsize=16, fontweight="bold")
    fig.tight_layout()
    fig.savefig(ASSETS / "chart_presence.png", dpi=160, facecolor=fig.get_facecolor())
    plt.close(fig)

    fig, ax = plt.subplots(figsize=(8, 3.6), facecolor="#09151B")
    ax.set_facecolor("#11242D")
    xs = list(range(1, 13))
    demand = [42, 48, 55, 51, 63, 70, 68, 74, 80, 77, 85, 90]
    supply = [38, 41, 46, 52, 50, 58, 62, 60, 66, 71, 75, 78]
    ax.fill_between(xs, demand, color="#18C5C8", alpha=0.18)
    ax.plot(xs, demand, color="#18C5C8", linewidth=2.5, label="Cargo demand")
    ax.plot(xs, supply, color="#F2A65A", linewidth=2.5, label="Driver supply")
    ax.legend(facecolor="#162B35", edgecolor="#2A3E48", labelcolor="#A4B6BC")
    ax.tick_params(colors="#A4B6BC")
    ax.set_xticks(xs)
    ax.set_xticklabels([f"M{i}" for i in xs], color="#748A92")
    ax.spines["bottom"].set_color("#2A3E48")
    ax.spines["left"].set_color("#2A3E48")
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.set_title("Marketplace activity trend (illustrative)", color="#F6FBFB", fontsize=13, pad=10)
    fig.tight_layout()
    fig.savefig(ASSETS / "chart_trend.png", dpi=160, facecolor=fig.get_facecolor())
    plt.close(fig)

    fig, ax = plt.subplots(figsize=(9.2, 4.0), facecolor="#09151B")
    ax.set_facecolor("#11242D")
    months = [f"M{i}" for i in range(1, 13)]
    clients = [20, 35, 55, 80, 110, 145, 180, 220, 260, 300, 340, 380]
    drivers = [30, 50, 75, 105, 140, 175, 210, 250, 290, 330, 370, 410]
    mrr = [round((c * 80_000 + d * 120_000) / 1_000_000, 1) for c, d in zip(clients, drivers)]
    ax.bar(months, mrr, color="#18C5C8", width=0.65, edgecolor="#2A3E48")
    ax.tick_params(colors="#A4B6BC")
    ax.spines["bottom"].set_color("#2A3E48")
    ax.spines["left"].set_color("#2A3E48")
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.set_ylabel("MRR (mln UZS)", color="#748A92")
    ax.set_title("12-month MRR scenario (conservative)", color="#F6FBFB", fontsize=13, pad=10)
    for i, v in enumerate(mrr):
        ax.text(i, v + 1.5, f"{v}", ha="center", color="#F6FBFB", fontsize=8, fontweight="bold")
    fig.tight_layout()
    fig.savefig(ASSETS / "chart_mrr.png", dpi=160, facecolor=fig.get_facecolor())
    plt.close(fig)

    fig, ax = plt.subplots(figsize=(8.5, 4.0), facecolor="#09151B")
    ax.set_facecolor("#11242D")
    cats = ["Live GPS", "Mobile UX", "Local pay", "Trust/docs", "Liquidity"]
    x = range(len(cats))
    w = 0.25
    ax.bar([i - w for i in x], [5, 5, 5, 5, 2], width=w, label="Logivo", color="#18C5C8")
    ax.bar(list(x), [2, 3, 2, 3, 5], width=w, label="ATI.SU", color="#35A8D4")
    ax.bar([i + w for i in x], [1, 2, 1, 1, 4], width=w, label="Telegram groups", color="#F2A65A")
    ax.set_xticks(list(x))
    ax.set_xticklabels(cats, color="#A4B6BC")
    ax.set_ylim(0, 6)
    ax.tick_params(colors="#A4B6BC")
    ax.legend(facecolor="#162B35", edgecolor="#2A3E48", labelcolor="#A4B6BC")
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["bottom"].set_color("#2A3E48")
    ax.spines["left"].set_color("#2A3E48")
    ax.set_title("Competitive positioning (score 1–5)", color="#F6FBFB", fontsize=13, pad=10)
    fig.tight_layout()
    fig.savefig(ASSETS / "chart_compete.png", dpi=160, facecolor=fig.get_facecolor())
    plt.close(fig)


def prepare_assets():
    ASSETS.mkdir(parents=True, exist_ok=True)
    TEAM.mkdir(parents=True, exist_ok=True)
    if (ASSETS / "truck.jpg").exists():
        darken_photo(ASSETS / "truck.jpg", ASSETS / "hero.jpg")
    if (ASSETS / "warehouse.jpg").exists():
        darken_photo(ASSETS / "warehouse.jpg", ASSETS / "problem_bg.jpg", (1400, 700), (9, 21, 27, 160))
    if (ASSETS / "highway.jpg").exists():
        darken_photo(ASSETS / "highway.jpg", ASSETS / "close_bg.jpg")
    make_logo_mark(ASSETS / "logo_mark.png")
    make_flow_graphic(ASSETS / "flow.png")
    make_map_graphic(ASSETS / "map_live.png")
    make_roles_graphic(ASSETS / "roles.png")
    make_charts()
    make_square_portrait(TEAM / "mirzohid_raw.jpg", TEAM / "mirzohid.png", focus="center")
    make_square_portrait(TEAM / "amirbek_raw.jpg", TEAM / "amirbek.png", focus="face_high")
    make_square_portrait(TEAM / "bexruz_raw.jpg", TEAM / "bexruz.png", focus="top")


def build():
    prepare_assets()
    prs = Presentation()
    prs.slide_width = SLIDE_W
    prs.slide_height = SLIDE_H

    # 01 Logo / who we are
    s = blank_slide(prs)
    add_picture(s, ASSETS / "logo_mark.png", 0.7, 1.45, 1.6, 1.6)
    add_picture(s, ASSETS / "hero.jpg", 7.0, 1.4, 5.8, 4.0)
    frame = s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(7.0), Inches(1.4), Inches(5.8), Inches(4.0))
    frame.fill.background()
    frame.line.color.rgb = PRIMARY
    add_brand(s, 1)
    add_eyebrow(s, "01 · Logo & one-liner")
    add_title(s, "Logivo", top=3.3, size=44, width=6)
    add_lead(
        s,
        "Logivo is a mobile freight marketplace for Uzbekistan that connects shippers and "
        "drivers with live GPS tracking from pickup to delivery.",
        top=4.4,
        width=6.0,
        size=16,
    )
    for i, (v, l) in enumerate([("Client", "Shipper"), ("Driver", "Carrier"), ("Live", "GPS"), ("UZ", "Market")]):
        add_metric(s, 0.7 + i * 1.55, 6.0, v, l, width=1.45)

    # 02 Problem
    s = blank_slide(prs)
    add_brand(s, 2)
    add_picture(s, ASSETS / "problem_bg.jpg", 8.4, 2.8, 4.4, 3.6)
    add_eyebrow(s, "02 · Problem")
    add_title(s, "Cargo markets are still fragmented", size=28, width=7.5)
    add_lead(
        s,
        "Shippers and drivers still rely on calls, Telegram groups, and brokers. "
        "Pricing is opaque, trust is weak, and visibility disappears once the truck leaves.",
        top=2.5,
        width=7.2,
    )
    for i, (t, b) in enumerate(
        [
            ("Who has the pain", "Shippers, independent drivers, and small forwarders."),
            ("Why it hurts", "Bad matches, disputes, no shared live map, scattered docs/payments."),
            ("Why now", "Domestic digital freight demand is surging across Uzbekistan."),
        ]
    ):
        add_card(s, 0.7, 3.7 + i * 1.15, 7.4, 1.05, t, b)

    # 03 Solution
    s = blank_slide(prs)
    add_brand(s, 3)
    add_eyebrow(s, "03 · Your solution")
    add_title(s, "One platform from load to delivery", size=28)
    add_lead(
        s,
        "Clients publish cargo. Drivers bid. Both sides agree, navigate, track live, deliver, and rate — "
        "with documents, Telegram login, and local payments built in.",
        top=2.45,
    )
    add_picture(s, ASSETS / "flow.png", 0.55, 3.6, 12.2, 3.2)

    # 04 How it works — roles
    s = blank_slide(prs)
    add_brand(s, 4)
    add_eyebrow(s, "04 · How it works")
    add_title(s, "Two roles. One shared trip.", size=30)
    add_lead(s, "Everything in Logivo is built around the client–driver relationship.", top=2.4)
    add_picture(s, ASSETS / "roles.png", 1.3, 3.2, 10.7, 3.9)

    # 05 Journey
    s = blank_slide(prs)
    add_brand(s, 5)
    add_eyebrow(s, "04 · How it works · Journey")
    add_title(s, "End-to-end order journey", size=28, width=6)
    add_lead(
        s,
        "Structured steps instead of ad-hoc messaging — multi-stop routes, in-app chat, shareable live links.",
        top=2.45,
        width=6,
    )
    for i, (t, b) in enumerate(
        [
            ("Multi-stop routing", "Pickup → stops → drop-off."),
            ("In-app chat", "Tied to the order."),
            ("Share link", "Read-only live map."),
            ("Ratings", "Trust after delivery."),
        ]
    ):
        col, row = i % 2, i // 2
        add_card(s, 0.7 + col * 3.1, 3.6 + row * 1.5, 2.95, 1.35, t, b)
    add_picture(s, ASSETS / "chart_funnel.png", 7.0, 2.6, 5.8, 4.2)

    # 06 Tracking
    s = blank_slide(prs)
    add_brand(s, 6)
    add_eyebrow(s, "04 · How it works · Live tracking")
    add_title(s, "Navigation-grade map experience", size=26, width=6.2)
    add_lead(
        s,
        "MapLibre maps with heading-up camera, smooth markers, background GPS, and presence signals.",
        top=2.4,
        width=6,
    )
    add_picture(s, ASSETS / "map_live.png", 7.0, 1.4, 5.8, 4.35)
    add_picture(s, ASSETS / "chart_presence.png", 0.6, 3.5, 4.0, 3.4)
    add_card(s, 4.7, 3.6, 2.1, 1.35, "Background GPS", "iOS Always + Android FG service")
    add_card(s, 4.7, 5.1, 2.1, 1.35, "Performance-aware", "Lower ticks on older phones")

    # 07 Marketplace
    s = blank_slide(prs)
    add_brand(s, 7)
    add_eyebrow(s, "04 · How it works · Marketplace")
    add_title(s, "Load matching that feels productized", size=28)
    add_lead(s, "Ads, competitive bids, and lane fit — for client demand and driver supply.", top=2.4)
    for i, (t, b) in enumerate(
        [
            ("Ads", "Route, cargo, vehicle needs, price insight."),
            ("Bids", "Drivers offer prices; clients accept."),
            ("Fit", "Preferred corridors surface faster."),
        ]
    ):
        add_card(s, 0.7 + i * 4.1, 3.3, 3.9, 1.4, t, b, accent=(i == 1))
    add_picture(s, ASSETS / "chart_trend.png", 0.7, 4.9, 11.9, 2.3)

    # 08 Traction
    s = blank_slide(prs)
    add_brand(s, 8)
    add_eyebrow(s, "05 · Traction")
    add_title(s, "Strongest proof today: product readiness", size=28)
    add_lead(
        s,
        "We are pre-scale on revenue. Traction today is a working MVP and pilot-ready stack for Uzbekistan.",
        top=2.45,
    )
    for i, (t, b) in enumerate(
        [
            ("MVP live", "iOS/Android app + Django API, maps, chat, orders."),
            ("Payments ready", "Click / Payme / Uzum + subscription billing."),
            ("Auth ready", "Telegram OIDC registration (no chat access)."),
            ("Pilot ready", "Client & driver demo scenarios for corridor launch."),
        ]
    ):
        col, row = i % 2, i // 2
        add_card(s, 0.7 + col * 6.2, 3.6 + row * 1.6, 5.95, 1.4, t, b)
    add_lead(s, "Next traction milestone: first paying corridor cohort (30 clients + 50 drivers).", top=6.9, size=13)

    # 09 Business model
    s = blank_slide(prs)
    add_brand(s, 9)
    add_eyebrow(s, "06 · Business model")
    add_title(s, "Primary revenue: monthly subscription", size=28)
    add_lead(
        s,
        "Freight payment between client and driver can stay peer-to-peer. Logivo charges for marketplace access and execution.",
        top=2.45,
    )
    add_card(
        s, 0.7, 3.5, 5.9, 3.2, "Client — 99,000 UZS / month",
        "Post cargo ads, review bids, live tracking. First month −50% ≈ 49,500 UZS. 3 free trial uses per device.",
        accent=True,
    )
    add_card(
        s, 6.8, 3.5, 5.9, 3.2, "Driver — 149,000 UZS / month",
        "Find loads, bid, navigate, complete orders. First month −50% ≈ 74,500 UZS. Checkout: Click / Payme / Uzum.",
        accent=True,
    )

    # 10 Unit economics + finance
    s = blank_slide(prs)
    add_brand(s, 10)
    add_eyebrow(s, "06 · Business model · Unit economics")
    add_title(s, "Unit economics & 12-month scenario", size=26, width=6)
    add_lead(
        s,
        "Conservative working assumptions until real churn and CAC are measured in the first corridor.",
        top=2.4,
        width=6,
    )
    add_card(s, 0.7, 3.5, 5.9, 1.15, "ARPU / trial", "Client ~99k · Driver ~149k · trial→paid target 25–35%")
    add_card(s, 0.7, 4.85, 5.9, 1.7, "LTV / CAC / churn", "LTV/CAC > 3 · churn < 8–10%/mo · high SaaS-like margin")
    add_picture(s, ASSETS / "chart_mrr.png", 6.8, 2.5, 6.0, 4.4)

    # 11 Competition
    s = blank_slide(prs)
    add_brand(s, 11)
    add_eyebrow(s, "07 · Competition")
    add_title(s, "Alternatives — and why Logivo wins", size=26, width=6)
    add_lead(
        s,
        "ATI.SU wins liquidity. Telegram groups are cheap but chaotic. Logivo wins on live GPS, trust, local pay, and mobile UX.",
        top=2.4,
        width=6,
    )
    add_card(s, 0.7, 3.6, 5.9, 1.3, "ATI.SU", "Strong exchange; weaker on Uzbekistan mobile live-execution.")
    add_card(s, 0.7, 5.1, 5.9, 1.5, "Telegram / brokers", "Fast matching, but no docs, shared tracking, or dispute trail.")
    add_picture(s, ASSETS / "chart_compete.png", 6.9, 2.5, 5.9, 4.3)

    # 12 Market
    s = blank_slide(prs)
    add_brand(s, 12)
    add_eyebrow(s, "08 · Market opportunity")
    add_title(s, "Uzbekistan logistics market", size=28)
    add_lead(
        s,
        "Freight forwarding market ~$520M (2025). Domestic road-freight requests on digital exchanges are growing fast.",
        top=2.45,
    )
    for i, (v, l) in enumerate(
        [("$520M", "TAM — forwarding"), ("Road digital", "SAM — adopters"), ("Tashkent+", "SOM — corridors"), ("26k+", "Cargo vehicles")]
    ):
        add_metric(s, 0.7 + i * 3.1, 3.7, v, l, width=2.95)
    add_card(
        s, 0.7, 5.2, 12.0, 1.6, "12-month SOM",
        "Tashkent + 1–2 corridors (e.g. Tashkent–Samarkand / Fergana): 300–400 paying clients and 400+ drivers.",
    )

    # 13 Progress
    s = blank_slide(prs)
    add_brand(s, 13)
    add_eyebrow(s, "09 · Progress to date")
    add_title(s, "Milestones achieved — and what’s next", size=28)
    for i, (t, b) in enumerate(
        [
            ("Done", "Full client/driver marketplace MVP with live tracking."),
            ("Done", "Telegram OIDC auth, docs/trust gates, local payments."),
            ("Done", "Subscription plans, trials, completion-fee engine."),
            ("Next", "Corridor pilot: 30 clients + 50 drivers."),
            ("Next", "Second corridor + referral loops."),
            ("Next", "B2B accounts and optional escrow/commission."),
        ]
    ):
        col, row = i % 3, i // 3
        add_card(s, 0.7 + col * 4.1, 3.2 + row * 1.8, 3.9, 1.55, t, b, accent=(t == "Next"))

    # 14 Trust / product depth
    s = blank_slide(prs)
    add_brand(s, 14)
    add_eyebrow(s, "Product depth · Trust")
    add_title(s, "Documents, reputation, and gates", size=28)
    for i, (t, b) in enumerate(
        [
            ("Driver documents", "License, insurance, inspection — with expiry reminders."),
            ("Verification", "Verified drivers and company INN for organizations."),
            ("Trust tiers", "Bronze → platinum signals from history."),
            ("Custody & SOS", "Chain-of-custody events and emergency alerts."),
        ]
    ):
        col, row = i % 2, i // 2
        add_card(s, 0.7 + col * 6.2, 3.2 + row * 1.8, 5.95, 1.6, t, b)

    # 15 Architecture
    s = blank_slide(prs)
    add_brand(s, 15)
    add_eyebrow(s, "Product depth · Architecture")
    add_title(s, "Mobile + API platform", size=28)
    for i, (t, b) in enumerate(
        [
            ("Mobile", "React Native + TypeScript — iOS & Android"),
            ("API", "Django 5 + DRF, OpenAPI docs"),
            ("Data", "PostgreSQL, Redis, Celery"),
            ("Realtime", "Channels — live tracking feeds"),
            ("Maps", "MapLibre + OpenFreeMap tiles"),
            ("Ops", "Docker Compose + GitHub Actions"),
        ]
    ):
        col, row = i % 3, i // 3
        add_card(s, 0.7 + col * 4.1, 3.1 + row * 1.9, 3.9, 1.7, t, b)

    # 16 Security / demo
    s = blank_slide(prs)
    add_brand(s, 16)
    add_eyebrow(s, "Product depth · Security & demo")
    add_title(s, "Telegram OIDC. Client & driver demos.", size=28)
    add_lead(
        s,
        "New accounts register only through official Telegram OpenID Connect — no password prompts, no chat access.",
        top=2.45,
    )
    for i, step in enumerate(["1  Choose Client or Driver", "2  Telegram confirm", "3  JWT via ticket"]):
        add_card(s, 0.7 + i * 4.1, 3.5, 3.9, 1.15, step, "")
    add_card(s, 0.7, 5.0, 5.95, 1.7, "Client demo", "Dashboard with active tracking scenario.", accent=True)
    add_card(s, 6.85, 5.0, 5.95, 1.7, "Driver demo", "Available cargo and full trip workflow.", accent=True)

    # 17 Team — CORRECT roles:
    # Bexruz = Founder & CEO (Isomer Oil)
    # Amirbek = AI Engineer (Freelancer; Nexgen, Windex)
    # Mirzohid = Team Leader · Backend (Isomer Oil)
    s = blank_slide(prs)
    add_brand(s, 17)
    add_eyebrow(s, "10 · Team")
    add_title(s, "The right team to win logistics + tech", size=28)
    add_lead(
        s,
        "Founder, AI, and backend leadership shipping from real industry context into a national marketplace.",
        top=2.35,
    )
    members = [
        {
            "photo": TEAM / "bexruz.png",
            "name": "Imamov Bexruz",
            "role": "Founder & CEO",
            "bio": "Founder & CEO. 3+ years in the IT department at Isomer Oil MCHJ. Leads vision, partnerships, and company execution.",
        },
        {
            "photo": TEAM / "amirbek.png",
            "name": "Navruzov Amirbek",
            "role": "AI Engineer",
            "bio": "AI Engineer. 4+ years experience including Nexgen and Windex. Builds matching, automation, and data features. Freelancer.",
        },
        {
            "photo": TEAM / "mirzohid.png",
            "name": "Kenjayev Mirzohid",
            "role": "Team Leader · Backend",
            "bio": "Team Leader & Backend developer. Experience at Monday Academy, TON Academy, and Isomer Oil (current). Owns API, auth, payments, tracking.",
        },
    ]
    for i, m in enumerate(members):
        left = 0.7 + i * 4.15
        card = s.shapes.add_shape(
            MSO_SHAPE.ROUNDED_RECTANGLE, Inches(left), Inches(3.35), Inches(3.95), Inches(3.55)
        )
        card.fill.solid()
        card.fill.fore_color.rgb = SURFACE
        card.line.color.rgb = PRIMARY if i == 0 else BORDER
        add_picture(s, m["photo"], left + 1.05, 3.5, 1.85, 1.85)
        box = s.shapes.add_textbox(Inches(left + 0.18), Inches(5.45), Inches(3.6), Inches(1.3))
        tf = box.text_frame
        tf.word_wrap = True
        run = tf.paragraphs[0].add_run()
        run.text = m["name"]
        set_run(run, 13, True, TEXT)
        p2 = tf.add_paragraph()
        p2.space_before = Pt(2)
        run2 = p2.add_run()
        run2.text = m["role"]
        set_run(run2, 11, True, PRIMARY)
        p3 = tf.add_paragraph()
        p3.space_before = Pt(4)
        run3 = p3.add_run()
        run3.text = m["bio"]
        set_run(run3, 10, False, TEXT_SEC)

    # 18 Close
    s = blank_slide(prs)
    add_picture(s, ASSETS / "close_bg.jpg", 7.0, 0, 6.4, 7.5)
    left_panel = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, Inches(7.4), SLIDE_H)
    left_panel.fill.solid()
    left_panel.fill.fore_color.rgb = BG
    left_panel.line.fill.background()
    bar = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, SLIDE_W, Inches(0.06))
    bar.fill.solid()
    bar.fill.fore_color.rgb = PRIMARY
    bar.line.fill.background()
    add_brand(s, 18)
    add_eyebrow(s, "Closing")
    add_title(s, "Built for movement.\nDesigned for control.", size=34, width=6.3)
    add_lead(
        s,
        "Logivo is product + business: freight marketplace, live execution, and subscription revenue — "
        "a mobile-first platform for Uzbekistan logistics.",
        top=3.7,
        width=6,
    )
    for i, (v, l) in enumerate([("Market", "UZ focus"), ("Sub", "99k / 149k"), ("GPS", "Live"), ("Team", "Ready")]):
        add_metric(s, 0.7 + i * 1.55, 5.7, v, l, width=1.45)

    prs.save(OUT)
    prs.save(DESKTOP)
    print(OUT)
    print(DESKTOP)


if __name__ == "__main__":
    build()
