const GoToLinePackage = require("../lib/go-to-line-view");
const path = require("path");

describe("GoToLine", () => {
  let editor = null;
  let editorView = null;
  let goToLine = null;

  beforeEach(async () => {
    await lumine.workspace.open(path.join(__dirname, "fixtures", "sample.js"));

    const workspaceElement = lumine.views.getView(lumine.workspace);
    workspaceElement.style.height = "200px";
    workspaceElement.style.width = "1000px";
    jasmine.attachToDOM(workspaceElement);
    editor = lumine.workspace.getActiveTextEditor();
    editorView = lumine.views.getView(editor);
    goToLine = GoToLinePackage.activate();
    editor.setCursorBufferPosition([1, 0]);
  });

  afterEach(async () => {
    await GoToLinePackage.deactivate();
  });

  it("finds the first character through bounded chunks of a long row", async () => {
    jasmine.useRealClock();
    editor.setText(" \t".repeat(300000) + "\u2003value");
    const read = spyOn(editor, "lineTextForBufferRow").and.throwError("Whole-line read");
    try {
      goToLine.miniEditor.setText("1");
      await goToLine.navigate();
      expect(editor.getCursorBufferPosition()).toEqual([0, 600001]);
    } finally {
      read.and.callThrough();
    }
  });

  it("discards pending navigation when the document changes", async () => {
    jasmine.useRealClock();
    editor.setText(" ".repeat(2000000) + "value");
    goToLine.miniEditor.setText("1");
    const pending = goToLine.navigate();
    editor.setText("changed");
    editor.setCursorBufferPosition([0, 2]);
    await pending;
    expect(editor.getCursorBufferPosition()).toEqual([0, 2]);
  });
  it("cancels a long-prefix lookup when the prompt is cancelled", async () => {
    jasmine.useRealClock();
    editor.setText(" ".repeat(2000000) + "value");
    editor.setCursorBufferPosition([0, 0]);
    goToLine.open(editor);
    goToLine.miniEditor.setText("1");
    const pending = goToLine.navigate({ keepOpen: true });
    goToLine.inputDialog.requestCancel();
    await pending;
    expect(editor.getCursorBufferPosition()).toEqual([0, 0]);
  });

  describe("when go-to-line:toggle is triggered", () => {
    it("adds a modal panel", () => {
      expect(goToLine.panel.isVisible()).toBeFalsy();
      lumine.commands.dispatch(editorView, "go-to-line:toggle");
      expect(goToLine.panel.isVisible()).toBeTruthy();
      expect(goToLine.miniEditor.getText()).toBe("");
      expect(goToLine.miniEditor.getPlaceholderText()).toBe("Examples: 12, 12:5, 2:7-4:1");
      expect(goToLine.inputDialog.getInfoMessage()).toContain("commas");
      expect(goToLine.inputDialog.getInfoMessage()).not.toContain("Examples:");
    });

    it("closes the center document from its mini input and dismisses the orphaned prompt", async () => {
      const previousEditor = await lumine.workspace.open();
      await lumine.workspace.open(editor);
      lumine.keymaps.loadBundledKeymaps();
      const keymapPath = path.join(__dirname, "..", "keymaps", "main.json");
      lumine.keymaps.loadKeymap(keymapPath);
      try {
        lumine.commands.dispatch(editorView, "go-to-line:toggle");
        const input = goToLine.miniEditor.element;
        const event = new KeyboardEvent("keydown", {
          key: "w",
          ctrlKey: process.platform !== "darwin",
          metaKey: process.platform === "darwin",
          bubbles: true,
          cancelable: true,
        });
        Object.defineProperty(event, "target", { get: () => input });

        lumine.keymaps.handleKeyboardEvent(event);

        expect(editor.isDestroyed()).toBe(true);
        expect(previousEditor.isDestroyed()).toBe(false);
        expect(lumine.workspace.getCenter().getActivePaneItem()).toBe(previousEditor);
        expect(goToLine.panel.isVisible()).toBe(false);
        expect(goToLine.miniEditor.isDestroyed()).toBe(false);
      } finally {
        lumine.keymaps.removeBindingsFromSource(keymapPath);
      }
    });
  });

  describe("when entering a line number", () => {
    it("only allows digits, colons, dashes, and commas in the mini editor", () => {
      expect(goToLine.miniEditor.getText()).toBe("");
      goToLine.miniEditor.insertText("a");
      expect(goToLine.miniEditor.getText()).toBe("");
      goToLine.miniEditor.insertText("path/file.txt:56");
      expect(goToLine.miniEditor.getText()).toBe("");
      goToLine.miniEditor.insertText(":");
      expect(goToLine.miniEditor.getText()).toBe(":");
      goToLine.miniEditor.setText("");
      goToLine.miniEditor.insertText("4");
      expect(goToLine.miniEditor.getText()).toBe("4");
      goToLine.miniEditor.insertText("-");
      expect(goToLine.miniEditor.getText()).toBe("4-");
      goToLine.miniEditor.insertText(",");
      expect(goToLine.miniEditor.getText()).toBe("4-,");
    });
  });

  describe("when entering multiple items", () => {
    it("creates a cursor for every comma-separated position", () => {
      goToLine.miniEditor.insertText("3,5:2,9:3");
      expect(editor.getCursorBufferPositions()).toEqual([
        [2, 4],
        [4, 1],
        [8, 2],
      ]);
      expect(editor.getCursorBufferPosition()).toEqual([8, 2]);
    });

    it("mixes forward and reversed selections", () => {
      goToLine.miniEditor.insertText("3:8-4:1,6:4-5:2");
      expect(editor.getSelectedBufferRanges()).toEqual([
        [
          [2, 7],
          [3, 0],
        ],
        [
          [4, 1],
          [5, 3],
        ],
      ]);
      expect(editor.getSelections().map((selection) => selection.isReversed())).toEqual([
        false,
        true,
      ]);
      expect(editor.getCursorBufferPosition()).toEqual([4, 1]);
    });

    it("treats the start of an incomplete final range as a cursor", () => {
      goToLine.miniEditor.insertText("3:8,5:3-");
      expect(editor.getSelectedBufferRanges()).toEqual([
        [
          [2, 7],
          [2, 7],
        ],
        [
          [4, 2],
          [4, 2],
        ],
      ]);
    });

    it("ignores an empty trailing item while the comma is being typed", () => {
      goToLine.miniEditor.insertText("3:8,");
      expect(editor.getCursorBufferPositions()).toEqual([[2, 7]]);
    });
  });

  describe("when entering a range", () => {
    it("selects from the start position to the end position", async () => {
      goToLine.miniEditor.insertText("3:8-4:1");
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      expect(editor.getSelectedBufferRange()).toEqual([
        [2, 7],
        [3, 0],
      ]);
      expect(editor.getLastSelection().isReversed()).toBe(false);
      expect(editor.getCursorBufferPosition()).toEqual([3, 0]);
    });

    it("makes a reversed selection when the end is before the start", async () => {
      goToLine.miniEditor.insertText("4:1-3:8");
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      expect(editor.getSelectedBufferRange()).toEqual([
        [2, 7],
        [3, 0],
      ]);
      expect(editor.getLastSelection().isReversed()).toBe(true);
      expect(editor.getCursorBufferPosition()).toEqual([2, 7]);
    });

    it("does not select until the end of the range is typed", () => {
      goToLine.miniEditor.insertText("3:8-");
      expect(editor.getSelectedBufferRange()).toEqual([
        [2, 7],
        [2, 7],
      ]);
      expect(editor.getCursorBufferPosition()).toEqual([2, 7]);
    });
  });

  describe("when typing line numbers (auto-navigation)", () => {
    it("automatically scrolls to the desired line", () => {
      goToLine.miniEditor.insertText("19");
      expect(editor.getCursorBufferPosition()).toEqual([18, 0]);
    });
  });

  describe("when typing line and column numbers (auto-navigation)", () => {
    it("automatically scrolls to the desired line and column", () => {
      goToLine.miniEditor.insertText("3:8");
      expect(editor.getCursorBufferPosition()).toEqual([2, 7]);
    });
  });

  describe("when entering a line number and column number", () => {
    it("moves the cursor to the column number of the line specified", async () => {
      expect(goToLine.miniEditor.getText()).toBe("");
      goToLine.miniEditor.insertText("3:14");
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      expect(editor.getCursorBufferPosition()).toEqual([2, 13]);
    });

    it("centers the selected line", async () => {
      goToLine.miniEditor.insertText("45:4");
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      const rowsPerPage = editor.getRowsPerPage();
      const currentRow = editor.getCursorScreenPosition().row;
      expect(editor.getFirstVisibleScreenRow()).toBe(Math.ceil(currentRow - rowsPerPage / 2));
      expect(editor.getLastVisibleScreenRow()).toBe(currentRow + Math.floor(rowsPerPage / 2));
    });
  });

  describe("when entering a line number greater than the number of rows in the buffer", () => {
    it("moves the cursor position to the first character of the last line", async () => {
      lumine.commands.dispatch(editorView, "go-to-line:toggle");
      expect(goToLine.panel.isVisible()).toBeTruthy();
      expect(goToLine.miniEditor.getText()).toBe("");
      goToLine.miniEditor.insertText("78");
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      expect(goToLine.panel.isVisible()).toBeFalsy();
      expect(editor.getCursorBufferPosition()).toEqual([77, 0]);
    });
  });

  describe("when entering a column number greater than the number in the specified line", () => {
    it("moves the cursor position to the last character of the specified line", async () => {
      lumine.commands.dispatch(editorView, "go-to-line:toggle");
      expect(goToLine.panel.isVisible()).toBeTruthy();
      expect(goToLine.miniEditor.getText()).toBe("");
      goToLine.miniEditor.insertText("3:43");
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      expect(goToLine.panel.isVisible()).toBeFalsy();
      expect(editor.getCursorBufferPosition()).toEqual([2, 39]);
    });
  });

  describe("when core:confirm is triggered", () => {
    describe("when a line number has been entered", () => {
      it("moves the cursor to the first character of the line", async () => {
        goToLine.miniEditor.insertText("3");
        await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
        expect(editor.getCursorBufferPosition()).toEqual([2, 4]);
      });
    });

    describe("when the line number entered is nested within foldes", () => {
      it("unfolds all folds containing the given row", async () => {
        expect(editor.indentationForBufferRow(9)).toEqual(3);
        editor.foldAll();
        expect(editor.screenRowForBufferRow(9)).toEqual(0);
        goToLine.miniEditor.insertText("10");
        await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
        expect(editor.getCursorBufferPosition()).toEqual([9, 6]);
      });
    });
  });

  describe("when no line number has been entered", () => {
    it("closes the view and does not update the cursor position", async () => {
      lumine.commands.dispatch(editorView, "go-to-line:toggle");
      expect(goToLine.panel.isVisible()).toBeTruthy();
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      expect(goToLine.panel.isVisible()).toBeFalsy();
      expect(editor.getCursorBufferPosition()).toEqual([1, 0]);
    });
  });

  describe("when no line number has been entered, but a column number has been entered", () => {
    it("navigates to the column of the current line", async () => {
      lumine.commands.dispatch(editorView, "go-to-line:toggle");
      expect(goToLine.panel.isVisible()).toBeTruthy();
      goToLine.miniEditor.insertText("4:1");
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      expect(goToLine.panel.isVisible()).toBeFalsy();
      expect(editor.getCursorBufferPosition()).toEqual([3, 0]);
      lumine.commands.dispatch(editorView, "go-to-line:toggle");
      expect(goToLine.panel.isVisible()).toBeTruthy();
      goToLine.miniEditor.insertText(":19");
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      expect(goToLine.panel.isVisible()).toBeFalsy();
      expect(editor.getCursorBufferPosition()).toEqual([3, 18]);
    });
  });

  describe("when core:cancel is triggered", () => {
    it("closes the view and does not update the cursor position", () => {
      lumine.commands.dispatch(editorView, "go-to-line:toggle");
      expect(goToLine.panel.isVisible()).toBeTruthy();
      lumine.commands.dispatch(goToLine.miniEditor.element, "core:cancel");
      expect(goToLine.panel.isVisible()).toBeFalsy();
      expect(editor.getCursorBufferPosition()).toEqual([1, 0]);
    });
  });
});
