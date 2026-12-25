import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Upload, X, CheckCircle2 } from 'lucide-react';
import {
  matchElementAgainstDoomRef,
  type DoomMatchResult,
  type VisualTriggerId,
} from '../lib/doomMatcher';
import type { ThemePair } from '../lib/types';

interface DoomScannerModalProps {
  open: boolean;
  theme: ThemePair;
  onClose: () => void;
  onTriggerMatch: (trigger: VisualTriggerId) => void;
}

export const DoomScannerModal: React.FC<DoomScannerModalProps> = ({
  open,
  theme,
  onClose,
  onTriggerMatch,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const consecutiveHitsRef = useRef(0);
  const triggeredRef = useRef(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [matchResult, setMatchResult] = useState<DoomMatchResult | null>(null);
  const [uploadedPreview, setUploadedPreview] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string>(
    'Point your camera at an image or upload a photo.',
  );

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (!open) {
      stopCamera();
      triggeredRef.current = false;
      consecutiveHitsRef.current = 0;
      setMatchResult(null);
      setCameraError(null);
      setUploadedPreview(null);
      setStatusNote('Point your camera at an image or upload a photo.');
    }
  }, [open, stopCamera]);

  const fireTrigger = useCallback((trigger: VisualTriggerId) => {
    if (triggeredRef.current) return;
    triggeredRef.current = true;
    setStatusNote('Match found — launching stage…');
    stopCamera();
    window.setTimeout(() => {
      onTriggerMatch(trigger);
      onClose();
    }, 360);
  }, [onClose, onTriggerMatch, stopCamera]);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setUploadedPreview(null);
    setMatchResult(null);
    consecutiveHitsRef.current = 0;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera access is not available in this browser.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraActive(true);
      setStatusNote('Scanning… hold an image steady inside the frame.');
    } catch {
      setCameraError('Camera permission denied. Upload a photo instead.');
    }
  }, []);

  // Poll camera frames every 380ms when active
  useEffect(() => {
    if (!open || !cameraActive) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      if (cancelled || triggeredRef.current) return;
      const vid = videoRef.current;
      if (!vid || vid.readyState < 2) return;
      try {
        const result = await matchElementAgainstDoomRef(vid, true);
        if (cancelled) return;
        setMatchResult(result);
        if (result.matched && result.trigger) {
          consecutiveHitsRef.current += 1;
          if (consecutiveHitsRef.current >= 3) {
            fireTrigger(result.trigger);
          }
        } else {
          consecutiveHitsRef.current = 0;
        }
      } catch (err) {
        if (!cancelled) {
          setCameraError(err instanceof Error ? err.message : 'Unable to scan camera frame.');
        }
      }
    }, 320);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open, cameraActive, fireTrigger]);

  const handleFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      stopCamera();
      setCameraError(null);
      const url = URL.createObjectURL(file);
      setUploadedPreview(url);
      setStatusNote('Scanning image…');

      const img = new Image();
      img.onload = async () => {
        try {
          const result = await matchElementAgainstDoomRef(img, false);
          setMatchResult(result);
          if (result.matched && result.trigger) {
            fireTrigger(result.trigger);
          } else {
            setStatusNote('No match found. Try another image or a clearer angle.');
          }
        } catch {
          setStatusNote('Could not read that image. Try another photo.');
        }
      };
      img.onerror = () => setStatusNote('Unsupported image file.');
      img.src = url;
    },
    [fireTrigger, stopCamera],
  );

  if (!open) return null;

  return (
    <div
      data-stage-control="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 md:p-6"
      style={{ backgroundColor: `${theme.bg}E6`, color: theme.fg }}
      role="dialog"
      aria-modal="true"
      aria-label="Scan Image"
    >
      <div
        className="w-full max-w-xl border p-5 md:p-6 space-y-4"
        style={{ backgroundColor: theme.bg, borderColor: `${theme.fg}45` }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          handleFile(e.dataTransfer.files?.[0]);
        }}
      >
        {/* Header */}
        <div
          className="flex items-start justify-between gap-4 border-b pb-3.5"
          style={{ borderColor: `${theme.fg}25` }}
        >
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight flex items-center gap-2.5">
              <Camera className="w-5 h-5" />
              Scan Image
            </h2>
            <p className="text-xs md:text-sm opacity-75 mt-1">{statusNote}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="p-1.5 border cursor-pointer hover:opacity-75"
            style={{ borderColor: `${theme.fg}40` }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Single clean scan viewport */}
        <div
          className="relative aspect-[4/3] border overflow-hidden flex items-center justify-center"
          style={{ borderColor: matchResult?.matched ? theme.fg : `${theme.fg}35` }}
        >
          <video
            ref={videoRef}
            muted
            playsInline
            className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
          />
          {uploadedPreview && !cameraActive && (
            <img
              src={uploadedPreview}
              alt="Scanned preview"
              className="w-full h-full object-contain"
            />
          )}
          {!cameraActive && !uploadedPreview && (
            <div className="text-center px-6 space-y-2 opacity-70">
              <Camera className="w-8 h-8 mx-auto opacity-75" />
              <p className="text-xs">Start the camera or drop/upload an image to scan</p>
            </div>
          )}

          {cameraActive && (
            <div
              className="pointer-events-none absolute inset-6 border-2 transition-colors"
              style={{ borderColor: `${theme.fg}${matchResult?.matched ? 'FF' : '70'}` }}
            />
          )}

          {matchResult?.matched && (
            <div
              className="absolute bottom-3 left-3 right-3 px-3 py-1.5 text-xs font-semibold flex items-center justify-center gap-1.5"
              style={{ backgroundColor: theme.fg, color: theme.bg }}
            >
              <CheckCircle2 className="w-4 h-4" />
              Matched
            </div>
          )}
        </div>

        {/* Neutral live scan signal meter (no spoilers) */}
        {(cameraActive || uploadedPreview) && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] tabular-nums opacity-75">
              <span>{cameraActive ? 'Scanning live…' : 'Scan signal'}</span>
              <span>{matchResult?.score ?? 0}%</span>
            </div>
            <div className="w-full h-1.5 overflow-hidden" style={{ backgroundColor: `${theme.fg}20` }}>
              <div
                className="h-full transition-all duration-150"
                style={{
                  width: `${matchResult?.score ?? 0}%`,
                  backgroundColor: theme.fg,
                }}
              />
            </div>
          </div>
        )}

        {cameraError && (
          <p className="text-xs border px-3 py-2" style={{ borderColor: `${theme.fg}45` }}>
            {cameraError}
          </p>
        )}

        {/* Simple controls */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          {cameraActive ? (
            <button
              type="button"
              onClick={stopCamera}
              className="px-4 py-2.5 text-xs font-semibold border flex items-center gap-2 cursor-pointer hover:opacity-80"
              style={{ borderColor: theme.fg, color: theme.fg }}
            >
              <CameraOff className="w-4 h-4" />
              Stop Camera
            </button>
          ) : (
            <button
              type="button"
              onClick={startCamera}
              className="px-4 py-2.5 text-xs font-semibold flex items-center gap-2 cursor-pointer hover:opacity-90"
              style={{ backgroundColor: theme.fg, color: theme.bg }}
            >
              <Camera className="w-4 h-4" />
              Start Camera
            </button>
          )}

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-4 py-2.5 text-xs font-semibold border flex items-center gap-2 cursor-pointer hover:opacity-80"
            style={{ borderColor: `${theme.fg}55`, color: theme.fg }}
          >
            <Upload className="w-4 h-4" />
            Upload Image
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
        </div>
      </div>
    </div>
  );
};
