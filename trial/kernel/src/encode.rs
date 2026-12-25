//! Reads the text of a document in chunks and writes its image, as trial/encode.mjs does.

use crate::column::pair;
use crate::image::*;
use core::arch::wasm32::*;

const MAX_DEPTH: usize = 2000;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Refused {
    NotJson = 1,
    TooDeep,
    RootNotObject,
    NotArray,
    ElementNotObject,
}

fn hash(bytes: &[u8], seed: u32) -> u32 {
    const MIX: u64 = 0x9fb2_1c65_1e98_df25;
    let mut hash = 0x9e37_79b9_7f4a_7c15 ^ (bytes.len() as u64) << 32 ^ seed as u64;
    let mut words = bytes.chunks_exact(8);
    for word in &mut words {
        hash = (hash ^ u64::from_le_bytes(word.try_into().unwrap())).wrapping_mul(MIX);
        hash ^= hash >> 32;
    }
    let rest = words.remainder().iter().fold(0, |sum, &byte| sum << 8 | byte as u64);
    hash = (hash ^ rest).wrapping_mul(MIX);
    (hash ^ hash >> 29) as u32
}

/// Distinct pairs of a string and a word beside it. The codes count up from 0.
struct Interned {
    strings: Strings,
    beside: Vec<u32>,
    hashes: Vec<u32>,
    table: Vec<u32>,
}

impl Interned {
    fn new() -> Interned {
        Interned { strings: Strings::new(), beside: Vec::new(), hashes: Vec::new(), table: vec![0; 1024] }
    }
    fn code(&mut self, text: &[u8], beside: u32) -> u32 {
        let hash = hash(text, beside);
        let mask = self.table.len() - 1;
        let mut at = hash as usize & mask;
        while self.table[at] != 0 {
            let code = self.table[at] as usize - 1;
            if self.hashes[code] == hash && self.beside[code] == beside && self.strings.get(code) == text {
                return code as u32;
            }
            at = at + 1 & mask;
        }
        self.strings.push(&[text]);
        self.beside.push(beside);
        self.hashes.push(hash);
        self.table[at] = self.hashes.len() as u32;
        if self.hashes.len() * 2 > self.table.len() {
            let mask = self.table.len() * 2 - 1;
            let mut table = vec![0; mask + 1];
            for (code, &hash) in self.hashes.iter().enumerate() {
                let mut at = hash as usize & mask;
                while table[at] != 0 {
                    at = at + 1 & mask;
                }
                table[at] = code as u32 + 1;
            }
            self.table = table;
        }
        self.hashes.len() as u32 - 1
    }
}

fn as_bytes(words: &[u32]) -> &[u8] {
    // SAFETY: every byte of a u32 is a valid u8.
    unsafe { core::slice::from_raw_parts(words.as_ptr().cast(), words.len() * 4) }
}

struct Group {
    kind: u32,
    pattern: Vec<u32>,
    /// The strings and literals of each element, one element after the other.
    leaves: Vec<u32>,
    elements: Vec<u32>,
}

/// Where the search for the end of a value stands.
#[derive(Default, Clone, Copy)]
struct Scan {
    at: usize,
    depth: usize,
    in_string: bool,
}

#[derive(PartialEq, Clone, Copy)]
enum Place {
    Start,
    Key,
    Elements,
    End,
}

pub struct Encoder {
    id_keys: Vec<Vec<u8>>,
    texts: Interned,
    prefixes: Interned,
    ids: Interned,
    keys: Interned,
    is_id_key: Vec<bool>,
    shapes: Interned,
    /// Shape -> the result of order_of, when it changes the shape.
    odd_shapes: Vec<Option<Vec<u32>>>,
    kinds: Interned,
    kinds_json: Vec<u8>,
    group_codes: Interned,
    groups: Vec<Group>,
    group_of: Vec<u32>,
    own_of: Vec<u32>,
    last_prefix: u32,
    pending: Vec<u8>,
    scan: Scan,
    place: Place,
    seen_graph: bool,
    root: Vec<u8>,
    pub replaced: bool,
    cells: Vec<u32>,
    unescaped: Vec<u8>,
}

