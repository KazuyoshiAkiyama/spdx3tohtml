//! Cells and their texts. Search, order, filters and drawing read a cell in the same way.

use crate::columns::{Reads, Row, SUMMARY};
use crate::graph::individual;
use crate::spelling::Spellings;
use crate::state::Seeded;
use crate::tabs::{End, Tabs};
use spdx3_rs::{Hits, Object, Text, TextId};
use std::borrow::Cow;
use std::collections::HashMap;
use std::rc::Rc;

/// What a cell shows. In a list, a node is shown by its label, and an id is one that no node has.
#[derive(Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Cell {
    #[default]
    Nothing,
    Text(TextId),
    Id(TextId),
    /// The first line of a text that has more.
    FirstLine(TextId),
    /// A place in `Cells::lists`.
    List(u32),
    Number(u32),
    /// A place in `Given::texts`.
    Given(u32),
    /// The value of a property that JS has to put in words.
    Unread,
    Node(u32),
    /// The title of the profile of a kind, by its place in `kinds`.
    Profile(u32),
    /// The algorithm and the value of the one hash of a node. Many cells are this, and need no list.
    Hash(TextId, TextId),
}

impl From<End> for Cell {
    fn from(end: End) -> Cell {
        match end {
            End::Node(node) => Cell::Node(node),
            End::Unknown(id) => Cell::Id(id),
        }
    }
}

/// What stands between the items of a list.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub enum Between {
    Commas,
    Lines,
    /// The items are pairs of an algorithm, or `Nothing`, and a value.
    Hashes,
}

#[derive(PartialEq, Eq, Hash)]
struct List {
    between: Between,
    items: Vec<Cell>,
}

pub const SNIPPET: u32 = 0;
pub const DIRECTORY: u32 = 1;
pub const FILE: u32 = 2;
pub const LICENSE_TEXT: u32 = 3;
pub const ADDITION_TEXT: u32 = 4;
const KINDS: [&str; 5] = [
    "snippet",
    "directory",
    "file",
    "licenseText",
    "additionText",
];

/// What a text from JS is. A number goes before the texts, by its value.
#[derive(Clone, Copy, PartialEq, Eq)]
#[repr(u32)]
pub enum TextKind {
    Text = 0,
    Identifier = 1,
    Number = 2,
}

impl From<u32> for TextKind {
    fn from(word: u32) -> TextKind {
        [TextKind::Text, TextKind::Identifier, TextKind::Number][word as usize]
    }
}

/// A text that is not in the document.
#[derive(Clone)]
struct GivenText {
    shown: String,
    lower: String,
    /// The length of the part that a filter counts.
    value: usize,
    kind: TextKind,
}

/// The texts and cells from JS, after those of KINDS.
#[derive(Clone)]
pub struct Given {
    /// The vulnerability and the product of each finding, or NO_NODE.
    pub findings: Vec<[u32; 2]>,
    texts: Vec<GivenText>,
    /// Tab, column and node, then the place of a text, sorted.
    cells: Vec<([u32; 3], u32)>,
}

impl Default for Given {
    fn default() -> Given {
        let mut given = Given {
            findings: Vec::new(),
            texts: Vec::new(),
            cells: Vec::new(),
        };
        KINDS
            .iter()
            .for_each(|kind| _ = given.add_text(kind, kind.len(), TextKind::Text));
        given
    }
}

impl Given {
    pub fn add_text(&mut self, shown: &str, value: usize, kind: TextKind) -> Cell {
        self.texts.push(GivenText {
            shown: shown.into(),
            lower: shown.to_lowercase(),
            value,
            kind,
        });
        Cell::Given(self.texts.len() as u32 - 1)
    }
    /// Adds a text to the cell at a place. The cells must come in ascending order.
    pub fn add(&mut self, place: [u32; 3], shown: &str, value: &str, kind: TextKind) {
        self.cells.push((place, self.texts.len() as u32));
        self.add_text(shown, value.len(), kind);
    }
    pub fn cell(&self, place: [u32; 3]) -> impl Iterator<Item = Cell> {
        let first = self.cells.partition_point(|&(other, _)| other < place);
        self.cells[first..]
            .iter()
            .take_while(move |&&(other, _)| other == place)
            .map(|&(_, text)| Cell::Given(text))
    }
}

pub struct Cells {
    lists: Vec<Rc<List>>,
    place_of: HashMap<Rc<List>, u32, Seeded>,
    pub given: Rc<Given>,
    /// The relationship that was read last, and its ends, because one can have many rows.
    ends: Option<(u32, [Vec<End>; 2])>,
}

