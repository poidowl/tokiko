//! Zero-dependency RFC 1952 (gzip) + RFC 1951 (DEFLATE) streaming decoder.

use std::io;

const TABLE_BITS: u32 = 10;
const TABLE_SIZE: usize = 1 << TABLE_BITS;
const TABLE_MASK: u32 = (TABLE_SIZE as u32) - 1;
const MAX_BITS: usize = 15;

const CL_ORDER: [usize; 19] = [
    16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
];

const LEN_BASE: [u16; 29] = [
    3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115,
    131, 163, 195, 227, 258,
];
const LEN_EXTRA: [u8; 29] = [
    0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
];

const DIST_BASE: [u16; 30] = [
    1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537,
    2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DIST_EXTRA: [u8; 30] = [
    0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13,
    13,
];

struct BitReader<'a> {
    data: &'a [u8],
    pos: usize,
    bitbuf: u64,
    nbits: u32,
}

impl<'a> BitReader<'a> {
    #[inline]
    fn new(data: &'a [u8], pos: usize) -> Self {
        Self {
            data,
            pos,
            bitbuf: 0,
            nbits: 0,
        }
    }

    #[inline(always)]
    fn refill(&mut self) {
        if self.nbits <= 32 && self.pos + 4 <= self.data.len() {
            let chunk = u32::from_le_bytes([
                self.data[self.pos],
                self.data[self.pos + 1],
                self.data[self.pos + 2],
                self.data[self.pos + 3],
            ]) as u64;
            self.bitbuf |= chunk << self.nbits;
            self.nbits += 32;
            self.pos += 4;
        } else {
            while self.nbits <= 56 && self.pos < self.data.len() {
                self.bitbuf |= (self.data[self.pos] as u64) << self.nbits;
                self.nbits += 8;
                self.pos += 1;
            }
        }
    }

    #[inline(always)]
    fn read_bits(&mut self, n: u32) -> io::Result<u32> {
        if n == 0 {
            return Ok(0);
        }
        if self.nbits < n {
            self.refill();
            if self.nbits < n {
                return Err(io::Error::new(
                    io::ErrorKind::UnexpectedEof,
                    "unexpected EOF in deflate stream",
                ));
            }
        }
        let val = (self.bitbuf & ((1u64 << n) - 1)) as u32;
        self.bitbuf >>= n;
        self.nbits -= n;
        Ok(val)
    }

    #[inline]
    fn align_byte(&mut self) {
        let drop = self.nbits & 7;
        self.bitbuf >>= drop;
        self.nbits -= drop;
    }

    fn read_u16_aligned(&mut self) -> io::Result<u16> {
        let b0 = self.read_bits(8)? as u16;
        let b1 = self.read_bits(8)? as u16;
        Ok(b0 | (b1 << 8))
    }

    fn byte_pos_after_align(&mut self) -> usize {
        self.align_byte();
        let buffered_bytes = (self.nbits / 8) as usize;
        self.bitbuf = 0;
        self.nbits = 0;
        self.pos - buffered_bytes
    }
}

/// Fast table-driven canonical Huffman decoder.
/// Table entry packs `(symbol << 5) | bit_len` for codes with `len <= TABLE_BITS`.
struct HuffTable {
    fast: [u16; TABLE_SIZE],
    counts: [u16; MAX_BITS + 1],
    symbols: Vec<u16>,
    first_code: [u32; MAX_BITS + 2],
    first_sym: [usize; MAX_BITS + 2],
}