struct Input<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl Input<'_> {
    fn space(&mut self) {
        while matches!(self.bytes.get(self.at), Some(b' ' | b'\n' | b'\r' | b'\t')) {
            self.at += 1;
        }
    }
    fn take(&mut self, byte: u8) -> bool {
        let there = self.bytes.get(self.at) == Some(&byte);
        self.at += there as usize;
        there
    }
    /// The next string, without its quotes, decoded into `unescaped`.
    fn string<'b>(&mut self, unescaped: &'b mut Vec<u8>) -> Result<&'b [u8], Refused>
    where
        Self: 'b,
    {
        if !self.take(b'"') {
            return Err(Refused::NotJson);
        }
        let from = self.at;
        let mut copied = from;
        unescaped.clear();
        loop {
            self.at = plain_end(self.bytes, self.at);
            match self.bytes.get(self.at) {
                Some(b'"') => break,
                Some(b'\\') => {}
                _ => return Err(Refused::NotJson),
            }
            unescaped.extend_from_slice(&self.bytes[copied..self.at]);
            let escape = *self.bytes.get(self.at + 1).ok_or(Refused::NotJson)?;
            self.at += 2;
            match escape {
                b'"' | b'\\' | b'/' => unescaped.push(escape),
                b'b' => unescaped.push(8),
                b'f' => unescaped.push(12),
                b'n' => unescaped.push(10),
                b'r' => unescaped.push(13),
                b't' => unescaped.push(9),
                b'u' => {
                    let mut code = self.unit()?;
                    if (0xd800..0xdc00).contains(&code) && self.bytes[self.at..].starts_with(b"\\u") {
                        let before = self.at;
                        self.at += 2;
                        let low = self.unit()?;
                        if (0xdc00..0xe000).contains(&low) {
                            code = 0x10000 + (code - 0xd800 << 10) + (low - 0xdc00);
                        } else {
                            self.at = before;
                        }
                    }
                    push_code(unescaped, code);
                }
                _ => return Err(Refused::NotJson),
            }
            copied = self.at;
        }
        unescaped.extend_from_slice(&self.bytes[copied..self.at]);
        self.at += 1;
        Ok(unescaped)
    }
    fn unit(&mut self) -> Result<u32, Refused> {
        let digits = self.bytes.get(self.at..self.at + 4).ok_or(Refused::NotJson)?;
        self.at += 4;
        digits.iter().try_fold(0, |sum, &digit| Some(sum << 4 | (digit as char).to_digit(16)?)).ok_or(Refused::NotJson)
    }
    fn digits(&mut self) -> Result<(), Refused> {
        let from = self.at;
        while matches!(self.bytes.get(self.at), Some(b'0'..=b'9')) {
            self.at += 1;
        }
        if self.at > from { Ok(()) } else { Err(Refused::NotJson) }
    }
}

/// The first quote, backslash or control character.
#[inline(always)]
fn plain_end(bytes: &[u8], mut at: usize) -> usize {
    while at + 16 <= bytes.len() {
        // SAFETY: the load ends at or before the end of bytes.
        let block = unsafe { v128_load(bytes.as_ptr().add(at).cast()) };
        let quotes = v128_or(i8x16_eq(block, i8x16_splat(b'"' as i8)), i8x16_eq(block, i8x16_splat(b'\\' as i8)));
        let mask = i8x16_bitmask(v128_or(quotes, u8x16_lt(block, u8x16_splat(32))));
        if mask != 0 {
            return at + mask.trailing_zeros() as usize;
        }
        at += 16;
    }
    while at < bytes.len() && bytes[at] >= 32 && bytes[at] != b'"' && bytes[at] != b'\\' {
        at += 1;
    }
    at
}

/// UTF-8, and 3 bytes for a lone surrogate.
fn push_code(out: &mut Vec<u8>, code: u32) {
    match char::from_u32(code) {
        Some(char) => out.extend_from_slice(char.encode_utf8(&mut [0; 4]).as_bytes()),
        None => out.extend([0xe0 | (code >> 12) as u8, 0x80 | (code >> 6 & 63) as u8, 0x80 | (code & 63) as u8]),
    }
}