pub fn first_line(text: &str) -> &str {
    text.split_once('\n')
        .map_or(text, |(line, _)| line.strip_suffix('\r').unwrap_or(line))
}

/// A text to search, trimmed and in lower case, and the strings of the document that hold it.
pub struct Needle<'a> {
    pub text: &'a str,
    /// The text of a list can hold it although no item does.
    may_join: bool,
    spellings: Spellings,
    /// Of each spelling.
    pub hits: Vec<Hits>,
}

impl<'a> Needle<'a> {
    pub fn new(tabs: &Tabs, text: &'a str, rows: &[Row]) -> Needle<'a> {
        let spellings = Spellings::new(text);
        let hits = spellings.0.iter().map(|spelling| {
            let nodes = rows.iter().map(|row| row.node.into());
            tabs.document.find_in(spelling, nodes)
        });
        Needle {
            text,
            may_join: text.contains([',', ':', '\n']),
            hits: hits.collect(),
            spellings,
        }
    }
    fn is_in(&self, tabs: &Tabs, text: TextId) -> bool {
        self.hits.iter().any(|hits| {
            hits.contains(&tabs.document, text)
                .expect("the document has not changed")
        })
    }
}

/// The parts of drawn cells. In `texts`, the second text of a part follows its first one.
#[derive(Default)]
pub struct Batch {
    pub first_ends: Vec<u32>,
    pub second_ends: Vec<u32>,
    pub numbers: Vec<u32>,
    pub texts: String,
}

impl Batch {
    pub fn part(&mut self, [first, second]: [&str; 2], number: u32) {
        self.texts.push_str(first);
        self.first_ends.push(self.texts.len() as u32);
        self.texts.push_str(second);
        self.second_ends.push(self.texts.len() as u32);
        self.numbers.push(number);
    }
}

impl Cells {
    pub fn new(given: Rc<Given>) -> Cells {
        Cells {
            lists: Vec::new(),
            place_of: HashMap::default(),
            given,
            ends: None,
        }
    }

    /// What a row of a relationship is from (0) or to (1).
    pub fn end_of(&mut self, tabs: &Tabs, node: u32, side: usize, at: u32) -> Option<End> {
        if self.ends.as_ref().is_none_or(|(of, _)| *of != node) {
            let relationship = tabs.node(node).relationship()?;
            let from = relationship.from().map(End::from).collect();
            let to = relationship.to().map(End::from).collect();
            self.ends = Some((node, [from, to]));
        }
        let (_, ends) = self.ends.as_ref()?;
        ends[side].get(at as usize).copied()
    }
    /// The cell of `end_of`. An id with a label of its own is a list, because the text of a list has the labels of its items.
    pub fn end(&mut self, tabs: &Tabs, node: u32, side: usize, at: u32) -> Cell {
        match self.end_of(tabs, node, side, at) {
            None => Cell::Nothing,
            Some(End::Unknown(id)) if individual(&string(tabs, id)).is_some() => {
                self.list(Between::Commas, vec![Cell::Id(id)])
            }
            Some(end) => end.into(),
        }
    }

    pub fn list_count(&self) -> usize {
        self.lists.len()
    }
    pub fn list(&mut self, between: Between, items: Vec<Cell>) -> Cell {
        if items.is_empty() {
            return Cell::Nothing;
        }
        let next = self.lists.len() as u32;
        // Neighbours often show the same.
        if self
            .lists
            .last()
            .is_some_and(|last| last.between == between && last.items == items)
        {
            return Cell::List(next - 1);
        }
        let list = Rc::new(List { between, items });
        let place = *self.place_of.entry(list.clone()).or_insert(next);
        if place == next {
            self.lists.push(list);
        }
        Cell::List(place)
    }
    /// A cell of the older document as texts, which the shown one has not.
    pub fn copy(&mut self, tabs: &Tabs, from: &Cells, cell: Cell) -> Cell {
        match cell {
            Cell::Nothing | Cell::Unread | Cell::Number(_) => cell,
            Cell::List(_) if !matches!(from.items(&cell), [Cell::Text(_) | Cell::Nothing, ..]) => {
                let items = from.items(&cell).iter();
                let items = items.map(|&item| {
                    let shown = from.item_text(tabs, item);
                    self.copy_text(tabs, from, item, &shown)
                });
                let items = items.collect();
                self.list(Between::Commas, items)
            }
            _ => {
                let shown = from.text(tabs, cell);
                self.copy_text(tabs, from, cell, &shown)
            }
        }
    }
    fn copy_text(&mut self, tabs: &Tabs, from: &Cells, item: Cell, shown: &str) -> Cell {
        let (mut value, mut kind) = (shown.len(), TextKind::Text);
        match item {
            Cell::Given(text) => {
                GivenText { value, kind, .. } = from.given.texts[text as usize];
            }
            Cell::Id(_) | Cell::Node(_) => from.each_value(tabs, item, |_, is_identifier| {
                if is_identifier {
                    kind = TextKind::Identifier;
                }
            }),
            _ => {}
        }
        Rc::make_mut(&mut self.given).add_text(shown, value, kind)
    }
    fn items<'a>(&'a self, cell: &'a Cell) -> &'a [Cell] {
        match cell {
            Cell::List(list) => &self.lists[*list as usize].items,
            Cell::Nothing => &[],
            _ => std::slice::from_ref(cell),
        }
    }
    pub fn kind(&self, cell: Cell) -> TextKind {
        match cell {
            Cell::Given(text) => self.given.texts[text as usize].kind,
            _ => TextKind::Text,
        }
    }

