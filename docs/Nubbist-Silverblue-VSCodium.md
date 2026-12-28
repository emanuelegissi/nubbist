# Nubbist on Fedora Silverblue with VSCodium and Codex

Use your existing **dev** Toolbx, VSCodium RPM, nvm installation and **VSCodium (Dev Toolbox)** launcher. The commands below assume Bash and a checkout at `~/Projects/nubbist`. Substitute your own checkout path if necessary.

## 1. Start from the existing setup

On the **Silverblue host**, open a terminal and enter your container.

```bash
toolbox enter dev
```

**Inside dev**, verify the tools. The first command should print “Inside Toolbx”.

```bash
test -f /run/.toolboxenv && echo "Inside Toolbx"
command -v codium
git --version
command -v nvm
```

If `nvm` is missing, load the installation created by the nvm installer. If you set a custom `NVM_DIR`, use that path.

```bash
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
source "$NVM_DIR/nvm.sh" --no-use
```

If you already have the project, skip extraction. Otherwise, save `Nubbist-Codex-starter.zip` in Downloads, adjust the path for your system and run the following inside `dev`.

```bash
command -v unzip >/dev/null || sudo dnf install unzip
mkdir -p "$HOME/Projects"
if [ -e "$HOME/Projects/nubbist" ]; then
  echo "Project folder already exists. Skipping extraction."
else
  unzip -n "$HOME/Downloads/Nubbist-Codex-starter.zip" -d "$HOME/Projects"
fi
```

## 2. Use the project’s Node version

Run these commands **inside dev**. Check that the directory contains the project files before installing Node.

```bash
cd "$HOME/Projects/nubbist"
ls -l AGENTS.md package.json .nvmrc
cat .nvmrc
nvm install
nvm use
node --version
node -p "process.execPath"
npm test
```

The version 29 starter pins **24.24.0**. Its two tests check a valid 510-minute enrolment and a rollback after an invalid employee reference. Both should pass. The original starter needs no additional npm packages and has no web server yet. For a more recent checkout with dependencies, follow its README and lockfile.

**Why keep your existing default?** Your `lts/*` alias is useful for other projects. Running `nvm use` without a version in the Nubbist folder selects its `.nvmrc` for that shell. It leaves the default alias intact.

The links in `~/.local/bin` point to the versions selected when you created them. Toolbx shares your home directory with Silverblue, so replacing these links can affect other tools. Leave them in place if they work. Compare the active commands with the symlink targets using these checks.

```bash
type -a node npm npx
nvm which
ls -l "$HOME/.local/bin/"{node,npm,npx}
```

## 3. Make the first Git checkpoint

For an **existing Git checkout**, run `git status` and skip initialization. For a fresh starter, run `git rev-parse --show-toplevel` first. If Git identifies a parent repository, move the starter outside it. If Git reports no repository, run these commands from the fresh project root.

```bash
git init -b main
git add .gitignore .nvmrc AGENTS.md README.md package.json package-lock.json \
  docs/Nubbist-development-plan.md examples/training/schema.sql tests/training.test.ts
git diff --cached --stat
```

Review the staged files, then run `git commit -m "Start Nubbist with the training fixture"`. If Git requests an identity, set your name and email with `git config --local user.name` and `git config --local user.email` followed by their respective values.

## 4. Open VSCodium and connect Codex

For the first run, save your work and quit existing VSCodium windows so that a previous instance cannot supply a different environment. Launch the editor from the project root **inside dev**.

```bash
nvm use && codium .
```

1. In VSCodium press **Ctrl+Shift+X** and search for `@id:openai.chatgpt`.
2. Check the [Codex listing on Open VSX](https://open-vsx.org/extension/openai/chatgpt/). Install the matching OpenAI extension if available for your build.
3. Open the Codex panel and sign in with ChatGPT. Use the local project folder. If the panel is missing, look for **Codex: Open Codex Sidebar** in the command palette.
4. In **Terminal → New Terminal**, run the checks below. A new interactive shell can load your default Node version from `.bashrc` again.

```bash
pwd
test -f /run/.toolboxenv && echo "Inside Toolbx"
nvm use
node -p "process.execPath"
npm test
```

Check the environment Codex itself sees by sending this first message.

```text
Read AGENTS.md and README.md. Without editing files, show the current
directory, check /run/.toolboxenv and compare node --version with .nvmrc.
Print node -p "process.execPath" and run npm test. Report any mismatch.
```

If the terminal and Codex both use the pinned version and the tests pass, use the Phase 0 prompt in `README.md`. Leave later phases for separate tasks.

### If the extension is unavailable

Use the Codex CLI in VSCodium’s integrated terminal. This also helps when the extension runs with a different Node environment. Run the following commands in the project folder.

```bash
nvm use
npm install -g @openai/codex
codex
```

Choose **Sign in with ChatGPT** and use the same first message. With nvm, the global npm installation belongs to the active Node installation. Use your normal user. If you later change Node versions, check `command -v codex` again.

## 5. Daily launch

Keep your existing **VSCodium (Dev Toolbox)** GNOME entry for general work. Its command enters `dev` and launches VSCodium. It does not explicitly select a project or run `nvm use`. For Nubbist, use the following two steps.

**Silverblue host**

```bash
toolbox enter dev
```

**Inside dev**

```bash
cd "$HOME/Projects/nubbist" && nvm use && codium .
```

### Optional one-command launch from the host

If you want a separate Nubbist editor session, run this from a **host terminal**. It starts VSCodium in `dev`, reads the project pin and sets a dedicated user-data directory. Your existing desktop entry is unchanged. The separate session can have its own preferences and may ask you to sign in again.

```bash
toolbox run -c dev bash -c '
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  source "$NVM_DIR/nvm.sh" --no-use || exit 1
  cd "$HOME/Projects/nubbist" || exit 1
  nvm use --silent || exit 1
  exec codium --user-data-dir "$HOME/.local/share/nubbist-codium" .
'
```

If the project pin changes, run `nvm install` in the project directory inside `dev` before using this shortcut again.

## References

- [Toolbx and shared home directories](https://containertoolbx.org/)
- [VSCodium installation](https://vscodium.com/install) and [extension registries](https://github.com/VSCodium/vscodium/blob/master/docs/extensions.md)
- [nvm v0.42.0 and .nvmrc](https://github.com/nvm-sh/nvm/blob/v0.42.0/README.md#nvmrc)
- [Codex IDE guide](https://developers.openai.com/codex/ide/) and [Codex CLI](https://github.com/openai/codex)