/// A finite number as String(number) of JavaScript writes it.
fn write_number(out: &mut Vec<u8>, number: f64) {
    if number == 0.0 {
        return out.push(b'0');
    }
    let text = format!("{:e}", number.abs());
    let (mantissa, exponent) = text.split_once('e').unwrap();
    let digits: Vec<u8> = mantissa.bytes().filter(|&byte| byte != b'.').collect();
    let point = exponent.parse::<i32>().unwrap() + 1;
    let count = digits.len() as i32;
    if number < 0.0 {
        out.push(b'-');
    }
    if (1..=21).contains(&point) {
        let whole = point.min(count) as usize;
        out.extend_from_slice(&digits[..whole]);
        out.resize(out.len() + (point as usize - whole), b'0');
        if whole < digits.len() {
            out.push(b'.');
            out.extend_from_slice(&digits[whole..]);
        }
    } else if (-5..=0).contains(&point) {
        out.extend_from_slice(b"0.");
        out.resize(out.len() - point as usize, b'0');
        out.extend_from_slice(&digits);
    } else {
        out.push(digits[0]);
        if count > 1 {
            out.push(b'.');
            out.extend_from_slice(&digits[1..]);
        }
        out.push(b'e');
        out.push(if point > 0 { b'+' } else { b'-' });
        out.extend_from_slice((point - 1).abs().to_string().as_bytes());
    }
}

fn array_index(key: &[u8]) -> Option<u32> {
    if key.is_empty() || key.len() > 10 || key.len() > 1 && key[0] == b'0' || !key.iter().all(u8::is_ascii_digit) {
        return None;
    }
    core::str::from_utf8(key).ok()?.parse().ok().filter(|&index| index != u32::MAX)
}

impl Encoder {
    /// `id_keys`: the names whose strings are ids, one in each line.
    pub fn new(id_keys: &[u8]) -> Encoder {
        let mut prefixes = Interned::new();
        prefixes.code(b"", 0);
        Encoder {
            id_keys: id_keys.split(|&byte| byte == b'\n').map(<[u8]>::to_vec).collect(),
            texts: Interned::new(),
            prefixes,
            ids: Interned::new(),
            keys: Interned::new(),
            is_id_key: Vec::new(),
            shapes: Interned::new(),
            odd_shapes: Vec::new(),
            kinds: Interned::new(),
            kinds_json: Vec::new(),
            group_codes: Interned::new(),
            groups: Vec::new(),
            group_of: Vec::new(),
            own_of: Vec::new(),
            last_prefix: 0,
            pending: Vec::new(),
            scan: Scan::default(),
            place: Place::Start,
            seen_graph: false,
            root: Vec::new(),
            replaced: false,
            cells: Vec::new(),
            unescaped: Vec::new(),
        }
    }

    /// Reads all values that are whole after this chunk.
    pub fn chunk(&mut self, chunk: &[u8]) -> Result<(), Refused> {
        self.pending.extend_from_slice(chunk);
        let bytes = core::mem::take(&mut self.pending);
        let done = self.read(&bytes)?;
        self.scan.at -= done;
        self.pending = bytes;
        self.pending.drain(..done);
        Ok(())
    }

