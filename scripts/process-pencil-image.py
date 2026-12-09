import argparse
import json
import os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageStat

TARGET_SIZE = 400
PADDING_RATIO = 0.08


def corner_median_bg(img: Image.Image) -> tuple[int, int, int]:
    w, h = img.size
    patch = max(8, min(24, w // 12, h // 12))
    boxes = [
        (0, 0, patch, patch),
        (w - patch, 0, w, patch),
        (0, h - patch, patch, h),
        (w - patch, h - patch, w, h),
    ]
    rs, gs, bs = [], [], []
    for box in boxes:
        med = ImageStat.Stat(img.crop(box)).median
        rs.append(med[0])
        gs.append(med[1])
        bs.append(med[2])
    rs.sort()
    gs.sort()
    bs.sort()
    return (rs[1], gs[1], bs[1])


def normalize_pil_image(im: Image.Image) -> tuple[Image.Image, dict]:
    img = im.convert("RGB")
    bg_r, bg_g, bg_b = corner_median_bg(img)

    scale_r = 255.0 / max(bg_r, 220)
    scale_g = 255.0 / max(bg_g, 220)
    scale_b = 255.0 / max(bg_b, 220)

    px = list(img.getdata())
    norm_px = []
    min_x, min_y = img.width, img.height
    max_x, max_y = 0, 0
    w = img.width
    ink_count = 0

    for idx, (r, g, b) in enumerate(px):
        nr = min(255, int(r * scale_r + 0.5))
        ng = min(255, int(g * scale_g + 0.5))
        nb = min(255, int(b * scale_b + 0.5))
        if nr > 246 and ng > 246 and nb > 246:
            nr = ng = nb = 255
        elif nr < 248 or ng < 248 or nb < 248:
            ink_count += 1
            x = idx % w
            y = idx // w
            if x < min_x:
                min_x = x
            if x > max_x:
                max_x = x
            if y < min_y:
                min_y = y
            if y > max_y:
                max_y = y
        norm_px.append((nr, ng, nb))

    norm_img = Image.new("RGB", img.size, (255, 255, 255))
    norm_img.putdata(norm_px)

    if max_x > min_x and max_y > min_y:
        pad_px = max(4, int(min(img.width, img.height) * 0.015))
        crop_box = (
            max(0, min_x - pad_px),
            max(0, min_y - pad_px),
            min(img.width, max_x + pad_px + 1),
            min(img.height, max_y + pad_px + 1),
        )
        cropped = norm_img.crop(crop_box)
    else:
        cropped = norm_img

    canvas = Image.new("RGB", (TARGET_SIZE, TARGET_SIZE), (255, 255, 255))
    usable = int(TARGET_SIZE * (1 - 2 * PADDING_RATIO))
    cw, ch = cropped.size
    ratio = min(usable / max(cw, 1), usable / max(ch, 1))
    nw = max(1, int(cw * ratio))
    nh = max(1, int(ch * ratio))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    ox = (TARGET_SIZE - nw) // 2
    oy = (TARGET_SIZE - nh) // 2
    canvas.paste(resized, (ox, oy))

    total_px = max(1, len(px))
    non_white_pct = round(100.0 * ink_count / total_px, 2)
    return canvas, {"non_white_pct": non_white_pct}


def save_normalized_webp(im: Image.Image, dst_path: str) -> dict:
    canvas, stats = normalize_pil_image(im)
    os.makedirs(os.path.dirname(os.path.abspath(dst_path)), exist_ok=True)
    canvas.save(dst_path, "WEBP", quality=84, method=6)
    kb = round(os.path.getsize(dst_path) / 1024, 1)
    stats["kb"] = kb
    return stats


def normalize_to_webp(src_path: str, dst_path: str) -> dict:
    return save_normalized_webp(Image.open(src_path), dst_path)


def slice_grid(cols: int, rows: int, src_path: str, ids_csv: str, out_dir: str) -> None:
    ids = [s.strip() for s in ids_csv.split(",") if s.strip()]
    if len(ids) > cols * rows:
        raise ValueError(f"Got {len(ids)} ids for {cols}x{rows} grid")

    img = Image.open(src_path).convert("RGB")
    cell_w = img.width // cols
    cell_h = img.height // rows
    inset = max(4, int(min(cell_w, cell_h) * 0.02))

    for idx, item_id in enumerate(ids):
        r = idx // cols
        c = idx % cols
        x0 = c * cell_w + inset
        y0 = r * cell_h + inset
        x1 = (c + 1) * cell_w - inset
        y1 = (r + 1) * cell_h - inset
        cell = img.crop((x0, y0, x1, y1))

        dst = str(Path(out_dir) / f"{item_id}.webp")
        stats = save_normalized_webp(cell, dst)
        ink = stats["non_white_pct"]
        kb = stats["kb"]
        if ink < 1.5:
            print(f"SLICE_WARN {item_id} ({kb} KB, ink={ink}%) - near-blank cell!")
        else:
            print(f"SLICE_OK {item_id} ({kb} KB, ink={ink}%)")


def load_slug_map() -> dict[str, str]:
    manifest_path = Path(__file__).with_name("pencil-prompts.json")
    if not manifest_path.exists():
        return {}
    try:
        items = json.loads(manifest_path.read_text(encoding="utf-8"))
        return {it["id"]: it["slug"] for it in items if it.get("id") and it.get("slug")}
    except Exception:
        return {}


def make_contact_sheet(start: int, end: int, out_path: str, src_dir: str) -> None:
    cols = 6
    tile = 200
    label_h = 26
    pad = 8
    slug_map = load_slug_map()
    ids = [f"item_{i:03d}" for i in range(start, end + 1)]
    rows = (len(ids) + cols - 1) // cols
    sheet = Image.new(
        "RGB",
        (cols * (tile + pad) + pad, rows * (tile + label_h + pad) + pad),
        (246, 243, 236),
    )
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.load_default()

    for idx, item_id in enumerate(ids):
        r = idx // cols
        c = idx % cols
        x = pad + c * (tile + pad)
        y = pad + r * (tile + label_h + pad)
        slug = slug_map.get(item_id, item_id)
        p = Path(src_dir) / f"{slug}.webp"
        if not p.exists():
            p = Path(src_dir) / f"{item_id}.webp"
        if p.exists():
            im = Image.open(p).convert("RGB").resize((tile, tile), Image.Resampling.LANCZOS)
            sheet.paste(im, (x, y))
            draw.rectangle([x, y, x + tile - 1, y + tile - 1], outline=(220, 215, 205))
        else:
            draw.rectangle([x, y, x + tile - 1, y + tile - 1], fill=(255, 230, 230), outline=(200, 80, 80))
        draw.text((x + 6, y + tile + 4), slug, fill=(40, 40, 40), font=font)

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    sheet.save(out_path, "JPEG", quality=88)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--contact-sheet", nargs=3, metavar=("START", "END", "OUT"))
    parser.add_argument("--slice-grid", nargs=4, metavar=("COLS", "ROWS", "SRC", "IDS_CSV"))
    parser.add_argument("--dir", "--out-dir", dest="out_dir", default="public/products/pencil")
    parser.add_argument("src", nargs="?")
    parser.add_argument("dst", nargs="?")
    args = parser.parse_args()

    if args.contact_sheet:
        s, e, out = args.contact_sheet
        make_contact_sheet(int(s), int(e), out, args.out_dir)
        print(f"CONTACT_SHEET_OK={out}")
        return

    if args.slice_grid:
        cols, rows, src, ids_csv = args.slice_grid
        slice_grid(int(cols), int(rows), src, ids_csv, args.out_dir)
        return

    if not args.src or not args.dst:
        parser.error("Provide <src> <dst>, --slice-grid, or --contact-sheet")

    stats = normalize_to_webp(args.src, args.dst)
    print(f"WEBP_OK={args.dst} ({stats['kb']} KB, ink={stats['non_white_pct']}%)")


if __name__ == "__main__":
    main()
