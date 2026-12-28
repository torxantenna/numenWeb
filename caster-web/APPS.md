# Imitation applications

<!-- Written by test/coverage.mjs. Don't edit it: change test/apps/ or test/coverage.mjs. -->

Caster has rules for particular applications, which are active only while that
application is in front. The page imitates some of them, to show those rules.
A command counts as covered when `test/coverage.mjs` says it to Caster and
checks that it does what it should in the imitation.

## Implemented

| Application | Caster's rules | Commands covered |
|---|---|---|
| [Chrome](#chrome) | `ChromeRule` | 42 of 54 (78%) |
| [Git Bash](#git-bash) | `GitBashRule` | 37 of 42 (88%) |
| [VS Code](#vs-code) | `VSCodeCcrRule`, `VSCodeNonCcrRule` | 105 of 147 (71%) |

## Planned

In this order:

| Application | Caster's rules | Commands | Notes |
|---|---|---|---|
| Firefox | `FirefoxRule` | 43 | Nearly the same commands as Chrome. |
| File Explorer | `IERule` | 11 | Few commands, and easy to show. |
| Excel | `ExcelRule` | 22 | Caster's “cell brov three” types `['b']3` under Python 3, which needs fixing first. |

## Words for the next model

The published model has no pronunciation for these words of the applications'
commands, so what's said with them can't be heard. They get one when the model is
next built and uploaded (see "Imitation applications" in [README.md](README.md)).

| Application | Words |
|---|---|
| Chrome | caret, prev |
| Git Bash | init, untracked |
| VS Code | breakpoint, prev, regex, subregions, uncollapse, unindent |

## Chrome

Covered: 42 of 54 (78%).

| Command | Say | Keys |
|---|---|---|
| `(new window\|win new)` | new window | `key ctrl+n` |
| `(new incognito window \| incognito)` | new incognito window | `key ctrl+shift+n` |
| `new tab [<n>]\|tab new [<n>]` | new tab three | `key ctrl+t` `key ctrl+t` `key ctrl+t` |
| `reopen tab [<n>]\|tab reopen [<n>]` | reopen tab two | `key ctrl+shift+t` `key ctrl+shift+t` |
| `close tab [<n>]\|tab close [<n>]` | tab close two | `key ctrl+w` `key ctrl+w` |
| `win close\|close all tabs` | win close | `key ctrl+shift+w` |
| `(next\|forward) tab [<n>]\|tab (right\|sauce) [<n>]` | forward tab two | `key ctrl+Tab` `key ctrl+Tab` |
| `(back\|previous) tab [<n>]\|tab (left\|lease) [<n>]` | back tab two | `key ctrl+shift+Tab` `key ctrl+shift+Tab` |
| `go (back\|prev\|prior\|previous) [<n>]` | go back two | `key alt+Left` `key alt+Left` |
| `go (next\|forward) [<n>]` | go next two | `key alt+Right` `key alt+Right` |
| `zoom in [<n>]` | zoom in two | `key ctrl++` `key ctrl++` |
| `zoom out [<n>]` | zoom out two | `key ctrl+-` `key ctrl+-` |
| `zoom reset` | zoom reset | `key ctrl+0` |
| `(hard refresh\|super refresh)` | hard refresh | `key ctrl+F5` |
| `find (next\|forward) [match] [<n>]` | find next match two | `key ctrl+g` `key ctrl+g` |
| `find (back\|prev\|prior\|previous) [match] [<n>]` | find back match | `key ctrl+shift+g` |
| `[toggle] caret browsing` | toggle caret browsing \* | `key F7` |
| `[go] home [page]` | go home page | `key alt+Home` |
| `[show] history` | show history | `key ctrl+h` |
| `address bar` | address bar | `key ctrl+l` |
| `[show] downloads` | show downloads | `key ctrl+j` |
| `[add] bookmark` | add bookmark | `key ctrl+d` |
| `bookmark all [tabs]` | bookmark all tabs | `key ctrl+shift+d` |
| `[show] bookmarks` | show bookmarks | `key ctrl+shift+o` |
| `[toggle] full screen` | toggle full screen | `key F11` |
| `(show\|view) page source` | show page source | `key ctrl+u` |
| `[show] (menu \| three dots)` | show menu | `key alt+f` |
| `[show] settings` | show settings | `key alt+f` `type s` |
| `[show chrome] task manager` | show chrome task manager | `key shift+Escape` |
| `(clear history\|clear browsing data)` | clear history | `key ctrl+shift+Delete` |
| `[show] developer tools` | show developer tools | `key ctrl+shift+i` |
| `IRC identify` | IRC identify | `type /msg NickServ identify PASSWORD` |
| `tab <m>\|<nth> tab` | tab three | `key ctrl+3` |
| `last tab` | last tab | `key ctrl+9` |
| `second last tab` | second last tab | `key ctrl+9` `key ctrl+shift+Tab` |
| `switch focus [<n>]` | switch focus two | `key F6` `key F6` |
| `[toggle] bookmark bar` | toggle bookmark bar | `key ctrl+shift+b` |
| `switch user` | switch user | `key ctrl+shift+m` |
| `google that` | google that | `key ctrl+c` `key ctrl+t` `key ctrl+v` `key Return` |
| `wikipedia that` | wikipedia that | `key ctrl+c` `key ctrl+t` `type https://en.wikipedia.org/w/index.php?search=` `key ctrl+v` `key Return` |
| `[show] (extensions\|plugins)` | show extensions | `key alt+f` `type le` `key Return` |
| `more tools` | more tools | `key alt+f` `type l` |

\* Works, but can't be heard yet: the published model has no pronunciation for
one of its words (see [Words for the next model](#words-for-the-next-model)).

Not covered:

| Command | Why |
|---|---|
| `new tab that` | Clicks with the mouse, which the page doesn't have yet. |
| `resume` | The imitation's developer tools have no debugger. |
| `step over` | The imitation's developer tools have no debugger. |
| `step into` | The imitation's developer tools have no debugger. |
| `step out` | The imitation's developer tools have no debugger. |
| `(duplicate tab\|tab duple)` | Caster presses alt+c, which doesn't copy the address, so it pastes whatever was on the clipboard. |
| `(duplicate window\|win duple)` | Caster presses alt+c, which doesn't copy the address, so it pastes whatever was on the clipboard. |
| `checkout [this] pull request [locally]` | Runs git on your computer, on the pull request the browser shows. |
| `update [this] pull request [locally]` | Runs git on your computer, on the pull request the browser shows. |
| `focus notification` | The imitation has no notifications. |
| `allow notification` | The imitation has no notifications. |
| `deny notification` | The imitation has no notifications. |

## Git Bash

Covered: 37 of 42 (88%).

| Command | Say | Keys |
|---|---|---|
| `(git\|get) base` | git base | `type git ` |
| `(git\|get) (initialize repository\|init)` | git initialize repository | `type git init` |
| `(git\|get) add` | git add | `type git add .` |
| `(git\|get) add all` | git add all | `type git add -A` |
| `(git\|get) commit all` | git commit all | `type git add -A; git commit -m ""` `key Left` |
| `(git\|get) status` | git status | `type git status` |
| `(git\|get) commit` | git commit | `type git commit -m ""` `key Left` |
| `(git\|get) bug fix commit <n>` | git bug fix commit twelve | `type git commit -m ""` `key Left` `type fixes #12 ` `key BackSpace` |
| `(git\|get) reference commit <n>` | git reference commit twelve | `type git commit -m ""` `key Left` `type refs #12 ` `key BackSpace` |
| `(git\|get) checkout` | git checkout | `type git checkout ` |
| `(git\|get) branch` | git branch | `type git branch ` |
| `(git\|get) remote` | git remote | `type git remote ` |
| `(git\|get) merge` | git merge | `type git merge ` |
| `(git\|get) merge tool` | git merge tool | `type git mergetool` |
| `(git\|get) fetch` | git fetch | `type git fetch ` |
| `(git\|get) push` | git push | `type git push ` |
| `(git\|get) pull` | git pull | `type git pull ` |
| `CD up` | CD up | `type cd ..` |
| `CD` | CD | `type cd ` |
| `list` | list | `type ls` |
| `make directory` | make directory | `type mkdir ` |
| `undo [last] commit \| (git\|get) reset soft head` | undo last commit | `type git reset --soft HEAD~1` |
| `(undo changes \| (git\|get) reset hard)` | undo changes | `type git reset --hard` |
| `stop tracking [file] \| (git\|get) remove` | stop tracking file | `type git rm --cached ` |
| `preview remove untracked \| (git\|get) clean preview` | git clean preview | `type git clean -nd` |
| `remove untracked \| (git\|get) clean untracked` | remove untracked \* | `type git clean -fd` |
| `(git\|get) stash` | git stash | `type git stash` |
| `(git\|get) stash apply [<n>]` | git stash apply (Not with a number: Caster leaves out a space, and types “git stash applystash@{2}”.) | `type git stash apply` |
| `(git\|get) stash list` | git stash list | `type git stash list` |
| `(git\|get) stash branch` | git stash branch | `type git stash branch NAME` |
| `(git\|get) cherry pick` | git cherry pick | `type git cherry-pick ` |
| `(git\|get) (abort cherry pick \| cherry pick abort)` | git abort cherry pick | `type git cherry-pick --abort` |
| `(git\|get) blame` | git blame | `type git blame PATH -L FIRSTLINE,LASTLINE` |
| `search recursive` | search recursive | `type grep -rinH "PATTERN" *` |
| `search recursive count` | search recursive count | `type grep -rinH "PATTERN" * \| wc -l` |
| `search recursive file type` | search recursive file type | `type find . -name "*.java" -exec grep -rinH "PATTERN" {} \;` |
| `to file` | to file | `type  > FILENAME` |

\* Works, but can't be heard yet: the published model has no pronunciation for
one of its words (see [Words for the next model](#words-for-the-next-model)).

Not covered:

| Command | Why |
|---|---|
| `(git\|get) visualize` | Opens a window of git's own, which the imitation doesn't have. |
| `(git\|get) visualize file` | Opens a window of git's own, which the imitation doesn't have. |
| `(git\|get) visualize all` | Opens a window of git's own, which the imitation doesn't have. |
| `(git\|get) (GUI \| gooey)` | Opens a window of git's own, which the imitation doesn't have. |
| `(git\|get) gooey blame` | Opens a window of git's own, which the imitation doesn't have. |

## VS Code

Covered: 105 of 147 (71%).

| Command | Say | Keys |
|---|---|---|
| `scroll up [<n>]` | scroll up two | `key ctrl+Up` `key ctrl+Up` |
| `scroll down [<n>]` | scroll down three | `key ctrl+Down` `key ctrl+Down` `key ctrl+Down` |
| `scroll page up [<n>]` | scroll page up | `key alt+Prior` |
| `scroll page down [<n>]` | scroll page down | `key alt+Next` |
| `comment [line]` | comment line | `key ctrl+/` |
| `block comment` | block comment | `key shift+alt+a` |
| `cursor above [<n>]` | cursor above two | `key ctrl+alt+Up` `key ctrl+alt+Up` |
| `cursor below [<n>]` | cursor below two | `key ctrl+alt+Down` `key ctrl+alt+Down` |
| `remove cursor` | remove cursor (Leaves two cursors, however many there were.) | `key ctrl+shift+alt+Down` |
| `tall cursor up` | tall cursor up | `key ctrl+shift+alt+Prior` |
| `tall cursor down` | tall cursor down | `key ctrl+shift+alt+Next` |
| `expand  [<n>]` | expand two | `key shift+alt+Right` `key shift+alt+Right` |
| `shrink  [<n>]` | shrink | `key shift+alt+Left` |
| `all current word` | all current word | `key ctrl+F2` |
| `select next [<n>]` | select next | `key ctrl+F3` |
| `select prior [<n>]` | select prior | `key ctrl+shift+F3` |
| `cursor all` | cursor all | `key ctrl+shift+l` |
| `next cursor [<n>]` | next cursor two | `key ctrl+d` `key ctrl+d` |
| `skip next cursor [<n>]` | skip next cursor | `key ctrl+k` `key ctrl+d` |
| `indent [<n>]` | indent | `key ctrl+]` |
| `(unindent\|out dent) [<n>]` | out dent | `key ctrl+[` |
| `hard delete [<n>]` | hard delete | `key shift+Delete` |
| `copy line up [<n>]` | copy line up | `key shift+alt+Up` |
| `copy line down [<n>]` | copy line down | `key shift+alt+Down` |
| `switch line down [<n>]` | switch line down two | `key alt+Down` `key alt+Down` |
| `switch line up [<n>]` | switch line up two | `key alt+Up` `key alt+Up` |
| `match bracket` | match bracket | `key ctrl+shift+\` |
| `[(go to \| jump \| jump to)] line <n>` | line six | `key ctrl+g` `type 6` `key Return` |
| `<action> [line] <ln1> [by <ln2>]` | cut line five by six | `key ctrl+g` `type 5` `key Return` `key shift+Down` `key shift+Down` `key ctrl+x` |
| `go back [<n>]` | go back | `key alt+Left` |
| `go forward [<n>]` | go forward | `key alt+Right` |
| `[toggle] full screen` | toggle full screen | `key F11` |
| `toggle orientation` | toggle orientation | `key shift+alt+0` |
| `sidebar` | sidebar | `key ctrl+b` |
| `explorer` | explorer | `key ctrl+shift+e` |
| `source control` | source control | `key ctrl+shift+g` |
| `keyboard shortcuts` | keyboard shortcuts | `key ctrl+k` `key ctrl+s` |
| `key mappings` | key mappings | `key ctrl+k` `key ctrl+s` `key ctrl+s` |
| `settings` | settings | `key alt+f` `type ps` `key Return` |
| `extensions` | extensions | `key ctrl+shift+x` |
| `search details` | search details | `key ctrl+shift+j` |
| `output panel` | output panel | `key ctrl+shift+u` |
| `Zen mode` | Zen mode | `key ctrl+k` `type z` |
| `copy path` | copy path | `key ctrl+k` `type p` |
| `[open] command palette [<text>]` | command palette join lines | `key ctrl+shift+p` `type join lines` |
| `(open file \| go to [tab]) [<text>]` | open file shout | `key ctrl+p` `type shout` |
| `open project [<text>]` | open project hello | `key ctrl+r` `type hello` |
| `open dialogue` | open dialogue | `key ctrl+o` |
| `Save and close` | Save and close | `key ctrl+s` `key ctrl+w` |
| `new file` | new file | `key ctrl+n` |
| `close editor` | close editor | `key ctrl+w` |
| `save as` | save as | `key ctrl+shift+s` |
| `save all` | save all | `key ctrl+k` `type s` |
| `next tab [<n>]` | next tab two | `key ctrl+Next` `key ctrl+Next` |
| `previous tab [<n>]` | previous tab two | `key ctrl+Prior` `key ctrl+Prior` |
| `close tab [<n>]` | close tab two | `key ctrl+w` `key ctrl+w` |
| `(recent \| R) tab [<n>]` | recent tab | `key ctrl+Tab` |
| `reopen tab [<n>]` | reopen tab two | `key ctrl+shift+t` `key ctrl+shift+t` |
| `Exit preview` | Exit preview | `type  ` `key ctrl+z` |
| `keep [preview] open` | keep preview open | `key ctrl+k` `key Return` |
| `(search \| find)` | search | `key ctrl+f` |
| `replace` | replace | `key ctrl+h` |
| `find in files` | find in files | `key ctrl+shift+f` |
| `replace in files` | replace in files | `key ctrl+shift+h` |
| `next find` | next find | `key F3` |
| `(prior \| previous) find` | prior find | `key shift+F3` |
| `select all occurrences` | select all occurrences | `key alt+Return` |
| `toggle case sensitive` | toggle case sensitive | `key alt+c` |
| `toggle regex` | toggle regex \* | `key alt+r` |
| `toggle whole word` | toggle whole word | `key alt+w` |
| `(find \| jump [to]) next <text>` | find next names | `key ctrl+f` `type names` `key Escape` |
| `show all symbols` | show all symbols | `key ctrl+t` |
| `go to symbol` | go to symbol | `key ctrl+shift+o` |
| `split editor` | split editor | `key ctrl+\` |
| `next pane` | next pane | `key ctrl+k` `key ctrl+Right` |
| `(prior \| previous \| un) pane` | prior pane | `key ctrl+k` `key ctrl+Left` |
| `move tab left` | move tab left | `key ctrl+alt+Left` |
| `move tab right` | move tab right | `key ctrl+alt+Right` |
| `shift group left` | shift group left | `key ctrl+k` `key Left` |
| `shift group right` | shift group right | `key ctrl+k` `key Right` |
| `go to definition` | go to definition | `key F12` |
| `peak definition` | peak definition | `key alt+F12` |
| `trigger parameter hints` | trigger parameter hints | `key ctrl+shift+ ` |
| `format (that \| selection)` | format that | `key ctrl+k` `key ctrl+f` |
| `format (doc \| document)` | format doc | `key shift+alt+f` |
| `(definition to side \| side def)` | definition to side | `key ctrl+k` `key F12` |
| `show references` | show references | `key shift+F12` |
| `rename symbol` | rename symbol | `key F2` |
| `(trim white)` | trim white | `key ctrl+k` `key ctrl+x` |
| `change file language` | change file language | `key ctrl+k` `type m` |
| `debug` | debug | `key ctrl+shift+d` |
| `[toggle] breakpoint` | toggle breakpoint \* | `key F9` |
| `(show hover\|mouse hover\|hover mouse)` | show hover | `key ctrl+k` `key ctrl+i` |
| `[show] problems [panel]` | show problems panel | `key ctrl+shift+m` |
| `next error` | next error | `key F8` |
| `(prior \| previous) error` | prior error | `key shift+F8` |
| `toggle tab moves focus` | toggle tab moves focus | `key ctrl+m` |
| `(fold \| collapse) region` | fold region | `key ctrl+shift+[` |
| `(unfold \| uncollapse) region` | unfold region | `key ctrl+shift+]` |
| `(fold \| collapse) [all] subregions` | fold all subregions \* | `key ctrl+k` `key ctrl+[` |
| `(unfold \| uncollapse) [all] subregions` | unfold all subregions \* | `key ctrl+k` `key ctrl+]` |
| `(fold \| collapse) [all] regions` | fold all regions | `key ctrl+k` `key ctrl+0` |
| `(unfold \| uncollapse) [all] regions` | unfold all regions | `key ctrl+k` `key ctrl+j` |
| `toggle word wrap` | toggle word wrap | `key alt+z` |
| `join line` | join line | `key F1` `type join lines` `key Return` |

\* Works, but can't be heard yet: the published model has no pronunciation for
one of its words (see [Words for the next model](#words-for-the-next-model)).

Not covered:

| Command | Why |
|---|---|
| `[show] terminal` | Its terminal has no shell here. |
| `select [in] brackets [<n>]` | Needs a bracket selection extension. |
| `all current selection` | Caster presses ctrl+l, which now selects the line instead. |
| `go to next [<n>]` | Caster takes it as “go to [tab] <text>”, and looks for a file with that name. |
| `go to prior [<n>]` | Caster takes it as “go to [tab] <text>”, and looks for a file with that name. |
| `select between <between_parables> [<n>]` | Needs the “Quick and Simple Text Selection” extension. |
| `select around <around_parables> [<n>]` | Needs the “Quick and Simple Text Selection” extension. |
| `zoom in [<n>]` | In a browser, VS Code leaves zooming to the browser. |
| `zoom out [<n>]` | In a browser, VS Code leaves zooming to the browser. |
| `snippets` | Caster goes through the File menu, whose letters have changed: it opens the settings. |
| `markdown preview` | Its tab opens, but stays empty: VS Code only shows previews from a web address of their own. |
| `markdown preview side` | Its tab opens, but stays empty: VS Code only shows previews from a web address of their own. |
| `open folder` | There's only the one project here. |
| `new window` | VS Code has no window of its own here. |
| `close window` | VS Code has no window of its own here. |
| `close workspace` | There's only the one project here. |
| `windows explorer here` | VS Code has no window of its own here. |
| `show active file in new window` | VS Code has no window of its own here. |
| `(find \| jump [to]) previous <text>` | Caster finds the next one instead: an error in it leaves out the shift+Return that would go back. |
| `close folder` | There's only the one project here. |
| `<nth> tab` | Caster presses ctrl and a number, which goes to that pane, not that tab. |
| `go to required definition` | Its keys go on before VS Code has found the definition, which takes it a moment. |
| `step over [<n>]` | There's no debugger here. |
| `step into` | There's no debugger here. |
| `step out [of]` | There's no debugger here. |
| `resume` | There's no debugger here. |
| `stopper` | There's no debugger here. |
| `continue` | There's no debugger here. |
| `new terminal` | Its terminal has no shell here. |
| `terminal scroll up` | Its terminal has no shell here. |
| `terminal scroll down` | Its terminal has no shell here. |
| `terminal page up` | Its terminal has no shell here. |
| `terminal page down` | Its terminal has no shell here. |
| `altar kick` | Clicks with the mouse, which the page doesn't have yet. |
| `run this line` | VS Code has no such shortcut unless you add one. |
| `toggle blame` | Needs the GitLens extension. |
| `lens commit details` | Needs the GitLens extension. |
| `lens file history` | Needs the GitLens extension. |
| `lens repo status` | Needs the GitLens extension. |
| `toggle git lens` | Needs the GitLens extension. |
| `mark (prev \| prior \| previous)` | Needs a bookmarks extension. |
| `mark next` | Needs a bookmarks extension. |
