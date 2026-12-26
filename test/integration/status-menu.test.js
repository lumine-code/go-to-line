const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("go-to-line status action menu", () => {
  let editor;
  const tile = () => lumine.workspace.getElement().querySelector(".editor-position");
  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    await lumine.packages.activatePackage("status-bar");
    await lumine.packages.activatePackage("go-to-line");
    editor = await lumine.workspace.open();
    editor.setText("first\nsecond\n");
    await conditionPromise(() => tile() && tile().style.display !== "none");
    await lumine.views.getNextUpdatePromise();
  });
  afterEach(async () => {
    await lumine.packages.deactivatePackage("go-to-line");
  });

  it("offers the primary mouse action and ignores right button clicks", (t) => {
    const element = tile();
    assert.equal(element.hasAttribute("data-context-menu-boundary"), true);
    const commands = lumine.contextMenu.templateForElement(element).map((item) => item.command);
    assert.ok(commands.includes("go-to-line:toggle"));
    const [tooltip] = lumine.tooltips.findTooltips(element);
    assert.ok(tooltip.getTitle().includes("Click to"));
    assert.ok(!tooltip.getTitle().includes("tooltip-composite"));
    const dispatch = t.mock.method(lumine.commands, "dispatch", () => {});
    element.dispatchEvent(new MouseEvent("click", { button: 2, bubbles: true }));
    lumine.contextMenu.templateForElement(element);
    assert.equal(dispatch.mock.callCount(), 0);
    element.click();
    assert.deepEqual(
      dispatch.mock.calls.map((call) => call.arguments),
      [[editor.getElement(), "go-to-line:toggle"]],
    );
  });

  it("retires the tile click handler and its menu on deactivation", async (t) => {
    const element = tile();
    await lumine.packages.deactivatePackage("go-to-line");
    const dispatch = t.mock.method(lumine.commands, "dispatch", () => {});
    element.click();
    assert.equal(dispatch.mock.callCount(), 0);
    assert.ok(
      !lumine.contextMenu
        .templateForElement(element)
        .map((item) => item.command)
        .includes("go-to-line:toggle"),
    );
  });

  it("describes the tile's click target in its tooltip and saved focus in its menu", () => {
    const element = tile();
    const [tooltip] = lumine.tooltips.findTooltips(element);
    const button = document.createElement("button");
    lumine.workspace.getElement().append(button);
    try {
      editor.getElement().focus();
      assert.ok(tooltip.getTitle().includes("key-binding"));
      assert.ok(lumine.contextMenu.templateForElement(element)[0].keyBindingLabel);
      button.focus();
      assert.ok(tooltip.getTitle().includes("key-binding"));
      assert.equal(lumine.contextMenu.templateForElement(element)[0].keyBindingLabel, undefined);
      assert.equal(tooltip.options.keyBindingTarget(), editor.getElement());
    } finally {
      button.remove();
    }
  });
});
