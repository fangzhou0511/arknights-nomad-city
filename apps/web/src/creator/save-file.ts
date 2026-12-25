/**
 * Hands a file to the player and answers what to tell them. The phone app
 * saves files in its own way.
 */
export function saveFile(
  name: string,
  data: string | Uint8Array<ArrayBuffer>,
  type = "application/json",
): string {
  const a = document.createElement("a");
  const url = URL.createObjectURL(new Blob([data], { type }));
  a.href = url;
  a.download = name.replace(/[\\/:*?"<>|\s]+/g, "-");
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return `已存成文件「${a.download}」`;
}