    pub fn text<'a>(&'a self, tabs: &'a Tabs, cell: Cell) -> Cow<'a, str> {
        match cell {
            Cell::Nothing | Cell::Unread => "".into(),
            Cell::Text(text) | Cell::Id(text) => string(tabs, text),
            Cell::FirstLine(text) => first_line(&string(tabs, text)).to_string().into(),
            Cell::Number(number) => number.to_string().into(),
            Cell::Given(text) => self.given.texts[text as usize].shown.as_str().into(),
            Cell::Node(node) => tabs.label(node).map_or("".into(), |label| label.to_str()),
            Cell::Profile(kind) => tabs.title(kind).into(),
            Cell::Hash(algorithm, value) => [string(tabs, algorithm), string(tabs, value)]
                .join(": ")
                .into(),
            Cell::List(list) => {
                let List { between, items } = &*self.lists[list as usize];
                let join = |items: &[Cell], between: &str| {
                    items
                        .iter()
                        .map(|&item| self.item_text(tabs, item))
                        .collect::<Vec<_>>()
                        .join(between)
                };
                match between {
                    Between::Commas => join(items, ", "),
                    Between::Lines => join(items, "\n"),
                    Between::Hashes => items
                        .as_chunks::<2>()
                        .0
                        .iter()
                        .map(|hash| {
                            let from = usize::from(hash[0] == Cell::Nothing);
                            join(&hash[from..], ": ")
                        })
                        .collect::<Vec<_>>()
                        .join("\n"),
                }
                .into()
            }
        }
    }
    pub fn is_blank(&self, tabs: &Tabs, cell: Cell) -> bool {
        match cell {
            Cell::Hash(..) => false,
            Cell::Text(id) | Cell::Id(id) => tabs.document.text(id).is_some_and(|id| id == ""),
            _ => self.text(tabs, cell).is_empty(),
        }
    }
    fn item_text<'a>(&'a self, tabs: &'a Tabs, item: Cell) -> Cow<'a, str> {
        let text = self.text(tabs, item);
        match item {
            Cell::Id(_) => individual(&text).map_or(text, Cow::from),
            _ => text,
        }
    }
    /// The strings of the document that a text or a hash is made of.
    pub fn parts<'a>(&self, tabs: &'a Tabs, cell: Cell) -> Option<[&'a str; 3]> {
        let parts = |text| tabs.document.text(text).map(Text::as_parts);
        match cell {
            Cell::Text(text) | Cell::Id(text) => parts(text).map(|(start, end)| [start, end, ""]),
            Cell::Hash(algorithm, value) => match (parts(algorithm)?, parts(value)?) {
                ((algorithm, ""), (value, "")) => Some([algorithm, ": ", value]),
                _ => None,
            },
            _ => None,
        }
    }

    pub fn holds(&self, tabs: &Tabs, cell: Cell, needle: &Needle) -> bool {
        match cell {
            Cell::Nothing => false,
            Cell::Text(text) | Cell::Id(text) => needle.is_in(tabs, text),
            Cell::FirstLine(text) if !needle.is_in(tabs, text) => false,
            Cell::Node(node) => tabs
                .label(node)
                .is_some_and(|label| needle.is_in(tabs, label.id())),
            Cell::Hash(algorithm, value) => {
                needle.is_in(tabs, algorithm)
                    || needle.is_in(tabs, value)
                    || needle.may_join && needle.spellings.are_in(&self.text(tabs, cell))
            }
            Cell::Given(text) => needle
                .spellings
                .are_in_lower(&self.given.texts[text as usize].lower),
            Cell::List(_) if !needle.may_join => self.items(&cell).iter().any(|&item| match item {
                Cell::Id(_) => needle.spellings.are_in(&self.item_text(tabs, item)),
                _ => self.holds(tabs, item, needle),
            }),
            _ => needle.spellings.are_in(&self.text(tabs, cell)),
        }
    }

