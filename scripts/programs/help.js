import { BaseText } from './engines/base_text.js';
import { Console } from '../console.js';
import { loadHelp, renderIndex, renderTopic } from '../helpDocs.js';

const Help = {
    engine: null,

    init: async function(screenEl, args = { positional: [], named: {} }) {
        this.engine = new BaseText(screenEl);
        const engine = this.engine;
        const help = await loadHelp();
        if (this.engine !== engine) return; // Unloaded while loading.

        const topic = args.positional[0] || args.named.topic || null;
        engine.render(topic
            ? renderTopic(help, topic)
            : renderIndex(help, Console.programCategories));
    },

    unload: function() {
        this.engine?.unload();
        this.engine = null;
    },

    onResize: function() {}
};

export default Help;