    /// Gives the number of bytes that are done with.
    fn read(&mut self, bytes: &[u8]) -> Result<usize, Refused> {
        let mut done = 0;
        loop {
            let mut input = Input { bytes, at: done };
            if self.place == Place::Start {
                if bytes.len() < 3 {
                    return Ok(done);
                }
                input.at += if bytes.starts_with(b"\xef\xbb\xbf") { 3 } else { 0 };
            }
            input.space();
            let Some(&byte) = bytes.get(input.at) else { return Ok(done) };
            match (self.place, byte) {
                (Place::Start, b'{') => {
                    self.root.push(b'{');
                    self.place = Place::Key;
                    input.at += 1;
                }
                (Place::Start, _) => return Err(Refused::RootNotObject),
                (Place::Key, b',') => input.at += 1,
                (Place::Key, b'}') => {
                    self.root.push(b'}');
                    self.place = Place::End;
                    input.at += 1;
                }
                (Place::Key, b'"') => {
                    let key = input.at;
                    // Waits for the first byte of the value: the graph must be an array.
                    let Some(end) = string_end(bytes, key) else { return Ok(done) };
                    input.at = end;
                    input.space();
                    if input.at == bytes.len() {
                        return Ok(done);
                    }
                    if !input.take(b':') {
                        return Err(Refused::NotJson);
                    }
                    input.space();
                    let Some(&first) = bytes.get(input.at) else { return Ok(done) };
                    let graph = &bytes[key..end] == b"\"@graph\"" && !self.seen_graph;
                    let end = if graph {
                        if first != b'[' {
                            return Err(Refused::NotArray);
                        }
                        input.at + 1
                    } else {
                        match self.value_end(bytes, input.at)? {
                            Some(end) => end,
                            None => return Ok(done),
                        }
                    };
                    if self.root.len() > 1 {
                        self.root.push(b',');
                    }
                    self.root.extend_from_slice(&bytes[key..end]);
                    if graph {
                        self.root.push(b']');
                        self.seen_graph = true;
                        self.place = Place::Elements;
                    }
                    input.at = end;
                }
                (Place::Elements, b',') => input.at += 1,
                (Place::Elements, b']') => {
                    self.place = Place::Key;
                    input.at += 1;
                }
                (Place::Elements, first) => {
                    let Some(end) = self.value_end(bytes, input.at)? else { return Ok(done) };
                    if first != b'{' {
                        return Err(Refused::ElementNotObject);
                    }
                    let text = &bytes[input.at..end];
                    if core::str::from_utf8(text).is_ok() {
                        self.element(text)?;
                    } else {
                        self.replaced = true;
                        self.element(String::from_utf8_lossy(text).as_bytes())?;
                    }
                    input.at = end;
                }
                _ => return Err(Refused::NotJson),
            }
            done = input.at;
            self.scan = Scan { at: done, ..Default::default() };
        }
    }

    /// The end of the value at `from`, or None while it is not whole.
    fn value_end(&mut self, bytes: &[u8], from: usize) -> Result<Option<usize>, Refused> {
        let mut scan = self.scan;
        scan.at = scan.at.max(from);
        if scan.depth == 0 && !scan.in_string && !matches!(bytes[from], b'{' | b'[' | b'"') {
            return Ok(bytes[from..].iter().position(|byte| matches!(byte, b',' | b'}' | b']' | b' ' | b'\n' | b'\r' | b'\t')).map(|length| from + length));
        }
        while scan.at < bytes.len() {
            if scan.in_string {
                scan.at = plain_end(bytes, scan.at);
                match bytes.get(scan.at) {
                    Some(b'\\') if scan.at + 1 == bytes.len() => break,
                    Some(b'\\') => scan.at += 2,
                    Some(b'"') => {
                        scan.at += 1;
                        scan.in_string = false;
                        if scan.depth == 0 {
                            return Ok(Some(scan.at));
                        }
                    }
                    Some(_) => return Err(Refused::NotJson),
                    None => {}
                }
                continue;
            }
            match bytes[scan.at] {
                b'"' => scan.in_string = true,
                b'{' | b'[' => {
                    scan.depth += 1;
                    if scan.depth > MAX_DEPTH {
                        return Err(Refused::TooDeep);
                    }
                }
                b'}' | b']' => {
                    scan.depth -= 1;
                    if scan.depth == 0 {
                        return Ok(Some(scan.at + 1));
                    }
                }
                _ => {}
            }
            scan.at += 1;
        }
        self.scan = scan;
        Ok(None)
    }

    fn element(&mut self, text: &[u8]) -> Result<(), Refused> {
        let mut cells = core::mem::take(&mut self.cells);
        cells.clear();
        let mut input = Input { bytes: text, at: 0 };
        self.value(&mut input, &mut cells, false)?;
        if input.at != text.len() {
            return Err(Refused::NotJson);
        }
        self.add(&cells);
        self.cells = cells;
        Ok(())
    }