    /// The values that a filter offers for a cell, and whether each is shown as an identifier. A value can come more than once.
    pub fn each_value(&self, tabs: &Tabs, cell: Cell, mut visit: impl FnMut(&str, bool)) {
        let items = self.items(&cell);
        // A list of texts is one value.
        if matches!(items, [] | [Cell::Text(_) | Cell::Nothing, ..]) {
            return visit(&self.text(tabs, cell), false);
        }
        for &item in items {
            let value = self.item_text(tabs, item);
            match item {
                Cell::Node(node) => {
                    visit(&value, tabs.node(node).id().is_some_and(|id| id == *value))
                }
                Cell::Given(text) => {
                    let GivenText {
                        value: end, kind, ..
                    } = self.given.texts[text as usize];
                    visit(&value[..end], kind == TextKind::Identifier)
                }
                Cell::Id(_) => visit(&value, value == self.text(tabs, item)),
                _ => visit(&value, false),
            }
        }
    }

    /// Adds a part for each item: its label, its id and its node.
    pub fn draw_chips(&self, tabs: &Tabs, cell: Cell, batch: &mut Batch) {
        for &item in self.items(&cell) {
            let label = self.item_text(tabs, item);
            match item {
                Cell::Node(node) => {
                    let id = tabs.node(node).id().map_or("".into(), |id| id.to_str());
                    batch.part([&label, &id], node)
                }
                _ => batch.part([&label, &self.text(tabs, item)], u32::MAX),
            }
        }
    }

    /// Adds the parts of a cell as src/kernel/rows.ts reads them. The object is that of its row.
    pub fn draw(
        &self,
        tabs: &Tabs,
        reads: Reads,
        object: Option<Object>,
        cell: Cell,
        batch: &mut Batch,
    ) {
        let text = |cell| self.text(tabs, cell);
        match (reads, cell) {
            (Reads::Property(key, _), _) => {
                if let Some(value) = object.zip(key).and_then(|(object, key)| object.value(key)) {
                    batch.part([&value.to_string(), ""], 0);
                }
                if let Cell::List(_) = cell {
                    self.draw_chips(tabs, cell, batch);
                }
            }
            (Reads::Given, _) | (Reads::Product, Cell::List(_)) | (_, Cell::Nothing) => {}
            (Reads::Summary, _) => {
                let has =
                    |&property: &_| object.is_some_and(|of| tabs.text(of, property).is_some());
                let place = SUMMARY.iter().position(has).unwrap_or(0);
                batch.part([&text(cell), ""], place as u32)
            }
            // Which property holds the id.
            (Reads::Id, _) => {
                let is_at_id = object.is_some_and(|object| object.text("spdxId").is_none());
                batch.part([&text(cell), ""], 1 + is_at_id as u32)
            }
            (_, Cell::Number(number)) => batch.part(["", ""], number),
            (_, Cell::FirstLine(whole)) => batch.part([&string(tabs, whole), ""], 0),
            (_, Cell::Hash(algorithm, _)) => {
                let algorithm = string(tabs, algorithm).encode_utf16().count();
                batch.part([&text(cell), ""], algorithm as u32 + 2)
            }
            (_, Cell::Id(_)) => batch.part([&text(cell), &text(cell)], u32::MAX),
            (_, Cell::Node(_)) => self.draw_chips(tabs, cell, batch),
            (_, Cell::List(list)) => {
                let List { between, items } = &*self.lists[list as usize];
                match (between, &items[..]) {
                    (Between::Hashes, _) => {
                        for hash in items.as_chunks::<2>().0 {
                            let mut lead = text(hash[0]).into_owned();
                            if hash[0] != Cell::Nothing {
                                lead += ": ";
                            }
                            let end = lead.encode_utf16().count() as u32;
                            batch.part([&(lead + &text(hash[1])), ""], end);
                        }
                    }
                    (Between::Lines, _) => items
                        .iter()
                        .for_each(|&item| batch.part([&text(item), ""], 0)),
                    (Between::Commas, [Cell::Text(_), ..]) => batch.part([&text(cell), ""], 0),
                    (Between::Commas, _) => self.draw_chips(tabs, cell, batch),
                }
            }
            _ => batch.part([&text(cell), ""], 0),
        }
    }
}

pub fn string(tabs: &Tabs, text: TextId) -> Cow<'_, str> {
    tabs.document
        .text(text)
        .expect("a cell has a text of its document")
        .to_str()
}
