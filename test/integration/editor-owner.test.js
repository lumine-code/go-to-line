const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Go To Line command editor ownership", () => {
  let first, second;
  beforeEach(async (t) => {
    for (const method of ["openExternal", "openPath", "showItemInFolder", "openApplication"])
      t.mock.method(lumine.shell, method, async () => {});
    t.mock.method(lumine.application, "openWindow", async () => {});
    t.mock.method(lumine.clipboard, "write", () => {});
    globalThis.attachToDOM(lumine.workspace.getElement());
    await lumine.packages.activatePackage("go-to-line");
    first = await lumine.workspace.open();
    first.setText("first\nline\nlast\nend");
    lumine.workspace.getActivePane().splitRight();
    second = await lumine.workspace.open();
    second.setText("second\nline\nlast\nend");
    first.setCursorBufferPosition([0, 0]);
    second.setCursorBufferPosition([0, 0]);
    lumine.workspace.paneForItem(first).activate();
    assert.equal(lumine.workspace.getActiveTextEditor(), first);
  });
  afterEach(async () => {
    if (lumine.packages.isPackageLoaded("go-to-line"))
      await lumine.packages.unloadPackage("go-to-line");
    first?.destroy();
    second?.destroy();
    await lumine.fileWatchClient.settlePendingTeardown();
  });
  async function prompt(target) {
    await lumine.commands.dispatch(target, "go-to-line:toggle");
    await conditionPromise(() => lumine.workspace.getModalPanels().some((p) => p.isVisible()));
    return lumine.workspace
      .getModalPanels()
      .find((p) => p.isVisible())
      .getItem();
  }
  async function navigate(model, query) {
    model.getQueryEditor().setText(query);
    await lumine.commands.dispatch(model.getQueryEditor().getElement(), "core:confirm");
  }
  it("keeps the opening editor when another pane becomes active before input", async () => {
    const model = await prompt(first.getElement());
    lumine.workspace.paneForItem(second).activate();
    await navigate(model, "3:2");
    assert.deepEqual(first.getCursorBufferPosition().toArray(), [2, 1]);
    assert.deepEqual(second.getCursorBufferPosition().toArray(), [0, 0]);
  });
  it("uses the current editor scroll zone for previews and confirmation", async () => {
    const model = await prompt(first.getElement());
    const scrollRequests = [];
    const subscription = first.onDidRequestAutoscroll((request) => scrollRequests.push(request));
    lumine.config.set("editor.scrollZone", [20, 70]);

    model.getQueryEditor().setText("3:2");

    assert.deepEqual(first.getCursorBufferPosition().toArray(), [2, 1]);
    assert.deepEqual(scrollRequests.at(-1).options.mode, [20, 70]);
    lumine.config.set("editor.scrollZone", [35]);
    await lumine.commands.dispatch(model.getQueryEditor().getElement(), "core:confirm");
    assert.deepEqual(scrollRequests.at(-1).options.mode, [35, 35]);
    subscription.dispose();
  });
  it("opens for the editor that dispatched the command from another pane", async () => {
    const model = await prompt(second.getElement());
    await navigate(model, "2:3");
    assert.deepEqual(second.getCursorBufferPosition().toArray(), [1, 2]);
    assert.deepEqual(first.getCursorBufferPosition().toArray(), [0, 0]);
  });
  it("keeps range input on the initiating editor", async () => {
    const model = await prompt(first.getElement());
    await navigate(model, "2:1-3:2");
    assert.deepEqual(first.getSelectedBufferRange().serialize(), [
      [1, 0],
      [2, 1],
    ]);
    assert.deepEqual(second.getCursorBufferPosition().toArray(), [0, 0]);
  });
  it("keeps the prompt unavailable on an unrelated workspace surface", () => {
    const target = lumine.workspace.getElement();
    assert.equal(lumine.commands.canDispatch(target, "go-to-line:toggle"), false);
    lumine.commands.dispatch(target, "go-to-line:toggle");
    assert.equal(
      lumine.workspace.getModalPanels().some((panel) => panel.isVisible()),
      false,
    );
  });
  it("closes its own prompt exactly once from its mini editor", async () => {
    const model = await prompt(first.getElement());
    lumine.commands.dispatch(model.getQueryEditor().getElement(), "go-to-line:toggle");
    assert.equal(
      lumine.workspace.getModalPanels().some((panel) => panel.isVisible()),
      false,
    );
  });
  it("binds the navigation shortcut only on supported editor and prompt targets", () => {
    const keymap = require("../../keymaps/main.json");
    const keys = lumine.keymaps.add("go-to-line-local-scope-spec", keymap);
    const tree = document.createElement("div");
    tree.className = "tree-view";
    lumine.workspace.getElement().append(tree);
    try {
      assert.ok(
        lumine.keymaps.findKeyBindings({ target: first.getElement(), command: "go-to-line:toggle" })
          .length > 0,
      );
      assert.equal(
        lumine.keymaps.findKeyBindings({ target: tree, command: "go-to-line:toggle" }).length,
        0,
      );
    } finally {
      keys.dispose();
      tree.remove();
    }
  });
});
