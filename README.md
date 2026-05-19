# Easy Interview (Invisible Screen Capture App)

This application uses the native Windows API `SetWindowDisplayAffinity` to prevent itself from being captured by screen sharing and recording software.

## Features
- **WDA_EXCLUDEFROMCAPTURE**: The window is visible to the user but invisible to capture software (Windows 10 2004+).
- **Electron setContentProtection**: Dual-layer protection using Electron's built-in API.
- **Frameless & Transparent**: Modern UI with transparency and custom dragging.
- **Toggle Protection**: Dynamically enable/disable protection at runtime.
- **Always on Top**: Stays above other windows.

## Prerequisites
- **Windows 10 or 11** (WDA_EXCLUDEFROMCAPTURE requires version 2004 or newer).
- **Node.js** installed.

## Installation
1. Clone or download this project.
2. Open a terminal in the project directory.
3. Install dependencies:
   ```bash
   npm install
   ```

## Running the App
```bash
npm start
```

## How to Test Protection

### 1. OBS Studio
- Open OBS Studio.
- Add a new **Window Capture** source.
- Select "Invisible Screen Capture App".
- **Result**: The preview should show a black window or a transparent area where the app is.
- Try **Display Capture**: The window should also be hidden from the desktop view in OBS.

### 2. Zoom / Microsoft Teams / Google Meet
- Start a meeting.
- Share your **entire screen**.
- Ask a participant if they can see the app window.
- **Result**: They should see your desktop, but the app window will be invisible or appear as a black box to them.

### 3. Discord
- Share your **screen** (not just the window).
- **Result**: The app will be hidden from the stream.

## Technical Details
- **koffi**: Used for FFI (Foreign Function Interface) to call `user32.dll`.
- **SetWindowDisplayAffinity**:
  - `0x00000011` (17): Excludes the window from being captured while remaining visible on the monitor.
- **win.setContentProtection(true)**: Electron's wrapper for basic display affinity.
