// Authentic package usage. Run with lumine/script/demo.js; fixtures stay in demo/.
module.exports = {
  version: 1,
  dependencies: [],
  viewport: { width: 1100, height: 720 },
  async before() {},
  async prepare(context) {
    const { state, open } = context;
    state.editor = await open("signal.js");
  },
  scenes: [
    {
      id: "scene-1",
      file: "demo.png",
      caption: "Navigate to a line in the current file.",
      timeout: 60000,
      async run({ command, state, waitFor }) {
        command("go-to-line:toggle", state.editor.getElement());
        const input = () => document.querySelector(".go-to-line lumine-text-editor[mini]");
        await waitFor(() => input()?.hasFocus(), "line input focus");
        state.input = input().getModel();
        state.input.insertText("12");
      },
      ready({ state }) {
        return (
          state.input.getText() === "12" &&
          state.input.getSelectedText() === "" &&
          state.editor.getCursorBufferPosition().row === 11
        );
      },
    },
  ],
  async cleanup() {},
};
