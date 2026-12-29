import { useSyncExternalStore } from "react";

/** What a table opened on another phone says about itself. */
export type TableCard = {
  room: string;
  host: string;
  phase: string;
  round: number | null;
  seats: number;
  most: number;
};
export type NearTable = { base: string; card: TableCard };
type Hosting = {
  /** The room opened to friends; null when none is. */
  room: string | null;
  port: number;
  addresses: string[];
  ready: boolean;
  problem: string;
  guests: number;
};
type Table = {
  subscribe(call: () => void): () => void;
  get(): Hosting;
  open(room: string, resume?: boolean, previous?:string): void;
  close(): void;
  done(room: string): void;
  look(each?: (list: NearTable[]) => void): Promise<NearTable[]>;
  follow(room: string): Promise<void>;
  reach(base: string, room: string, valid?:()=>boolean,expected?:string): Promise<string>;
  probe(base:string,room:string):Promise<{room:import("../network.ts").RoomView;app:boolean}>;
  liveGuest(active:boolean):void;
  alertGame(text:string):void;
  askNote():void;
  readAddress(text: string): { base: string; room: string } | null;
  awayOf(room: string): { base: string; host: string; app: boolean } | null;
  forget(room: string): void;
  receipt65?:(base:string,room:string,body:string)=>unknown;
  invited(): string;
  trusted(): boolean;
  askTrust(): void;
  share(text: string): void;
  browse(url: string): void;
  /** The system page where the camera is allowed for this app. */
  askCamera(): void;
};
const host = window as unknown as { nomadTable?: Table; nomadGuest?: object };
/** Only the packaged app can open a table or dial another phone. */
export const table = () => host.nomadTable;
/** A friend's browser, playing from the host's phone. */
export const isGuest = () => !!host.nomadGuest;
/** The table is kept on another device: the line to it can break. */
export const isFar = (room: string) => isGuest() || !!table()?.awayOf(room);

const NONE: Hosting = {
  room: null,
  port: 0,
  addresses: [],
  ready: false,
  problem: "",
  guests: 0,
};
const never = () => () => {};
export const useHosting = () =>
  useSyncExternalStore(
    table()?.subscribe ?? never,
    table()?.get ?? (() => NONE),
  );

/** Rooms its host closed by hand stay closed until opened by hand. */
const shut = new Set<string>();
export function closeTable() {
  const room = table()?.get().room;
  if (room) shut.add(room);
  table()?.close();
}
let requestedPanel = "";
export function takeResumePanel(id: string) {
  if (requestedPanel !== id) return false;
  requestedPanel = "";
  return true;
}
export function openTable(room: string, resume = false, panel = false) {
  const bridge=table(),state=bridge?.get();
  if(state?.room && state.room!==room && state.guests){
    const who=(window as any).nomadGuests?.join("、")||"仍在线的朋友";
    if(!window.confirm("切换房间将断开 "+who+" 的连接。确认换房？")){shut.add(room);return false}
  }
  shut.delete(room);
  requestedPanel = panel ? room : "";
  table()?.open(room, resume);
  return true;
}
export const mayReopen = (room: string) => !shut.has(room);
