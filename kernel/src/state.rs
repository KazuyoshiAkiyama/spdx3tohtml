//! The one state of the kernel, and how each exported function gets it.

use crate::cards::Cards;
use crate::cells::Given;
use crate::columns::Reads;
use crate::difference::{Comparing, Difference};
use crate::drawing::Graphs;
use crate::rings::Walk;
use crate::tabs::{Tabs, VULNERABILITIES};
use crate::view::{Older, Properties, View};
use spdx3_rs::{
    Change, Document, FinishSteps, ImagePieces, ImageReader, JsonPieces, Key, NodeId, Reader, Undo,
};
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};
use std::rc::Rc;

/// The states that can be taken back, as HISTORY_LIMIT of src/app/page-state.ts.
const HISTORY: usize = 100;

/// About how many nodes the versions on each side of the shown one can have together and keep what was made of them. The nearest one always keeps it.
const NODES_MADE: usize = 1_000_000;

/// A state of the document.
pub struct Version {
    /// No other version has it.
    pub number: u32,
    pub given: Rc<Given>,
    pub renames: Rc<Renames>,
    pub made: Option<Made>,
}

/// What is made of a version when it is shown.
pub struct Made {
    /// The place of this one among all that were made.
    pub number: u32,
    pub tabs: Rc<Tabs>,
    pub view: View,
    /// The changes from the older document to this version, after `compare_next` gave them.
    pub difference: Option<Rc<Difference>>,
}

/// The first id of each id that edits gave in place of another one, as `renames` of src/model/edit.ts.
pub type Renames = BTreeMap<String, String>;

/// The `spdxId` and the `@id` of a node.
pub fn ids_in(document: &Document, node: NodeId) -> [Option<String>; 2] {
    ["spdxId", "@id"].map(|key| Some(document.node(node)?.object().text(key)?.to_string()))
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
    /// As it was read.
    pub first: Document,
    /// The nodes that edits were for, also those that were taken back: no other node gets the number.
    pub edited: BTreeSet<NodeId>,
    /// The version that is shown, without an index, which only the copies in `Made` have.
    pub document: Document,
    /// The tabs of the first version while they are made.
    pub opening: Option<Tabs>,
    pub versions: Vec<Version>,
    /// The place of the version that is shown.
    pub now: usize,
    /// The undo between each version and the next one.
    pub undos: Vec<Undo>,
    pub version_count: u32,
    pub made_count: u32,
    /// What is written at present, by the number that `export` gave.
    pub exports: BTreeMap<u32, JsonPieces>,
    pub export_count: u32,
    pub reader: Reader,
    pub properties: Properties,
    pub graphs: Graphs,
    pub finishing: Option<FinishSteps>,
    /// The document of `reader`, which is not shown.
    pub read: Document,
    /// The search for a ring in `read`.
    pub ring_walk: Walk,
    /// The elements of `read` that were asked for and not given yet.
    pub wanted: std::vec::IntoIter<NodeId>,
    /// The properties that they are given with.
    pub wanted_keys: Vec<(String, Key)>,
    pub image_pieces: Option<ImagePieces>,
    /// The older document, with which the shown one is compared.
    pub older: Option<Rc<Tabs>>,
    /// Its tabs while they are made.
    pub opening_older: Option<Tabs>,
    /// The findings of the older document and their cells.
    pub given_older: Rc<Given>,
    /// The comparison of the older document with the version that is shown.
    pub comparing: Option<Comparing>,
    /// The cards of the version that is shown, after the first question about them.
    pub cards: Option<Cards>,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::default();
}

/// Each exported function works in here, and none calls another one.
pub fn with<T>(work: impl FnOnce(&mut State) -> T) -> T {
    STATE.with_borrow_mut(work)
}

impl State {
    /// An answer is lists of words and one text, or other bytes.
    pub fn answer(&mut self, lists: impl Into<Vec<Vec<u32>>>, bytes: impl Into<Vec<u8>>) {
        (self.lists, self.bytes) = (lists.into(), bytes.into());
        self.places = self
            .lists
            .iter()
            .map(|list| [list.as_ptr() as u32, list.len() as u32])
            .collect();
        self.result = [
            self.places.as_ptr() as u32,
            self.places.len() as u32,
            self.bytes.as_ptr() as u32,
            self.bytes.len() as u32,
        ];
    }

    /// Adds a version after the shown one, in place of those that were taken back.
    pub fn apply(&mut self, change: Change) -> u32 {
        match self.document.apply(change) {
            Ok(undo) => {
                let renames = self.renames_after(undo.changed());
                self.edited.extend(undo.changed());
                self.answer(
                    [undo.changed().iter().map(|&node| node.into()).collect()],
                    [],
                );
                self.undos.truncate(self.now);
                self.undos.push(undo);
                let given = self.versions[self.now].given.clone();
                self.versions.truncate(self.now + 1);
                self.add_version(given, renames);
                0
            }
            Err(error) => {
                self.answer([], error.to_string());
                1
            }
        }
    }

    /// The rule of renameElement of src/model/edit.ts, before the version of the edit is made.
    fn renames_after(&self, changed: &[NodeId]) -> Rc<Renames> {
        let Version { made, renames, .. } = &self.versions[self.now];
        let before = &made.as_ref().expect("`show` made it").tabs.document;
        let mut renames = renames.clone();
        // A change can have several operations for a node.
        for node in BTreeSet::from_iter(changed.iter().copied()) {
            let ids = ids_in(before, node)
                .into_iter()
                .zip(ids_in(&self.document, node));
            for (former, id) in ids.filter_map(|(former, id)| former.zip(id)) {
                if former == id {
                    continue;
                }
                let renames = Rc::make_mut(&mut renames);
                let first = renames.remove(&former).unwrap_or(former);
                if first != id {
                    renames.insert(id, first);
                }
            }
        }
        renames
    }