impl HuffTable {
    fn build(lengths: &[u8]) -> io::Result<Self> {
        let mut counts = [0u16; MAX_BITS + 1];
        for &len in lengths {
            if (len as usize) > MAX_BITS {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "invalid huffman code length",
                ));
            }
            if len > 0 {
                counts[len as usize] += 1;
            }
        }

        let mut next_code = [0u32; MAX_BITS + 1];
        let mut first_code = [0u32; MAX_BITS + 2];
        let mut first_sym = [0usize; MAX_BITS + 2];
        let mut code = 0u32;
        let mut sym_idx = 0usize;
        for bits in 1..=MAX_BITS {
            code = (code + counts[bits - 1] as u32) << 1;
            next_code[bits] = code;
            first_code[bits] = code;
            first_sym[bits] = sym_idx;
            sym_idx += counts[bits] as usize;
        }
        first_sym[MAX_BITS + 1] = sym_idx;

        let mut symbols = vec![0u16; sym_idx];
        let mut offsets = first_sym;
        let mut fast = [0u16; TABLE_SIZE];

        for (sym, &len) in lengths.iter().enumerate() {
            if len == 0 {
                continue;
            }
            let l = len as usize;
            let c = next_code[l];
            next_code[l] += 1;
            symbols[offsets[l]] = sym as u16;
            offsets[l] += 1;

            if len <= TABLE_BITS as u8 {
                let rev = reverse_bits(c, len as u32) as usize;
                let step = 1usize << len;
                let entry = ((sym as u16) << 5) | (len as u16);
                let mut idx = rev;
                while idx < TABLE_SIZE {
                    fast[idx] = entry;
                    idx += step;
                }
            }
        }

        Ok(Self {
            fast,
            counts,
            symbols,
            first_code,
            first_sym,
        })
    }

    #[inline(always)]
    fn decode(&self, br: &mut BitReader<'_>) -> io::Result<u16> {
        if br.nbits < MAX_BITS as u32 {
            br.refill();
        }
        let peek = (br.bitbuf as u32) & TABLE_MASK;
        let entry = self.fast[peek as usize];
        if entry != 0 {
            let len = (entry & 0x1f) as u32;
            if br.nbits < len {
                return Err(io::Error::new(
                    io::ErrorKind::UnexpectedEof,
                    "unexpected EOF decoding huffman symbol",
                ));
            }
            br.bitbuf >>= len;
            br.nbits -= len;
            return Ok(entry >> 5);
        }

        // Slow path for codes longer than TABLE_BITS (11..15 bits)
        let mut code = 0u32;
        for len in 1..=MAX_BITS {
            let bit = br.read_bits(1)?;
            code = (code << 1) | bit;
            let cnt = self.counts[len] as u32;
            if cnt > 0 && code >= self.first_code[len] {
                let diff = code - self.first_code[len];
                if diff < cnt {
                    return Ok(self.symbols[self.first_sym[len] + diff as usize]);
                }
            }
        }
        Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "invalid huffman code in deflate stream",
        ))
    }
}

#[inline(always)]
fn reverse_bits(mut v: u32, bits: u32) -> u32 {
    v = v.reverse_bits();
    v >> (32 - bits)
}

fn fixed_tables() -> (HuffTable, HuffTable) {
    let mut ll = [0u8; 288];
    for i in 0..=143 {
        ll[i] = 8;
    }
    for i in 144..=255 {
        ll[i] = 9;
    }
    for i in 256..=279 {
        ll[i] = 7;
    }
    for i in 280..=287 {
        ll[i] = 8;
    }
    let dist = [5u8; 32];
    (
        HuffTable::build(&ll).unwrap(),
        HuffTable::build(&dist).unwrap(),
    )
}

fn decode_dynamic_tables(br: &mut BitReader<'_>) -> io::Result<(HuffTable, HuffTable)> {
    let hlit = (br.read_bits(5)? + 257) as usize;
    let hdist = (br.read_bits(5)? + 1) as usize;
    let hclen = (br.read_bits(4)? + 4) as usize;

    let mut cl_lens = [0u8; 19];
    for i in 0..hclen {
        cl_lens[CL_ORDER[i]] = br.read_bits(3)? as u8;
    }
    let cl_table = HuffTable::build(&cl_lens)?;

    let total = hlit + hdist;
    let mut lens = vec![0u8; total];
    let mut i = 0usize;
    while i < total {
        let sym = cl_table.decode(br)?;
        match sym {
            0..=15 => {
                lens[i] = sym as u8;
                i += 1;
            }
            16 => {
                if i == 0 {
                    return Err(io::Error::new(
                        io::ErrorKind::InvalidData,
                        "invalid repeat code 16 at start",
                    ));
                }
                let rep = (br.read_bits(2)? + 3) as usize;
                let prev = lens[i - 1];
                if i + rep > total {
                    return Err(io::Error::new(
                        io::ErrorKind::InvalidData,
                        "code length repeat overflow",
                    ));
                }
                for _ in 0..rep {
                    lens[i] = prev;
                    i += 1;
                }
            }
            17 => {
                let rep = (br.read_bits(3)? + 3) as usize;
                if i + rep > total {
                    return Err(io::Error::new(
                        io::ErrorKind::InvalidData,
                        "zero repeat overflow",
                    ));
                }
                i += rep;
            }
            18 => {
                let rep = (br.read_bits(7)? + 11) as usize;
                if i + rep > total {
                    return Err(io::Error::new(
                        io::ErrorKind::InvalidData,
                        "long zero repeat overflow",
                    ));
                }
                i += rep;
            }
            _ => {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "invalid code-length symbol",
                ));
            }
        }
    }

    let ll_table = HuffTable::build(&lens[..hlit])?;
    let dist_table = HuffTable::build(&lens[hlit..])?;
    Ok((ll_table, dist_table))
}

