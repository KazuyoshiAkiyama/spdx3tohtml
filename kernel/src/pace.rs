//! How long work that JS waits for goes on before the page can react.

use std::cell::Cell;
use std::future::poll_fn;
use std::rc::Rc;
use std::task::Poll;

/// The work of a step, about in bytes of text.
const STEP: usize = 1 << 21;

/// The work since the last step ended.
#[derive(Clone, Default)]
pub struct Pace(Rc<Cell<usize>>);

impl Pace {
    pub fn add(&self, work: usize) {
        self.0.set(self.0.get() + work);
    }
    /// Ends the step if it did enough.
    pub async fn rest(&self) {
        // An item without a text costs time too.
        self.add(64);
        if self.0.get() < STEP {
            return;
        }
        self.0.set(0);
        let mut is_over = false;
        poll_fn(|_| match std::mem::replace(&mut is_over, true) {
            true => Poll::Ready(()),
            false => Poll::Pending,
        })
        .await;
    }
}
