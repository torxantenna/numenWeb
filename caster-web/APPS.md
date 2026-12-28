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

## Planned

In this order:

| Application | Caster's rules | Commands | Notes |
|---|---|---|---|
| Git Bash | `GitBashRule` | 42 | Mostly types git commands at a prompt, so it's quick to cover. |
| Visual Studio Code | `VSCodeCcrRule`, `VSCodeNonCcrRule` | 147 | Its commands chain with Caster's own, as in “indent sauce dunce”, but it needs a real text editor. |
| Firefox | `FirefoxRule` | 43 | Nearly the same commands as Chrome. |
| File Explorer | `IERule` | 11 | Few commands, and easy to show. |
| Excel | `ExcelRule` | 22 | Caster's “cell brov three” types `['b']3` under Python 3, which needs fixing first. |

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
one of its words. It gets one when the model is next built.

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
