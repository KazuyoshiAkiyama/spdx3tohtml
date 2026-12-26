//! The one state of the kernel, and the way of each exported function into it.

use crate::cells::Given;
use crate::collate::Weights;
use crate::passage::Argument;
use crate::tabs::Tabs;
use crate::view::View;
use spdx3_rs::{Change, Document, ImageReader, JsonPieces, Reader, Undo};
use std::cell::RefCell;
use std::rc::Rc;

/// The states that can be taken back, as HISTORY_LIMIT of src/app/page-commands.ts.
const HISTORY: usize = 100;

/// About how many nodes the versions on each side of the shown one can have together and keep what was made of them. The nearest one always keeps it.
const NODES_MADE: usize = 1_000_000;

/// A state of the document.
pub struct Version {
    /// No other version has it.
    pub number: u32,
    pub given: Rc<Given>,
    pub made: Option<Made>,
}

/// What is made of a version when it is shown.
pub struct Made {
    /// The place of this one among all that were made.
    pub number: u32,
    pub tabs: Tabs,
    pub view: View,
}

#[derive(Default)]
pub struct State {
    pub input: Vec<u8>,
    pub image: Vec<u8>,
    /// Of `image`.
    pub image_reader: Option<ImageReader>,
    pub lists: Vec<Vec<u32>>,
    /// Address and length of each list.
    pub places: Vec<[u32; 2]>,
    pub bytes: Vec<u8>,
    pub result: [u32; 4],
    /// The version that is shown, without an index, which only the copies in `Made` have.
    pub document: Document,
    /// The tabs of the first version while they are made.
    pub opening: Option<Tabs>,
    pub versions: Vec<Version>,
    /// The place of the version that is shown.
    pub now: usize,
    /// The ways between each version and the next one.
    pub ways: Vec<Undo>,
    pub version_count: u32,
    pub made_count: u32,
    pub pieces: Option<JsonPieces>,
    pub reader: Option<Reader>,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::default();
}

/// Each exported function works in here, and none calls another one.
pub fn with<T>(work: impl FnOnce(&mut State) -> T) -> T {
    STATE.with_borrow_mut(work)
}

pub fn words_of(bytes: &[u8]) -> Vec<u32> {
    bytes.chunks_exact(4).map(|word| Argument(word).word()).collect()
}

pub fn weights_of(input: &[u8]) -> Weights {
    input.try_into().expect("a weight for each character of the table")
}

impl State {
    /// An answer is lists of words and one text, or other bytes.
    pub fn answer(&mut self, lists: impl Into<Vec<Vec<u32>>>, bytes: impl Into<Vec<u8>>) {
        (self.lists, self.bytes) = (lists.into(), bytes.into());
        self.places = self.lists.iter().map(|list| [list.as_ptr() as u32, list.len() as u32]).collect();
        self.result = [self.places.as_ptr() as u32, self.places.len() as u32, self.bytes.as_ptr() as u32, self.bytes.len() as u32];
    }

    /// Puts a version behind the one that is shown, in place of those that were taken back.
    pub fn apply(&mut self, change: Change) -> u32 {
        match self.document.apply(change) {
            Ok(undo) => {
                self.answer([undo.changed().iter().map(|&node| node.into()).collect()], []);
                self.ways.truncate(self.now);
                self.ways.push(undo);
                let given = self.versions[self.now].given.clone();
                self.versions.truncate(self.now + 1);
                self.add_version(given);
                0
            }
            Err(error) => {
                self.answer([], error.to_string());
                1
            }
        }
    }

    pub fn add_version(&mut self, given: Rc<Given>) {
        self.version_count += 1;
        self.versions.push(Version { number: self.version_count, given, made: None });
        let oldest = self.versions.len().saturating_sub(HISTORY + 1);
        self.versions.drain(..oldest);
        self.ways.drain(..oldest);
        self.show(self.versions.len() - 1);
    }

    /// Makes what the version needs, and forgets that of the versions far away.
    pub fn show(&mut self, now: usize) {
        self.now = now;
        let near = NODES_MADE / self.document.len().max(1) + 1;
        for (at, version) in self.versions.iter_mut().enumerate() {
            version.made.take_if(|_| at.abs_diff(now) > near);
        }
        let Version { given, made, .. } = &mut self.versions[now];
        made.get_or_insert_with(|| {
            self.made_count += 1;
            let tabs = self.opening.take().unwrap_or_else(|| Tabs::new(self.document.clone())).finished();
            Made { number: self.made_count, tabs, view: View::new(given.clone()) }
        });
    }

    pub fn made(&mut self) -> &mut Made {
        self.versions[self.now].made.as_mut().expect("`show` made it")
    }
}
