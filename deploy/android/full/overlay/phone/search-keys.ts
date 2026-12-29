/**
 * On a touch screen the keyboard's 搜索 key is the end of typing: the search
 * has already run as the letters came, so the keyboard goes away and the
 * results can be read. Every search box works so, whatever else Enter does
 * there (the journal still steps to its next match). A key pressed while an
 * input method is still composing is that method's own.
 */
const SEARCH = "input[type=search], input[enterkeyhint=search]";
if (typeof document !== "undefined")
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
    const box = e.target;
    if (!(box instanceof HTMLInputElement) || !box.matches(SEARCH)) return;
    if (!matchMedia("(pointer: coarse)").matches) return;
    e.preventDefault();
    box.blur();
  });
