import { userState } from './userState.js';
import { AppEvents, isTouchDevice } from './utils.js';

const emptyArgs = () => ({ positional: [], named: {} });

// Numbers stay numbers, everything else stays a string.
const parseValue = (value) => {
    const num = parseFloat(value);
    return isNaN(num) ? value : num;
};

export const Console = {
    // --- Program registry ---
    // Every public program belongs to exactly one category; the dropdown, browsing, autocomplete
    // and the help index are all derived from these lists.
    programCategories: {
        'Simulations': ['boids', 'evoltree', 'gameoflife', 'gravitysim', 'mandelbrot'],
        'Games':       ['bonsai', 'glideroflife', 'gliderpong', 'wordweaver'],
        'Broadcast':   ['fractal', 'radio', 'stream', 'tv'],
        'Utilities':   ['chat', 'eliza', 'help', 'img', 'ip', 'nasa', 'read', 'stats', 'sun', 'txt'],
    },
    // Hidden from the dropdown and browsing, but still in autocomplete and help.
    hiddenPrograms: ['chat', 'ip', 'nasa', 'read', 'sun', 'txt'],
    // Private: runnable by name only (not in dropdown, browsing, autocomplete or help).
    privatePrograms: ['note', 'radar', 'remote', 'store'],
    defaultProgram: 'help',

    get publicPrograms() {
        return Object.values(this.programCategories).flat();
    },
    get availablePrograms() {
        return [...this.publicPrograms, ...this.privatePrograms];
    },
    get browsablePrograms() {
        return this.publicPrograms.filter(p => !this.hiddenPrograms.includes(p));
    },
    isProgram(name) {
        return this.availablePrograms.includes(name);
    },

    // --- State ---
    currentProgram: null,
    currentProgramArgs: null,
    loadId: 0, // Increments per load, so a slow import can tell it has been superseded.
    activeProgram: null,
    currentSuggestion: '',
    commandHistory: [],
    historyIndex: -1,

    // --- DOM Elements ---
    windowEl: null,
    screenEl: null,
    inputEl: null,
    suggestionEl: null,
    dropdownBtn: null,
    programListEl: null,

    // --- Command and URL parsing ---
    parseCommand(input) {
        const parts = input.trim().split(/[ \t]+/);
        const command = parts.shift() || '';
        const args = emptyArgs();

        while (parts.length > 0) {
            const current = parts.shift();
            if (current.startsWith('-')) {
                const key = current.replace(/^--?/, '');
                // A following part that isn't itself a flag is this flag's value; otherwise it's boolean.
                args.named[key] = (parts.length > 0 && !parts[0].startsWith('-'))
                    ? parseValue(parts.shift())
                    : true;
            } else {
                args.positional.push(current);
            }
        }
        return { command, args };
    },

    // URL form: ?<mode>=<program>&arg=<positional>&arg=...&<named>=<value>...
    // mode is 'start' (interactive console) or 'run' (view-only).
    parseUrl(params, mode) {
        const program = params.get(mode);
        if (!program) return null;

        const args = emptyArgs();
        args.positional = params.getAll('arg');
        for (const [key, value] of params.entries()) {
            if (key !== mode && key !== 'arg') args.named[key] = parseValue(value);
        }
        return { program, args };
    },

    buildUrl(mode, program = this.currentProgram, args = this.currentProgramArgs || emptyArgs()) {
        if (!program) return '';
        const params = new URLSearchParams({ [mode]: program });
        args.positional.forEach(p => params.append('arg', p));
        for (const [key, value] of Object.entries(args.named)) {
            params.set(key, String(value));
        }
        return `/console?${params.toString()}`;
    },

    // --- Setup ---
    // Binds the screen only; enough for view-only pages.
    mount() {
        this.windowEl = document.getElementById('console-window');
        this.screenEl = document.getElementById('console-screen');
    },

    // Binds the full interactive console and loads the first program.
    init(initialProgram = null, initialArgs = null) {
        this.mount();
        this.inputEl = document.getElementById('program-input');
        this.suggestionEl = document.getElementById('console-suggestion');
        this.dropdownBtn = document.getElementById('current-program-btn');
        this.programListEl = document.getElementById('program-list');

        const on = (id, handler) => document.getElementById(id)?.addEventListener('click', handler);
        on('restart-program', () => this.restartCurrentProgram());
        on('current-program-btn', () => this.programListEl.classList.toggle('show'));
        on('next-program', () => this.browse(1));
        on('open-fullscreen-console-btn', () => this.navigate('start'));
        on('open-fullscreen-program-btn', () => this.navigate('run'));

        this.inputEl.addEventListener('input', () => {
            this.inputEl.style.height = 'auto';
            if (this.inputEl.scrollHeight > 24) {
                this.inputEl.style.height = this.inputEl.scrollHeight + 'px';
            }
            this.updateSuggestion();
        });

        this.inputEl.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowUp') { e.preventDefault(); this.navigateHistory('up'); }
            if (e.key === 'ArrowDown') { e.preventDefault(); this.navigateHistory('down'); }
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                this.runCommand(this.inputEl.value);
                this.inputEl.value = '';
                this.inputEl.style.height = '';
                this.updateSuggestion();
            }
            if (e.key === 'Tab' && this.currentSuggestion) {
                e.preventDefault();
                this.inputEl.value = this.currentSuggestion;
                this.updateSuggestion();
            }
        });

        this.inputEl.addEventListener('blur', () => this.clearSuggestion());

        // Any element anywhere on the page with data-cmd="<command>" runs that command when clicked.
        document.addEventListener('click', (e) => {
            if (this.programListEl && !e.target.matches('.dropdown-btn')) {
                this.programListEl.classList.remove('show');
            }

            const link = e.target.closest('[data-cmd]');
            if (!link) return;
            e.preventDefault();
            this.runCommand(link.dataset.cmd);
            this.windowEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });

        this.populateDropdown();

        let program = this.defaultProgram;
        let args = initialArgs || emptyArgs();
        if (initialProgram && this.isProgram(initialProgram)) {
            program = initialProgram;
        } else if (initialProgram) {
            console.warn(`Initial program "${initialProgram}" not found. Defaulting to "${program}".`);
            args = emptyArgs();
        }
        this.loadProgram(program, args);

        if (!isTouchDevice()) {
            this.inputEl.focus();
        }
    },

    // --- Running commands ---
    // The single entry point for text commands: typed input and data-cmd links alike.
    runCommand(input) {
        const commandString = input.trim();
        if (!commandString) return;

        this.addToHistory(commandString);
        this.historyIndex = -1;

        // A leading slash is a site path: navigate there.
        if (commandString.startsWith('/')) {
            window.location.href = commandString;
            return;
        }

        const { command, args } = this.parseCommand(commandString);
        if (this.isProgram(command)) {
            this.loadProgram(command, args);
        } else {
            console.warn(`Program "${command}" not found.`);
        }
    },

    async loadProgram(programName, args = emptyArgs()) {
        const loadId = ++this.loadId;
        this.activeProgram?.unload?.();
        this.activeProgram = null;
        this.screenEl.style.cssText = '';
        this.screenEl.innerHTML = '';

        this.currentProgram = programName;
        this.currentProgramArgs = args;
        if (this.dropdownBtn) this.dropdownBtn.textContent = programName;

        if (!this.privatePrograms.includes(programName)) {
            userState.set('lastProgram', programName);
            userState.set('lastProgramArgs', args);
        }

        // Announce before the (possibly slow) import so listeners can update right away.
        AppEvents.emit('console:program', { name: programName, args });

        try {
            const programModule = await import(`./programs/${programName}.js`);
            // Another program may have been requested while this one was loading.
            if (loadId !== this.loadId) return;

            if (typeof programModule.default?.init === 'function') {
                this.activeProgram = programModule.default;
                this.activeProgram.init(this.screenEl, args);
            } else {
                console.error(`Program "${programName}" does not have a valid default export.`);
            }
        } catch (error) {
            console.error(`Failed to load or run program: ${programName}`, error);
            this.screenEl.innerHTML = `<p style="color:red;padding:1em;">Error loading ${programName}.</p>`;
        }
    },

    restartCurrentProgram() {
        this.loadProgram(this.currentProgram, this.currentProgramArgs);
    },

    browse(direction) {
        const programs = this.browsablePrograms;
        const idx = programs.indexOf(this.currentProgram);
        this.loadProgram(programs[(idx + direction + programs.length) % programs.length]);
    },

    navigate(mode) {
        const url = this.buildUrl(mode);
        if (url) window.location.href = url;
    },

    // --- Dropdown ---
    populateDropdown() {
        if (!this.programListEl) return;
        this.programListEl.innerHTML = '';

        for (const [category, programs] of Object.entries(this.programCategories)) {
            const visible = programs.filter(p => !this.hiddenPrograms.includes(p));
            if (visible.length === 0) continue;

            const label = document.createElement('span');
            label.className = 'dropdown-category-label';
            label.textContent = category;
            this.programListEl.appendChild(label);

            for (const program of visible) {
                const item = document.createElement('a');
                item.href = '#';
                item.textContent = program;
                item.addEventListener('click', (e) => {
                    e.preventDefault();
                    this.loadProgram(program);
                    this.programListEl.classList.remove('show');
                });
                this.programListEl.appendChild(item);
            }
        }
    },

    // --- Autocomplete ---
    updateSuggestion() {
        const inputText = this.inputEl.value.trim().toLowerCase();
        const matches = inputText ? this.publicPrograms.filter(p => p.startsWith(inputText)) : [];

        // Complete up to the longest prefix shared by all matches.
        let common = matches[0] || '';
        for (const match of matches) {
            let j = 0;
            while (j < common.length && common[j] === match[j]) j++;
            common = common.slice(0, j);
        }

        if (common && common !== inputText) {
            this.currentSuggestion = common;
            this.suggestionEl.textContent = common;
        } else {
            this.clearSuggestion();
        }
    },

    clearSuggestion() {
        this.currentSuggestion = '';
        this.suggestionEl.textContent = '';
    },

    // --- History ---
    addToHistory(command) {
        if (!command || command === this.commandHistory[0]) return;
        this.commandHistory.unshift(command);
        if (this.commandHistory.length > 50) this.commandHistory.pop();
    },

    navigateHistory(direction) {
        if (direction === 'up' && this.historyIndex < this.commandHistory.length - 1) this.historyIndex++;
        if (direction === 'down' && this.historyIndex > -1) this.historyIndex--;

        this.inputEl.value = this.historyIndex >= 0 ? this.commandHistory[this.historyIndex] : '';
        this.inputEl.focus();
        this.inputEl.selectionStart = this.inputEl.selectionEnd = this.inputEl.value.length;
        this.clearSuggestion();
    },
};
