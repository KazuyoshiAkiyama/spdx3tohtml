//! Base64, as the page file holds its data.

use core::arch::wasm32::*;

/// The numbers of 16 characters.
fn numbers(text: v128) -> v128 {
    // By the upper half of the character, and 1 for the slash: + / 0-9 A-O P-Z a-o p-z.
    let above = i8x16(0, 16, 19, 4, -65, -65, -71, -71, 0, 0, 0, 0, 0, 0, 0, 0);
    let place = i8x16_add(u8x16_shr(text, 4), i8x16_eq(text, i8x16_splat(b'/' as i8)));
    i8x16_add(text, i8x16_swizzle(above, place))
}

/// 16 numbers of 6 bits as 12 bytes, and 4 bytes 0.
fn packed(numbers: v128) -> v128 {
    let pairs = v128_or(i16x8_shl(numbers, 6), u16x8_shr(numbers, 8));
    let words = v128_or(v128_and(i32x4_shl(pairs, 12), i32x4_splat(0xfff000)), v128_and(u32x4_shr(pairs, 16), i32x4_splat(0xfff)));
    i8x16_swizzle(words, i8x16(2, 1, 0, 6, 5, 4, 10, 9, 8, 14, 13, 12, -1, -1, -1, -1))
}

/// Puts the bytes in the place of the text. Text that is no base64 gives wrong bytes, and the sum of the gzip data in it does not match then.
pub fn decode(text: &mut Vec<u8>) {
    let padding = text.iter().rev().take_while(|&&byte| byte == b'=').count();
    let length = (text.len() / 4 * 3).saturating_sub(padding);
    text.resize(text.len().next_multiple_of(16), b'A');
    for at in 0..text.len() / 16 {
        // SAFETY: the block at 16 * at lies in the text, and the bytes go to 12 * at, never behind that block.
        unsafe {
            let block = v128_load(text.as_ptr().add(at * 16).cast());
            v128_store(text.as_mut_ptr().add(at * 12).cast(), packed(numbers(block)));
        }
    }
    text.truncate(length);
}
