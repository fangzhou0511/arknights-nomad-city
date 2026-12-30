import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Only in the intermediate iPad tree. Reuse the same projected entries, filter
// definitions, search ranges, and read-only review commands as the phone.
export function adaptJournal(work) {
  const file = join(work, "apps/web/src/GameRoom.tsx");
  let code = readFileSync(file, "utf8");
  function edit(from, to) {
    if (code.split(from).length !== 2)
      throw Error("iPad 日志组件已变动 " + from.slice(0, 60));
    code = code.replace(from, () => to);
  }
  edit(
    'className="dossier-window journal-window"',
    'className={wideTable ? "dossier-window journal-window ipad-journal" : "dossier-window journal-window"}',
  );
  edit(
    "点击任一条记录，回看当时的棋桌（只读）；窗口可拖动标题栏移动、拖动右下角缩放。",
    '{wideTable ? "点按记录，回看当时的棋桌（只读）" : "点击任一条记录，回看当时的棋桌（只读）；窗口可拖动标题栏移动、拖动右下角缩放。"}',
  );
  edit(
    '{phone && (\n                  <div\n                    className="journal-filter-chips"',
    '{(phone || wideTable) && (\n                  <div\n                    className="journal-filter-chips"',
  );
  edit(
    'filter={phone ? journalFilter : "all"}',
    'filter={phone || wideTable ? journalFilter : "all"}',
  );
  // Do not drop the oldest visible row when an AI move shifts the shared
  // 200-entry cutoff. Clearing a search must also keep that row on screen.
  edit(
    "showAll={!!journalQuery.trim()}",
    "showAll={wideTable || !!journalQuery.trim()}",
  );
  // A changed category is a new search, even if its query didn't change.
  edit(
    "<JournalFind\n                  container={scroll}",
    "<JournalFind\n                  key={wideTable ? journalFilter : undefined}\n                  container={scroll}",
  );
  edit(
    "else if (n.scrollTop < journalTop.current - 1) {",
    "else if (wideTable || n.scrollTop < journalTop.current - 1) {",
  );
  edit(
    'if (at) at.scrollIntoView({ block: "center" });',
    `if (wideTable && back && journalQuery.trim()) {
      // Let JournalFind position the first match in the new list even if
      // scrolling to the top didn't dispatch an event.
      const frame = requestAnimationFrame(() => {
        if (!node.isConnected) return;
        if (!node.querySelector(".is-find-current")) node.scrollTop = node.scrollHeight;
        following.current = node.scrollHeight - node.scrollTop - node.clientHeight < 24;
        setJournalPinned(following.current);
      });
      return () => cancelAnimationFrame(frame);
    }
    if (at) at.scrollIntoView({ block: "center" });`,
  );
  edit(
    'top: scroll.current.scrollHeight,\n                          behavior: "smooth",',
    'top: scroll.current.scrollHeight,\n                          behavior: wideTable ? "instant" : "smooth",',
  );
  writeFileSync(file, code);
}
