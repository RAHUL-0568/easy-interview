const {
  app,
  BrowserWindow,
  ipcMain,
  desktopCapturer,
  screen,
  shell,
  clipboard,
  nativeImage,
  Tray,
  Menu,
  globalShortcut,
} = require("electron");
const path = require("path");
const fs = require("fs");
const koffi = require("koffi");

// ... (constants and native bindings remain the same)

// Define Windows API constants
const WDA_NONE = 0;
const WDA_MONITOR = 1;
const WDA_EXCLUDEFROMCAPTURE = 0x00000011; // Windows 10 version 2004+

// Load User32.dll and Kernel32.dll using koffi
const user32 = koffi.load("user32.dll");
const kernel32 = koffi.load("kernel32.dll");

const SetWindowDisplayAffinity = user32.func(
  "int __stdcall SetWindowDisplayAffinity(void *, uint32_t)",
);
const GetLastError = kernel32.func("uint32_t __stdcall GetLastError()");

// Cursor mirroring bindings
const GetCursorInfo = user32.func("int __stdcall GetCursorInfo(void *)");
const LoadCursorA = user32.func("void * __stdcall LoadCursorA(void *, int)");

// CURSORINFO struct size: 24 bytes on 64-bit, 20 bytes on 32-bit
const CURSORINFO_SIZE = process.arch === "x64" ? 24 : 20;

const IDC_ARROW = 32512;
const IDC_IBEAM = 32513;
const IDC_HAND = 32649;

let cursorHandles = new Map();

function initCursorHandles() {
  // Ensure keys are BigInt for reliable comparison with buffer.readBigUint64LE
  cursorHandles.set(BigInt(koffi.address(LoadCursorA(null, IDC_ARROW))), "default");
  cursorHandles.set(BigInt(koffi.address(LoadCursorA(null, IDC_IBEAM))), "text");
  cursorHandles.set(BigInt(koffi.address(LoadCursorA(null, IDC_HAND))), "pointer");
}

function pollCursor() {
  if (!mainWindow) return;

  const buffer = Buffer.alloc(CURSORINFO_SIZE);
  buffer.writeUInt32LE(CURSORINFO_SIZE, 0);

  if (GetCursorInfo(buffer)) {
    const flags = buffer.readUInt32LE(4);
    const hCursor =
      process.arch === "x64"
        ? buffer.readBigUint64LE(8)
        : BigInt(buffer.readUInt32LE(8));

    // 0x00000001 is CURSOR_SHOWING
    if (flags & 1) {
      const cursorName = cursorHandles.get(hCursor) || "default";
      // Only send if it's not the default or if we want to force it
      mainWindow.webContents.send("update-cursor", cursorName);
    }
  }
}

let mainWindow;
let tray = null;

function createTray() {
  // Create a simple 16x16 transparent icon with a small dot as a placeholder
  // In a real app, you'd use a proper .ico or .png file
  const icon = nativeImage.createFromPath(path.join(__dirname, "icon.png"));
  // If icon.png doesn't exist, Electron will show a default or empty space,
  // but we should ideally have a file. Let's create a tiny one.

  tray = new Tray(nativeImage.createEmpty()); // Start empty

  // Create a 16x16 white square as a temporary icon
  const buffer = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAMUlEQVQ4T2N89v///zwGEvD////P8BjI8P///89AIsNqAENpYDA8DA+DA8NhYBgYDAEAtis66L6T26EAAAAASUVORK5CYII=",
    "base64",
  );
  tray.setImage(nativeImage.createFromBuffer(buffer));

  const contextMenu = Menu.buildFromTemplate([
    {
      label: "Show App",
      click: () => {
        mainWindow.show();
      },
    },
    {
      label: "Hide App",
      click: () => {
        mainWindow.hide();
      },
    },
    { type: "separator" },
    {
      label: "Quit",
      click: () => {
        app.isQuiting = true;
        app.quit();
      },
    },
  ]);

  tray.setToolTip("Stealth AI Browser");
  tray.setContextMenu(contextMenu);

  tray.on("click", () => {
    mainWindow.isVisible() ? mainWindow.hide() : mainWindow.show();
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 800,
    frame: false,
    resizable: false, // Disable resizing to prevent cursor change at edges
    transparent: true,
    alwaysOnTop: true,
    show: false,
    skipTaskbar: true, // Hide from taskbar
    opacity: 0.5, // 50% transparency
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      webviewTag: true, // Enable webview for embedding AI sites
    },
  });

  mainWindow.loadFile("index.html");

  // Use Electron's built-in protection (equivalent to WDA_MONITOR)
  // This is a good fallback and works on all Windows versions.
  mainWindow.setContentProtection(true);

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();

    // Get the native window handle (HWND)
    const hwndBuffer = mainWindow.getNativeWindowHandle();

    // Correctly extract the HWND value from the buffer.
    // On 64-bit Windows, HWND is 8 bytes. On 32-bit, it's 4 bytes.
    let hwnd;
    if (process.arch === "x64") {
      hwnd = hwndBuffer.readBigUint64LE(0);
    } else {
      hwnd = hwndBuffer.readUInt32LE(0);
    }

    console.log(`Applying protection to HWND: ${hwnd.toString(16)}`);

    // Apply the advanced protection for modern Windows (WDA_EXCLUDEFROMCAPTURE)
    try {
      const result = SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE);
      if (result === 0) {
        const error = GetLastError();
        console.error(
          `SetWindowDisplayAffinity failed with error code: ${error}`,
        );
      } else {
        console.log(`SetWindowDisplayAffinity successful: ${result}`);
      }
    } catch (err) {
      console.error("Exception calling SetWindowDisplayAffinity:", err);
    }
  });

  mainWindow.on("closed", function () {
    mainWindow = null;
  });
}

