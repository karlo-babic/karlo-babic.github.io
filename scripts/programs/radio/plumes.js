/**
 * Plumes: a cellular automaton of coloured cells rising from a floor.
 *
 * Cells are RGBA pixels (0 is empty), so the grid is also the image. Each
 * generation a cell takes the colour of the cell below it or, less often, of a
 * diagonal neighbour below, and the higher it is the likelier it dies. Cells
 * keep the colour they were born with, so the picture is a rising record of
 * what was played. The bottom rows are the floor, and the row just above it
 * feeds the plumes; cells placed there fade in place.
 */

const FLOOR_DECAY = 0.35; // chance per generation that a floor cell goes out
const LINE_DECAY = 0.4;   // the same for the row that feeds the plumes

/** An opaque colour as one pixel of an RGBA buffer (0xAABBGGRR on little-endian machines). */
export function hsl(h, s, l) {
    const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
    const channel = n => {
        const k = (n + h / 30) % 12;
        return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    };
    return ((255 << 24) | (channel(4) << 16) | (channel(8) << 8) | channel(0)) >>> 0;
}

export class Plumes {
    constructor(cols, rows) {
        this.cols = cols;
        this.rows = rows;
        this.floor = rows - Math.max(1, Math.ceil(rows * 0.05)); // first row of the floor
        this.line = Math.max(0, this.floor - 1);                 // the row that feeds the plumes
        this.cells = new Uint32Array(cols * rows);
        this.pixels = new Uint8ClampedArray(this.cells.buffer);
    }

    /** Light cells in columns [x0, x1) and rows [y0, y1), each with probability `density`. */
    fill(x0, x1, y0, y1, colour, density = 1) {
        for (let y = Math.max(0, y0); y < Math.min(this.rows, y1); y++) {
            for (let x = Math.max(0, Math.floor(x0)); x < Math.min(this.cols, Math.ceil(x1)); x++) {
                if (Math.random() < density) this.cells[y * this.cols + x] = colour;
            }
        }
    }

    /**
     * One generation. spread: how readily plumes branch sideways; fade: how
     * soon they die out. Rows are updated top-down in place: each row reads
     * only the row below it, which has not been updated yet.
     */
    step({ spread, fade }) {
        const { cols, rows, cells, line } = this;
        for (let y = 0; y < rows; y++) {
            const row = y * cols;
            if (y >= line) {
                const decay = y === line ? LINE_DECAY : FLOOR_DECAY;
                for (let i = row; i < row + cols; i++) if (cells[i] && Math.random() < decay) cells[i] = 0;
                continue;
            }
            const below = row + cols;
            const depth = (3 * y) / rows; // 0 at the top
            for (let x = 0; x < cols; x++) {
                const up = cells[below + x];
                if (up) {
                    cells[row + x] = Math.random() * depth < fade ? 0 : up;
                    continue;
                }
                const left = x > 0 ? cells[below + x - 1] : 0;
                const right = x < cols - 1 ? cells[below + x + 1] : 0;
                const parent = Math.random() < 0.5 ? left || right : right || left;
                cells[row + x] = parent && Math.random() * depth < spread ? parent : 0;
            }
        }
    }
}
