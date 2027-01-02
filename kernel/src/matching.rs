//! Which element of the older document is which one of the document that is shown, with the rules of test/today/diff-match.ts.

use crate::groups::Groups;
use crate::pace::Pace;
use crate::purl::PurlParts;
use crate::seeded::Seeded;
use crate::side::{Fingerprint, Keys, Side};
use crate::source::Source;
use crate::tabs::Tabs;
use spdx3_rs::Text;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Basis {
    SpdxId,
    PackageUrl,
    Name,
    Content,
    Root,
}

/// How `Matching::pair_groups` finds pairs in a group.
#[derive(Clone, Copy)]
enum Way {
    /// The one element that is left on each side.
    Last,
    /// The elements whose fingerprint no other one has.
    Unique(Fingerprint),
    /// Any of those that look alike.
    Interchangeable,
}

/// The elements of both sides with the same key.
type Group = [Vec<u32>; 2];

pub struct Matching {
    pub old: Side,
    pub now: Side,
    /// Node of the older document -> its partner.
    pub partners: Vec<Option<u32>>,
    /// Node of the shown document -> how its partner was found.
    pub bases: Vec<Option<Basis>>,
}

impl Matching {
    pub async fn new(
        older: Rc<Tabs>,
        shown: Rc<Tabs>,
        value_classes: Rc<HashSet<String, Seeded>>,
    ) -> Matching {
        let pace = Pace::default();
        let old = Source::new(older, value_classes.clone());
        let now = Source::new(shown.clone(), value_classes);
        let mut matching = Matching {
            partners: vec![None; old.tabs.node_end()],
            bases: vec![None; now.tabs.node_end()],
            old: Side::new(old, Some(shown), pace.clone()).await,
            now: Side::new(now, None, pace).await,
        };
        matching.pair_all().await;
        matching.old.forget_references();
        matching.now.forget_references();
        matching
    }

    fn pair(&mut self, was: u32, is: u32, by: Basis) {
        self.partners[was as usize] = Some(is);
        self.bases[is as usize] = Some(by);
        let [old_id, new_id] = [(&self.old, was), (&self.now, is)]
            .map(|(side, node)| side.source.tabs.node(node).id().map(Text::id));
        self.old.close(was, new_id);
        self.now.close(is, old_id);
    }

    async fn pair_all(&mut self) {
        if let (Some(was), Some(is)) = (self.old.source.root(), self.now.source.root()) {
            let is_same = {
                let [old, now] = [(&self.old, was), (&self.now, is)]
                    .map(|(side, node)| side.source.tabs.node(node).id());
                old == now
            };
            self.pair(was, is, if is_same { Basis::SpdxId } else { Basis::Root });
        }
        self.pair_by_id(|old, was, now, is| {
            let name = old.type_and_name(was);
            name.is_some() && name == now.type_and_name(is)
        })
        .await;
        self.pair_by(Basis::Name, Keys::NameWithoutPurl, true).await;
        let purls: [fn(&PurlParts) -> String; 3] = [
            |purl| format!("{}@{}{}", purl.path, purl.version, purl.rest),
            |purl| format!("{}{}", purl.path, purl.rest),
            |purl| purl.path.clone(),
        ];
        for of in purls {
            self.pair_by(Basis::PackageUrl, Keys::Purl(of), false).await;
        }
        for keys in [
            Keys::NamePurposeAndVersion,
            Keys::NameAndPurpose,
            Keys::Name,
        ] {
            self.pair_by(Basis::Name, keys, false).await;
        }
        let suffices = |old: &Side, was: u32, now: &Side, is: u32| {
            [(old, was), (now, is)].iter().all(|(side, node)| {
                let kind = side.source.tabs.kind(*node);
                !kind.is("simplelicensing_LicenseExpression")
            })
        };
        self.pair_by_id(|old, was, now, is| {
            let has_name = |side: &Side, node| side.type_and_name(node).is_some();
            has_name(old, was) && has_name(now, is) && suffices(old, was, now, is)
        })
        .await;
        self.pair_by(Basis::Content, Keys::Class, true).await;
        self.pair_by_id(suffices).await;
    }

    async fn pair_by_id(&mut self, agree: impl Fn(&Side, u32, &Side, u32) -> bool) {
        let id_hash = |side: &Side, node| {
            let id = side.source.tabs.node(node).id();
            side.hash(&id.map_or("".into(), Text::to_str))
        };
        let mut waiting = Groups::default();
        for is in self.now.unpaired() {
            self.now.pace.rest().await;
            // An element without an id is not found by the empty one.
            if self.now.source.tabs.node(is).id().is_some() {
                waiting.add(id_hash(&self.now, is), is);
            }
        }
        for was in self.old.unpaired() {
            self.old.pace.rest().await;
            let Matching { old, now, .. } = &*self;
            let key = id_hash(old, was);
            waiting.skip(key, |node| !now.is_unpaired[node as usize]);
            let is = waiting.of(key).first().copied();
            let is = is.filter(|&is| agree(old, was, now, is));
            if let Some(is) = is {
                self.pair(was, is, Basis::SpdxId);
            }
        }
    }

