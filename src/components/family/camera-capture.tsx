"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Check, RotateCcw, SkipForward } from "lucide-react";
import { Button } from "@/components/ui/button";

const COUNTDOWN_SEC = 3;

/**
 * Live camera preview with a short countdown, then a still the family member checks
 * before it is sent. The camera is on only while this is shown.
 */
export function CameraCapture({
  label,
  busy,
  onCapture,
  onSkip,
}: {
  label: string;
  busy: boolean;
  onCapture: (jpeg: Blob) => Promise<void>;
  onSkip: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [shot, setShot] = useState<{ blob: Blob; url: string } | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("この端末ではカメラを使えません。");
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          void videoRef.current.play().catch(() => undefined);
        }
        setReady(true);
      })
      .catch(() => setError("カメラを使えませんでした。ブラウザでカメラの使用を許可してください。"));
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(
    () => () => {
      if (shot) URL.revokeObjectURL(shot.url);
    },
    [shot],
  );

  useEffect(() => {
    if (count === null) return;
    if (count > 0) {
      const t = setTimeout(() => setCount(count - 1), 1000);
      return () => clearTimeout(t);
    }
    setCount(null);
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    canvas.toBlob((blob) => blob && setShot({ blob, url: URL.createObjectURL(blob) }), "image/jpeg", 0.9);
  }, [count]);

  return (
    <div className="flex flex-col gap-3">
      <p className="font-semibold">{label}</p>
      {error ? (
        <p className="text-destructive">{error}</p>
      ) : (
        <div className="relative overflow-hidden rounded-2xl bg-muted">
          {/* Mirrored like a mirror; the saved photo is not mirrored. */}
          <video ref={videoRef} playsInline muted className={shot ? "hidden" : "aspect-[4/3] w-full -scale-x-100 object-cover"} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {shot && <img src={shot.url} alt="撮った写真" className="aspect-[4/3] w-full object-cover" />}
          {count !== null && count > 0 && (
            <span aria-live="assertive" className="absolute inset-0 flex items-center justify-center text-7xl font-bold text-white drop-shadow-lg">
              {count}
            </span>
          )}
        </div>
      )}

      {shot ? (
        <div className="grid grid-cols-2 gap-3">
          <Button variant="outline" onClick={() => setShot(null)} disabled={busy}>
            <RotateCcw aria-hidden="true" />
            撮り直す
          </Button>
          <Button onClick={() => void onCapture(shot.blob).then(() => setShot(null))} disabled={busy}>
            <Check aria-hidden="true" />
            この写真を使う
          </Button>
        </div>
      ) : (
        !error && (
          <Button size="lg" onClick={() => setCount(COUNTDOWN_SEC)} disabled={!ready || busy || count !== null}>
            <Camera aria-hidden="true" />
            {count !== null ? "撮ります…" : `${COUNTDOWN_SEC}秒後に撮る`}
          </Button>
        )
      )}
      <Button variant="ghost" onClick={onSkip} disabled={busy}>
        <SkipForward aria-hidden="true" />
        写真はあとにする
      </Button>
    </div>
  );
}
