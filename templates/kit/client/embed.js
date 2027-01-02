// @ts-check
// Comments on any page of the site, as Disqus puts them:
//
//   <section data-comments="my-first-post"></section>
//   <script type="module" src="/kit/client/embed.js"></script>
//
// Each element's data-comments names its thread: letters, digits and
// . _ / - (at most 200). Two elements with the same name show the same
// comments.

import { mount, lock_builtins } from '../firmamentum/index.js';
import { Me, Public_Site, Thread } from '../shared/types.js';
import { app, NOT_REFRESHED } from './shell.js';
import { Comments_Box, box_props } from './comments.js';

lock_builtins();
const site = await app.get('/api/site', Public_Site);
if (site.ok && site.value.Features.includes('Comments')) {
  app.site = site.value;
  /** @type {{ element: Element, thread: string, shown: any }[]} */
  const boxes = [];
  for (const element of document.querySelectorAll('[data-comments]')) {
    const thread = element.getAttribute('data-comments') ?? '';
    if (!Thread.valid(thread)) {
      element.textContent = `Comments: "${thread}" is not a thread name (letters, digits and . _ / -).`;
      continue;
    }
    boxes.push({ element, thread, shown: null });
  }
  const load = async () => {
    const me = await app.get('/api/account/me', Me);
    if (me.ok || app.me === null) app.me = me.ok ? me.value : Me.make({ Signed_In: false, Name: '', Display: '', Admin: false });
    let problem = me.ok ? '' : NOT_REFRESHED;
    for (const b of boxes) {
      const props = await box_props(b.thread);
      if (!props.ok) {
        // A box already there stays as it was, with what is typed in it.
        if (b.shown) problem = NOT_REFRESHED;
        else b.element.textContent = props.problem;
        continue;
      }
      if (b.shown) b.shown.set_props(props.value);
      else b.shown = mount(Comments_Box, props.value, b.element);
    }
    return problem;
  };
  app.reload = load;
  await load();
}
