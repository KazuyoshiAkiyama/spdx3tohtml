//! Long work in steps, for a caller with one thread that has to do other things in between: each `pause` ends a poll.

use core::task::Poll;

pub async fn pause() {
    let mut is_over = false;
    core::future::poll_fn(|_| if core::mem::replace(&mut is_over, true) { Poll::Ready(()) } else { Poll::Pending }).await
}

/// Pauses when enough is done. An item is at most about 100 ns of work.
#[derive(Default)]
pub struct Pace {
    done: usize,
}

impl Pace {
    pub async fn did(&mut self, items: usize) {
        self.done += items;
        if self.done >= 1 << 17 {
            self.done = 0;
            pause().await;
        }
    }
}
