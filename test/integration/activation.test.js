const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const manifest = require("../../package.json");

describe("go-to-line bootstrap", () => {
  it("keeps activation in JavaScript instead of manifest metadata", () => {
    assert.deepEqual(manifest.engines, { lumine: "^1.0.0" });
  });

  it("defers construction of the modal input host until it is opened", (t) => {
    const addInputDialog = t.mock.method(lumine.workspace, "addInputDialog");
    const facade = require("../../lib/go-to-line-view").activate();

    assert.equal(addInputDialog.mock.callCount(), 0);
    facade.toggle();
    assert.ok(addInputDialog.mock.callCount() > 0);

    require("../../lib/go-to-line-view").deactivate();
  });
});
