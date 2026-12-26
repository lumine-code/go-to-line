const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const GoToLinePackage = require("../../lib/go-to-line-view");
const path = require("path");

describe("GoToLine", () => {
  let editor = null;
  let editorView = null;
  let goToLine = null;

  beforeEach(async () => {
    await lumine.workspace.open(path.join(__dirname, "../fixtures", "sample.js"));

    const workspaceElement = lumine.views.getView(lumine.workspace);
    workspaceElement.style.height = "200px";
    workspaceElement.style.width = "1000px";
    globalThis.attachToDOM(workspaceElement);
    editor = lumine.workspace.getActiveTextEditor();
    editorView = lumine.views.getView(editor);
    goToLine = GoToLinePackage.activate();
    editor.setCursorBufferPosition([1, 0]);
  });

  afterEach(async () => {
    await GoToLinePackage.deactivate();
  });

  it("finds the first character through bounded chunks of a long row", async (testContext) => {
    editor.setText(" \t".repeat(300000) + "\u2003value");
    const originalLineTextForBufferRow = editor.lineTextForBufferRow;
    const read = testContext.mock.method(editor, "lineTextForBufferRow", () => {
      throw new Error("Whole-line read");
    });
    try {
      goToLine.miniEditor.setText("1");
      await goToLine.navigate();
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 600001]);
    } finally {
      read.mock.mockImplementation(originalLineTextForBufferRow);
    }
  });

  it("discards pending navigation when the document changes", async () => {
    editor.setText(" ".repeat(2000000) + "value");
    goToLine.miniEditor.setText("1");
    const pending = goToLine.navigate();
    editor.setText("changed");
    editor.setCursorBufferPosition([0, 2]);
    await pending;
    assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 2]);
  });
  it("cancels a long-prefix lookup when the prompt is cancelled", async () => {
    editor.setText(" ".repeat(2000000) + "value");
    editor.setCursorBufferPosition([0, 0]);
    goToLine.open(editor);
    goToLine.miniEditor.setText("1");
    const pending = goToLine.navigate({ keepOpen: true });
    goToLine.inputDialog.requestCancel();
    await pending;
    assert.deepEqual(editor.getCursorBufferPosition().serialize(), [0, 0]);
  });

  describe("when go-to-line:toggle is triggered", () => {
    it("adds a modal panel", () => {
      assert.ok(!goToLine.panel.isVisible());
      lumine.commands.dispatch(editorView, "go-to-line:toggle");
      assert.ok(goToLine.panel.isVisible());
      assert.equal(goToLine.miniEditor.getText(), "");
      assert.equal(goToLine.miniEditor.getPlaceholderText(), "Examples: 12, 12:5, 2:7-4:1");
      assert.equal(goToLine.inputDialog.getInfoMessage(), null);
    });

    it("closes the center document from its mini input and dismisses the orphaned prompt", async () => {
      const previousEditor = await lumine.workspace.open();
      await lumine.workspace.open(editor);
      lumine.keymaps.loadBundledKeymaps();
      const keymapPath = path.join(__dirname, "../..", "keymaps", "main.json");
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

        assert.equal(editor.isDestroyed(), true);
        assert.equal(previousEditor.isDestroyed(), false);
        assert.equal(lumine.workspace.getCenter().getActivePaneItem(), previousEditor);
        assert.equal(goToLine.panel.isVisible(), false);
        assert.equal(goToLine.miniEditor.isDestroyed(), false);
      } finally {
        lumine.keymaps.removeBindingsFromSource(keymapPath);
      }
    });
  });

  describe("when entering a line number", () => {
    it("only allows digits, colons, dashes, and commas in the mini editor", () => {
      assert.equal(goToLine.miniEditor.getText(), "");
      goToLine.miniEditor.insertText("a");
      assert.equal(goToLine.miniEditor.getText(), "");
      goToLine.miniEditor.insertText("path/file.txt:56");
      assert.equal(goToLine.miniEditor.getText(), "");
      goToLine.miniEditor.insertText(":");
      assert.equal(goToLine.miniEditor.getText(), ":");
      goToLine.miniEditor.setText("");
      goToLine.miniEditor.insertText("4");
      assert.equal(goToLine.miniEditor.getText(), "4");
      goToLine.miniEditor.insertText("-");
      assert.equal(goToLine.miniEditor.getText(), "4-");
      goToLine.miniEditor.insertText(",");
      assert.equal(goToLine.miniEditor.getText(), "4-,");
    });
  });

  describe("when entering multiple items", () => {
    it("creates a cursor for every comma-separated position", () => {
      goToLine.miniEditor.insertText("3,5:2,9:3");
      assert.deepEqual(
        editor.getCursorBufferPositions().map((point) => point.serialize()),
        [
          [2, 4],
          [4, 1],
          [8, 2],
        ],
      );
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [8, 2]);
    });

    it("mixes forward and reversed selections", () => {
      goToLine.miniEditor.insertText("3:8-4:1,6:4-5:2");
      assert.deepEqual(
        editor.getSelectedBufferRanges().map((range) => range.serialize()),
        [
          [
            [2, 7],
            [3, 0],
          ],
          [
            [4, 1],
            [5, 3],
          ],
        ],
      );
      assert.deepEqual(
        editor.getSelections().map((selection) => selection.isReversed()),
        [false, true],
      );
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [4, 1]);
    });

    it("treats the start of an incomplete final range as a cursor", () => {
      goToLine.miniEditor.insertText("3:8,5:3-");
      assert.deepEqual(
        editor.getSelectedBufferRanges().map((range) => range.serialize()),
        [
          [
            [2, 7],
            [2, 7],
          ],
          [
            [4, 2],
            [4, 2],
          ],
        ],
      );
    });

    it("ignores an empty trailing item while the comma is being typed", () => {
      goToLine.miniEditor.insertText("3:8,");
      assert.deepEqual(
        editor.getCursorBufferPositions().map((point) => point.serialize()),
        [[2, 7]],
      );
    });
  });

  describe("when entering a range", () => {
    it("selects from the start position to the end position", async () => {
      goToLine.miniEditor.insertText("3:8-4:1");
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [2, 7],
        [3, 0],
      ]);
      assert.equal(editor.getLastSelection().isReversed(), false);
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [3, 0]);
    });

    it("makes a reversed selection when the end is before the start", async () => {
      goToLine.miniEditor.insertText("4:1-3:8");
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [2, 7],
        [3, 0],
      ]);
      assert.equal(editor.getLastSelection().isReversed(), true);
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [2, 7]);
    });

    it("does not select until the end of the range is typed", () => {
      goToLine.miniEditor.insertText("3:8-");
      assert.deepEqual(editor.getSelectedBufferRange().serialize(), [
        [2, 7],
        [2, 7],
      ]);
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [2, 7]);
    });
  });

  describe("when typing line numbers (auto-navigation)", () => {
    it("automatically scrolls to the desired line", () => {
      goToLine.miniEditor.insertText("19");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [18, 0]);
    });
  });

  describe("when typing line and column numbers (auto-navigation)", () => {
    it("automatically scrolls to the desired line and column", () => {
      goToLine.miniEditor.insertText("3:8");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [2, 7]);
    });
  });

  describe("when entering a line number and column number", () => {
    it("moves the cursor to the column number of the line specified", async () => {
      assert.equal(goToLine.miniEditor.getText(), "");
      goToLine.miniEditor.insertText("3:14");
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [2, 13]);
    });

    it("centers the selected line", async () => {
      goToLine.miniEditor.insertText("45:4");
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      const rowsPerPage = editor.getRowsPerPage();
      const currentRow = editor.getCursorScreenPosition().row;
      assert.equal(editor.getFirstVisibleScreenRow(), Math.ceil(currentRow - rowsPerPage / 2));
      assert.equal(editor.getLastVisibleScreenRow(), currentRow + Math.floor(rowsPerPage / 2));
    });
  });

  describe("when entering a line number greater than the number of rows in the buffer", () => {
    it("moves the cursor position to the first character of the last line", async () => {
      lumine.commands.dispatch(editorView, "go-to-line:toggle");
      assert.ok(goToLine.panel.isVisible());
      assert.equal(goToLine.miniEditor.getText(), "");
      goToLine.miniEditor.insertText("78");
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      assert.ok(!goToLine.panel.isVisible());
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [77, 0]);
    });
  });

  describe("when entering a column number greater than the number in the specified line", () => {
    it("moves the cursor position to the last character of the specified line", async () => {
      lumine.commands.dispatch(editorView, "go-to-line:toggle");
      assert.ok(goToLine.panel.isVisible());
      assert.equal(goToLine.miniEditor.getText(), "");
      goToLine.miniEditor.insertText("3:43");
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      assert.ok(!goToLine.panel.isVisible());
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [2, 39]);
    });
  });

  describe("when core:confirm is triggered", () => {
    describe("when a line number has been entered", () => {
      it("moves the cursor to the first character of the line", async () => {
        goToLine.miniEditor.insertText("3");
        await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [2, 4]);
      });
    });

    describe("when the line number entered is nested within foldes", () => {
      it("unfolds all folds containing the given row", async () => {
        assert.deepEqual(editor.indentationForBufferRow(9), 3);
        editor.foldAll();
        assert.deepEqual(editor.screenRowForBufferRow(9), 0);
        goToLine.miniEditor.insertText("10");
        await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
        assert.deepEqual(editor.getCursorBufferPosition().serialize(), [9, 6]);
      });
    });
  });

  describe("when no line number has been entered", () => {
    it("closes the view and does not update the cursor position", async () => {
      lumine.commands.dispatch(editorView, "go-to-line:toggle");
      assert.ok(goToLine.panel.isVisible());
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      assert.ok(!goToLine.panel.isVisible());
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [1, 0]);
    });
  });

  describe("when no line number has been entered, but a column number has been entered", () => {
    it("navigates to the column of the current line", async () => {
      lumine.commands.dispatch(editorView, "go-to-line:toggle");
      assert.ok(goToLine.panel.isVisible());
      goToLine.miniEditor.insertText("4:1");
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      assert.ok(!goToLine.panel.isVisible());
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [3, 0]);
      lumine.commands.dispatch(editorView, "go-to-line:toggle");
      assert.ok(goToLine.panel.isVisible());
      goToLine.miniEditor.insertText(":19");
      await lumine.commands.dispatch(goToLine.miniEditor.element, "core:confirm");
      assert.ok(!goToLine.panel.isVisible());
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [3, 18]);
    });
  });

  describe("when core:cancel is triggered", () => {
    it("closes the view and does not update the cursor position", () => {
      lumine.commands.dispatch(editorView, "go-to-line:toggle");
      assert.ok(goToLine.panel.isVisible());
      lumine.commands.dispatch(goToLine.miniEditor.element, "core:cancel");
      assert.ok(!goToLine.panel.isVisible());
      assert.deepEqual(editor.getCursorBufferPosition().serialize(), [1, 0]);
    });
  });
});
