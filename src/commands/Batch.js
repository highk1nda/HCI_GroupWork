
/**
 * Groups multiple object changes into one undoable action.
 * Runs commands in order and undoes them in reverse order.
 */
export class BatchCommand {
  constructor(commands, label, source) {
    this.commands = commands;
    this.label = label;
    this.source = source;
  }

  // Executes all commands in order
  do() {
    for (const command of this.commands) {
      command.do();
    }
  }

  // Undoes all commands in reverse order
  undo() {
    for (const command of [...this.commands].reverse()) {
      command.undo();
    }
  }
}
