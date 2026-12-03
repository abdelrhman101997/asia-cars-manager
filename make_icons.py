"""Reproducible icon generator (pure Python, no dependencies): python3 tools/make_icons.py"""
import zlib, struct, os
NAVY, RED, WHITE = (20, 38, 61), (185, 28, 44), (255, 255, 255)
def png(n, path):
    rows = []
    for y in range(n):
        row = bytearray([0])
        for x in range(n):
            u, v = x / n, y / n
            c = NAVY
            if 0.18 < u < 0.82 and 0.56 < v < 0.64: c = RED
            if 0.26 < u < 0.74 and 0.36 < v < 0.52 or 0.18 < u < 0.82 and 0.46 < v < 0.56: c = WHITE
            if ((u - .3) ** 2 + (v - .68) ** 2 < .006) or ((u - .7) ** 2 + (v - .68) ** 2 < .006): c = RED
            row += bytes(c)
        rows.append(bytes(row))
    raw = zlib.compress(b''.join(rows), 9)
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', n, n, 8, 2, 0, 0, 0)) + ch(b'IDAT', raw) + ch(b'IEND', b''))
d = os.path.join(os.path.dirname(__file__), '..', 'icons'); os.makedirs(d, exist_ok=True)
png(192, os.path.join(d, 'icon-192.png')); png(512, os.path.join(d, 'icon-512.png'))