    fn value(&mut self, input: &mut Input, cells: &mut Vec<u32>, is_id: bool) -> Result<(), Refused> {
        match input.bytes.get(input.at) {
            Some(b'"') => {
                let mut unescaped = core::mem::take(&mut self.unescaped);
                let text = input.string(&mut unescaped)?;
                cells.push(if is_id { cell(ID, self.id(text)) } else { cell(TEXT, self.texts.code(text, 0)) });
                self.unescaped = unescaped;
            }
            Some(b'{') => self.object(input, cells)?,
            Some(b'[') => {
                input.at += 1;
                let at = cells.len();
                cells.push(0);
                let mut count = 0;
                input.space();
                if !input.take(b']') {
                    loop {
                        input.space();
                        self.value(input, cells, is_id)?;
                        count += 1;
                        input.space();
                        if input.take(b']') {
                            break;
                        }
                        if !input.take(b',') {
                            return Err(Refused::NotJson);
                        }
                    }
                }
                cells[at] = cell(ARRAY, count);
            }
            _ => self.literal(input, cells)?,
        }
        Ok(())
    }

    fn literal(&mut self, input: &mut Input, cells: &mut Vec<u32>) -> Result<(), Refused> {
        let rest = &input.bytes[input.at..];
        for word in [&b"null"[..], b"true", b"false"] {
            if rest.starts_with(word) {
                input.at += word.len();
                cells.push(if word == b"null" { cell(NULL, 0) } else { cell(LITERAL, self.texts.code(word, 0)) });
                return Ok(());
            }
        }
        let from = input.at;
        input.take(b'-');
        if !input.take(b'0') {
            input.digits()?;
        }
        if input.take(b'.') {
            input.digits()?;
        }
        if input.take(b'e') || input.take(b'E') {
            let _ = input.take(b'+') || input.take(b'-');
            input.digits()?;
        }
        let number: f64 = core::str::from_utf8(&input.bytes[from..input.at]).unwrap().parse().unwrap();
        if number.is_infinite() {
            cells.push(cell(NULL, 0));
            return Ok(());
        }
        self.unescaped.clear();
        write_number(&mut self.unescaped, number);
        cells.push(cell(LITERAL, self.texts.code(&self.unescaped, 0)));
        Ok(())
    }

    fn object(&mut self, input: &mut Input, cells: &mut Vec<u32>) -> Result<(), Refused> {
        input.at += 1;
        let at = cells.len();
        cells.push(0);
        let mut shape: Vec<u32> = Vec::with_capacity(16);
        let mut starts: Vec<usize> = Vec::with_capacity(17);
        input.space();
        if !input.take(b'}') {
            loop {
                input.space();
                let mut unescaped = core::mem::take(&mut self.unescaped);
                let key = self.keys.code(input.string(&mut unescaped)?, 0);
                if key as usize == self.is_id_key.len() {
                    self.is_id_key.push(self.id_keys.contains(&unescaped));
                }
                self.unescaped = unescaped;
                input.space();
                if !input.take(b':') {
                    return Err(Refused::NotJson);
                }
                input.space();
                shape.push(key);
                starts.push(cells.len());
                self.value(input, cells, self.is_id_key[key as usize])?;
                input.space();
                if input.take(b'}') {
                    break;
                }
                if !input.take(b',') {
                    return Err(Refused::NotJson);
                }
            }
        }
        let mut code = self.shapes.code(as_bytes(&shape), 0);
        if code as usize == self.odd_shapes.len() {
            let order = self.order_of(&shape);
            let odd = order.iter().enumerate().any(|(at, &from)| at as u32 != from) || order.len() != shape.len();
            self.odd_shapes.push(odd.then_some(order));
        }
        if let Some(order) = &self.odd_shapes[code as usize] {
            starts.push(cells.len());
            let values: Vec<u32> = order.iter().flat_map(|&from| cells[starts[from as usize]..starts[from as usize + 1]].to_vec()).collect();
            cells.truncate(at + 1);
            cells.extend(values);
            shape = order.iter().map(|&from| shape[from as usize]).collect();
            code = self.shapes.code(as_bytes(&shape), 0);
            if code as usize == self.odd_shapes.len() {
                self.odd_shapes.push(None);
            }
        }
        cells[at] = cell(OBJECT, code);
        Ok(())
    }