    pub fn add_version(&mut self, given: Rc<Given>, renames: Rc<Renames>) {
        self.version_count += 1;
        self.versions.push(Version {
            number: self.version_count,
            given,
            renames,
            made: None,
        });
        let oldest = self.versions.len().saturating_sub(HISTORY + 1);
        self.versions.drain(..oldest);
        self.undos.drain(..oldest);
        self.show(self.versions.len() - 1);
    }

    /// Makes what the version needs, and forgets that of the versions far away.
    pub fn show(&mut self, now: usize) {
        self.now = now;
        self.comparing = None;
        self.cards = None;
        let near = NODES_MADE / self.document.len().max(1) + 1;
        for (at, version) in self.versions.iter_mut().enumerate() {
            version.made.take_if(|_| at.abs_diff(now) > near);
        }
        let Version { given, made, .. } = &mut self.versions[now];
        made.get_or_insert_with(|| {
            self.made_count += 1;
            let tabs = self
                .opening
                .take()
                .unwrap_or_else(|| Tabs::new(self.document.clone()))
                .finished();
            Made {
                number: self.made_count,
                view: View::new(&tabs.document, given.clone(), &self.properties),
                tabs: tabs.into(),
                difference: None,
            }
        });
    }

    /// Forgets the rows and the cells of the version that is shown. `is_compared` adds what changed since the older document.
    pub fn renew_view(&mut self, is_compared: bool) {
        let given = self.versions[self.now].given.clone();
        let (given_older, properties) = (self.given_older.clone(), self.properties.clone());
        let Made {
            tabs,
            view,
            difference,
            ..
        } = self.made();
        *view = View::new(&tabs.document, given, &properties);
        if let Some(difference) = difference.as_ref().filter(|_| is_compared) {
            view.add_column(Reads::Change);
            view.older = Some(Older::new(difference.clone(), given_older, &properties).into());
        }
    }

    pub fn made(&mut self) -> &mut Made {
        self.versions[self.now]
            .made
            .as_mut()
            .expect("`show` made it")
    }

    /// The tabs of the older document with 1, and of the shown one with 0.
    pub fn side(&mut self, is_older: u32) -> &Tabs {
        match is_older {
            1 => self.older.as_ref().expect("the older document is open"),
            _ => &self.made().tabs,
        }
    }
    pub fn difference(&mut self) -> &Difference {
        let difference = self.made().difference.as_ref();
        difference.expect("the documents are compared")
    }
    /// The difference before a view shows it.
    pub fn noted(&mut self) -> &mut Difference {
        let difference = self.made().difference.as_mut().and_then(Rc::get_mut);
        difference.expect("the documents were compared just now")
    }

    /// The tabs and the view of the older document with 1, and of the shown one with 0.
    pub fn viewed(&mut self, is_older: u32) -> (&Tabs, &mut View) {
        let Made { tabs, view, .. } = self.made();
        match is_older {
            1 => {
                let older = view.older.as_mut().expect("the documents are compared");
                (&older.tabs, &mut older.view)
            }
            _ => (tabs, view),
        }
    }

    /// The document that is shown, and what was made for its graph.
    pub fn graph_parts(&mut self) -> (&Tabs, &mut Graphs) {
        let made = self.versions[self.now].made.as_ref();
        let Made { number, tabs, .. } = made.expect("`show` made it");
        if self.graphs.made != *number {
            self.graphs = Graphs::of(*number);
        }
        (tabs, &mut self.graphs)
    }
}

/// Room for an argument of `length` bytes.
#[unsafe(no_mangle)]
extern "C" fn input(length: usize) -> *mut u8 {
    with(|state| {
        state.input = vec![0; length];
        state.input.as_mut_ptr()
    })
}

/// Address and length of the places of the lists of the last answer, then of its bytes. A place is the address and the length of a list. The next call may move all of them.
#[unsafe(no_mangle)]
extern "C" fn result() -> *const u32 {
    with(|state| state.result.as_ptr())
}

/// The answer is JSON: `counts` are the rows of each tab, `document` its node or null, `versions` the numbers of all versions with the place of the shown one in `now`, and `made` the number of what was made of it.
#[unsafe(no_mangle)]
extern "C" fn facts() {
    with(|state| {
        let (now, versions) = (
            state.now,
            state
                .versions
                .iter()
                .map(|version| version.number)
                .collect::<Vec<_>>(),
        );
        let findings = state.versions[now].given.findings.len();
        let Made {
            number, tabs, view, ..
        } = state.made();
        let mut counts = tabs.counts;
        counts[VULNERABILITIES as usize] = findings as u32;
        for (count, gone) in counts.iter_mut().zip(view.gone()) {
            *count += gone;
        }
        let document = tabs
            .first_spdx_document
            .map_or("null".into(), |node| node.to_string());
        let facts = format!(
            r#"{{"counts":{:?},"document":{document},"versions":{versions:?},"now":{now},"made":{number}}}"#,
            counts
        );
        state.answer([], facts);
    })
}

/// Shows the version before with 0, or the one after with 1, if it is there.
#[unsafe(no_mangle)]
extern "C" fn step(forward: u32) {
    with(|state| {
        let at = if forward == 1 {
            Some(state.now)
        } else {
            state.now.checked_sub(1)
        };
        if let Some(at) = at
            && let Some(undo) = state.undos.get_mut(at)
        {
            state
                .document
                .revert(undo)
                .expect("the undos are taken in their order");
            state.show(if forward == 1 { at + 1 } else { at });
        }
    })
}
