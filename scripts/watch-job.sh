#!/bin/bash
# Watches a long-running job from outside the Claude app, so it survives an app restart.
# Tells you (macOS notification, repeated) when the job ends, and whether it finished or died.
#
#   scripts/watch-job.sh <pid> <logfile> <done-text> <label>
#
# <done-text> is a line the job prints only when it finishes cleanly. If the process is gone
# and the log doesn't contain it, the job was killed. Start it detached so it outlives the app:
#
#   launchctl submit -l job-watch -- /bin/zsh -c \
#     "$PWD/scripts/watch-job.sh <pid> <logfile> '<done-text>' '<label>'; launchctl remove job-watch"
#
# Note: launchctl submit restarts a job every time it exits, so a job you start this way (the thing being
# watched, not just the watcher) must remove itself at the end: "...; launchctl remove <its-label>".

pid="$1"; log="$2"; done_text="$3"; label="$4"

notify() { osascript -e "display notification \"$1\" with title \"$2\" sound name \"Glass\""; }

while kill -0 "$pid" 2>/dev/null; do sleep 30; done

if grep -q -- "$done_text" "$log" 2>/dev/null; then
  title="$label finished"; msg="It ran to the end. Come back and look at the results."
else
  title="$label STOPPED"; msg="The job died before finishing (app restart, quit or crash). Progress is saved; it can be resumed."
fi

# Repeat every 10 minutes for an hour, so an overnight notification isn't missed.
for _ in 1 2 3 4 5 6; do notify "$msg" "$title"; sleep 600; done
