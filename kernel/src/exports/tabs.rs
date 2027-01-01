//! The classes and the users of the nodes.

use crate::argument::Argument;
use crate::state::with;

/// The answer is that of `Tabs::classes`. A class comes twice if some of its nodes are relationships.
#[unsafe(no_mangle)]
extern "C" fn classes(is_older: u32) {
    with(|state| {
        let tabs = state.side(is_older);
        let (lists, names) = tabs.classes();
        state.answer(lists, names);
    })
}

/// Makes what the column `usedBy` needs.
#[unsafe(no_mangle)]
extern "C" fn prepare_users(is_older: u32) {
    with(|state| {
        state.side(is_older).users();
    })
}

/// The input is the order and the title of each class of `classes`. They depend only on the class, so only the first call counts.
#[unsafe(no_mangle)]
extern "C" fn set_classes(is_older: u32) {
    with(|state| {
        let input = std::mem::take(&mut state.input);
        let mut argument = Argument(&input);
        state.side(is_older).arrange(&mut argument);
    })
}
