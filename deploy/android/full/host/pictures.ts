// 图片和它所在的画面一起出现。浏览器默认先画空位、解完码再补图，
// 开窗口、左右滑、放大地图时就会看到图片空一下再蹦出来。
// 单机版的图都在安装包里，等它解完这几毫秒比闪一下好。
const make = Document.prototype.createElement;
Document.prototype.createElement = function (
  this: Document,
  ...args: [string, ElementCreationOptions?]
) {
  const el = make.apply(this, args);
  if (el instanceof HTMLImageElement) el.decoding = "sync";
  return el;
} as typeof make;
