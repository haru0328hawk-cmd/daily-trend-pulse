"""
Minimal, zero-dependency ISO/IEC 18004 QR Code SVG generator (Versions 2-4, EC Level L, Byte mode).
Used to display a scannable local LAN URL QR code for smartphone access without any external API.
"""

from __future__ import annotations

# GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
_GF_EXP = [0] * 512
_GF_LOG = [0] * 256
_x = 1
for _i in range(255):
    _GF_EXP[_i] = _x
    _GF_LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D
for _i in range(255, 512):
    _GF_EXP[_i] = _GF_EXP[_i - 255]


def _gf_mul(a: int, b: int) -> int:
    if a == 0 or b == 0:
        return 0
    return _GF_EXP[_GF_LOG[a] + _GF_LOG[b]]


def _rs_generator_poly(degree: int) -> list[int]:
    poly = [1]
    for i in range(degree):
        nxt = [0] * (len(poly) + 1)
        factor = _GF_EXP[i]
        for j, coef in enumerate(poly):
            nxt[j] ^= coef
            nxt[j + 1] ^= _gf_mul(coef, factor)
        poly = nxt
    return poly


def _rs_remainder(data: list[int], ec_count: int) -> list[int]:
    gen = _rs_generator_poly(ec_count)
    rem = list(data) + [0] * ec_count
    for i in range(len(data)):
        lead = rem[i]
        if lead != 0:
            for j in range(1, len(gen)):
                rem[i + j] ^= _gf_mul(gen[j], lead)
    return rem[len(data) :]


# Version specs for EC Level L (single RS block for V2, V3, V4):
# (version, size, data_codewords, ec_codewords, alignment_centers)
_VERSION_SPECS = [
    (2, 25, 34, 10, [6, 18]),
    (3, 29, 55, 15, [6, 22]),
    (4, 33, 80, 20, [6, 26]),
]

# Format info for EC Level L (01) + Mask 0 (000): 0x77C4 = 111011111000100
_FORMAT_BITS_L_MASK0 = 0x77C4


def _encode_data_bits(payload: bytes, data_codewords: int) -> list[int]:
    bits: list[int] = []

    def push(val: int, width: int) -> None:
        for shift in range(width - 1, -1, -1):
            bits.append((val >> shift) & 1)

    # Byte mode indicator = 0100
    push(0b0100, 4)
    # Character count (8 bits for versions 1-9)
    push(len(payload), 8)
    for b in payload:
        push(b, 8)

    max_bits = data_codewords * 8
    # Terminator (up to 4 zero bits)
    term = min(4, max_bits - len(bits))
    push(0, term)
    # Byte align
    while len(bits) % 8 != 0:
        bits.append(0)

    # Convert to bytes and pad with 0xEC, 0x11
    codewords = []
    for i in range(0, len(bits), 8):
        byte_val = 0
        for b in bits[i : i + 8]:
            byte_val = (byte_val << 1) | b
        codewords.append(byte_val)

    pad_bytes = (0xEC, 0x11)
    pidx = 0
    while len(codewords) < data_codewords:
        codewords.append(pad_bytes[pidx & 1])
        pidx += 1
    return codewords


