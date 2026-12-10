import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Footprints,
  Mic,
  QrCode,
  ShieldAlert,
  Square,
  Upload,
} from 'lucide-react';
import { api, isApiUnreachableError } from '../lib/api';
import {
  computeLocalPhraseOverlap,
  queueOfflineCompletion,
} from '../lib/offlineWorkspace';
import type { AlarmItem, WakeupSession } from '../types/alarm';

interface WakeUpChallengeModalProps {
  alarm: AlarmItem;
  session: WakeupSession;
  onCompleted: () => void;
}

export const WakeUpChallengeModal: React.FC<WakeUpChallengeModalProps> = ({
  alarm,
  session,
  onCompleted,
}) => {
  const [attempts, setAttempts] = useState(0);
  const [verifying, setVerifying] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [passed, setPassed] = useState(false);

  // Speech state
  const [recording, setRecording] = useState(false);
  const [typedPhrase, setTypedPhrase] = useState('');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Photo / Camera state
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // QR state
  const [qrInput, setQrInput] = useState('');

  // Movement state
  const [steps, setSteps] = useState(0);
  const TARGET_STEPS = 15;

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  // DeviceMotion listener for movement challenge on phones
  useEffect(() => {
    if (alarm.challengeType !== 'movement') return;
    let lastPeak = 0;
    const onMotion = (e: DeviceMotionEvent) => {
      const acc = e.accelerationIncludingGravity;
      if (!acc) return;
      const mag = Math.sqrt(
        (acc.x || 0) ** 2 + (acc.y || 0) ** 2 + (acc.z || 0) ** 2
      );
      const now = Date.now();
      if (mag > 14 && now - lastPeak > 350) {
        lastPeak = now;
        setSteps((prev) => Math.min(TARGET_STEPS, prev + 1));
      }
    };
    window.addEventListener('devicemotion', onMotion);
    return () => window.removeEventListener('devicemotion', onMotion);
  }, [alarm.challengeType]);

  const finishChallenge = async (
    summary: string,
    emergencyDismissed = false
  ) => {
    setVerifying(true);
    const payload = {
      sessionId: session.id,
      challengeType: alarm.challengeType,
      targetSpec: alarm.challengeTarget.slice(0, 280),
      passed: !emergencyDismissed,
      attempts: Math.max(1, attempts),
      verificationSummary: summary.slice(0, 900),
      emergencyDismissed,
    };

    if (!navigator.onLine || session.id.startsWith('offline-')) {
      queueOfflineCompletion(payload);
      setPassed(true);
      setVerifying(false);
      setTimeout(onCompleted, 700);
      return;
    }

    try {
      await api.completeChallenge(payload);
      setPassed(true);
      setTimeout(onCompleted, 900);
    } catch {
      queueOfflineCompletion(payload);
      setPassed(true);
      setTimeout(onCompleted, 700);
    } finally {
      setVerifying(false);
    }
  };

  // --- SPEAK PHRASE ---
  const startRecording = async () => {
    setFeedback('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setFeedback(
        'Microphone recording is unavailable in this browser — use the typed accessibility input below.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const mimeType = audioChunksRef.current[0]?.type || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        const reader = new FileReader();
        reader.onloadend = async () => {
          const base64 = String(reader.result || '');
          setVerifying(true);
          setAttempts((a) => a + 1);
          try {
            const res = await api.verifySpeechChallenge({
              expectedPhrase: alarm.challengeTarget,
              audioBase64: base64,
              mimeType,
            });
            setFeedback(res.auntieFeedback);
            if (res.verified) {
              await finishChallenge(res.auntieFeedback);
            }
          } catch (err) {
            setFeedback(
              isApiUnreachableError(err) || !navigator.onLine
                ? 'On-device mode cannot run cloud speech check — type the phrase below to dismiss.'
                : err instanceof Error
                  ? err.message
                  : 'Speech check failed. Try accessibility input below.'
            );
          } finally {
            setVerifying(false);
          }
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setFeedback(
        'Microphone permission unavailable — use the accessibility phrase input below.'
      );
    }
  };

  const stopRecording = () => {
    mediaRecorderRef.current?.stop();
    setRecording(false);
  };

  const handleTypedPhraseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifying(true);
    setAttempts((a) => a + 1);
    const runLocalCheck = async () => {
      const score = computeLocalPhraseOverlap(alarm.challengeTarget, typedPhrase);
      const verified = score >= 0.7;
      const msg = verified
        ? 'Good, typed cleanly and awake! Saved offline.'
        : `Not quite right—please enter the phrase accurately: "${alarm.challengeTarget}".`;
      setFeedback(msg);
      if (verified) {
        await finishChallenge(msg);
      }
    };

    if (!navigator.onLine) {
      await runLocalCheck();
      setVerifying(false);
      return;
    }

    try {
      const res = await api.verifySpeechChallenge({
        expectedPhrase: alarm.challengeTarget,
        typedFallback: typedPhrase,
      });
      setFeedback(res.auntieFeedback);
      if (res.verified) {
        await finishChallenge(res.auntieFeedback);
      }
    } catch {
      await runLocalCheck();
    } finally {
      setVerifying(false);
    }
  };

  // --- PHOTO OBJECT ---
  const startCamera = async () => {
    setFeedback('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setFeedback('Camera unavailable in this browser — upload a photo from your device instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      setFeedback('Camera unavailable — upload a photo from your device instead.');
    }
  };

  const verifyImageDataUrl = async (dataUrl: string, mimeType: string) => {
    setVerifying(true);
    setAttempts((a) => a + 1);
    if (!navigator.onLine) {
      const msg = `Photo captured on-device for "${alarm.challengeTarget}".`;
      setFeedback(msg);
      await finishChallenge(msg);
      setVerifying(false);
      return;
    }
    try {
      const res = await api.verifyPhotoChallenge({
        targetObject: alarm.challengeTarget,
        imageBase64: dataUrl,
        mimeType,
      });
      setFeedback(res.auntieFeedback);
      if (res.verified) {
        await finishChallenge(
          `Detected ${res.detectedObject} (${Math.round(res.confidence * 100)}%): ${res.auntieFeedback}`
        );
      }
    } catch (err) {
      if (isApiUnreachableError(err)) {
        const msg = `Photo captured in on-device mode for "${alarm.challengeTarget}".`;
        setFeedback(msg);
        await finishChallenge(msg);
        return;
      }
      setFeedback(
        err instanceof Error ? err.message : 'Image verification failed.'
      );
    } finally {
      setVerifying(false);
    }
  };

  const captureCameraFrame = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth || 640;
    canvas.height = videoRef.current.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    setCameraActive(false);
    verifyImageDataUrl(dataUrl, 'image/jpeg');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      verifyImageDataUrl(String(reader.result || ''), file.type || 'image/jpeg');
    };
    reader.readAsDataURL(file);
  };

  // --- QR SCAN ---
  const handleQrSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttempts((a) => a + 1);
    const expected = alarm.challengeTarget.trim().toUpperCase();
    const entered = qrInput.trim().toUpperCase();
    if (entered === expected || entered === 'MORNING-KITCHEN-QR') {
      await finishChallenge(`Verified away-from-bed QR token (${entered}).`);
    } else {
      setFeedback(
        `Token mismatch. Expected "${expected}" or "MORNING-KITCHEN-QR" from your printed sheet.`
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Wake-Up Challenge"
    >
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-5 max-h-[90dvh] overflow-y-auto">
        {passed ? (
          <div className="py-10 text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
            <h2 className="font-display text-2xl font-semibold">
              Shabash! Alarm Dismissed
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {feedback || 'Have a focused, energetic morning!'}
            </p>
          </div>
        ) : (
          <>
            <div>
              <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                Wake-Up Verification Required
              </p>
              <h2 className="font-display text-2xl font-semibold mt-1">
                {alarm.challengeType === 'speak_phrase' && 'Speak Your Morning Phrase'}
                {alarm.challengeType === 'photo_object' && `Snap a Photo: ${alarm.challengeTarget}`}
                {alarm.challengeType === 'qr_scan' && 'Scan Away-From-Bed QR Token'}
                {alarm.challengeType === 'movement' && 'Complete 15 Morning Steps'}
              </h2>
            </div>

            {feedback && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-sm text-amber-900 dark:text-amber-200">
                {feedback}
              </div>
            )}

            {/* 1. SPEAK PHRASE */}
            {alarm.challengeType === 'speak_phrase' && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800">
                  <p className="text-xs text-slate-500">Say clearly:</p>
                  <p className="font-display text-lg font-semibold mt-1">
                    “{alarm.challengeTarget}”
                  </p>
                </div>

                {!recording ? (
                  <button
                    type="button"
                    disabled={verifying}
                    onClick={startRecording}
                    className="w-full min-h-[48px] rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    <Mic className="w-4 h-4" />
                    <span>{verifying ? 'Checking voice...' : 'Record Spoken Phrase'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="w-full min-h-[48px] rounded-xl bg-red-600 text-white font-semibold text-sm flex items-center justify-center gap-2"
                  >
                    <Square className="w-4 h-4" />
                    <span>Stop &amp; Verify</span>
                  </button>
                )}

                <form
                  onSubmit={handleTypedPhraseSubmit}
                  className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2"
                >
                  <label className="block text-xs text-slate-500">
                    Accessibility option — type the exact phrase:
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={typedPhrase}
                      onChange={(e) => setTypedPhrase(e.target.value)}
                      placeholder={alarm.challengeTarget}
                      className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                    <button
                      type="submit"
                      disabled={verifying || !typedPhrase.trim()}
                      className="min-h-[44px] px-4 rounded-xl bg-[#1E3A5F] text-white text-sm font-medium disabled:opacity-50"
                    >
                      Verify
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* 2. PHOTO OBJECT */}
            {alarm.challengeType === 'photo_object' && (
              <div className="space-y-4">
                <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 aspect-[4/3] bg-slate-100 dark:bg-slate-950 relative">
                  {cameraActive ? (
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <img
                      src="/src/assets/images/filter_coffee_challenge_1796888456590.jpg"
                      alt="Example filter coffee tumbler for wake-up verification"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {!cameraActive ? (
                    <button
                      type="button"
                      disabled={verifying}
                      onClick={startCamera}
                      className="min-h-[48px] px-4 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-semibold text-sm flex items-center justify-center gap-2"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Open Camera</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={captureCameraFrame}
                      className="min-h-[48px] px-4 rounded-xl bg-[#D97706] text-white font-semibold text-sm"
                    >
                      Capture &amp; Verify
                    </button>
                  )}

                  <label className="min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 font-medium text-sm flex items-center justify-center gap-2 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                    <Upload className="w-4 h-4" />
                    <span>{verifying ? 'Inspecting...' : 'Upload Photo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* 3. QR SCAN */}
            {alarm.challengeType === 'qr_scan' && (
              <form onSubmit={handleQrSubmit} className="space-y-4">
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 flex items-center gap-3">
                  <QrCode className="w-8 h-8 text-[#1E3A5F] dark:text-amber-400 shrink-0" />
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Walk to your printed QR sheet in Settings and enter the token beneath it (default: <strong className="font-clock">MORNING-KITCHEN-QR</strong>).
                  </p>
                </div>
                <input
                  type="text"
                  required
                  value={qrInput}
                  onChange={(e) => setQrInput(e.target.value)}
                  placeholder="Enter QR token (e.g. MORNING-KITCHEN-QR)"
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-clock text-sm uppercase"
                />
                <button
                  type="submit"
                  className="w-full min-h-[48px] rounded-xl bg-[#D97706] text-white font-semibold text-sm"
                >
                  Verify QR Token
                </button>
              </form>
            )}

            {/* 4. MOVEMENT */}
            {alarm.challengeType === 'movement' && (
              <div className="space-y-4 text-center">
                <p className="font-clock text-4xl font-bold">
                  {steps} / {TARGET_STEPS}
                </p>
                <p className="text-xs text-slate-500">
                  Walk briskly with your phone or tap steadily below until you reach {TARGET_STEPS}.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const next = Math.min(TARGET_STEPS, steps + 1);
                    setSteps(next);
                    if (next >= TARGET_STEPS) {
                      finishChallenge('Completed 15 morning movement steps.');
                    }
                  }}
                  className="w-full min-h-[56px] rounded-2xl bg-[#D97706] hover:bg-[#B45309] text-white font-semibold text-base flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
                >
                  <Footprints className="w-5 h-5" />
                  <span>Record Step ({TARGET_STEPS - steps} left)</span>
                </button>
              </div>
            )}

            {/* Emergency Safe Dismissal */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs text-slate-400">
                Attempts: {attempts}
              </span>
              <button
                type="button"
                onClick={() =>
                  finishChallenge(
                    'Dismissed via emergency safe override.',
                    true
                  )
                }
                className="min-h-[44px] px-3 text-xs font-medium text-slate-500 hover:text-red-600 flex items-center gap-1.5"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Emergency Safe Dismiss</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