fn inflate_block(
    br: &mut BitReader<'_>,
    ll_table: &HuffTable,
    dist_table: &HuffTable,
    out: &mut Vec<u8>,
) -> io::Result<()> {
    loop {
        let sym = ll_table.decode(br)?;
        if sym < 256 {
            out.push(sym as u8);
        } else if sym == 256 {
            break;
        } else {
            let li = (sym - 257) as usize;
            if li >= LEN_BASE.len() {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "invalid length symbol",
                ));
            }
            let len = (LEN_BASE[li] as usize) + (br.read_bits(LEN_EXTRA[li] as u32)? as usize);
            let di = dist_table.decode(br)? as usize;
            if di >= DIST_BASE.len() {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "invalid distance symbol",
                ));
            }
            let dist = (DIST_BASE[di] as usize) + (br.read_bits(DIST_EXTRA[di] as u32)? as usize);
            if dist == 0 || dist > out.len() {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "deflate distance out of range",
                ));
            }
            let start = out.len() - dist;
            if dist >= len {
                out.extend_from_within(start..start + len);
            } else {
                out.reserve(len);
                for k in 0..len {
                    let b = out[start + (k % dist)];
                    out.push(b);
                }
            }
        }
    }
    Ok(())
}

/// Decompress a `.gz` (RFC 1952) byte buffer into raw bytes.
pub fn decompress_gzip(input: &[u8]) -> io::Result<Vec<u8>> {
    if input.len() < 18 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "gzip buffer too short",
        ));
    }

    // Hint output capacity from final ISIZE trailer when single-member
    let isize_hint = u32::from_le_bytes([
        input[input.len() - 4],
        input[input.len() - 3],
        input[input.len() - 2],
        input[input.len() - 1],
    ]) as usize;
    let mut out = Vec::with_capacity(isize_hint.min(256 * 1024 * 1024));
    let mut pos = 0usize;

    while pos < input.len() {
        if pos + 10 > input.len() || input[pos] != 0x1f || input[pos + 1] != 0x8b {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "invalid gzip magic header",
            ));
        }
        if input[pos + 2] != 8 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "unsupported gzip compression method",
            ));
        }
        let flg = input[pos + 3];
        pos += 10;

        if flg & 0x04 != 0 {
            if pos + 2 > input.len() {
                return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "truncated FEXTRA"));
            }
            let xlen = u16::from_le_bytes([input[pos], input[pos + 1]]) as usize;
            pos += 2 + xlen;
        }
        if flg & 0x08 != 0 {
            while pos < input.len() && input[pos] != 0 {
                pos += 1;
            }
            pos += 1;
        }
        if flg & 0x10 != 0 {
            while pos < input.len() && input[pos] != 0 {
                pos += 1;
            }
            pos += 1;
        }
        if flg & 0x02 != 0 {
            pos += 2;
        }
        if pos > input.len() {
            return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "truncated gzip header"));
        }

        let mut br = BitReader::new(input, pos);
        let mut fixed_cache: Option<(HuffTable, HuffTable)> = None;

        loop {
            let bfinal = br.read_bits(1)?;
            let btype = br.read_bits(2)?;
            match btype {
                0 => {
                    br.align_byte();
                    let len = br.read_u16_aligned()? as usize;
                    let nlen = br.read_u16_aligned()?;
                    if (len as u16) != !nlen {
                        return Err(io::Error::new(
                            io::ErrorKind::InvalidData,
                            "invalid stored block length",
                        ));
                    }
                    let raw_pos = br.byte_pos_after_align();
                    if raw_pos + len > input.len() {
                        return Err(io::Error::new(
                            io::ErrorKind::UnexpectedEof,
                            "truncated stored block",
                        ));
                    }
                    out.extend_from_slice(&input[raw_pos..raw_pos + len]);
                    br = BitReader::new(input, raw_pos + len);
                }
                1 => {
                    let (ll, dist) = fixed_cache.get_or_insert_with(fixed_tables);
                    inflate_block(&mut br, ll, dist, &mut out)?;
                }
                2 => {
                    let (ll, dist) = decode_dynamic_tables(&mut br)?;
                    inflate_block(&mut br, &ll, &dist, &mut out)?;
                }
                _ => {
                    return Err(io::Error::new(
                        io::ErrorKind::InvalidData,
                        "invalid deflate block type 3",
                    ));
                }
            }
            if bfinal != 0 {
                break;
            }
        }

        pos = br.byte_pos_after_align();
        if pos + 8 > input.len() {
            return Err(io::Error::new(
                io::ErrorKind::UnexpectedEof,
                "truncated gzip trailer",
            ));
        }
        pos += 8; // skip CRC32 (4B) + ISIZE (4B)
    }

    Ok(out)
}
