import { Mouse, Keyboard } from './utils.js';
import { startFuzzyEca, updateCanvasArea } from './fuzzyECA.js';
import { Eye, TextField } from './observerEye.js';
import { rocketInit, rocket, Smoke } from './rocket.js';
import { threebodyInit, threebody } from './threebody.js';
import { paperInit, paper } from './paper.js';
import { showQuote } from './quotes.js';
import { Console } from './console.js';
import { ConsoleHelp } from './consoleHelp.js';
import { Blackboard } from './blackboard.js';
import { userState } from './userState.js';

// This function runs once the entire HTML document has been loaded.
document.addEventListener('DOMContentLoaded', () => {
    // Must run before any module that reads userState (e.g. Eye)
    userState.init();

    // --- Initialize imported utilities ---
    Mouse.init();
    Keyboard.init();
    
    // --- Add event listeners for interactive elements ---
    document.getElementById('rocket-placeholder').addEventListener('click', (event) => {
        event.preventDefault();
        rocketInit();
    });

    document.getElementById('threebody-link').addEventListener('click', (event) => {
        event.preventDefault();
        threebodyInit();
    });

    const paperEl = document.getElementById('paper-placeholder');
    ['click', 'mouseenter'].forEach(evt => 
        paperEl.addEventListener(evt, (event) => {
            event.preventDefault();
            paperInit();
        })
    );

    // --- Initialize all modules ---
    startFuzzyEca();
    Blackboard.init();
    Eye.start();
    
    // Start the console with the program in the URL (?run=...), else resume the last session
    // (if recent), else the default program. The help panel must listen before the first load.
    // `read` shows the section links' texts, where its own help would only distract.
    ConsoleHelp.init(document.getElementById('console-help'), { skip: ['read'] });

    const DAY_MS = 24 * 60 * 60 * 1000;
    const fromUrl = Console.parseUrl(new URLSearchParams(window.location.search), 'run');
    const resumeLastSession = userState.gap !== null && userState.gap < DAY_MS;
    const lastProgram = resumeLastSession ? userState.get('lastProgram') : null;

    if (fromUrl) {
        Console.init(fromUrl.program, fromUrl.args);
    } else if (lastProgram) {
        Console.init(lastProgram, userState.get('lastProgramArgs'));
    } else {
        Console.init('gameoflife');
    }

    setTimeout(showQuote, 100);

    // [3D] button — lazily load Three.js only when needed.
    // Hidden when running inside the 3D wall iframe to prevent infinite nesting.
    if (window.self === window.top) {
        document.getElementById('enter-space').addEventListener('click', async () => {
            const { enterSpace } = await import('./space/space.js');
            enterSpace();
        });
    } else {
        document.getElementById('enter-space').style.display = 'none';
    }

    // Start the master animation loop
    mainAnimId = requestAnimationFrame(mainLoop);
});


// --- Master Animation Loop ---
let mainAnimId;
let lastTime = 0;

export function pauseMain()  { cancelAnimationFrame(mainAnimId); }
export function resumeMain() { mainAnimId = requestAnimationFrame(mainLoop); }
// Timers to control update frequency
let fuzzyEcaTimer = 0;
let eyeTimer = 0;
let textFieldTimer = 0;

function mainLoop(currentTime) {
    mainAnimId = requestAnimationFrame(mainLoop);

    const deltaTime = (currentTime - lastTime) / 1000 || 0;
    lastTime = currentTime;

    // --- Call update functions for each module ---
    fuzzyEcaTimer += deltaTime;
    if (fuzzyEcaTimer > 1 / 6) {
        updateCanvasArea();
        fuzzyEcaTimer = 0;
    }

    eyeTimer += deltaTime;
    if (eyeTimer > 1 / 10) {
        Eye.update();
        eyeTimer = 0;
    }
    
    textFieldTimer += deltaTime;
    if (textFieldTimer > 1) {
        TextField.update();
        textFieldTimer = 0;
    }

    Blackboard.update();

    if (threebody && threebody.running) {
        threebody.update(deltaTime);
    }
    
    if (rocket && rocket.active) {
        rocket.update(deltaTime);
    }

    if (paper && paper.active) {
        paper.update(deltaTime);
    }

    Mouse.update();
}

// Mousemove event for the radial gradient background effect
window.addEventListener('mousemove', e => {
    document.body.style.setProperty('--mouse-x', e.clientX + 'px');
    document.body.style.setProperty('--mouse-y', e.clientY + 'px');
});