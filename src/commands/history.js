// Undo / redo. Every change to the scene goes through history.execute(), so it can be undone.
import { BatchCommand } from './Batch.js';

/** @typedef {import('../types.js').Command} Command */
/** @typedef {{ kind: 'execute'|'undo'|'redo'|'clear', command: Command | null }} HistoryEvent */

/** Undo/redo stacks. Knows nothing about Three.js, so it can be unit-tested on its own. */
export class History {
  constructor(limit = 100) {
    this.limit = limit;
    /** @type {Command[]} oldest first */
    this.undoStack = [];
    /** @type {Command[]} top (last) is the next to redo */
    this.redoStack = [];
    /** @type {((e: HistoryEvent) => void)[]} */
    this.listeners = [];
    /** @type {{ label: string, source: any, commands: Command[] } | null} open batch (one sentence) */
    this.batch = null;
  }

  /**
   * Start collecting: every execute() until endBatch() becomes ONE undo step
   * (a chat / voice sentence like "add a cube and make it red").
   * @param {string} label  shown in Past actions (the sentence itself)
   * @param {import('../types.js').Source} source
   */
  beginBatch(label, source) {
    if (this.batch) this.endBatch();
    this.batch = { label, source, commands: [] };
  }

  /** Close the batch: store its commands as one CompositeCommand. Returns it (or null if empty). */
  endBatch() {
    const b = this.batch;
    this.batch = null;
    if (!b || !b.commands.length) return null;
    const composite = new CompositeCommand(b.commands, b.label, b.source);
    this.push(composite);
    this.emit('execute', composite);
    return composite;
  }

  /** True when there is something to undo. */
  get canUndo() {
    return this.undoStack.length > 0;
  }

  /** True when there is something to redo. */
  get canRedo() {
    return this.redoStack.length > 0;
  }

  /** Run a new command and remember it for undo. @param {Command} cmd */
  execute(cmd) {
    cmd.do();
    if (this.batch) {
      // inside a sentence: run it now, store it later as part of one step
      this.batch.commands.push(cmd);
      return;
    }
    this.push(cmd);
    this.emit('execute', cmd);
  }

  /** Put a finished command on the undo stack. */
  push(cmd) {
    this.undoStack.push(cmd);
    if (this.undoStack.length > this.limit) this.undoStack.shift(); // too long: forget the oldest
    this.redoStack.length = 0; // a new action clears redo
  }

  /** Reverse the latest command and move it to the redo stack. */
  undo() {
    if (this.batch) this.endBatch();
    const cmd = this.undoStack.pop();
    if (!cmd) return;
    cmd.undo();
    this.redoStack.push(cmd);
    this.emit('undo', cmd);
  }

  /** Run the last undone command again. */
  redo() {
    if (this.batch) this.endBatch();
    const cmd = this.redoStack.pop();
    if (!cmd) return;
    cmd.do();
    this.undoStack.push(cmd);
    this.emit('redo', cmd);
  }

  /** Forget everything (used by New and Load). */
  clear() {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.emit('clear', null);
  }

  /** Subscribe to history changes; returns a function that unsubscribes. @param {(e: HistoryEvent) => void} fn */
  onChange(fn) {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }

  /** Tell every subscriber what just happened. */
  emit(kind, command) {
    for (const fn of this.listeners) fn({ kind, command });
  }
}

/**
 * One sentence = one undo step: runs its commands in order, undoes them in reverse.
 * Labelled with the sentence; the swatch shows the first color used, if any.
 */
export class CompositeCommand extends BatchCommand {
  constructor(commands, label, source) {
    super(commands, label, source);
    const n = commands.length;
    this.targetId = n === 1 ? commands[0].targetId ?? commands[0].label : `${n} changes`;
    this.swatch = commands.find((c) => c.swatch)?.swatch;
  }
}

// the one history the whole app shares
export const history = new History(100);
