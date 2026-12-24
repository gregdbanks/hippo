<p align="center"><img src="src-tauri/icons/128x128@2x.png" alt="Hippo, a pixel art hippo" width="128" /></p>

# Hippo

A small macOS app that finds every Claude Code config file under your home folder, so you can read, edit and add them in one place, and see when they're getting too big to be useful.

The name is short for hippocampus, the part of the brain that stores memories. Claude starts every session with no memory of the last one, except what its config files tell it. Hippo is the one place to see and fix all of it.

- **Claude:** `CLAUDE.md` files, `.claude/rules`, skills, `settings.json`, and Claude's saved memory.
- **Portable instructions:** `AGENTS.md`, read by Claude Code and other agents.
- **Size gauges** use the limits from Claude's own docs, for example: `CLAUDE.md` under 200 lines, only the first 200 lines of `MEMORY.md` load.
- **Every-session total** per project: roughly how many tokens Claude reads before you type anything.
- **Map** of every config file and skill in four views: Tree (folders, skills by category, detail panel), Radial (wheels with call arcs), Layers (what loads always, per project, on demand, on events or never, for the folder you start in) and Constellation (a graph of what points to what, with orphans highlighted).
- **Source labels** say who added each skill or rule, from git or a label you set. **Uses tools** lists the scripts and data files a skill runs, and flags any that are missing.
- **Concepts page** with one card per file type (CLAUDE.md, rules, skills, subagents, commands, hooks, memory, output styles, plugins, MCP servers, workflows): what it is, where it lives, when it loads, who decides, and what you have.
- **Alerts:** a macOS notification when a file crosses a limit, plus at most one daily summary while something needs attention. The menu bar icon shows the count.
- **Reference docs** in any `docs/claude/` folder show up and can be edited, so big CLAUDE.md files can point to them instead of holding everything.
- **Context size page:** how context stays small, what runs by itself, and what's left for you to decide.
- **Ontology page:** if you have a data ontology skill, read it as a book or press Listen to hear it.

Everything stays on your machine. Hippo makes no network requests.

## How it works

The screenshots below use a made-up company, Northwind, so they show nothing real. The same walkthroughs are in the app under **How it works**, with numbered callouts on each screen.

**Find what needs attention.** Overview lists every file over or close to its limit, with the reason and where the limit comes from.

![Overview with a CLAUDE.md over its limit](src/client/tours/img/getting-around-1.jpg)

**See what loads before you type.** Pick the folder you start a session in. Hippo shows every file Claude reads, from your global folder down to the project, and roughly how many tokens that costs.

![Map tree, showing what loads for one project](src/client/tours/img/what-loads-4.jpg)

**Sort files by when they load.** The Layers view puts every file in a band: always, per project, on demand, on events or never.

![Layers view with the always and per project bands](src/client/tours/img/before-you-type-2.jpg)

**See who made a skill and what it runs.** The detail panel lists the skills it calls, what calls it, where it's named and the scripts it uses, with a Source badge for who added it.

![Map detail panel for one skill](src/client/tours/img/map-views-5.jpg)

**Trim a file that's too long.** Find the section that only matters for some files, move it into a rule with `paths:`, and the gauge goes green.

![Find in a file, with the match highlighted](src/client/tours/img/trim-a-file-3.jpg)

**Undo a bad edit.** Every save keeps the version before it. Load one, read it, and save to restore it.

![Editor showing an older version loaded from History](src/client/tours/img/undo-an-edit-2.jpg)

### Try it without your own files

```bash
npm run demo        # builds the fake Northwind home and its snapshot (needs Rust)
npx vite --port 5174
```

Then open `http://localhost:5174/demo/index.html`. `npm run screenshots` retakes every How it works screenshot from that demo, so they never show your real files.

## Install

You need macOS, [Node.js](https://nodejs.org) 18 or newer, and [Rust](https://rustup.rs).

```bash
git clone https://github.com/gregdbanks/hippo.git
cd hippo
npm install
npm run build
```

The build copies `Hippo.app` to your Desktop. To put it somewhere else:

```bash
HIPPO_INSTALL_DIR=/Applications npm run build
```

Turn on "Open Hippo at login" on the Overview page if you want alerts after a restart. macOS asks once to allow notifications.

The first launch can take a few seconds. If some of your projects live in Desktop or Documents, macOS asks whether Hippo can read those folders. Allow it to include them, or decline and they're skipped.

### Turn on the voice (optional)

```bash
npm run voice
```

This adds a Listen button to the Ontology page. It needs [uv](https://docs.astral.sh/uv/) and downloads about 500 MB once: [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M), an open text to speech model, and the Python packages it runs on. After that the voice runs on your Mac, and the text never leaves it.

## What it can change

Hippo only saves Claude config files inside your home folder. It warns before overwriting a file that changed on disk since you opened it, and it won't save a settings file that isn't valid JSON. New rules and skills are created from a template and never overwrite an existing file.

## Development

```bash
npm run dev          # app with hot reload
npm test             # frontend unit tests
npm run typecheck
cd src-tauri && cargo test --lib   # backend tests
```
