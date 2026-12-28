// A new Soba tab asks the ones that are open already for Google’s key, so you don’t sign in again. The key goes from page to page, and nobody saves it.

/**
 * `channel` reaches the other tabs of this browser. Only pages from the same web address can hear it.
 * An open tab answers only while it is signed in to the very sheet this browser remembers. After “Sign out” nobody answers.
 */
export class Tabs {
  #waiting = null;
  constructor({ store, channel, wait = 250 }) {
    Object.assign(this, { store, channel, wait });
    channel.onmessage = ({ data }) => {
      if (data?.ask) { const pass = store.pass(); if (pass) channel.postMessage({ to: data.ask, pass }); }
      else if (data?.to && data.to === this.#waiting?.id) this.#waiting.found.push(data.pass);
    };
  }
  /** Comes in with the key of an open tab. Is there none? Then you see the first page, like always. */
  join() { return this.store.join(() => this.#ask()); }
  async #ask() {
    const mine = this.#waiting = { id: crypto.randomUUID(), found: [] };
    this.channel.postMessage({ ask: mine.id });
    await new Promise((ok) => { setTimeout(ok, this.wait); });
    this.#waiting = null;
    // Two people are in, each in their own tab? Then Soba doesn’t guess who you are.
    return new Set(mine.found.map((x) => x?.who)).size === 1 ? mine.found.sort((a, b) => b.until - a.until)[0] : null;
  }
}
