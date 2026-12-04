<p align="center">
  <img src="assets/perona-guide.png" alt="Perona AI Coding Workbench, with Perona from One Piece" width="960">
</p>

<p align="center">
  <a href="https://github.com/Cynically-biased/perona-ai-coding-workbench/releases/latest"><strong>↓ Download for Windows</strong></a>
  &nbsp;·&nbsp;
  <a href="#get-started">Get started</a>
  &nbsp;·&nbsp;
  <a href="#your-first-project">Try a first project</a>
  &nbsp;·&nbsp;
  <a href="#if-you-get-stuck">Get help</a>
</p>

## Why I made Perona

> I wanted working with AI to feel easier. I kept opening separate terminals for Codex and Claude and switching IDEs depending on what I was building. I made Perona so I could talk to an agent, edit the files it helped create, and see the result in one place.

## Get started

### 1. Install Perona

Open the latest release, expand **Assets** if needed, and download the file named `Perona.Setup…x64.exe`. Run the installer and open Perona from the Start menu. [Download the latest release](https://github.com/Cynically-biased/perona-ai-coding-workbench/releases/latest)

### 2. Set up one AI agent

Choose **Codex CLI** or **Claude Code**, install it using its guide, and sign in with your account. The CLI is the small program Perona uses to talk to the agent. One agent is enough to get started. [Codex CLI setup](https://developers.openai.com/codex/cli/) · [Claude Code setup](https://code.claude.com/docs/en/setup)

Perona also uses **tmux** to keep an agent session running while you switch tabs. Open **PowerShell** from the Start menu and paste this command.

```powershell
winget install --id arndawg.tmux-windows --exact
```

Install **Git for Windows** if you want to use Perona’s project terminal or Git tools. If Perona was open while you installed these programs, close and reopen it so it can find them. [Git for Windows](https://gitforwindows.org/)

## Your first project

**Try a small website you can open immediately.** Create an empty folder in Documents named `my-first-page`. In Perona, choose **Menu → Open project…**, pick the folder, and open **Chat** under the agent you installed.

Give the agent one concrete job. You can paste this prompt as a starting point.

> Make a personal homepage in a single `index.html`. Use a warm pink and dark-purple theme. Add a heading, a short intro, and a button that changes the text when clicked. Keep everything in this folder and explain what you changed.

Once the agent finishes:

1. Open **Files** and click `index.html` to see what the agent wrote.
2. Open that same file from Windows File Explorer to try it in your browser. A single HTML file can run directly.
3. Go back to **Chat** and ask for one change, such as a different heading or button color. Refresh your browser to see the result.

> [!TIP]
> Ask for one change at a time. If the result surprises you, ask the agent to explain which file it changed and why. Use **Workflow** to see its commands, searches, and tool calls.

## Find your way around

| You want to… | Go here |
| :--- | :--- |
| Ask the AI a question or give it a task | **Chat** |
| Find out what the AI did | **Workflow** |
| Read or edit something in the project | **Files** · press `Ctrl+P` to find a file by name, or use the arrow buttons to revisit files and folders |
| Run a command yourself | **Terminal** |
| Open a running local website in Perona | **Preview** · paste the local address printed by your server |
| Start a Django, FastAPI, or custom web server | **Services → Project web server** |
| Choose a Python environment, run tests, or debug a script | **Menu → Python** |
| Keep games in a separate workspace | **Game Dev Mode** |

### Give a tab its own window

Restore Perona to a smaller window, then drag a **Chat**, **Workflow**, **Files**, or **Preview** tab by its label and drop it outside the main window. You can also use the pane’s **⋯ → Detach tab to window** menu. Drag the tab label back onto a pane to place it there, or click **Dock back** to return it.

Try detaching **Preview** when you want to keep a local site or playtest beside your code. The browser keeps its page and history as you move the tab. Compatible docked Windows games can move with it while they run.

### Playtest a game

1. Switch to **Game Dev Mode** and open your game folder.
2. Pick a target in the game toolbar. For **Desktop preview**, use **Setup → Choose game…** if you have a built executable. For **Browser preview**, enter your running game's local URL in **Open Preview**. For **Run in engine**, choose the executable and run arguments in **Setup → Engine settings…**.
3. Use **Play**, **Stop**, or **Restart**. Click **Output** to see game and engine messages. Set build arguments in **Engine settings** to enable **Setup → Build**.

> [!IMPORTANT]
> Enter activates the default confirmation button, including prompts that remove or overwrite files. Press Escape to cancel.

## If you get stuck

<details>
<summary><strong>Perona says it can’t find my agent or tmux</strong></summary>

Check that the agent CLI and tmux are installed on Windows, then close and reopen Perona. If the CLI asks you to sign in, complete that in the CLI and try the chat again.

</details>

<details>
<summary><strong>Preview says the page can’t load</strong></summary>

Start your project’s server first, then copy the address it prints, such as `http://localhost:8000`, into **Preview**. For a plain HTML file like the first project above, you can open it directly in your browser.

</details>

<details>
<summary><strong>Python says a package is missing</strong></summary>

Open **Menu → Python** and check the interpreter selected for the project. Install the package Perona names into that Python environment, then retry. If you changed interpreters, open a fresh project terminal so it picks up the selection.

</details>

---

[Release notes and downloads](https://github.com/Cynically-biased/perona-ai-coding-workbench/releases) · [Report a problem or suggest an improvement](https://github.com/Cynically-biased/perona-ai-coding-workbench/issues)

<sub>Perona is inspired by the character from <em>One Piece</em> by Eiichiro Oda.</sub>
