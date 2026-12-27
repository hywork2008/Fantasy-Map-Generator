"""PNG writer and mip chains for alpha-cut foliage atlases (numpy only, so straight alpha never meets an image library)."""

import struct
import zlib

import numpy as np


def write_png(path, pixels):
    pixels = np.asarray(pixels, np.uint8)
    height, width, channels = pixels.shape
    raw = np.zeros((height, 1 + width * channels), np.uint8)
    raw[:, 1:] = pixels.reshape(height, width * channels)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    header = struct.pack(">IIBBBBB", width, height, 8, {3: 2, 4: 6}[channels], 0, 0, 0)
    with open(path, "wb") as file:
        file.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header))
        file.write(chunk(b"IDAT", zlib.compress(raw.tobytes(), 6)) + chunk(b"IEND", b""))


def to_linear(srgb):
    srgb = np.asarray(srgb, np.float32)
    return np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)


def to_srgb(linear):
    linear = np.clip(linear, 0, 1)
    return np.where(linear <= 0.0031308, linear * 12.92, 1.055 * linear ** (1 / 2.4) - 0.055)


def half(a):
    return (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4


def dilate(rgb, alpha, steps=64):
    """Spread the colour of covered texels outwards, so filtering never picks up black."""
    rgb, known = rgb.copy(), alpha > 0.02
    for _ in range(steps):
        if known.all():
            break
        total, weight = np.zeros_like(rgb), np.zeros(alpha.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            neighbour = np.roll(known, (dy, dx), (0, 1))
            total += np.roll(rgb, (dy, dx), (0, 1)) * neighbour[..., None]
            weight += neighbour
        new = (~known) & (weight > 0)
        rgb[new] = total[new] / weight[new][:, None]
        known |= new
    if known.any():
        rgb[~known] = rgb[known].mean(0)
    return rgb


def preserve_coverage(alpha, target, cut=0.5):
    """Scale a cell's alpha so the share of texels passing the alpha test stays at the base level's."""
    if target <= 0 or alpha.max() <= 0:
        return alpha
    lo, hi = 0.25, 16.0
    for _ in range(24):
        mid = (lo + hi) / 2
        if (np.clip(alpha * mid, 0, 1) > cut).mean() < target:
            lo = mid
        else:
            hi = mid
    return np.clip(alpha * hi, 0, 1)


def mip_chain(rgb, alpha, cells, levels, growth=1.0):
    """rgb linear, alpha 0..1, cells = [(y0, y1, x0, x1)] at the base level. Returns (rgb, alpha) per level.

    `growth` widens what is drawn from level to level: twigs thinner than a texel would break into dots otherwise."""
    base = [(alpha[y0:y1, x0:x1] > 0.5).mean() for y0, y1, x0, x1 in cells]
    out, premultiplied, a = [], rgb * alpha[..., None], alpha
    for k in range(levels):
        if k:
            premultiplied, a = half(premultiplied), half(a)
        colour = np.where(a[..., None] > 1e-4, premultiplied / np.maximum(a[..., None], 1e-4), 0)
        shown = a.copy()
        filled = np.zeros_like(colour)
        for (y0, y1, x0, x1), cover in zip(cells, base):
            cell = (slice(y0 >> k, y1 >> k), slice(x0 >> k, x1 >> k))
            filled[cell] = dilate(colour[cell], a[cell])
            if k and cover < 0.999:
                shown[cell] = preserve_coverage(a[cell], max(cover, min(0.4, cover * growth**k)))
        out.append((filled, shown))
    return out


def write_atlas(folder, name, linear, alpha, cells, growth=1.0, levels=8):
    """One PNG per mip level: <name>-mip<k>.png, sRGB with straight alpha."""
    for k, (rgb, a) in enumerate(mip_chain(linear, alpha, cells, levels, growth)):
        rgba = np.dstack([to_srgb(rgb) * 255 + 0.5, a * 255 + 0.5]).clip(0, 255)
        write_png(f"{folder}/{name}-mip{k}.png", rgba)
