// Starts Soba in the browser. The words come first, so every other part finds them in your language.
import { language, say, speak } from './words.js';

const root = document.getElementById('soba');
await speak();
document.documentElement.lang = language;
// Never inside another page: someone could lay a trick over the buttons.
if (window.top !== window.self) root.textContent = say('Please open Soba in its own window.');
else {
  const [{ CONFIG }, { start }, { DemoSheet }, { Google, values }, { memory, Store }] = await Promise.all([import('../config.js'), import('./app.js'), import('./demo.js'), import('./google.js'), import('./store.js')]);
  const google = new Google(values(CONFIG, location.hash));
  if (google.ready) google.prepare().catch(() => {}); // If it fails, signing in tries again and says why.
  start(new Store({ google, demo: () => new DemoSheet(), memory: memory() }), root);
}
