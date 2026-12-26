//! Cells and their texts. Search, order, filters and drawing read a cell in the same way.

use crate::columns::{Reads, SUMMARY, TABS};
use crate::state::Seeded;
use crate::tabs::{End, Tabs};
use spdx3_rs::{Hits, Text, TextId};
use std::borrow::Cow;
use std::collections::HashMap;
use std::rc::Rc;

/// What a cell shows. In a list, a node is shown by its label, and an id is one that no node has.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Cell {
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
    Node(u32),
    /// The title of a kind of nodes.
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
pub enum Is {
    Text = 0,
    Identifier = 1,
    Number = 2,
}

/// A text that is not in the document.
#[derive(Clone)]
struct GivenText {
    shown: String,
    lower: String,
    /// The length of the part that a filter counts.
    value: usize,
    is: Is,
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
            .for_each(|kind| _ = given.add_text(kind, kind.len(), Is::Text));
        given
    }
}

impl Given {
    pub fn add_text(&mut self, shown: &str, value: usize, is: Is) -> Cell {
        self.texts.push(GivenText {
            shown: shown.into(),
            lower: shown.to_lowercase(),
            value,
            is,
        });
        Cell::Given(self.texts.len() as u32 - 1)
    }
    /// Adds a text to the cell at a place. The cells must come in ascending order.
    pub fn add(&mut self, place: [u32; 3], shown: &str, value: &str, is: Is) {
        self.cells.push((place, self.texts.len() as u32));
        self.add_text(shown, value.len(), is);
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

/// individualLabel of src/model/presentation.ts, for an id that no node has.
fn individual_label(id: &str) -> Option<&'static str> {
    let rest = id.strip_prefix("http")?;
    let rest = rest
        .strip_prefix('s')
        .unwrap_or(rest)
        .strip_prefix("://spdx.org/rdf/")?;
    let mut parts = rest.split('/');
    let (version, terms, namespace, name) =
        (parts.next()?, parts.next()?, parts.next()?, parts.next()?);
    if parts.next().is_some()
        || version.is_empty()
        || terms != "terms"
        || namespace.is_empty()
        || !namespace.bytes().all(|byte| byte.is_ascii_alphabetic())
    {
        return None;
    }
    match name {
        "NoneElement" | "NoneLicense" => Some("NONE"),
        "NoAssertionElement" | "NoAssertionLicense" => Some("NOASSERTION"),
        _ => None,
    }
}

/// A text to search, trimmed and in lower case, and the strings of the document that hold it.
pub struct Needle<'a> {
    pub text: &'a str,
    /// The text of a list can hold it although no item does.
    may_join: bool,
    pub hits: Hits,
}

