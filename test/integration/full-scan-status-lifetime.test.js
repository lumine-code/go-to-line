const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("go-to-line full-scan status service lifetime", () => {
  let main, hub, consumer, bars, providers, StatusBarView;
  const serviceFor = (bar) => ({
    observeWindows(create) {
      const window = lumine.workspace.getMainWindow();
      return create(bar, {
        window,
        document: window.getDocument(),
        editorContainer: window.getEditorContainer(),
      });
    },
  });
  const tiles = (bar) =>
    [...bar.getLeftTiles(), ...bar.getRightTiles()].filter((tile) =>
      tile.getItem().matches?.(".editor-position"),
    );
  beforeEach(async () => {
    globalThis.attachToDOM(lumine.views.getView(lumine.workspace));
    await lumine.packages.activatePackage("status-bar");
    main = (await lumine.packages.activatePackage("go-to-line")).mainModule;
    StatusBarView = lumine.packages.getActivePackage("status-bar").mainModule.statusBar.constructor;
    await lumine.workspace.open();
    hub = new lumine.packages.serviceHub.constructor();
    consumer = hub.consume("status-bar", "^2.0.0", (service) => main.consumeStatusBar(service));
    bars = [];
    providers = [];
  });
  afterEach(async () => {
    consumer.dispose();
    for (const provider of providers) provider.dispose();
    await lumine.packages.deactivatePackage("go-to-line");
    for (const bar of bars) {
      for (const tile of tiles(bar)) tile.destroy();
      bar.destroy();
    }
  });
  const provide = (bar = null) => {
    if (!bar) {
      bar = new StatusBarView();
      bars.push(bar);
      globalThis.attachToDOM(bar.element);
    }
    const provider = hub.provide("status-bar", "2.0.0", serviceFor(bar));
    providers.push(provider);
    return { bar, provider };
  };
  it("shares identical service payloads until the final registration is withdrawn", async () => {
    const first = provide(),
      second = provide(first.bar);
    await Promise.resolve();
    assert.equal(tiles(first.bar).length, 1);
    first.provider.dispose();
    assert.equal(tiles(first.bar).length, 1);
    second.provider.dispose();
    assert.equal(tiles(first.bar).length, 0);
  });
  it("retires every manually connected provider on package deactivation", async () => {
    const first = provide(),
      second = provide();
    await Promise.resolve();
    await lumine.packages.deactivatePackage("go-to-line");
    assert.equal(tiles(first.bar).length, 0);
    assert.equal(tiles(second.bar).length, 0);
  });
  it("keeps a later activation's exact same-payload tile alive when the old provider is withdrawn", async () => {
    const old = provide();
    await Promise.resolve();
    await lumine.packages.deactivatePackage("go-to-line");
    main = (await lumine.packages.activatePackage("go-to-line")).mainModule;
    const current = provide(old.bar);
    await Promise.resolve();
    old.provider.dispose();
    assert.equal(tiles(current.bar).length, 1);
    current.provider.dispose();
    assert.equal(tiles(current.bar).length, 0);
  });

  it("cleans staged position views when tile creation reenters package deactivation", async (t) => {
    const bar = new StatusBarView();
    bars.push(bar);
    const add = bar.addLeftTile.bind(bar);
    let staged;
    t.mock.method(bar, "addLeftTile", (options) => {
      staged = options.item;
      const tile = add(options);
      main.deactivate();
      return tile;
    });
    const lease = main.consumeStatusBar(serviceFor(bar));
    await Promise.resolve();
    assert.equal(tiles(bar).length, 0);
    assert.deepEqual(lumine.tooltips.findTooltips(staged), []);
    lease.dispose();
  });

  it("applies visibility configuration once to every distinct live bar", async () => {
    const first = provide(),
      second = provide();
    await Promise.resolve();
    lumine.config.set("go-to-line.showInStatusBar", false);
    assert.equal(tiles(first.bar).length, 0);
    assert.equal(tiles(second.bar).length, 0);
    lumine.config.set("go-to-line.showInStatusBar", true);
    assert.equal(tiles(first.bar).length, 1);
    assert.equal(tiles(second.bar).length, 1);
    lumine.config.unset("go-to-line.showInStatusBar");
  });

  it("does not destroy a replacement prompt created while an old tile is disposed", async (t) => {
    const oldHost = main.activate().inputDialogHost;
    const entry = provide();
    await Promise.resolve();
    const tile = tiles(entry.bar)[0],
      destroy = tile.destroy.bind(tile);
    let currentHost, currentLease;
    t.mock.method(tile, "destroy", () => {
      const current = main.activate();
      current.open();
      currentHost = current.inputDialogHost;
      currentLease = main.consumeStatusBar(serviceFor(entry.bar));
      destroy();
    });
    main.deactivate();
    await Promise.resolve();
    assert.notEqual(currentHost, oldHost);
    assert.equal(currentHost.isVisible(), true);
    assert.equal(tiles(entry.bar).length, 1);
    currentLease.dispose();
  });

  for (const restore of [false, true]) {
    it(`does not publish an obsolete tile when creation changes visibility with restore=${restore}`, async (t) => {
      const bar = new StatusBarView();
      bars.push(bar);
      const add = bar.addLeftTile.bind(bar);
      let changed = false;
      t.mock.method(bar, "addLeftTile", (options) => {
        const tile = add(options);
        if (!changed) {
          changed = true;
          lumine.config.set("go-to-line.showInStatusBar", false);
          if (restore) lumine.config.set("go-to-line.showInStatusBar", true);
        }
        return tile;
      });
      const lease = main.consumeStatusBar(serviceFor(bar));
      await Promise.resolve();
      assert.equal(tiles(bar).length, restore ? 1 : 0);
      lease.dispose();
      assert.equal(tiles(bar).length, 0);
      lumine.config.unset("go-to-line.showInStatusBar");
    });
  }
});