    /// The places of the keys in the order of JavaScript, whole numbers first. A repeated key keeps its first place and its last value.
    fn order_of(&self, shape: &[u32]) -> Vec<u32> {
        let mut places: Vec<u64> = shape.iter().enumerate().map(|(at, &key)| pair(key, at as u32)).collect();
        places.sort_unstable();
        // A number that sorts the key, above the 31 bits of its last place.
        let mut order: Vec<u64> = Vec::new();
        for same in places.chunk_by(|a, b| a >> 32 == b >> 32) {
            let rank = match array_index(self.keys.strings.get((same[0] >> 32) as usize)) {
                Some(index) => index as u64,
                None => 1 << 32 | same[0] as u32 as u64,
            };
            order.push(rank << 31 | same[same.len() - 1] as u32 as u64);
        }
        order.sort_unstable();
        order.into_iter().map(|key| key as u32 & 0x7fff_ffff).collect()
    }

    fn id(&mut self, text: &[u8]) -> u32 {
        let cut = text.iter().rposition(|&byte| byte == b'/' || byte == b'#').map_or(0, |at| at + 1);
        if self.prefixes.strings.get(self.last_prefix as usize) != &text[..cut] {
            self.last_prefix = self.prefixes.code(&text[..cut], 0);
        }
        self.ids.code(&text[cut..], self.last_prefix)
    }

    fn skip(&self, cells: &[u32], mut at: usize) -> usize {
        let mut left = 1;
        while left > 0 {
            let word = cells[at];
            at += 1;
            left += match kind(word) {
                OBJECT => self.shapes.strings.get(payload(word)).len() / 4,
                ARRAY => payload(word),
                _ => 0,
            };
            left -= 1;
        }
        at
    }

    fn shape_key(&self, word: u32, at: usize) -> u32 {
        u32::from_le_bytes(self.shapes.strings.get(payload(word))[at * 4..at * 4 + 4].try_into().unwrap())
    }

    fn add(&mut self, cells: &[u32]) {
        let (mut kind_cells, mut own, mut relationship_type) = (vec![cell(NULL, 0)], [NONE; 2], cell(NULL, 0));
        let mut at = 1;
        for key in 0..self.shapes.strings.get(payload(cells[0])).len() / 4 {
            let end = self.skip(cells, at);
            let word = cells[at];
            match self.keys.strings.get(self.shape_key(cells[0], key) as usize) {
                b"type" => kind_cells = cells[at..end].to_vec(),
                b"relationshipType" if kind(word) == TEXT => relationship_type = word,
                b"spdxId" if kind(word) == ID => own[0] = word & PAYLOAD,
                b"@id" if kind(word) == ID => own[1] = word & PAYLOAD,
                _ => {}
            }
            at = end;
        }
        kind_cells.push(relationship_type);
        let known = self.kinds.beside.len();
        let kind_code = self.kinds.code(as_bytes(&kind_cells), 0);
        if self.kinds.beside.len() > known {
            let mut json = core::mem::take(&mut self.kinds_json);
            json.extend_from_slice(b"[");
            let end = self.compact(&kind_cells, 0, &mut json);
            json.push(b',');
            self.compact(&kind_cells, end, &mut json);
            json.extend_from_slice(b"]\n");
            self.kinds_json = json;
        }
        let pattern: Vec<u32> = cells.iter().map(|&word| if kind(word) <= LITERAL { word & !PAYLOAD } else { word }).collect();
        let group = self.group_codes.code(as_bytes(&pattern), kind_code) as usize;
        if group == self.groups.len() {
            self.groups.push(Group { kind: kind_code, pattern, leaves: Vec::new(), elements: Vec::new() });
        }
        self.groups[group].leaves.extend(cells.iter().filter(|&&word| kind(word) <= LITERAL));
        self.groups[group].elements.push(self.group_of.len() as u32);
        self.group_of.push(group as u32);
        self.own_of.push(if own[0] != NONE { own[0] } else { own[1] });
    }