impl<'a> Needle<'a> {
    pub fn new(tabs: &Tabs, text: &'a str) -> Needle<'a> {
        Needle {
            text,
            may_join: text.contains([',', ':', '\n']),
            hits: tabs.document.find(text),
        }
    }
    fn is_in(&self, tabs: &Tabs, text: TextId) -> bool {
        self.hits
            .contains(&tabs.document, text)
            .expect("the document has not changed")
    }
    /// Does "algorithm: value" hold it across the colon? Makes no text, because it is asked for each file.
    fn is_across(&self, algorithm: &str, value: &str) -> bool {
        self.text.match_indices(':').any(|(at, _)| {
            let (before, after) = (&self.text[..at], &self.text[at + 1..]);
            let mut end = algorithm
                .chars()
                .rev()
                .flat_map(|character| character.to_lowercase().rev());
            let mut start = [' ']
                .into_iter()
                .chain(value.chars().flat_map(char::to_lowercase));
            // The value first, because it rules out more cells.
            after.chars().all(|wanted| start.next() == Some(wanted))
                && before
                    .chars()
                    .rev()
                    .all(|wanted| end.next() == Some(wanted))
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
            self.ends = Some((node, tabs.ends(node)));
        }
        let (_, ends) = self.ends.as_ref()?;
        ends[side].get(at as usize).copied()
    }
    /// Its cell. Only an id with a label of its own needs a list.
    pub fn end(&mut self, tabs: &Tabs, node: u32, side: usize, at: u32) -> Cell {
        match self.end_of(tabs, node, side, at) {
            None => Cell::Nothing,
            Some(End::Unknown(id)) if individual_label(&string(tabs, id)).is_some() => {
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
    fn items<'a>(&'a self, cell: &'a Cell) -> &'a [Cell] {
        match cell {
            Cell::List(list) => &self.lists[*list as usize].items,
            Cell::Nothing => &[],
            _ => std::slice::from_ref(cell),
        }
    }
    pub fn is(&self, cell: Cell) -> Is {
        match cell {
            Cell::Given(text) => self.given.texts[text as usize].is,
            _ => Is::Text,
        }
    }

    pub fn text<'a>(&'a self, tabs: &'a Tabs, cell: Cell) -> Cow<'a, str> {
        match cell {
            Cell::Nothing => "".into(),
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
            Cell::Text(_) | Cell::Hash(..) => false,
            Cell::Id(id) => tabs.document.text(id).is_some_and(|id| id == ""),
            _ => self.text(tabs, cell).is_empty(),
        }
    }
    fn item_text<'a>(&'a self, tabs: &'a Tabs, item: Cell) -> Cow<'a, str> {
        let text = self.text(tabs, item);
        match item {
            Cell::Id(_) => individual_label(&text).map_or(text, Cow::from),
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
                    || needle.may_join
                        && needle.is_across(&string(tabs, algorithm), &string(tabs, value))
            }
            Cell::Given(text) => self.given.texts[text as usize].lower.contains(needle.text),
            Cell::List(_) if !needle.may_join => self.items(&cell).iter().any(|&item| match item {
                Cell::Id(_) => self
                    .item_text(tabs, item)
                    .to_lowercase()
                    .contains(needle.text),
                _ => self.holds(tabs, item, needle),
            }),
            _ => self.text(tabs, cell).to_lowercase().contains(needle.text),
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
                    let GivenText { value: end, is, .. } = self.given.texts[text as usize];
                    visit(&value[..end], is == Is::Identifier)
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

    /// Adds the parts of a cell as src/kernel/rows.ts reads them.
    pub fn draw(
        &self,
        tabs: &Tabs,
        tab: u8,
        column: usize,
        row: u32,
        cell: Cell,
        batch: &mut Batch,
    ) {
        match (&TABS[tab as usize][column].1, cell) {
            (Reads::Given, _) | (Reads::Product, Cell::Nothing | Cell::List(_)) => {}
            // The place of the property in SUMMARY.
            (Reads::Summary, Cell::Text(_)) => {
                let object = tabs.node(row).object();
                let place = SUMMARY
                    .iter()
                    .position(|&property| tabs.text(object, property).is_some());
                batch.part([&self.text(tabs, cell), ""], place.unwrap_or(0) as u32)
            }
            // 1 and 2 for the property that holds the id, 0 for none.
            (Reads::Id, Cell::Id(_)) => batch.part(
                [&self.text(tabs, cell), ""],
                if tabs.node(row).object().text("spdxId").is_some() {
                    1
                } else {
                    2
                },
            ),
            (_, Cell::Number(number)) => batch.part(["", ""], number),
            (_, Cell::FirstLine(text)) => batch.part([&string(tabs, text), ""], 0),
            (_, Cell::Hash(algorithm, _)) => batch.part(
                [&self.text(tabs, cell), ""],
                string(tabs, algorithm).encode_utf16().count() as u32 + 2,
            ),
            (Reads::Hashes, _) => {
                for hash in self.items(&cell).as_chunks::<2>().0 {
                    let lead = if hash[0] == Cell::Nothing {
                        String::new()
                    } else {
                        format!("{}: ", self.text(tabs, hash[0]))
                    };
                    batch.part(
                        [&format!("{lead}{}", self.text(tabs, hash[1])), ""],
                        lead.encode_utf16().count() as u32,
                    );
                }
            }
            (Reads::Notice, _) => self
                .items(&cell)
                .iter()
                .for_each(|&item| batch.part([&self.text(tabs, item), ""], 0)),
            (
                Reads::References(_)
                | Reads::Joined(_)
                | Reads::Dependencies
                | Reads::Packages
                | Reads::From
                | Reads::To
                | Reads::Product,
                _,
            ) => self.draw_chips(tabs, cell, batch),
            _ => batch.part(
                [&self.text(tabs, cell), ""],
                matches!(cell, Cell::Id(_)) as u32,
            ),
        }
    }
}

fn string(tabs: &Tabs, text: TextId) -> Cow<'_, str> {
    tabs.document
        .text(text)
        .expect("a cell has a text of its document")
        .to_str()
}
