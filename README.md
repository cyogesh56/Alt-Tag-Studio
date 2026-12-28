<div align="center">
  <img src="public/logo.png" alt="Alt-Tag Studio Logo" width="120" />
  <h1>⚡ Alt-Tag Studio</h1>
</div>

**Alt-Tag Studio** is a powerful, privacy-first, AI-driven application designed to automate the tedious process of writing WCAG-compliant `alt` texts for HTML images. 

Rather than uploading your entire codebase to an online tool, Alt-Tag Studio is a native desktop application that works completely **locally on your machine**. It uses the modern File System Access API to parse your HTML, read your local image folders securely, and seamlessly inject AI-generated alt texts back into your original HTML files without requiring you to manually copy, paste, or download duplicated files.

## 🚀 Download for macOS, Windows, Linux

[![Download from Releases](https://img.shields.io/badge/Download%20from%20Releases-blue?style=for-the-badge&logo=github)](https://github.com/cyogesh56/Alt-Tag-Studio/releases/)

---

![Alt-Tag Studio opens a website, describes a boat photo with AI and saves the text into the code, then Claude describes the remaining images until the report reaches 100%](docs/media/demo.webp)

## ✨ Features

- **Available on macOS, Windows & Linux:** A truly cross-platform app to empower your workflow wherever you are.
- **One Workspace for Your Whole Site:** Open your project folder and work through every page: pages on the left, the image and its alt text in the center, code on the right. Resize or collapse the side panels to suit you.
- **HTML, Markdown, React, Vue and Astro:** Finds images in `.html`, `.md`, `.jsx`, `.tsx`, `.js`, `.vue` and `.astro` files, including `<Image>` components and imported pictures, and writes alt text without touching the rest of your code.
- **Check Any Website:** Enter an address to see which images on a live site need alt text, up to 200 pages at a time. Nothing on the website is changed.
- **GitHub Check:** Add one file to your project and GitHub points out images without alt text in every pull request.
- **Works With AI Apps (MCP):** Let Claude, Codex, Cursor and others find images and write alt text in the folders you choose, without an API key in Alt-Tag Studio.
- **Works With Your Services (MCP):** Connect Webflow, WordPress or any other MCP service, and let your AI write alt text there. You approve the changes.
- **Single and Grid Views:** Focus on one image at a time, or see every image on the page and filter by status.
- **Search Everything:** Press Cmd/Ctrl+K to jump to any page or command.
- **Several Pages at Once:** Keep multiple pages open and switch between them.
- **Session Restoration:** Jump back into your last project when the app restarts, or pick another from your recent projects.
- **Auto-Save & In-Place Seamless Saves:** Background 5-minute auto-save keeps your progress safe. You can also save in-place, save a copy, or restore the version you opened from the page menu.
- **Multi-AI Provider Support:** Connect your API keys to industry-leading vision models. Includes out-of-the-box support for:
  - <img src="https://cdn.simpleicons.org/googlegemini/8E75B2" width="16" height="16" align="center" alt="Gemini Logo" /> Google Gemini
  - <img src="https://cdn.simpleicons.org/openai/412991" width="16" height="16" align="center" alt="ChatGPT Logo" /> OpenAI ChatGPT
  - <img src="https://cdn.simpleicons.org/anthropic/D97757" width="16" height="16" align="center" alt="Claude Logo" /> Anthropic Claude
- **Key Testing & Model Choice:** Check that an API key works with one click (no tokens used) and pick which model each provider uses.
- **Smart Auto-Switching:** If your active model runs out of quota (429 rate limit), the app automatically switches to your next configured API key to prevent workflow interruption. (Requires 2+ keys saved).
- **Context-Aware Alt Text:** The AI sees what a visitor sees around each image: the page title, nearest heading, figure caption, link destination and nearby text. Linked images get alt text that says where the link goes. Choose the length, language and your own house style in Settings, and see exactly what is sent with each image.
- **Batch Drafts & Review:** Draft alt text for every image missing it in one click. Nothing is written until you review each draft or apply them all, and a single undo reverses the batch.
- **Project Report:** Scan the whole project for missing, decorative and suspicious alt text (file names, generic words, "image of…"), fix images right in the report, and export the results as CSV.
- **Intelligent Alt-Text Memory:** The app remembers the alt text you write for each image in your project. When the same image appears on another page without alt text, the box is pre-filled for you, saving API calls and copying.
- **Decorative Images:** Mark purely decorative images with an empty `alt=""` so screen readers skip them.
- **Keyboard Shortcuts & Undo:** Save & next, Generate, move between images and save without leaving the keyboard, with undo and redo for every alt-text change.
- **Privacy-First Local Processing:** Your project files are parsed entirely locally. Only the image being described (and, if you allow it, a little of the surrounding page text) is sent to the AI provider you choose. API keys are encrypted with your operating system's keychain.
- **Live Code View:** See exactly where each image sits in your page, with syntax highlighting that stays fast on very long files.
- **Accessible and at Home on Your System:** Keyboard-friendly, labelled for screen readers, and designed for WCAG AA contrast. Follows your system's light or dark mode, accent color and reduced-motion setting.

---

## 🖼️ Screenshots

| | |
|---|---|
| ![A photo of a boat on a mountain lake with an AI-written description below it and the page's code on the right](docs/media/editor.jpg)<br>**Describe an image** and see where it sits in the code | ![Five travel photos in a grid, four marked Done with their alt text and one marked Missing](docs/media/grid.jpg)<br>**Work through a page** in the grid |
| ![Project report in dark mode showing that 56% of 16 images have good alt text, with a list of images to fix](docs/media/report-dark.jpg)<br>**Project report**, in dark mode | ![Website check listing images with missing alt text across 3 pages](docs/media/website.jpg)<br>**Check a website** by its address |

Photos from [Unsplash](https://unsplash.com). Hollow Pine is a made-up company.

---

## 🛠️ How It Works

1. **Connect Your AI:** Add an API key for Google Gemini, OpenAI ChatGPT or Anthropic Claude during setup or in Settings. You can skip this and write alt text yourself.
2. **Open Your Website:** Choose your site's root folder, or drop it onto the window. The app finds your pages and images.
3. **Pick a Page:** Click any page in the list, or open the **Project Report** to see every image that still needs attention.
4. **Generate & Save:** Click **Generate** to let the AI describe the image, or write it yourself. **Save & next** adds the alt text to the page and moves on. Press **Save** to write your changes to the file.

## 🔌 Connections

### GitHub check
Open **Project report > GitHub check** and choose **Add to project**, or add this step to a workflow after `actions/checkout`:
```yaml
- uses: cyogesh56/Alt-Tag-Studio@main
  with:
    fail-on: missing   # or: review (also fails on alt text that looks wrong), never
    max-missing: 0     # allow this many, so an existing site can improve over time
    ignore: |
      drafts/**
```
To run the same check on your computer from a copy of this repository: `node action/check.cjs path/to/site`

### Let AI apps use Alt-Tag Studio
1. Open **Settings > Connections** and turn on **Let AI apps use Alt-Tag Studio**.
2. Add the website folders they may use. They can't see anything else through Alt-Tag Studio.
3. Copy the setup text for Claude Code, Codex, Claude Desktop or Cursor.

Then ask, for example, "Find images without alt text in my site and write it." Alt-Tag Studio must be open. Text is written straight to your files; turn off **Allow writing alt text** to only allow checking.

### Connect services
Open **Connected services** and choose **Connect a service**.
- **Webflow:** sign in with your browser.
- **WordPress:** install the MCP Adapter plugin on your site, then enter your site address, username and an application password.
- **Anything else:** enter the address of an MCP server, or the command that starts one.

This uses the AI provider you connected in Settings, which sees what the service returns. Any action the service does not label as read-only waits for your approval. Sign-ins are encrypted with your operating system's keychain.

## 📝 Changelog

### v2.1
- **Feature:** React, Vue and Astro files, alongside HTML and Markdown. When code decides the alt text or the image, the app says so instead of overwriting it.
- **Feature:** Check any website by address. Images that repeat across pages are listed once, and pages built by scripts are opened in a hidden browser window first.
- **Feature:** GitHub check for pull requests, with a limit for existing sites that still have images to fix.
- **Feature:** AI apps such as Claude, Codex and Cursor can use Alt-Tag Studio over MCP, limited to the folders you allow.
- **Feature:** Connect Webflow, WordPress and other MCP services, and approve what your AI changes there.
- **Enhancement:** Open pages pick up changes made by AI apps, unless you have unsaved edits.
- **Fix:** Images that load late are matched by their real address instead of their placeholder.

### v2.0
**New design**
- **Feature:** Redesigned from the ground up around one workspace: your pages on the left, the image and its alt text in the center, and the code on the right. Both side panels can be resized by dragging, reset with a double-click, and collapsed. They fold away by themselves in small windows.
- **Feature:** Grid view. See every image on a page at once, filter by status, and write or review alt text without opening images one by one.
- **Feature:** Search with Cmd/Ctrl+K to jump to any page or command.
- **Feature:** New setup in three visual steps: see how it works, connect your AI, open your website. It checks your API key as you add it and shows what stays on your computer.
- **Feature:** Drop a project folder anywhere on the window to open it, or pick from your recent projects.
- **Feature:** Fix images directly in the Project Report, which is now a full view with a score, filters and thumbnails.
- **Feature:** A list of all keyboard shortcuts (Cmd/Ctrl+/), and new shortcuts for the panels, report, settings and opening a folder.
- **Enhancement:** Follows your system's light or dark mode, accent color, font, and reduced-motion and contrast settings. New window styles for macOS and Windows 11, and full app menus.
- **Enhancement:** "Save & next" goes straight to the next image without alt text, then offers the next page that needs work.
- **Enhancement:** Settings are regrouped and save as you change them.
- **Enhancement:** Works in smaller windows. The "Screen too small" message is gone.

**Speed**
- **Enhancement:** Large pages respond far faster. On a 3,000-line test page with 100 images, typing went from about 1,400 ms per keystroke to about 10 ms, and moving to the next image from about 2 seconds to about 25 ms.

**Accessibility**
- **Accessibility Fix:** Text and controls have stronger contrast, including with your own system accent color.
- **Accessibility Fix:** Page tabs, menus and panel edges now work from the keyboard, and Escape closes Settings.

**Fixes**
- **Fix:** The desktop app no longer refuses access to a project folder dropped onto it. The permission rule added in v1.3.5 was too strict.
- **Fix:** Exporting the report now offers to save a CSV file instead of an HTML file, and cells that look like spreadsheet formulas are made safe.

**Changed**
- The file list now always shows only HTML and Markdown pages, so the "Pages only" filter is gone.

### v1.3.5
**New features**
- **Feature:** Project Report. Scan every page for missing, decorative and suspicious alt text (file names, generic words such as "image", text starting "photo of…", or very long descriptions), see line numbers, jump straight to any image, and export a CSV.
- **Feature:** Batch drafts. "Draft all missing" writes AI drafts for every image without alt text in the open file, reusing alt-text memory first so you don't pay for repeats. Review each draft with Update & Next, or "Apply all drafts" in one step.
- **Feature:** Context-aware AI. The AI now receives the page title, nearest heading, figure caption, link destination and nearby text, so linked images describe where the link goes and captions aren't repeated. A "What the AI sees" panel shows exactly what is sent.
- **Feature:** New "Alt-text style" settings: length (short or detailed), language (matches the page by default), house-style notes, and a switch to turn page context off.
- **Feature:** "Mark Decorative" button for images that should have an empty `alt=""`.
- **Feature:** Test an API key with one click (no tokens used) and choose which model each provider uses.
- **Feature:** Keyboard shortcuts: Cmd/Ctrl+Enter (Update & Next), Cmd/Ctrl+G (Generate), Alt+↑/↓ (previous/next image), Cmd/Ctrl+S (save), plus undo and redo (Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z) for every alt-text change.
- **Feature:** Explorer "Refresh" button and a "Pages only" filter.
- **Feature:** Character counter on the alt-text box, highlighting text over 125 characters.
- **Enhancement:** Anthropic Claude now uses Claude Haiku 5.5 (the previous Claude model was retired).
- **Enhancement:** SVGs and very large images are converted and resized automatically before they are sent to the AI.
- **Enhancement:** Builds for both Apple Silicon and Intel Macs, and for both x64 and ARM Linux.
- **Enhancement:** Installers are about half the size of v1.2.5 (for example, 125 MB instead of 247 MB for the Mac download).

**Security**
- **Security:** API keys are now encrypted with your operating system's keychain. Keys saved by earlier versions move over automatically.
- **Security:** AI-generated alt text is fully escaped before it is written, so text in an image can no longer inject code into your HTML.
- **Security:** Hardened desktop app: web security and sandboxing switched on, a strict Content-Security-Policy, navigation away from the app blocked, and unneeded permissions denied.
- **Security:** Removed unused packages and upgraded Electron to version 45. The app now ships with no known vulnerable dependencies.

**Fixes**
- **Fix:** Markdown files can now actually be opened from the explorer.
- **Fix:** An AI result no longer lands on the wrong image if you move on while it is generating.
- **Fix:** Closing a tab with unsaved changes now asks first, and opening a new project closes the previous project's tabs.
- **Fix:** Auto-save now really runs every 5 minutes (and only when something changed).
- **Fix:** Before saving, the app checks whether another program changed the file, and never silently overwrites those changes.
- **Fix:** "Restore Original" now returns to the version you opened, not the last save.
- **Fix:** Image paths are resolved from the page's own folder, with support for `../`, `?v=` query strings, `#` fragments, spaces (`%20`) and embedded `data:` images. Images hosted online are clearly labelled.
- **Fix:** Images inside HTML comments, scripts and code blocks are ignored, `data-src` is no longer mistaken for `src`, and self-closing `<img />` tags keep their `/`.
- **Fix:** File statuses and alt-text memory are now kept separately for each project, and memory never replaces alt text that is already in the file. (Statuses saved by earlier versions are given to the first project you open after updating.)
- **Fix:** Theme, auto-save and auto-switch settings are remembered between launches, and Settings warns before discarding an unsaved key.
- **Accessibility Fix:** The file explorer, switches and buttons are fully keyboard-accessible and properly labelled.
- **Under the hood:** Added automated tests and continuous integration that check every change.

### v1.2.5
- **Feature:** Added full support for Markdown (`.md`) files to automatically detect and parse standard markdown images `![alt](src)`.
- **Feature:** Replaced the "Mark as Completed" checkbox with a fully functional Status Dropdown ("In Progress", "Pending", "Completed").
- **Feature:** Added native unsaved file confirmation prompts when closing the app from the title bar or opening a new project, preventing accidental data loss.
- **UI Enhancement:** Moved status badges directly underneath the filename in the editor header, color-matching them perfectly with the file explorer icons (and removing emojis).
- **UX Fix:** The "Pending" auto-override logic has been removed so manually changing a file's status correctly retains it.
- **UX Fix:** The unsaved blue dot indicator now correctly disappears instantly when a file is saved.
- **UX Fix:** "Save All Files" correctly saves all open unsaved files in memory, instead of just the currently active one.

### v1.2.0
- **Feature:** Added "Completion Status" tracking to let you manually mark files as "Completed".
- **Feature:** Re-opening a completed file automatically checks for newly added images. If missing alt texts are found, the file goes into a "Pending Update" state.
- **UI Enhancement:** Overhauled the Editor's control panel with a clean 2x3 grid layout to quickly show "Current Image", "Processed Count", and "AI Selection".
- **UI Enhancement:** File explorer now visualizes completion statuses using color-coded file icons (Green: Completed, Orange: Pending, Gray: Not started).
- **UI Enhancement:** Added a blue dot indicator in the file tree to signify unsaved changes within files.

### v1.1.3
- **Feature:** Added a new "Save All Files" button to the sidebar for quicker explicit saves.
- **UI Fix:** Enforced CSS word-wrapping in the Code Preview pane via `lineProps` to correctly wrap long, individual code lines without horizontal scrollbars.
- **Accessibility Fix:** Added proper ARIA roles and auto-focus logic to all custom modal dialogs.
- **Accessibility Fix:** Made system toast notifications use `aria-live` so they are gracefully announced to screen-readers.
- **Accessibility Fix:** Explicitly marked decorative landing page images as hidden from screen readers.
- **Accessibility Fix:** Added `tabIndex` to scrollable text containers so keyboard-only users can navigate and scroll code previews.

### v1.1.2
- **UX Fix:** Reopening the app now automatically bypasses the landing page and opens directly into the IDE, seamlessly restoring your previous session.
- **Fix:** Fixed a bug where saved API keys were not correctly restoring from memory upon app launch.
- **Fix:** The "Save Copy" function now explicitly forces the native OS "Save As" dialog to prompt the user for the destination path.

### v1.1.0
- **Feature:** Introduced **Intelligent Alt-Text Memory**. Generated descriptions are now automatically saved and mapped to image filenames. The app will autonomously pre-fill the alt-text box whenever it encounters the same image globally, notifying the user.
- **Enhancement:** Added a comprehensive memory management panel in Settings to clear saved alt-texts safely.

### v1.0.6
- **Architecture:** Transitioned from a simple linear flow to a comprehensive Project-Wide IDE layout.
- **Feature:** Added native multi-file support. You can now open an entire directory and manage multiple HTML files via a tabbed interface.
- **Feature:** Session Persistence. The app automatically remembers your active project folder on restart.
- **Feature:** Introduced Auto-Switch logic that automatically falls back to the next saved API key if the active one runs out of quota (`429` error). This feature dynamically disables if fewer than two API keys are configured.
- **Feature:** Added robust decoding support to gracefully handle complex file paths (e.g., spaces converted to `%20`).
- **Feature:** Extensive Editor actions (Save a Copy, Restore Original, Skip Image, Navigate Back).
- **Enhancement:** AI Provider dropdowns dynamically filter to only display configured providers and use beautiful official provider SVG icons.
- **UI & Accessibility:** Restored the clean, static 3-column flexbox layout (Explorer, Code, Preview). Fast-rendering custom hover tooltips added for all sidebar actions.
- **UX & Rendering:** System toast notifications now gracefully animate from the bottom-center. Deep text-wrapping added to the code preview to eliminate horizontal scrolling.
- **Fix:** Intercepted all external links (e.g., "Get Key") to open in the user's default system browser rather than inside an internal Electron window.
- **Cleanup:** Removed deprecated API providers (DeepSeek, Qwen) to focus on top-tier multimodal vision models.

### v1.0.0
- **Initial Release:** Privacy-first, local File System Access API parsing for automated WCAG-compliant Alt-Text generation using Google Gemini, OpenAI ChatGPT, and Anthropic Claude.

---

## 🚀 Getting Started (Development)

Want to run Alt-Tag Studio locally, contribute, or build your own desktop version? Follow these steps:

### Prerequisites
- Node.js (v18+ recommended)
- Git

### 1. Clone the Repository
```bash
git clone https://github.com/cyogesh56/Alt-Tag-Studio.git
cd Alt-Tag-Studio
```

### 2. Install Dependencies
This project is built using React, Vite, TypeScript, and Tailwind CSS.
```bash
npm install
```

### 3. Run the Development Server
```bash
npm run dev
```
Open the `localhost` URL provided in your terminal to view the app in your browser.

---

## 📦 Building for Production

To build the optimized static web assets:
```bash
npm run build
```
This will generate a `dist` folder containing the compiled app, ready to be hosted on Vercel, Netlify, or any static file server.

### Desktop App (Electron)
The desktop app wraps the Vite build in Electron. Build installers with:
```bash
npm run electron:build        # macOS (.dmg, Apple Silicon and Intel)
npm run electron:build:win    # Windows (x64 installer)
npm run electron:build:linux  # Linux (AppImage and .deb, x64 and ARM)
```
Installers are written to the `release` folder.

### Checks
```bash
npm run lint   # type-check
npm test       # unit tests
npm run build:action  # rebuild the GitHub check after changing it (commit action/check.cjs)
```

---

## 🤝 Contributing
Contributions, issues, and feature requests are always welcome! Feel free to fork this repository, make your tweaks, and submit a Pull Request.

## 📄 License
This project is open-source. Feel free to use, modify, and distribute it as needed.
