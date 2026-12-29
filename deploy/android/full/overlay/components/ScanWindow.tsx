import { useEffect, useRef, useState } from "react";
import {photo64} from "../phone/photo64.ts";
import { haptic } from "../haptics.ts";
import { readQr } from "../phone/qr-read.ts";
import { table } from "../phone/table-link.ts";
import { Modal } from "./Modal.tsx";

type Trouble = "refused" | "missing";
/** The longer side of the picture that is looked through. */
const LOOK = 960;

/** Points the camera at a friend's invitation; answers with what it says. */
export function ScanWindow({
  onRead,
  onClose,
}: {
  /** False when it is a code for something else: keep looking. */
  onRead: (text: string) => boolean;
  onClose: () => void;
}) {
  const [photo,tip]=useState("");
  const video = useRef<HTMLVideoElement>(null);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [live, setLive] = useState(false);
  const [other, setOther] = useState(false);
  const read = useRef(onRead);
  read.current = onRead;
  useEffect(() => {
    let over = false;
    let asking = false;
    let stream: MediaStream | null = null;
    let timer = 0;
    let turn = 0;
    const canvas = document.createElement("canvas");
    const pen = canvas.getContext("2d", { willReadFrequently: true })!;
    const stop = () => {
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
    };
    const look = () => {
      const from = video.current;
      if (over || !stream || !from) return;
      const w = from.videoWidth,
        h = from.videoHeight;
      if (w && from.readyState >= 2) {
        setLive(true);
        // By turns the whole picture and its middle, for a code far away.
        const part = turn++ % 2 ? 0.5 : 1;
        const scale = Math.min(1, LOOK / (Math.max(w, h) * part));
        const width = Math.round(w * part * scale),
          height = Math.round(h * part * scale);
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        const x = (w * (1 - part)) / 2,
          y = (h * (1 - part)) / 2;
        pen.drawImage(from, x, y, w * part, h * part, 0, 0, width, height);
        const { data } = pen.getImageData(0, 0, width, height);
        const grey = new Uint8Array(width * height);
        for (let i = 0, k = 0; i < grey.length; i++, k += 4)
          grey[i] = (data[k] * 77 + data[k + 1] * 151 + data[k + 2] * 28) >> 8;
        const text = readQr({ width, height, data: grey });
        if (text) {
          if (read.current(text)) {
            over = true;
            haptic("select");
            stop();
            return;
          }
          setOther(true);
        }
      }
      timer = window.setTimeout(look, 90);
    };
    const start = async () => {
      if (over || asking || stream) return;
      asking = true;
      try {
        const got = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: "environment",
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        });
        if (over || !video.current)
          return got.getTracks().forEach((track) => track.stop());
        stream = got;
        setTrouble(null);
        video.current.srcObject = got;
        await video.current.play().catch(() => {});
        look();
      } catch (error) {
        if (!over)
          setTrouble(
            (error as Error).name === "NotAllowedError" ? "refused" : "missing",
          );
      } finally {
        asking = false;
      }
    };
    // Another app may want the camera meanwhile; it is taken up again after.
    const turned = () => {
      if (document.hidden) {
        stop();
        setLive(false);
      } else void start();
    };
    void start();
    document.addEventListener("visibilitychange", turned);
    return () => {
      over = true;
      stop();
      document.removeEventListener("visibilitychange", turned);
    };
  }, []);
  return (
    <Modal
      title="扫一扫"
      className="dossier-window scan-window"
      paged={false}
      onClose={onClose}
    >
      <div className={`scan-view ${live ? "is-live" : ""}`}>
        <video ref={video} muted playsInline aria-label="相机画面" />
        {trouble ? (
          <div className="scan-trouble" role="alert">
            <p>
              {trouble === "refused"
                ? "没有相机权限，扫不了。允许后回到这里就行"
                : "相机打不开。可以回去从附近的房间加入，或者填地址"}
            </p>
            {trouble === "refused" && (
              <button
                type="button"
                className="primary-button"
                onClick={() => table()?.askCamera()}
              >
                去允许
              </button>
            )}
          </div>
        ) : (
          <>
            <i className="scan-frame" aria-hidden="true" />
            <p role="status">
              {other
                ? "这个不是游城拓荒的房间码，换一个试试"
                : "对准房主屏幕上的二维码"}
            </p>
          </>
        )}
        <label className="album64">从相册选择<input type="file" accept="image/*" aria-label="从相册选择" onChange={async e=>{
            const file=e.target.files?.[0];e.target.value="";if(!file)return;
            tip("正在识别…");
            try{if(!read.current(await photo64(file)))tip("不是房间二维码，请换一张")}catch(err){tip((err as Error).message)}
        }}/></label>
        {photo&&<span className="photo64">{photo}</span>}
      </div>
    </Modal>
  );
}
