// 手机里没有「自己的 AI 做卡」接口（只给电脑版用），打包时用这个空壳顶替 ai-desk.ts，那一整套就不进安装包。
export class AiDesk {
  constructor() {
    throw new Error("手机版没有 AI 接口");
  }
}
export const nearby = () => false;
