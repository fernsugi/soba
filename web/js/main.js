// Starts Soba in the browser. The words come first, so every other part finds them in your language.
import { savedLanguage, say, useLanguage } from './words.js';

const root = document.getElementById('soba');
await useLanguage(savedLanguage());
// Never inside another page: someone could lay a trick over the buttons.
if (window.top !== window.self) root.textContent = say('Please open Soba in its own window.');
else {
  const [{ CONFIG }, { start }, { DemoSheet }, { Google, values }, { memory, Store }, { Tabs }] = await Promise.all([import('../config.js'), import('./app.js'), import('./demo.js'), import('./google.js'), import('./store.js'), import('./tabs.js')]);
  const google = new Google(values(CONFIG, location.hash));
  if (google.ready) google.prepare().catch(() => {}); // If it fails, signing in tries again and says why.
  const store = new Store({ google, demo: () => new DemoSheet(), memory: memory() });
  start(store, root);
  if (google.ready && globalThis.BroadcastChannel) new Tabs({ store, channel: new BroadcastChannel('soba') }).join();
}
