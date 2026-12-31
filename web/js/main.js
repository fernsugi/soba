// Starts Soba in the browser. The words come first, so every other part finds them in your language.
import { savedLanguage, say, useLanguage } from './words.js';

const root = document.getElementById('soba');
await useLanguage(savedLanguage());
// Never inside another page: someone could lay a trick over the buttons.
if (window.top !== window.self) root.textContent = say('Please open Soba in its own window.');
else {
  const [{ CONFIG }, { start }, { LookAround }, { Google, values }, { memory, Store }] = await Promise.all([import('../config.js'), import('./app.js'), import('./friends.js'), import('./google.js'), import('./store.js')]);
  const google = new Google(values(CONFIG, location.hash));
  if (google.ready) google.prepare().catch(() => {}); // If it fails, signing in tries again and says why.
  const store = new Store({ google, demo: () => new LookAround(() => store.isDemo && store.quietRefresh()), memory: memory() });
  // The short way from a video or a post: …/#look opens “Just look around” right away. It counts only once, so the next loading starts like always.
  if (location.hash === '#look') { history.replaceState(null, '', location.pathname + location.search); store.openDemo(); }
  start(store, root);
}
