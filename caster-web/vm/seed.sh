#!/bin/sh
# Makes the home folder that the imitation Git Bash starts in, with a small
# project to use Caster's git commands on, and the project's remote. Runs in the
# machine while it's being built (init).
set -e
HOME=/c/Users/you
export HOME
mkdir -p "$HOME" /srv
cat > "$HOME/.gitconfig" <<'END'
[user]
	name = You
	email = you@example.com
[init]
	defaultBranch = main
[pull]
	rebase = false
[advice]
	detachedHead = false
END

commit() { # commit DAY MESSAGE: commits everything, at noon on that day
	git add -A
	GIT_AUTHOR_DATE="2026-01-0$1T12:00:00Z" GIT_COMMITTER_DATE="2026-01-0$1T12:00:00Z" git commit -qm "$2"
}

git init -q --bare /srv/project.git
mkdir "$HOME/project"
cd "$HOME/project"
git init -q
git remote add origin /srv/project.git

printf '# Greeter\n\nSays hello.\n' > README.md
commit 1 "Start the project"
mkdir src
cat > src/Greeter.java <<'END'
public class Greeter {
    // PATTERN: a greeting, then a name
    static final String PATTERN = "Hello, %s!";

    public static void main(String[] args) {
        System.out.println(String.format(PATTERN, "world"));
    }
}
END
commit 2 "Add the greeter"

# A branch that merges cleanly, and one that conflicts with main.
git checkout -qb feature
printf 'To run it: java src/Greeter.java\n' > USAGE.md
commit 3 "Say how to run it"
git checkout -qb experiment main
printf '# Greeter\n\nSays goodbye.\n' > README.md
commit 3 "Say goodbye instead"
git checkout -q main
printf '# Greeter\n\nSays hello to everyone.\n' > README.md
commit 4 "Greet everyone"
git push -q -u origin main

# Someone else's commit, which isn't here until it's fetched.
printf 'Version 1\n' > CHANGES.md
commit 5 "Start a list of changes"
git push -q
git reset -q --hard HEAD~1
git update-ref refs/remotes/origin/main HEAD
git reflog expire --expire=now --all

# Work in progress.
sed -i 's/"world"/"everyone"/' src/Greeter.java
printf 'Greet people by name?\n' > ideas.txt