    fn compact(&self, cells: &[u32], at: usize, out: &mut Vec<u8>) -> usize {
        let word = cells[at];
        let quoted = |out: &mut Vec<u8>, text: &[u8]| {
            out.push(b'"');
            crate::export::escape(out, text);
            out.push(b'"');
        };
        match kind(word) {
            TEXT => quoted(out, self.texts.strings.get(payload(word))),
            ID => {
                let prefix = self.prefixes.strings.get(self.ids.beside[payload(word)] as usize);
                quoted(out, &[prefix, self.ids.strings.get(payload(word))].concat());
            }
            LITERAL => out.extend_from_slice(self.texts.strings.get(payload(word))),
            NULL => out.extend_from_slice(b"null"),
            compound => {
                let object = compound == OBJECT;
                let count = if object { self.shapes.strings.get(payload(word)).len() / 4 } else { payload(word) };
                out.push(if object { b'{' } else { b'[' });
                let mut at = at + 1;
                for item in 0..count {
                    if item > 0 {
                        out.push(b',');
                    }
                    if object {
                        quoted(out, self.keys.strings.get(self.shape_key(word, item) as usize));
                        out.push(b':');
                    }
                    at = self.compact(cells, at, out);
                }
                out.push(if object { b'}' } else { b']' });
                return at;
            }
        }
        at + 1
    }

