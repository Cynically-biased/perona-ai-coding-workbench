<p align="center">
  <img src="assets/perona-guide.svg" alt="Perona AI Coding Workbench. Chat, edit, preview, and playtest." width="960">
</p>

<p align="center">
  <a href="https://github.com/Cynically-biased/perona-ai-coding-workbench/releases/latest"><strong>↓ Download for Windows</strong></a>
  &nbsp;·&nbsp;
  <a href="#get-started">Get started</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/Cynically-biased/perona-source-code">Source code</a>
</p>

## Why I made Perona

> I wanted working with AI to feel easier. I kept opening separate terminals for Codex and Claude, then jumping between IDEs depending on what I was building. I made Perona so I could keep the agents, code, Git, and a live preview together while I worked.

## Pick up where you're working

| If you’re working on… | Open this in Perona |
| :--- | :--- |
| **An idea with an AI agent** | Open a Codex or Claude chat. Run both in the same project and check **Workflow** for commands, searches, and tool calls. |
| **A codebase** | Open **Files** to edit, use **Quick Open** with `Ctrl+P`, and review what changed in **Git**. Drag a tab outside the window to give it its own screen space. |
| **A local website** | Open **Services** to run a Django, FastAPI, or custom server, or manage an installed XAMPP setup. Use **Preview** to open the running site. |
| **A Python project** | Open **Menu → Python** to create or choose a virtual environment, run pytest, or debug a script. |
| **A game** | Switch to **Game Dev Mode** for a separate list of game projects, saved layouts, and controls for running and building a configured game. |

## Get started

### 1 · Install Perona

Download the Windows x64 `.exe` installer from the release page and run it. [Latest Windows release](https://github.com/Cynically-biased/perona-ai-coding-workbench/releases/latest)

### 2 · Set up the agent you use

Install and sign in to [Codex CLI](https://developers.openai.com/codex/cli/) or [Claude Code](https://code.claude.com/docs/en/setup). Make sure its command works from a Windows terminal. Install the native Windows build of tmux for agent sessions.

```powershell
winget install --id arndawg.tmux-windows --exact
```

Install [Git for Windows](https://gitforwindows.org/) to use Git Bash and Perona’s Git tools.

### 3 · Open a project

Choose **Menu → Open project…**, or drag a folder from File Explorer into the Codex or Claude section. Inside a project, use **+ Codex** or **+ Claude** to add another agent session. Split the layout by dragging a tab to the side of another pane.

<details>
<summary><strong>Setting up Python, local servers, or games</strong></summary>

- **Python** · Choose the project interpreter in **Menu → Python**. Perona will tell you if Jedi, pytest, or debugpy is needed for the action you chose.
- **Web services** · Start your project server in **Services → Project web server** and open its local URL in **Preview**. XAMPP users can manage their installed services from the **XAMPP** tab.
- **Games** · Open a folder in **Game Dev Mode** or add an editor project through its right-click menu. Choose **Configure engine…** to set an engine executable and launch or build arguments.

</details>

## Downloads, source, and feedback

- **Downloads and update notes** · [Releases](https://github.com/Cynically-biased/perona-ai-coding-workbench/releases)
- **Build from source** · [Perona source code](https://github.com/Cynically-biased/perona-source-code)
- **Report a problem or suggest an improvement** · [GitHub Issues](https://github.com/Cynically-biased/perona-ai-coding-workbench/issues)