def build_qr_matrix(text: str) -> list[list[bool]]:
    payload = text.encode("utf-8")
    spec = None
    for s in _VERSION_SPECS:
        # 4-bit mode + 8-bit length = 2 bytes overhead
        if len(payload) <= s[2] - 2:
            spec = s
            break
    if spec is None:
        raise ValueError("QR payload too long (max 78 bytes)")

    version, size, data_cw, ec_cw, align_centers = spec
    data = _encode_data_bits(payload, data_cw)
    ec = _rs_remainder(data, ec_cw)
    all_cw = data + ec

    grid: list[list[int | None]] = [[None] * size for _ in range(size)]
    is_func: list[list[bool]] = [[False] * size for _ in range(size)]

    def set_func(r: int, c: int, val: int) -> None:
        if 0 <= r < size and 0 <= c < size:
            grid[r][c] = val
            is_func[r][c] = True

    # Finder patterns + separators
    def draw_finder(top: int, left: int) -> None:
        for dr in range(-1, 8):
            for dc in range(-1, 8):
                r, c = top + dr, left + dc
                if not (0 <= r < size and 0 <= c < size):
                    continue
                if 0 <= dr <= 6 and 0 <= dc <= 6:
                    dark = (
                        dr in (0, 6)
                        or dc in (0, 6)
                        or (2 <= dr <= 4 and 2 <= dc <= 4)
                    )
                    set_func(r, c, 1 if dark else 0)
                else:
                    set_func(r, c, 0)

    draw_finder(0, 0)
    draw_finder(0, size - 7)
    draw_finder(size - 7, 0)

    # Timing patterns
    for i in range(8, size - 8):
        val = 1 if i % 2 == 0 else 0
        set_func(6, i, val)
        set_func(i, 6, val)

    # Alignment patterns
    for r0 in align_centers:
        for c0 in align_centers:
            if is_func[r0][c0]:
                continue
            for dr in range(-2, 3):
                for dc in range(-2, 3):
                    dark = max(abs(dr), abs(dc)) != 1
                    set_func(r0 + dr, c0 + dc, 1 if dark else 0)

    # Reserve format info areas + dark module
    for i in range(9):
        if i != 6:
            set_func(8, i, 0)
            set_func(i, 8, 0)
    for i in range(8):
        set_func(8, size - 1 - i, 0)
    for i in range(7):
        set_func(size - 1 - i, 8, 0)
    set_func(4 * version + 9, 8, 1)  # Dark module

    # Place data bits in upward/downward 2-column zigzag
    bit_stream = []
    for cw in all_cw:
        for shift in range(7, -1, -1):
            bit_stream.append((cw >> shift) & 1)

    bit_idx = 0
    upward = True
    col = size - 1
    while col > 0:
        if col == 6:
            col -= 1
        rows = range(size - 1, -1, -1) if upward else range(size)
        for row in rows:
            for c in (col, col - 1):
                if not is_func[row][c]:
                    bit = bit_stream[bit_idx] if bit_idx < len(bit_stream) else 0
                    bit_idx += 1
                    # Apply Mask 0: (row + col) % 2 == 0
                    if (row + c) % 2 == 0:
                        bit ^= 1
                    grid[row][c] = bit
        upward = not upward
        col -= 2

    # Write format information bits (MSB=bit 14 -> LSB=bit 0)
    fmt_bits = [(_FORMAT_BITS_L_MASK0 >> i) & 1 for i in range(14, -1, -1)]
    # Copy 1: around top-left finder
    coords_tl = [
        (8, 0), (8, 1), (8, 2), (8, 3), (8, 4), (8, 5), (8, 7), (8, 8),
        (7, 8), (5, 8), (4, 8), (3, 8), (2, 8), (1, 8), (0, 8),
    ]
    for (r, c), b in zip(coords_tl, fmt_bits):
        grid[r][c] = b

    # Copy 2: bottom-left & top-right
    coords_other = [
        (size - 1, 8), (size - 2, 8), (size - 3, 8), (size - 4, 8),
        (size - 5, 8), (size - 6, 8), (size - 7, 8),
        (8, size - 8), (8, size - 7), (8, size - 6), (8, size - 5),
        (8, size - 4), (8, size - 3), (8, size - 2), (8, size - 1),
    ]
    for (r, c), b in zip(coords_other, fmt_bits):
        grid[r][c] = b

    return [[bool(cell) for cell in row] for row in grid]


def generate_qr_svg(text: str, box_size: int = 8, border: int = 3) -> str:
    matrix = build_qr_matrix(text)
    n = len(matrix)
    total = (n + border * 2) * box_size
    rects = []
    for r, row in enumerate(matrix):
        for c, dark in enumerate(row):
            if dark:
                x = (c + border) * box_size
                y = (r + border) * box_size
                rects.append(f'<rect x="{x}" y="{y}" width="{box_size}" height="{box_size}"/>')
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {total} {total}" '
        f'width="100%" height="100%" shape-rendering="crispEdges">'
        f'<rect width="100%" height="100%" fill="#ffffff"/>'
        f'<g fill="#111827">{"".join(rects)}</g>'
        f"</svg>"
    )
