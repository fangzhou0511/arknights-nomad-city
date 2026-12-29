// 困难人机每一步限时推演几局再选（bot-lookahead.ts，0.6～1.5 秒，按电脑定的）。
// 手机慢好几倍，发热降频时更慢：时间到了一局都没算完，就退回普通走法，人机显得很笨。
// 这里只让人机线程看到的时钟走慢，等于把限时放宽；人机代码不动，算完就走，快的手机不会多等。
const PATIENCE = 4;
const real = performance.now.bind(performance);
performance.now = () => real() / PATIENCE;
