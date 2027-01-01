// Help documentation: loads data/help.json and renders it to HTML.
// Shared by the `help` program and the help panel beside the console.
//
// help.json maps each program name to { description, usage, details, see_also? } in plain text;
// `_general` holds the intro shown above the index, in HTML.

let helpPromise = null;

export function loadHelp() {
    helpPromise ??= fetch('./data/help.json')
        .then(response => {
            if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
            return response.json();
        })
        .catch(error => {
            console.error('Could not load help data:', error);
            helpPromise = null; // Allow a retry next time.
            return { _general: 'Error: Could not load help data.' };
        });
    return helpPromise;
}

export const hasTopic = (help, topic) => !topic.startsWith('_') && topic in help;

const escapeHtml = (text) => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const helpLink = (topic) => `<a href="#" data-cmd="help ${topic}" class="console-cmd">${topic}</a>`;

// Index of all documented programs, grouped as in `categories` ({ name: [program, ...] }).
export function renderIndex(help, categories) {
    let html = `<div class="help-text">${help._general || ''}</div>`;
    for (const [category, programs] of Object.entries(categories)) {
        const documented = programs.filter(p => hasTopic(help, p));
        if (documented.length === 0) continue;

        html += `<div class="console-section">${category.toUpperCase()}</div>`;
        for (const program of documented) {
            html += `<div class="help-entry"><b>${helpLink(program)}</b>`
                  + `<div class="console-dim">${escapeHtml(help[program].usage)}</div>`
                  + `<div class="console-dim">${escapeHtml(help[program].description)}</div></div>`;
        }
    }
    return html;
}

// Full documentation of one program.
export function renderTopic(help, topic) {
    if (!hasTopic(help, topic)) {
        const suggestion = closestTopic(help, topic);
        const hint = suggestion ? `<br>Did you mean ${helpLink(suggestion)}?` : '';
        return `<span class="console-error">Error: No help topic for '${escapeHtml(topic)}'.</span>${hint}`;
    }

    const { description, usage, details, see_also = [] } = help[topic];
    const section = (title, body) => `<div class="console-section">${title}</div><div class="help-text">${body}</div>`;

    return section('COMMAND', topic)
         + section('DESCRIPTION', escapeHtml(description))
         + section('USAGE', escapeHtml(usage))
         + section('DETAILS', escapeHtml(details))
         + (see_also.length ? section('SEE ALSO', see_also.map(helpLink).join(', ')) : '');
}

function closestTopic(help, topic) {
    let best = null, bestDist = Infinity;
    for (const t of Object.keys(help)) {
        if (!hasTopic(help, t)) continue;
        const d = levenshtein(topic, t);
        if (d < bestDist) { bestDist = d; best = t; }
    }
    return bestDist <= 3 ? best : null;
}

function levenshtein(a, b) {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        let prev = row[0];
        row[0] = i;
        for (let j = 1; j <= b.length; j++) {
            const temp = row[j];
            row[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, row[j], row[j - 1]);
            prev = temp;
        }
    }
    return row[b.length];
}