    pub fn finish(mut self) -> Result<Image, Refused> {
        if self.place != Place::End || self.pending.iter().any(|byte| !byte.is_ascii_whitespace()) {
            return Err(Refused::NotJson);
        }
        if !self.seen_graph {
            return Err(Refused::NotArray);
        }
        for interned in [&mut self.texts, &mut self.ids, &mut self.prefixes, &mut self.group_codes] {
            interned.table = Vec::new();
            interned.hashes = Vec::new();
        }
        self.group_codes.strings = Strings::default();
        let n = self.own_of.len();
        // Id code -> number in the image, and back. The ids without an element get their last numbers below, by first occurrence.
        let mut order = vec![NONE; n];
        let mut number = vec![NONE; self.ids.beside.len()];
        for (element, &id) in self.own_of.iter().enumerate() {
            if id != NONE && number[id as usize] == NONE {
                number[id as usize] = element as u32;
                order[element] = id;
            }
        }
        for (id, number) in number.iter_mut().enumerate() {
            if *number == NONE {
                *number = order.len() as u32;
                order.push(id as u32);
            }
        }

        struct Column {
            key: u32,
            group: usize,
            leaf: usize,
            at: usize,
        }
        let mut image = Image { group_of: core::mem::take(&mut self.group_of), ..Default::default() };
        let mut columns = Vec::new();
        let mut groups = core::mem::take(&mut self.groups);
        for (at, group) in groups.iter_mut().enumerate() {
            image.groups.extend([image.pattern.len() as u32, group.kind]);
            for leaf in &mut group.leaves {
                if kind(*leaf) == ID {
                    *leaf = cell(ID, number[payload(*leaf)]);
                }
            }
            let rows = group.elements.len();
            let width = group.leaves.len() / rows;
            let mut keys = Vec::with_capacity(width);
            self.leaf_keys(&group.pattern, 0, 0, &mut keys);
            let mut leaf = 0;
            for &word in &group.pattern {
                if kind(word) > LITERAL {
                    image.pattern.push(word);
                    continue;
                }
                let first = group.leaves[leaf];
                let values = group.leaves[leaf..].iter().step_by(width);
                if values.clone().all(|&value| value == first) {
                    image.pattern.push(first);
                } else if kind(word) == ID && values.zip(&group.elements).all(|(&value, &element)| value & PAYLOAD == element) {
                    image.pattern.push(cell(OWN, 0));
                } else {
                    columns.push(Column { key: keys[leaf], group: at, leaf, at: image.pattern.len() });
                    image.pattern.push(0);
                }
                leaf += 1;
            }
        }
        image.groups.extend([image.pattern.len() as u32, 0]);
        columns.sort_by_key(|column| column.key);
        image.values.reserve_exact(columns.iter().map(|column| groups[column.group].elements.len()).sum());
        image.column_at.push(0);
        for (number, column) in columns.iter().enumerate() {
            image.pattern[column.at] = cell(COLUMN, number as u32);
            let group = &groups[column.group];
            image.values.extend(group.leaves[column.leaf..].iter().step_by(group.leaves.len() / group.elements.len()));
            image.column_at.push(image.values.len() as u32);
        }
        drop(groups);

        let mut text_order = Vec::new();
        let mut text_code = vec![NONE; self.texts.beside.len()];
        let mut id_order = order[..n].to_vec();
        let mut id_code = vec![NONE; order.len()];
        for word in image.pattern.iter_mut().chain(&mut image.values) {
            let (codes, new, code) = match kind(*word) {
                TEXT | LITERAL => (&mut text_code, &mut text_order, payload(*word)),
                ID if payload(*word) >= n => (&mut id_code, &mut id_order, payload(*word)),
                _ => continue,
            };
            if codes[code] == NONE {
                codes[code] = new.len() as u32;
                new.push(if kind(*word) == ID { order[code] } else { code as u32 });
            }
            *word = cell(kind(*word), codes[code]);
        }

        let is_wide = |text: &[u8]| !text.is_ascii();
        let is_special = |text: &[u8]| plain_end(text, 0) < text.len() || text.windows(2).any(|pair| pair[0] == 0xed && pair[1] >= 0xa0);
        image.texts = Strings { start: Vec::with_capacity(text_order.len() + 1), bytes: Vec::with_capacity(self.texts.strings.bytes.len()) };
        image.texts.start.push(0);
        for (code, &text) in text_order.iter().enumerate() {
            let text = self.texts.strings.get(text as usize);
            image.texts.push(&[text]);
            if is_wide(text) {
                image.wide.push(cell(TEXT, code as u32));
            }
            if is_special(text) {
                image.special.push(cell(TEXT, code as u32));
            }
        }
        self.texts = Interned::new();
        let mut prefix_code = vec![NONE; self.prefixes.beside.len()];
        prefix_code[0] = 0;
        image.tails.start.push(0);
        image.prefixes.start.push(0);
        image.prefixes.push(&[b""]);
        let prefix_facts: Vec<(bool, bool)> = (0..prefix_code.len()).map(|prefix| self.prefixes.strings.get(prefix)).map(|prefix| (is_wide(prefix), is_special(prefix))).collect();
        for (code, &id) in id_order.iter().enumerate() {
            let (tail, prefix) = if id == NONE { (&b""[..], 0) } else { (self.ids.strings.get(id as usize), self.ids.beside[id as usize] as usize) };
            if prefix_code[prefix] == NONE {
                prefix_code[prefix] = image.prefixes.len() as u32;
                image.prefixes.push(&[self.prefixes.strings.get(prefix)]);
            }
            image.prefix_of.push(prefix_code[prefix]);
            image.tails.push(&[tail]);
            if prefix_facts[prefix].0 || is_wide(tail) {
                image.wide.push(cell(ID, code as u32));
            }
            if prefix_facts[prefix].1 || is_special(tail) {
                image.special.push(cell(ID, code as u32));
            }
        }
        image.shape_start.push(0);
        // shortcut: a shape that JavaScript orders in another way stays in the table without a use, when a document writes keys that way
        for shape in 0..self.shapes.beside.len() {
            image.shape_keys.extend(self.shapes.strings.get(shape).chunks_exact(4).map(|key| u32::from_le_bytes(key.try_into().unwrap())));
            image.shape_start.push(image.shape_keys.len() as u32);
        }
        image.keys = self.keys.strings;
        image.root = self.root;
        self.kinds_json.pop();
        self.kinds_json.iter_mut().filter(|byte| **byte == b'\n').for_each(|byte| *byte = b',');
        image.kinds = [b"[", &self.kinds_json[..], b"]"].concat();
        Ok(image)
    }

    fn leaf_keys(&self, pattern: &[u32], at: usize, key: u32, out: &mut Vec<u32>) -> usize {
        let word = pattern[at];
        let mut next = at + 1;
        match kind(word) {
            OBJECT => {
                for item in 0..self.shapes.strings.get(payload(word)).len() / 4 {
                    next = self.leaf_keys(pattern, next, self.shape_key(word, item), out);
                }
            }
            ARRAY => {
                for _ in 0..payload(word) {
                    next = self.leaf_keys(pattern, next, key, out);
                }
            }
            NULL => {}
            _ => out.push(key),
        }
        next
    }
}

fn string_end(bytes: &[u8], from: usize) -> Option<usize> {
    let mut at = from + 1;
    loop {
        at = plain_end(bytes, at);
        match bytes.get(at)? {
            b'"' => return Some(at + 1),
            _ => at += 2,
        }
    }
}
