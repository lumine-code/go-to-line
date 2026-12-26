const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

describe("Editor Position", () => {
  let editor;
  let editorPosition;
  let goToLine;
  let statusBar;
  let workspaceElement;

  const updateDocument = () => lumine.views.performDocumentUpdate();
  const positionTile = () => statusBar?.querySelector(".editor-position") ?? null;

  beforeEach(async () => {
    workspaceElement = lumine.views.getView(lumine.workspace);
    globalThis.attachToDOM(workspaceElement);

    await lumine.packages.activatePackage("status-bar");
    const pack = await lumine.packages.activatePackage("go-to-line");
    goToLine = pack.mainModule.activate();

    await lumine.workspace.open(path.join(__dirname, "../fixtures", "sample.js"));
    editor = lumine.workspace.getActiveTextEditor();
    statusBar = workspaceElement.querySelector("status-bar");
    editorPosition = positionTile();
    updateDocument();
  });

  afterEach(async () => {
    lumine.config.unset("go-to-line.showInStatusBar");
    lumine.config.unset("go-to-line.statusBarTemplate");
    lumine.config.unset("go-to-line.customStatusBarTemplate");
    if (lumine.packages.isPackageActive("go-to-line")) {
      await lumine.packages.deactivatePackage("go-to-line");
    }
  });

  it("is present as soon as the package consumes the status bar", () => {
    assert.notEqual(editorPosition, null);
    assert.equal(editorPosition.textContent, "1:1");
  });

  it("updates when the cursor moves", () => {
    editor.setCursorBufferPosition([1, 2]);
    updateDocument();
    assert.equal(editorPosition.textContent, "2:3");
  });

  it("shows the cursor and selection size with the default template", () => {
    editor.setText("abc\ndef");
    editor.setSelectedBufferRange([
      [0, 0],
      [1, 2],
    ]);
    updateDocument();
    assert.equal(editorPosition.textContent, "2:3 (2:6)");
  });

  it("respects the selection direction", () => {
    lumine.config.set("go-to-line.statusBarTemplate", "With Selection");
    editor.setSelectedBufferRange(
      [
        [0, 0],
        [1, 2],
      ],
      { reversed: true },
    );
    updateDocument();
    assert.equal(editorPosition.textContent, "2:3-1:1");
  });

  it("counts UTF-16 units and mixed line endings without reading selected text", (t) => {
    editor.setText("A😀\r\nB́\nZ");
    const selection = editor.getLastSelection();
    const originalGetText = selection.getText;
    const readText = t.mock.method(selection, "getText");
    for (const reversed of [false, true]) {
      editor.setSelectedBufferRange(
        [
          [0, 1],
          [2, 1],
        ],
        { reversed },
      );
      // A small Linux PRIMARY gesture may read text while changing the range.
      // The position tile's later document update must use metadata only.
      readText.mock.mockImplementation(() => {
        throw new Error("Selection materialization is forbidden");
      });
      updateDocument();
      assert.equal(editorPosition.textContent, `${reversed ? "1:2" : "3:2"} (3:8)`);
      readText.mock.mockImplementation(originalGetText);
    }
    editor.setCursorBufferPosition([0, 1]);
    readText.mock.mockImplementation(() => {
      throw new Error("Selection materialization is forbidden");
    });
    updateDocument();
    assert.equal(editorPosition.textContent, "1:2");
  });

  it("displays a selection count above the single-string limit using offset metadata", (t) => {
    editor.setText("a\nb");
    editor.selectAll();
    const buffer = editor.getBuffer();
    t.mock.method(editor.getLastSelection(), "getText", () => {
      throw new Error("Selection exceeds string limit");
    });
    t.mock.method(buffer, "characterIndexForPosition", (point) =>
      point.row === 0 ? 0 : 537602502,
    );
    updateDocument();
    assert.equal(editorPosition.textContent, "2:2 (2:537602502)");
  });

  it("shows the number of cursors", () => {
    lumine.config.set("go-to-line.statusBarTemplate", "With Selection and Cursors");
    editor.setCursorBufferPosition([0, 0]);
    editor.addCursorAtBufferPosition([1, 2]);
    updateDocument();
    assert.equal(editorPosition.textContent, "2:3 #2");
  });

  it("shows the live column's clipped position, size and cursor count before release", () => {
    editor.setText("abcdef\n\na\nab\nabcdef\n");
    editor.setCursorBufferPosition([0, 0]);
    const session = editor.beginColumnSelection([0, 2]);
    session.update([3, 5]);
    updateDocument();
    assert.equal(editorPosition.textContent, "4:3 #2");
    session.update([5, 5]);
    updateDocument();
    assert.equal(editorPosition.textContent, "5:6 (1:3) #3");
    assert.equal(editor.getCursorCount(), 1);
    session.commit();
    updateDocument();
    assert.equal(editorPosition.textContent, "5:6 (1:3) #3");
  });

  it("preserves upward and leftward direction in custom templates and restores on cancel", () => {
    lumine.config.set("go-to-line.statusBarTemplate", "Custom");
    lumine.config.set(
      "go-to-line.customStatusBarTemplate",
      "{{ start.row }}:{{ start.col }}-{{ end.row }}:{{ end.col }} #{{ n }}",
    );
    editor.setText("abcdef\n\nabcdef\nabcdef");
    editor.setCursorBufferPosition([2, 0]);
    const session = editor.beginColumnSelection([3, 5]);
    session.update([0, 2]);
    updateDocument();
    assert.equal(editorPosition.textContent, "1:6-1:3 #3");
    session.cancel();
    updateDocument();
    assert.equal(editorPosition.textContent, "3:1-3:1 #1");
  });

  it("counts retained cursors after merging overlapping rows", () => {
    editor.setText("one\ntwo\nthree\nfour");
    editor.setSelectedBufferRanges([
      [
        [0, 0],
        [0, 2],
      ],
      [
        [3, 0],
        [3, 0],
      ],
    ]);
    const session = editor.beginColumnSelection([0, 1], { preserve: true });
    session.update([2, 3]);
    updateDocument();
    assert.equal(editorPosition.textContent, "3:4 (1:2) #4");
    session.commit();
    updateDocument();
    assert.equal(editorPosition.textContent, "3:4 (1:2) #4");
  });

  it("renders a custom Liquid template", () => {
    lumine.config.set("go-to-line.statusBarTemplate", "Custom");
    lumine.config.set("go-to-line.customStatusBarTemplate", "{{ lines }} lines, {{ chars }} chars");
    editor.setText("abc\ndef");
    editor.setSelectedBufferRange([
      [0, 0],
      [1, 2],
    ]);
    updateDocument();
    assert.equal(editorPosition.textContent, "2 lines, 6 chars");
  });

  it("hides when a custom template renders empty", () => {
    lumine.config.set("go-to-line.statusBarTemplate", "Custom");
    lumine.config.set("go-to-line.customStatusBarTemplate", "{% if chars %}{{ chars }}{% endif %}");
    editor.setCursorBufferPosition([0, 0]);
    updateDocument();
    assert.ok(editorPosition.offsetWidth === 0);
    assert.ok(editorPosition.offsetHeight === 0);
  });

  it("hides when the active pane item is not a text editor", () => {
    const item = document.createElement("div");
    item.canCopy = () => false;
    lumine.workspace.getActivePane().activateItem(item);
    updateDocument();
    assert.ok(editorPosition.offsetWidth === 0);
    assert.ok(editorPosition.offsetHeight === 0);
  });

  it("can be removed and restored without changing its status bar slot", () => {
    lumine.config.set("go-to-line.showInStatusBar", false);
    assert.equal(positionTile(), null);

    lumine.config.set("go-to-line.showInStatusBar", true);
    editorPosition = positionTile();
    updateDocument();
    assert.notEqual(editorPosition, null);
    assert.equal(
      statusBar
        .getLeftTiles()
        .find((tile) => tile.getItem() === editorPosition)
        .getPriority(),
      510,
    );
  });

  it("opens Go to Line when clicked", () => {
    assert.equal(goToLine.panel.isVisible(), false);
    editorPosition.click();
    assert.equal(goToLine.panel.isVisible(), true);
  });

  it("removes the tile when the package is deactivated", async () => {
    await lumine.packages.deactivatePackage("go-to-line");
    assert.equal(positionTile(), null);
  });
});