    /// Pairs the elements that have a key in common. With `is_identical`, only those that look alike.
    async fn pair_by(&mut self, by: Basis, keys: Keys, is_identical: bool) {
        let olds = self.old.grouped(&self.old.unpaired(), keys).await;
        let news = self.now.grouped(&self.now.unpaired(), keys).await;
        let mut groups: Vec<Group> = Vec::new();
        for (key, _, held) in olds.lists {
            let found = news.of(key);
            if !found.is_empty() {
                groups.push([held, found.to_vec()]);
            }
        }
        drop(news);
        let ways = [
            Way::Unique(Fingerprint::Whole),
            Way::Unique(Fingerprint::Properties),
            Way::Unique(Fingerprint::Incoming),
            Way::Interchangeable,
            Way::Last,
        ];
        let ways = match (is_identical, by) {
            (false, _) => &ways[..],
            (true, Basis::Content) => &[ways[0], ways[3]],
            (true, _) => &ways[..1],
        };
        if !is_identical {
            self.pair_groups(&mut groups, Way::Last, by, keys).await;
        }
        'again: while !groups.is_empty() {
            for &way in ways {
                if self.pair_groups(&mut groups, way, by, keys).await {
                    continue 'again;
                }
            }
            break;
        }
    }

    /// Whether the way found a pair.
    async fn pair_groups(
        &mut self,
        groups: &mut Vec<Group>,
        way: Way,
        by: Basis,
        keys: Keys,
    ) -> bool {
        let waiting = self.old.unpaired;
        for group in groups.iter_mut() {
            self.old.pace.rest().await;
            if self.open(group) {
                match way {
                    Way::Last => {
                        if let [&[was], &[is]] = [&group[0][..], &group[1][..]] {
                            self.pair(was, is, by);
                        }
                    }
                    Way::Unique(of) => self.pair_unique(group, of, by).await,
                    Way::Interchangeable => self.pair_interchangeable(group, by, keys).await,
                }
            }
        }
        groups.retain_mut(|group| self.open(group));
        self.old.unpaired < waiting
    }

    /// Takes the elements with a partner out of a group. False if a side has none left.
    fn open(&self, [held, found]: &mut Group) -> bool {
        held.retain(|&node| self.old.is_unpaired[node as usize]);
        found.retain(|&node| self.now.is_unpaired[node as usize]);
        !held.is_empty() && !found.is_empty()
    }

    async fn pair_unique(&mut self, [held, found]: &Group, of: Fingerprint, by: Basis) {
        let news = self.now.alike(found, of).await;
        let olds = self.old.alike(held, of).await;
        for (fingerprint, _, olds) in olds.lists {
            if let (&[was], &[is]) = (&olds[..], news.of(fingerprint)) {
                self.pair(was, is, by);
            }
        }
    }

    async fn pair_interchangeable(&mut self, [held, found]: &Group, by: Basis, keys: Keys) {
        let news = self.now.alike(found, Fingerprint::Whole).await;
        let olds = self.old.alike(held, Fingerprint::Whole).await;
        for (fingerprint, _, olds) in olds.lists {
            let mut partners = news.of(fingerprint).iter().copied().peekable();
            for was in olds {
                self.old.pace.rest().await;
                if !self.old.is_unpaired[was as usize] {
                    continue;
                }
                while partners
                    .next_if(|&is| !self.now.is_unpaired[is as usize])
                    .is_some()
                {}
                let Some(&is) = partners.peek() else { break };
                if self.old.whole(was) == self.now.whole(is) {
                    self.pair_together(was, is, by, keys).await;
                }
            }
        }
    }

    /// Elements that look alike are interchangeable only together with their neighbors, so each pair brings its neighbors along.
    async fn pair_together(&mut self, first: u32, partner: u32, by: Basis, keys: Keys) {
        let mut path = Vec::new();
        let mut entered = Some((first, partner));
        loop {
            self.old.pace.rest().await;
            if let Some((was, is)) = entered.take() {
                self.pair(was, is, by);
                let found = self.now.neighbors(is);
                path.push((
                    self.old.neighbors(was),
                    self.now.grouped(&found, keys).await,
                    HashMap::default(),
                ));
            }
            let Some((waiting, found, known)) = path.last_mut() else {
                break;
            };
            let Some(was) = waiting.pop() else {
                path.pop();
                continue;
            };
            if !self.old.is_unpaired[was as usize] {
                continue;
            }
            let fingerprint = self.old.whole(was);
            'keys: for key in self.old.keys_of(was, keys) {
                found.skip(key, |node| !self.now.is_unpaired[node as usize]);
                for &is in found.of(key) {
                    self.now.pace.rest().await;
                    if self.now.is_unpaired[is as usize]
                        && self.now.known_whole(is, known) == fingerprint
                    {
                        entered = Some((was, is));
                        break 'keys;
                    }
                }
            }
        }
    }
}
