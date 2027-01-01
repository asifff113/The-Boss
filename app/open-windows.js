// The Windows apps that are open now, from the one used last. TB uses this to
// go back to one of them instead of opening it again. Names only come from the
// program files. A title is only read when somebody asks for a window by it.
// Nothing leaves this computer.
const { note } = require("./which-window");
let api;
function windows() {
  const ffi = require("koffi");
  const user = ffi.load("user32.dll");
  const kernel = ffi.load("kernel32.dll");
  const cloak = ffi
    .load("dwmapi.dll")
    .func("int DwmGetWindowAttribute(void *, uint32_t, void *, uint32_t)");
  const top = user.func("void *GetTopWindow(void *)");
  const next = user.func("void *GetWindow(void *, uint32_t)");
  const visible = user.func("int IsWindowVisible(void *)");
  const minimized = user.func("int IsIconic(void *)");
  const style = user.func("int32_t GetWindowLongW(void *, int)");
  const titled = user.func("int GetWindowTextLengthW(void *)");
  const read = user.func("int GetWindowTextW(void *, void *, int)");
  const exists = user.func("int IsWindow(void *)");
  const owner = user.func("uint32_t GetWindowThreadProcessId(void *, void *)");
  const active = user.func("void *GetForegroundWindow()");
  const focus = user.func("int SetForegroundWindow(void *)");
  const show = user.func("int ShowWindowAsync(void *, int)");
  const change = user.func("void SwitchToThisWindow(void *, int)");
  const send = user.func("uint32_t SendInput(uint32_t, const void *, int)");
  const open = kernel.func("void *OpenProcess(uint32_t, int, uint32_t)");
  const close = kernel.func("int CloseHandle(void *)");
  const image = kernel.func(
    "int QueryFullProcessImageNameW(void *, uint32_t, void *, _Inout_ uint32_t *)",
  );
  const times = kernel.func(
    "int GetProcessTimes(void *, void *, void *, void *, void *)",
  );
  function details(window) {
    if (!window || !exists(window)) return null;
    const pid = Buffer.alloc(4);
    owner(window, pid);
    const id = pid.readUInt32LE();
    if (!id || id === process.pid) return null;
    const handle = open(0x1000 /* QUERY_LIMITED_INFORMATION */, 0, id);
    if (!handle) return null;
    try {
      const path = Buffer.alloc(2048);
      const size = [1024];
      if (!image(handle, 0, path, size)) return null;
      const exePath = path.toString("utf16le", 0, size[0] * 2);
      const file = exePath.split("\\").at(-1);
      if (!file) return null;
      const created = Buffer.alloc(8);
      const unused = Buffer.alloc(8);
      const started = times(handle, created, unused, unused, unused)
        ? created.readBigUInt64LE().toString()
        : "";
      const text = Buffer.alloc(1024);
      const title = text.toString("utf16le", 0, read(window, text, 512) * 2);
      return {
        handle: String(ffi.address(window)),
        file,
        exePath,
        pid: id,
        started,
        title,
      };
    } finally {
      close(handle);
    }
  }
  function program(window) {
    const pid = Buffer.alloc(4);
    owner(window, pid);
    const id = pid.readUInt32LE();
    if (!id || id === process.pid) return "";
    const handle = open(0x1000 /* QUERY_LIMITED_INFORMATION */, 0, id);
    if (!handle) return "";
    try {
      const path = Buffer.alloc(2048);
      const size = [1024];
      if (!image(handle, 0, path, size)) return "";
      return path
        .toString("utf16le", 0, size[0] * 2)
        .split("\\")
        .at(-1);
    } finally {
      close(handle);
    }
  }
  return {
    list() {
      const found = [];
      let window = top(null);
      for (let i = 0; window && i < 2000; i++, window = next(window, 2)) {
        // An app's own window has a title and no owner. Leave out tools, windows
        // that never take the keyboard, and ones that Windows doesn't draw.
        if (!visible(window) || !titled(window) || next(window, 4)) continue;
        if (style(window, -20) & (0x80 | 0x08000000)) continue;
        const hidden = Buffer.alloc(4);
        if (!cloak(window, 14, hidden, 4) && hidden.readUInt32LE()) continue;
        const file = program(window);
        if (file) found.push({ window, file });
      }
      return found;
    },
    active,
    describe: details,
    exists: (window) => !!exists(window),
    title(window) {
      const text = Buffer.alloc(1024);
      return text.toString("utf16le", 0, read(window, text, 512) * 2);
    },
    bring(window) {
      if (minimized(window)) show(window, 9 /* SW_RESTORE */);
      // Windows only lets a program do this right after it sent input. An empty
      // mouse event moves and presses nothing.
      send(1, Buffer.alloc(40), 40);
      focus(window);
      if (active() !== window) change(window, 1);
    },
  };
}
const system = () =>
  process.platform === "win32" ? (api ??= windows()) : null;
const list = () => {
  try {
    const found = system()?.list() ?? [];
    // Remember in which order they were opened.
    note(found, api?.exists);
    return found;
  } catch {
    return [];
  }
};
async function bring(
  window,
  delay = require("node:timers/promises").setTimeout,
) {
  const { bring, active } = system();
  bring(window);
  // A minimized window of a large app can take most of a second.
  for (let i = 0; i < 25; i++) {
    if (active() === window) return true;
    await delay(40);
  }
  return false;
}
const title = (window) => system().title(window);
const describe = (window) => {
  try {
    return system()?.describe(window) ?? null;
  } catch {
    return null;
  }
};
// Its number, for the helper that reads the tabs of a browser.
const handle = (window) => String(require("koffi").address(window));
const active = () => system()?.active();
module.exports = { active, bring, describe, handle, list, title };