app.on("ready", () => {
  initCursorHandles();
  createWindow();
  createTray();
  setInterval(pollCursor, 50);

  // Register Ctrl+Alt+P global shortcut as a toggle
  const ret = globalShortcut.register("CommandOrControl+Alt+P", () => {
    console.log("Ctrl+Alt+P is pressed");
    if (mainWindow) {
      if (mainWindow.isVisible() && mainWindow.isFocused()) {
        mainWindow.minimize();
        mainWindow.hide();
      } else {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    }
  });

  if (!ret) {
    console.log("Registration failed");
  }

  console.log(
    "Shortcut registered:",
    globalShortcut.isRegistered("CommandOrControl+Alt+P"),
  );
});

app.on("will-quit", () => {
  // Unregister all shortcuts
  globalShortcut.unregisterAll();
});

app.on("window-all-closed", function () {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", function () {
  if (mainWindow === null) createWindow();
});

// IPC handler for taking a full-screen screenshot of the background
ipcMain.on("take-screenshot", async (event) => {
  try {
    const primaryDisplay = screen.getPrimaryDisplay();
    const { width, height } = primaryDisplay.size;

    const sources = await desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: { width: width, height: height },
    });

    const primarySource = sources[0]; // Assuming first source is primary
    if (primarySource) {
      const png = primarySource.thumbnail.toPNG();
      const filePath = path.join(
        app.getPath("downloads"),
        `screenshot_${Date.now()}.png`,
      );

      fs.writeFileSync(filePath, png);

      // Copy to clipboard
      const image = nativeImage.createFromBuffer(png);
      clipboard.writeImage(image);

      event.reply("screenshot-done", { success: true, path: filePath });
    }
  } catch (err) {
    console.error("Screenshot failed:", err);
    event.reply("screenshot-done", { success: false, error: err.message });
  }
});

// IPC handler for toggling protection
ipcMain.on("toggle-protection", (event, enabled) => {
  if (!mainWindow) return;

  try {
    mainWindow.setContentProtection(enabled);

    const hwndBuffer = mainWindow.getNativeWindowHandle();
    let hwnd;
    if (process.arch === "x64") {
      hwnd = hwndBuffer.readBigUint64LE(0);
    } else {
      hwnd = hwndBuffer.readUInt32LE(0);
    }

    const affinity = enabled ? WDA_EXCLUDEFROMCAPTURE : WDA_NONE;
    const result = SetWindowDisplayAffinity(hwnd, affinity);

    console.log(
      `Toggled protection to ${enabled ? "ON" : "OFF"}. Result: ${result}`,
    );

    event.reply("protection-status", {
      enabled: enabled,
      success: result !== 0,
    });
  } catch (err) {
    console.error("Failed to toggle protection:", err);
    event.reply("protection-status", {
      enabled: !enabled,
      success: false,
      error: err.message,
    });
  }
});

// IPC handlers for window controls
ipcMain.on("window-minimize", () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.on("window-maximize", () => {
  if (mainWindow) {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  }
});

ipcMain.on("window-close", () => {
  if (mainWindow) mainWindow.close();
});

ipcMain.on("set-ignore-mouse-events", (event, ignore, options) => {
  if (mainWindow) {
    mainWindow.setIgnoreMouseEvents(ignore, options);
  }
});
