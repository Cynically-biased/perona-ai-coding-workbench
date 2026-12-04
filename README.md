<p align="center">
  <img src="assets/vesper-ink-banner.png" alt="Vesper AI Coding Workbench, with the original moth mascot" width="960">
</p>

<p align="center">
  <a href="https://github.com/Cynically-biased/vesper-ai-coding-workbench/releases/latest"><strong>Download for Windows</strong></a>
  &nbsp;·&nbsp;
  <a href="#get-started">Get started</a>
  &nbsp;·&nbsp;
  <a href="#your-first-project">Try a first project</a>
  &nbsp;·&nbsp;
  <a href="#if-you-get-stuck">Get help</a>
</p>

## Why I made Vesper

I wanted to work with AI without keeping a separate terminal open for each agent or switching IDEs every time I changed projects. Vesper puts Codex and Claude chats beside the files, terminal, Git tools, and preview for the project you’re working on. The little moth who wanders around the workbench is Vesper too.

## Get started

1. **Install Vesper.** On the latest release, open **Assets** and download `Vesper.Setup.1.3.0.x64.exe` or the equivalent installer for the current version. Run the installer and open Vesper from the Start menu. [Windows downloads](https://github.com/Cynically-biased/vesper-ai-coding-workbench/releases/latest)
2. **Set up one AI agent.** Install Codex CLI or Claude Code and sign in using its own setup guide. Vesper uses the agent installed on your PC. [Codex CLI setup](https://developers.openai.com/codex/cli/) · [Claude Code setup](https://code.claude.com/docs/en/setup)
3. **Install tmux on Windows.** Vesper uses tmux to keep agent chats running while you switch tabs. Open PowerShell and run the command below.
4. **Install Git for Windows** for the project terminal and Git tools. If Vesper was open during setup, close and reopen it so it can find the new tools. [Git for Windows](https://gitforwindows.org/)

```powershell
winget install --id arndawg.tmux-windows --exact
```

## Your first project

1. Create a folder called `my-first-page` in Documents.
2. In Vesper, choose **Menu → Open project…**, select your folder, and open **Chat** under the agent you installed.
3. Give the agent a small task you can check.

> Make an `index.html` homepage in this folder with a big heading, a short intro, and a button that changes the text when clicked. Use dark plum, lavender, and warm amber. Tell me which files you changed.

Open **Files** to read what the agent wrote. You can open the HTML file from Windows File Explorer to try it in your browser. To use Vesper’s **Preview** tab for a locally served project, start its development server and paste the address it prints into Preview.

> [!TIP]
> Ask for one change at a time. Use **Workflow** to see what the agent ran, and **Changes** or **Git** to review edits before committing them.

## Find your way around

| What you want to do | Where to go |
| --- | --- |
| Ask Codex or Claude to work on the selected project | **Chat** |
| See tool calls and activity | **Workflow** |
| Read or edit code, images, documents, and other files | **Files** |
| Run your own commands | **Terminal** |
| Review changes, commit, push, or clone a project | **Git** or **Menu → Clone repository** |
| Open a running local site | **Preview** |
| Start XAMPP or a supported project web server | **Services** |
| Select a Python environment, run tests, or debug | **Menu → Python** |
| Keep game projects in their own workspace | **Game Dev Mode** |

Drag tabs to the edge of a pane to split the workspace. Drag a supported tab such as Chat, Files, or Preview beyond the window to detach it. Drop it back onto a pane to redock it. In Game Dev Mode, the game toolbar lets you select a browser, desktop, or engine target and control the playtest.

Right-click the Vesper mascot and choose **Stay here** if you’d like her to keep reacting from one spot. You can hide her in **Settings → Appearance**.

## If you get stuck

- **An agent is missing.** Check that its CLI and tmux are installed, sign in through the CLI if needed, and reopen Vesper.
- **The local preview is blank.** Make sure your project server is running, then paste the exact local address it prints.
- **Python asks for a package.** Check the selected interpreter under **Menu → Python** and install the named package in that environment.
- **You’re upgrading from an earlier version.** Vesper keeps the existing app data location for saved projects and preferences. You can also download the current installer from Releases. [Windows downloads](https://github.com/Cynically-biased/vesper-ai-coding-workbench/releases/latest)

[Release notes and downloads](https://github.com/Cynically-biased/vesper-ai-coding-workbench/releases) · [Report a problem or suggest an improvement](https://github.com/Cynically-biased/vesper-ai-coding-workbench/issues)
