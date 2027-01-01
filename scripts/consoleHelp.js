// Help panel beside the console: shows the documentation of whichever program is running.
// Hidden (via the `hidden` attribute) when that program has no help topic or is in `skip`;
// the layout CSS additionally hides it when there is no room for it.

import { AppEvents } from './utils.js';
import { loadHelp, hasTopic, renderTopic } from './helpDocs.js';

export const ConsoleHelp = {
    init(el, { skip = [] } = {}) {
        let current = null;

        AppEvents.on('console:program', async ({ name }) => {
            current = name;
            const help = await loadHelp();
            if (current !== name) return; // Superseded while loading.

            el.hidden = skip.includes(name) || !hasTopic(help, name);
            el.innerHTML = el.hidden ? '' : renderTopic(help, name);
            el.scrollTop = 0;
        });
    },
};
